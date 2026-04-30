import * as anchor from '@coral-xyz/anchor';
import { Program, AnchorProvider } from '@coral-xyz/anchor';
import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import * as fs from 'fs';
import * as path from 'path';

const BN = anchor.BN;
const PROGRAM_ID = new PublicKey('Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ');

async function main() {
  const marketPubkeyStr = process.argv[2];
  const winningOutcome = parseInt(process.argv[3] || '0', 10);

  if (!marketPubkeyStr) {
    console.error('Usage: npx ts-node scripts/test-resolve.ts <MARKET_PUBKEY> [winning_outcome]');
    process.exit(1);
  }

  const marketPubkey = new PublicKey(marketPubkeyStr);

  // Load oracle keypair
  const oracleRaw = JSON.parse(fs.readFileSync(
    path.resolve(__dirname, '../oracle/oracle-keypair.json'), 'utf-8'
  ));
  const oracleKeypair = Keypair.fromSecretKey(new Uint8Array(oracleRaw));

  const connection = new Connection('https://api.devnet.solana.com', 'confirmed');
  const idl = JSON.parse(fs.readFileSync(
    path.resolve(__dirname, '../target/idl/barzmarket.json'), 'utf-8'
  ));

  const wallet = {
    publicKey: oracleKeypair.publicKey,
    signTransaction: async (tx: any) => { tx.sign(oracleKeypair); return tx; },
    signAllTransactions: async (txs: any[]) => { txs.forEach(tx => tx.sign(oracleKeypair)); return txs; },
  } as any;

  const provider = new AnchorProvider(connection, wallet, { commitment: 'confirmed' });
  const program = new Program(idl, provider);

  // Fetch market
  const market = await (program.account as any).market.fetch(marketPubkey);
  const phase = Object.keys(market.phase)[0];
  const marketId = market.marketId.toNumber();

  console.log('Market:', marketPubkey.toBase58());
  console.log('Phase:', phase);
  console.log('Market ID:', marketId);
  console.log('Outcomes:', market.outcomes);
  console.log('Resolving with winning_outcome:', winningOutcome, `(${market.outcomes[winningOutcome]})`);

  if (phase !== 'halted') {
    console.error(`Market phase is "${phase}", must be "halted" to resolve`);
    process.exit(1);
  }

  const [globalStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from('config')], PROGRAM_ID
  );

  const oracleSource = market.oracleSource;
  const mockCid = 'QmTESTresolution' + Date.now();

  console.log('Oracle source echo:', JSON.stringify(oracleSource));
  console.log('Mock IPFS CID:', mockCid);

  const winningMint = market.outcomeMints[winningOutcome];

  const txSig = await (program.methods as any)
    .resolveMarket(
      new BN(marketId),
      {
        marketId: new BN(marketId),
        winningOutcome,
        evidenceIpfs: mockCid,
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

  console.log('\nResolution TX:', txSig);
  console.log('Explorer:', `https://explorer.solana.com/tx/${txSig}?cluster=devnet`);

  // Verify
  const updated = await (program.account as any).market.fetch(marketPubkey);
  console.log('\n=== POST-RESOLUTION ===');
  console.log('Phase:', Object.keys(updated.phase)[0]);
  console.log('Winning Outcome:', updated.winningOutcome);
  console.log('Resolution Evidence IPFS:', updated.resolutionEvidenceIpfs);
}

main().catch(err => {
  console.error('Resolution failed:', err);
  if (err.logs) {
    console.error('Program logs:');
    err.logs.forEach((log: string) => console.error(`  ${log}`));
  }
  process.exit(1);
});
