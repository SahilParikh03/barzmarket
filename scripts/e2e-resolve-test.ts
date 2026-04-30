import * as anchor from '@coral-xyz/anchor';
import { Program, AnchorProvider } from '@coral-xyz/anchor';
import { Connection, Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID, getOrCreateAssociatedTokenAccount, mintTo, getAccount,
} from '@solana/spl-token';
import * as fs from 'fs';
import * as path from 'path';

const BN = anchor.BN;
const PROGRAM_ID = new PublicKey('Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ');
const USDC_MINT = new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
  // Load keypairs
  const adminRaw = JSON.parse(fs.readFileSync(
    path.resolve(process.env.HOME!, '.config/solana/id.json'), 'utf-8'
  ));
  const adminKeypair = Keypair.fromSecretKey(new Uint8Array(adminRaw));

  const oracleRaw = JSON.parse(fs.readFileSync(
    path.resolve(__dirname, '../oracle/oracle-keypair.json'), 'utf-8'
  ));
  const oracleKeypair = Keypair.fromSecretKey(new Uint8Array(oracleRaw));

  const connection = new Connection('https://api.devnet.solana.com', 'confirmed');
  const idl = JSON.parse(fs.readFileSync(
    path.resolve(__dirname, '../target/idl/barzmarket.json'), 'utf-8'
  ));

  const wallet = {
    publicKey: adminKeypair.publicKey,
    signTransaction: async (tx: any) => { tx.sign(adminKeypair); return tx; },
    signAllTransactions: async (txs: any[]) => { txs.forEach(tx => tx.sign(adminKeypair)); return txs; },
  } as any;

  const provider = new AnchorProvider(connection, wallet, { commitment: 'confirmed' });
  const program = new Program(idl, provider);

  // ============================================================
  // Step 1: Create Market
  // ============================================================
  const MARKET_ID = Date.now() % 10_000_000;
  const marketIdBuf = Buffer.alloc(8);
  marketIdBuf.writeBigUInt64LE(BigInt(MARKET_ID));

  const [globalStatePda] = PublicKey.findProgramAddressSync([Buffer.from('config')], PROGRAM_ID);
  const [marketPda] = PublicKey.findProgramAddressSync([Buffer.from('market'), marketIdBuf], PROGRAM_ID);
  const [poolPda] = PublicKey.findProgramAddressSync([Buffer.from('pool'), marketIdBuf], PROGRAM_ID);
  const [vaultAuthPda] = PublicKey.findProgramAddressSync([Buffer.from('vault_authority'), marketIdBuf], PROGRAM_ID);
  const [vaultPda] = PublicKey.findProgramAddressSync([Buffer.from('vault'), marketIdBuf], PROGRAM_ID);
  const [yesMintPda] = PublicKey.findProgramAddressSync([Buffer.from('yes_mint'), marketIdBuf], PROGRAM_ID);
  const [noMintPda] = PublicKey.findProgramAddressSync([Buffer.from('no_mint'), marketIdBuf], PROGRAM_ID);
  const [userPositionPda] = PublicKey.findProgramAddressSync(
    [Buffer.from('position'), adminKeypair.publicKey.toBuffer(), marketIdBuf], PROGRAM_ID
  );

  const deadline = Math.floor(Date.now() / 1000) + 300; // 5 min
  const haltOffset = 60; // halt 1 min before deadline

  console.log('=== STEP 1: CREATE MARKET ===');
  console.log('Market ID:', MARKET_ID);
  console.log('Market PDA:', marketPda.toBase58());
  console.log('Deadline:', new Date(deadline * 1000).toISOString());
  console.log('Halt time:', new Date((deadline - haltOffset) * 1000).toISOString());

  const createTx = await (program.methods as any)
    .createMarket(new BN(MARKET_ID), {
      question: 'Quick Resolve Test',
      outcomes: ['OUTCOME A', 'OUTCOME B'],
      oracleSource: {
        chartRegion: 'us',
        chartFrequency: 'daily',
        chartDate: '2026-03-08',
        chartCategory: 'songs',
      },
      resolutionDeadline: new BN(deadline),
      tradingHaltOffset: new BN(haltOffset),
      yesPriceBps: 5000,
    })
    .accounts({
      admin: adminKeypair.publicKey,
      globalState: globalStatePda,
      market: marketPda,
      pool: poolPda,
      vaultAuthority: vaultAuthPda,
      vault: vaultPda,
      usdcMint: USDC_MINT,
      yesMint: yesMintPda,
      noMint: noMintPda,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .signers([adminKeypair])
    .rpc();

  console.log('Create TX:', createTx);

  const market = await (program.account as any).market.fetch(marketPda);
  console.log('Phase:', Object.keys(market.phase)[0]);
  console.log('');

  // ============================================================
  // Step 2: Place $1 Bet on OUTCOME A
  // ============================================================
  console.log('=== STEP 2: PLACE $1 BET ON OUTCOME A ===');

  const yesMint: PublicKey = market.outcomeMints[0];

  // Ensure user has USDC
  const userUsdc = await getOrCreateAssociatedTokenAccount(
    connection, adminKeypair, USDC_MINT, adminKeypair.publicKey
  );
  if (userUsdc.amount < BigInt(2_000_000)) {
    console.log('Minting 10 USDC to user...');
    await mintTo(connection, adminKeypair, USDC_MINT, userUsdc.address, adminKeypair, 10_000_000);
  }

  const userYes = await getOrCreateAssociatedTokenAccount(
    connection, adminKeypair, yesMint, adminKeypair.publicKey
  );

  const swapTx = await (program.methods as any)
    .depositAndSwap(new BN(MARKET_ID), 0, new BN(1_000_000), new BN(0))
    .accounts({
      user: adminKeypair.publicKey,
      globalState: globalStatePda,
      market: marketPda,
      pool: poolPda,
      vaultAuthority: vaultAuthPda,
      vault: vaultPda,
      userPosition: userPositionPda,
      userUsdc: userUsdc.address,
      userOutcomeTokens: userYes.address,
      outcomeMint: yesMint,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .signers([adminKeypair])
    .rpc();

  console.log('Swap TX:', swapTx);

  const yesAccount = await getAccount(connection, userYes.address);
  console.log('YES shares received:', yesAccount.amount.toString());
  console.log('');

  // ============================================================
  // Step 3: Wait for Deadline
  // ============================================================
  const waitUntil = deadline + 5; // 5s buffer past deadline
  const totalWaitSec = waitUntil - Math.floor(Date.now() / 1000);

  console.log('=== STEP 3: WAITING FOR DEADLINE ===');
  console.log(`Waiting ~${totalWaitSec} seconds until ${new Date(waitUntil * 1000).toISOString()}...`);

  while (true) {
    const remaining = waitUntil - Math.floor(Date.now() / 1000);
    if (remaining <= 0) break;
    const mins = Math.floor(remaining / 60);
    const secs = remaining % 60;
    process.stdout.write(`\r  ${mins}m ${secs.toString().padStart(2, '0')}s remaining...`);
    await sleep(5000);
  }
  console.log('\n  Deadline passed!\n');

  // ============================================================
  // Step 4: Force Resolve
  // ============================================================
  console.log('=== STEP 4: HALT + RESOLVE ===');

  // Switch to oracle wallet for resolve
  const oracleWallet = {
    publicKey: oracleKeypair.publicKey,
    signTransaction: async (tx: any) => { tx.sign(oracleKeypair); return tx; },
    signAllTransactions: async (txs: any[]) => { txs.forEach(tx => tx.sign(oracleKeypair)); return txs; },
  } as any;
  const oracleProvider = new AnchorProvider(connection, oracleWallet, { commitment: 'confirmed' });
  const oracleProgram = new Program(idl, oracleProvider);

  // 4a: Halt (updateMarketPhase)
  console.log('Transitioning Active -> Halted...');
  const haltTx = await (oracleProgram.methods as any)
    .updateMarketPhase(new BN(MARKET_ID))
    .accounts({
      market: marketPda,
    })
    .rpc();
  console.log('Halt TX:', haltTx);
  await connection.confirmTransaction(haltTx, 'confirmed');

  // 4b: Resolve
  console.log('Resolving market with OUTCOME A (index 0)...');
  const oracleSource = market.oracleSource;
  const mockCid = 'QmE2EResolveTest' + Date.now();

  const winningMint = market.outcomeMints[0];

  const resolveTx = await (oracleProgram.methods as any)
    .resolveMarket(
      new BN(MARKET_ID),
      {
        marketId: new BN(MARKET_ID),
        winningOutcome: 0,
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
      market: marketPda,
      winningMint,
    })
    .signers([oracleKeypair])
    .rpc();

  console.log('Resolve TX:', resolveTx);
  console.log('');

  // ============================================================
  // Step 5: Print Results
  // ============================================================
  console.log('=== STEP 5: RESULTS ===');
  const resolved = await (program.account as any).market.fetch(marketPda);
  console.log('Phase:', Object.keys(resolved.phase)[0]);
  console.log('Winning Outcome:', resolved.winningOutcome, `(${resolved.outcomes[resolved.winningOutcome]})`);
  console.log('Evidence IPFS:', resolved.resolutionEvidenceIpfs);
  console.log('Oracle Source:', JSON.stringify(resolved.oracleSource));

  console.log('\n=== E2E RESOLVE TEST COMPLETE ===');
  console.log('Market PDA:', marketPda.toBase58());
  console.log(`\nTo test claim:\n  npx ts-node scripts/test-claim.ts ${marketPda.toBase58()}`);
}

main().catch(err => {
  console.error('\nE2E test failed:', err.message || err);
  if (err.logs) {
    console.error('Program logs:');
    err.logs.forEach((log: string) => console.error(`  ${log}`));
  }
  process.exit(1);
});
