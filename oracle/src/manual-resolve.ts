import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as readline from 'readline';
import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import { AnchorProvider, Program, Wallet } from '@coral-xyz/anchor';
import { fetchKworbChart } from './sources/kworb';
import { resolveMarket } from './resolver';
import { publishEvidenceToIpfs } from './ipfs';
import { buildResolveTransaction } from './transaction';
import { createSpotontrackClient } from './sources/spotontrack';

dotenv.config();

const PROGRAM_ID = process.env.PROGRAM_ID || 'Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ';

function usage(): never {
  console.log('Usage: npx ts-node oracle/src/manual-resolve.ts <MARKET_PUBKEY>');
  process.exit(1);
}

function ask(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(question, ans => { rl.close(); resolve(ans.trim()); }));
}

async function main() {
  const marketArg = process.argv[2];
  if (!marketArg) usage();

  let marketPubkey: PublicKey;
  try {
    marketPubkey = new PublicKey(marketArg);
  } catch {
    console.error(`Error: Invalid public key "${marketArg}"`);
    usage();
  }

  // Validate env
  const rpcEndpoint = process.env.RPC_ENDPOINT;
  const pinataJwt = process.env.PINATA_JWT;
  const keypairPath = process.env.ORACLE_KEYPAIR_PATH;

  if (!rpcEndpoint) { console.error('ERROR: RPC_ENDPOINT not set. See oracle/.env.example'); process.exit(1); }
  if (!pinataJwt) { console.error('ERROR: PINATA_JWT not set. See oracle/.env.example'); process.exit(1); }
  if (!keypairPath) { console.error('ERROR: ORACLE_KEYPAIR_PATH not set. See oracle/.env.example'); process.exit(1); }

  // Load oracle keypair
  let oracleKeypair: Keypair;
  try {
    const raw = JSON.parse(fs.readFileSync(keypairPath, 'utf-8'));
    oracleKeypair = Keypair.fromSecretKey(new Uint8Array(raw));
  } catch (err: any) {
    console.error(`Error loading oracle keypair from ${keypairPath}: ${err.message}`);
    process.exit(1);
  }

  // Connect and load program
  const connection = new Connection(rpcEndpoint, 'confirmed');
  const idlPath = require('path').resolve(__dirname, '../../target/idl/barzmarket.json');
  let idl: any;
  try {
    idl = JSON.parse(fs.readFileSync(idlPath, 'utf-8'));
  } catch {
    console.error(`Error: IDL not found at ${idlPath}. Run 'anchor build' first.`);
    process.exit(1);
  }

  const wallet = {
    publicKey: oracleKeypair.publicKey,
    signTransaction: async (tx: any) => { tx.sign(oracleKeypair); return tx; },
    signAllTransactions: async (txs: any[]) => { txs.forEach(tx => tx.sign(oracleKeypair)); return txs; },
  } as Wallet;

  const provider = new AnchorProvider(connection, wallet, { commitment: 'confirmed' });
  const program = new Program(idl, provider);

  // Fetch market account
  let market: any;
  try {
    market = await (program.account as any).market.fetch(marketPubkey);
  } catch (err: any) {
    console.error(`Error: No market found at ${marketPubkey.toBase58()}. Check the address.`);
    process.exit(1);
  }

  // Check phase
  const phase = Object.keys(market.phase)[0];
  if (phase !== 'halted') {
    console.error(`Error: Market phase is "${phase}", must be "halted" to resolve`);
    process.exit(1);
  }

  const oracleSource = {
    chartRegion: market.oracleSource.chartRegion,
    chartFrequency: market.oracleSource.chartFrequency,
    chartDate: market.oracleSource.chartDate,
    chartCategory: market.oracleSource.chartCategory,
  };

  const outcomes: string[] = market.outcomes;
  const marketId = (market.marketId as any).toNumber ? (market.marketId as any).toNumber() : Number(market.marketId);

  console.log(`\nMarket: ${marketPubkey.toBase58()}`);
  console.log(`Question: ${market.question}`);
  console.log(`Outcomes: ${outcomes.map((o: string, i: number) => `[${i}] ${o}`).join(', ')}`);
  console.log(`Oracle Source: ${oracleSource.chartRegion} ${oracleSource.chartFrequency} ${oracleSource.chartCategory} (${oracleSource.chartDate})`);

  // Resolve using existing resolver
  const spotontrack = createSpotontrackClient(process.env.SPOTONTRACK_API_KEY);

  const result = await resolveMarket(
    {
      marketId,
      question: market.question,
      outcomes,
      oracleSource,
      resolutionMode: 'compare_top',
    },
    spotontrack
  );

  // Upload evidence to IPFS
  const evidence = {
    marketId,
    question: market.question,
    winningOutcome: result.winningOutcome,
    outcomeLabel: outcomes[result.winningOutcome],
    oracleSource,
    kworb: {
      sourceUrl: result.kworbData.sourceUrl,
      fetchedAt: result.kworbData.fetchedAt,
      top10: result.kworbData.entries.slice(0, 10),
    },
    spotontrack: result.spotontrackData
      ? { verified: result.spotontrackVerified, ...result.spotontrackData }
      : undefined,
    resolvedAt: new Date().toISOString(),
    resolverVersion: '1.0.0',
  };

  const cid = await publishEvidenceToIpfs(evidence, pinataJwt);

  // Build the kworb URL for display
  const chartLabel = `${oracleSource.chartRegion.toUpperCase()} ${oracleSource.chartFrequency} (${oracleSource.chartDate})`;
  const chartTop = result.kworbData.entries[0];

  // Summary
  console.log(`
+--------------------------------------+
|       MARKET RESOLUTION SUMMARY      |
+--------------------------------------+
| Market:    ${marketPubkey.toBase58().slice(0, 20)}...
| Chart:     ${chartLabel}
| Category:  ${oracleSource.chartCategory}
+--------------------------------------+
| Outcomes:
|   [0] ${outcomes[0]}
|   [1] ${outcomes[1]}
+--------------------------------------+
| Chart #1:  ${chartTop.title} — ${chartTop.artist}
| Winner:    [${result.winningOutcome}] ${outcomes[result.winningOutcome]}
| Confident: ${result.confident ? 'YES' : 'NO — manual review recommended'}
| Reasoning: ${result.reasoning}
| IPFS:      ${cid}
+--------------------------------------+`);

  if (!result.confident) {
    console.warn('\nWARNING: Resolution is NOT confident. Review chart data before confirming.');
  }

  const answer = await ask('\nConfirm resolution? (y/n): ');
  if (answer.toLowerCase() !== 'y') {
    console.log('Resolution cancelled.');
    process.exit(0);
  }

  // Send transaction
  console.log('\nSending resolve_market transaction...');

  try {
    const programPubkey = new PublicKey(PROGRAM_ID);
    const marketIdBuf = Buffer.alloc(8);
    marketIdBuf.writeBigUInt64LE(BigInt(marketId));

    const [globalStatePda] = PublicKey.findProgramAddressSync(
      [Buffer.from('config')],
      programPubkey
    );

    const winningMint = market.outcomeMints[result.winningOutcome];

    const tx = await (program.methods as any)
      .resolveMarket(
        new (require('@coral-xyz/anchor').BN)(marketId),
        {
          marketId: new (require('@coral-xyz/anchor').BN)(marketId),
          winningOutcome: result.winningOutcome,
          evidenceIpfs: cid,
          chartRegion: oracleSource.chartRegion,
          chartFrequency: oracleSource.chartFrequency,
          chartDate: oracleSource.chartDate,
          chartCategory: oracleSource.chartCategory,
        }
      )
      .accounts({
        oracle: oracleKeypair.publicKey,
        globalState: globalStatePda,
        market: marketPubkey,
        winningMint,
      })
      .signers([oracleKeypair])
      .rpc();

    console.log(`\nTransaction successful!`);
    console.log(`Signature: ${tx}`);
    console.log(`Explorer:  https://explorer.solana.com/tx/${tx}?cluster=devnet`);
  } catch (err: any) {
    console.error(`\nTransaction failed: ${err.message}`);
    if (err.logs) {
      console.error('Program logs:');
      err.logs.forEach((log: string) => console.error(`  ${log}`));
    }
    process.exit(1);
  }
}

main().catch(err => {
  console.error(`Unexpected error: ${err.message}`);
  process.exit(1);
});
