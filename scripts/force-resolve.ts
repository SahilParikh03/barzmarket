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

  if (!marketPubkeyStr || process.argv[3] === undefined) {
    console.error('Usage: npx ts-node scripts/force-resolve.ts <MARKET_PUBKEY> <WINNING_OUTCOME_INDEX>');
    console.error('Example: npx ts-node scripts/force-resolve.ts EjC2Mmke5FFcpSWzzWrD7U3CPKh6iCyghvkMZvDdWVxX 0');
    process.exit(1);
  }

  const marketPubkey = new PublicKey(marketPubkeyStr);

  // Load oracle keypair
  const oracleRaw = JSON.parse(fs.readFileSync(
    path.resolve(__dirname, '../oracle/oracle-keypair.json'), 'utf-8'
  ));
  const oracleKeypair = Keypair.fromSecretKey(new Uint8Array(oracleRaw));

  const connection = new Connection('https://mainnet.helius-rpc.com/?api-key=9fc0ac85-b309-48c5-8a9f-6c7adfb2c219', 'confirmed');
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

  console.log('=== FORCE RESOLVE ===');
  console.log('Market:', marketPubkey.toBase58());
  console.log('Market ID:', marketId);
  console.log('Phase:', phase);
  console.log('Outcomes:', market.outcomes);
  console.log('Oracle:', oracleKeypair.publicKey.toBase58());
  console.log('Winning outcome:', winningOutcome, `(${market.outcomes[winningOutcome]})`);

  if (phase === 'resolved') {
    console.error(`\nMarket is already resolved. Winning outcome was: ${market.winningOutcome} (${market.outcomes[market.winningOutcome]})`);
    process.exit(1);
  }

  if (phase !== 'active' && phase !== 'halted') {
    console.error(`\nMarket phase is "${phase}" - cannot resolve. Must be "active" or "halted".`);
    process.exit(1);
  }

  if (winningOutcome >= market.outcomes.length) {
    console.error(`\nInvalid winning outcome index ${winningOutcome}. Market has ${market.outcomes.length} outcomes: ${market.outcomes}`);
    process.exit(1);
  }

  const [globalStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from('config')], PROGRAM_ID
  );

  // Step 1: Transition Active -> Halted if needed
  if (phase === 'active') {
    console.log('\n--- Step 1: Transitioning Active -> Halted ---');
    try {
      const marketIdBuf = Buffer.alloc(8);
      marketIdBuf.writeBigUInt64LE(BigInt(marketId));
      const [marketPda] = PublicKey.findProgramAddressSync(
        [Buffer.from('market'), marketIdBuf], PROGRAM_ID
      );

      const haltTx = await (program.methods as any)
        .updateMarketPhase(new BN(marketId))
        .accounts({
          market: marketPda,
        })
        .rpc();

      console.log('Phase update TX:', haltTx);
      console.log('Explorer:', `https://explorer.solana.com/tx/${haltTx}?cluster=mainnet`);

      // Wait for confirmation
      await connection.confirmTransaction(haltTx, 'confirmed');
      console.log('Market transitioned to Halted.');
    } catch (err: any) {
      console.error('Phase update failed:', err.message || err);
      if (err.logs) {
        err.logs.forEach((log: string) => console.error(`  ${log}`));
      }
      console.error('\nCannot proceed without halting the market first.');
      process.exit(1);
    }
  } else {
    console.log('\n--- Step 1: Market already halted, skipping phase update ---');
  }

  // Step 2: Resolve the market
  console.log('\n--- Step 2: Resolving market ---');
  const oracleSource = market.oracleSource;
  const mockCid = 'QmForceResolve' + Date.now();

  console.log('Oracle source:', JSON.stringify(oracleSource));
  console.log('Evidence IPFS CID:', mockCid);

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
  console.log('Explorer:', `https://explorer.solana.com/tx/${txSig}?cluster=mainnet`);

  // Verify
  const updated = await (program.account as any).market.fetch(marketPubkey);
  console.log('\n=== RESOLUTION COMPLETE ===');
  console.log('Phase:', Object.keys(updated.phase)[0]);
  console.log('Winning Outcome:', updated.winningOutcome, `(${updated.outcomes[updated.winningOutcome]})`);
  console.log('Evidence IPFS:', updated.resolutionEvidenceIpfs);
}

main().catch(err => {
  console.error('\nForce resolve failed:', err.message || err);
  if (err.logs) {
    console.error('Program logs:');
    err.logs.forEach((log: string) => console.error(`  ${log}`));
  }
  process.exit(1);
});
