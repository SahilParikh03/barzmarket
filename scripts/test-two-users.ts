import * as anchor from '@coral-xyz/anchor';
import { Program, AnchorProvider } from '@coral-xyz/anchor';
import {
  Connection, Keypair, PublicKey, SystemProgram, LAMPORTS_PER_SOL,
  Transaction, sendAndConfirmTransaction,
} from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID, getOrCreateAssociatedTokenAccount, mintTo, getAccount,
} from '@solana/spl-token';
import * as fs from 'fs';
import * as path from 'path';
const BN = anchor.BN;
const PROGRAM_ID = new PublicKey('Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ');
const USDC_MINT = new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
const RPC = 'https://api.devnet.solana.com';

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function makeWallet(kp: Keypair) {
  return {
    publicKey: kp.publicKey,
    signTransaction: async (tx: any) => { tx.sign(kp); return tx; },
    signAllTransactions: async (txs: any[]) => { txs.forEach(tx => tx.sign(kp)); return txs; },
  } as any;
}

function deriveMarketPdas(marketId: number) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(marketId));
  const [marketPda] = PublicKey.findProgramAddressSync([Buffer.from('market'), buf], PROGRAM_ID);
  const [poolPda] = PublicKey.findProgramAddressSync([Buffer.from('pool'), buf], PROGRAM_ID);
  const [vaultAuthPda] = PublicKey.findProgramAddressSync([Buffer.from('vault_authority'), buf], PROGRAM_ID);
  const [vaultPda] = PublicKey.findProgramAddressSync([Buffer.from('vault'), buf], PROGRAM_ID);
  const [yesMintPda] = PublicKey.findProgramAddressSync([Buffer.from('yes_mint'), buf], PROGRAM_ID);
  const [noMintPda] = PublicKey.findProgramAddressSync([Buffer.from('no_mint'), buf], PROGRAM_ID);
  return { buf, marketPda, poolPda, vaultAuthPda, vaultPda, yesMintPda, noMintPda };
}

function userPositionPda(userPk: PublicKey, marketIdBuf: Buffer) {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from('position'), userPk.toBuffer(), marketIdBuf], PROGRAM_ID
  );
  return pda;
}

async function main() {
  const connection = new Connection(RPC, 'confirmed');

  // Load keypairs
  const adminRaw = JSON.parse(fs.readFileSync(
    path.resolve(process.env.HOME!, '.config/solana/id.json'), 'utf-8'
  ));
  const user1Keypair = Keypair.fromSecretKey(new Uint8Array(adminRaw));

  const oracleRaw = JSON.parse(fs.readFileSync(
    path.resolve(__dirname, '../oracle/oracle-keypair.json'), 'utf-8'
  ));
  const oracleKeypair = Keypair.fromSecretKey(new Uint8Array(oracleRaw));

  const idl = JSON.parse(fs.readFileSync(
    path.resolve(__dirname, '../target/idl/barzmarket.json'), 'utf-8'
  ));

  const [globalStatePda] = PublicKey.findProgramAddressSync([Buffer.from('config')], PROGRAM_ID);

  // Helper to create program instance with a given wallet
  function makeProgram(kp: Keypair) {
    const provider = new AnchorProvider(connection, makeWallet(kp), { commitment: 'confirmed' });
    return new Program(idl, provider);
  }

  const program1 = makeProgram(user1Keypair);

  // ============================================================
  // STEP 1: Setup User 2
  // ============================================================
  console.log('=== STEP 1: SETUP USER 2 ===');

  const user2KeypairPath = path.resolve(__dirname, '../test-user2-keypair.json');
  let user2Keypair: Keypair;

  if (fs.existsSync(user2KeypairPath)) {
    const raw = JSON.parse(fs.readFileSync(user2KeypairPath, 'utf-8'));
    user2Keypair = Keypair.fromSecretKey(new Uint8Array(raw));
    console.log('Loaded existing User 2 keypair');
  } else {
    user2Keypair = Keypair.generate();
    fs.writeFileSync(user2KeypairPath, JSON.stringify(Array.from(user2Keypair.secretKey)));
    console.log('Generated new User 2 keypair, saved to', user2KeypairPath);
  }

  console.log('User 1:', user1Keypair.publicKey.toBase58());
  console.log('User 2:', user2Keypair.publicKey.toBase58());

  // Transfer 0.5 SOL to User 2
  const user2SolBal = await connection.getBalance(user2Keypair.publicKey);
  if (user2SolBal < 0.3 * LAMPORTS_PER_SOL) {
    console.log('Transferring 0.5 SOL to User 2...');
    const tx = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: user1Keypair.publicKey,
        toPubkey: user2Keypair.publicKey,
        lamports: 0.5 * LAMPORTS_PER_SOL,
      })
    );
    const sig = await sendAndConfirmTransaction(connection, tx, [user1Keypair]);
    console.log('SOL transfer TX:', sig);
  } else {
    console.log('User 2 already has enough SOL');
  }

  // Create USDC ATA for User 2 and mint 100 USDC
  const user2Usdc = await getOrCreateAssociatedTokenAccount(
    connection, user1Keypair, USDC_MINT, user2Keypair.publicKey
  );
  const user2UsdcBal = Number(user2Usdc.amount) / 1e6;
  if (user2UsdcBal < 50) {
    console.log('Minting 100 USDC to User 2...');
    await mintTo(connection, user1Keypair, USDC_MINT, user2Usdc.address, user1Keypair, 100_000_000);
  } else {
    console.log('User 2 already has enough USDC');
  }

  // Ensure User 1 has enough USDC too
  const user1Usdc = await getOrCreateAssociatedTokenAccount(
    connection, user1Keypair, USDC_MINT, user1Keypair.publicKey
  );
  if (Number(user1Usdc.amount) / 1e6 < 20) {
    console.log('Minting 100 USDC to User 1...');
    await mintTo(connection, user1Keypair, USDC_MINT, user1Usdc.address, user1Keypair, 100_000_000);
  }

  // Print balances
  const u1Sol = await connection.getBalance(user1Keypair.publicKey);
  const u2Sol = await connection.getBalance(user2Keypair.publicKey);
  const u1UsdcRefresh = await getAccount(connection, user1Usdc.address);
  const u2UsdcRefresh = await getAccount(connection, user2Usdc.address);
  const user1UsdcBefore = Number(u1UsdcRefresh.amount) / 1e6;
  const user2UsdcBefore = Number(u2UsdcRefresh.amount) / 1e6;

  console.log(`User 1 — SOL: ${u1Sol / LAMPORTS_PER_SOL}, USDC: ${user1UsdcBefore}`);
  console.log(`User 2 — SOL: ${u2Sol / LAMPORTS_PER_SOL}, USDC: ${user2UsdcBefore}`);
  console.log('');

  // ============================================================
  // STEP 2: Create Market (5-minute deadline)
  // ============================================================
  console.log('=== STEP 2: CREATE MARKET ===');

  const MARKET_ID = Date.now() % 100_000_000;
  const pdas = deriveMarketPdas(MARKET_ID);
  const deadline = Math.floor(Date.now() / 1000) + 300; // 5 min from now
  const haltOffset = 60; // halt 1 min before deadline

  console.log('Market ID:', MARKET_ID);
  console.log('Market PDA:', pdas.marketPda.toBase58());
  console.log('Deadline:', new Date(deadline * 1000).toISOString());

  const createTx = await (program1.methods as any)
    .createMarket(new BN(MARKET_ID), {
      question: 'Two-User Test Market',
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
      admin: user1Keypair.publicKey,
      globalState: globalStatePda,
      market: pdas.marketPda,
      pool: pdas.poolPda,
      vaultAuthority: pdas.vaultAuthPda,
      vault: pdas.vaultPda,
      usdcMint: USDC_MINT,
      yesMint: pdas.yesMintPda,
      noMint: pdas.noMintPda,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .signers([user1Keypair])
    .rpc();

  console.log('Create TX:', createTx);

  // Fetch market to get outcome mints
  const market = await (program1.account as any).market.fetch(pdas.marketPda);
  const yesMint: PublicKey = market.outcomeMints[0];
  const noMint: PublicKey = market.outcomeMints[1];
  console.log('YES mint:', yesMint.toBase58());
  console.log('NO mint:', noMint.toBase58());
  console.log('');

  // ============================================================
  // STEP 3: User 1 bets $10 on OUTCOME A (index 0)
  // ============================================================
  console.log('=== STEP 3: USER 1 BETS $10 ON OUTCOME A ===');

  const user1YesAta = await getOrCreateAssociatedTokenAccount(
    connection, user1Keypair, yesMint, user1Keypair.publicKey
  );
  const user1PosPda = userPositionPda(user1Keypair.publicKey, pdas.buf);

  const swap1Tx = await (program1.methods as any)
    .depositAndSwap(new BN(MARKET_ID), 0, new BN(10_000_000), new BN(0))
    .accounts({
      user: user1Keypair.publicKey,
      globalState: globalStatePda,
      market: pdas.marketPda,
      pool: pdas.poolPda,
      vaultAuthority: pdas.vaultAuthPda,
      vault: pdas.vaultPda,
      userPosition: user1PosPda,
      userUsdc: user1Usdc.address,
      userOutcomeTokens: user1YesAta.address,
      outcomeMint: yesMint,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .signers([user1Keypair])
    .rpc();

  console.log('User 1 Swap TX:', swap1Tx);

  const user1YesAfter = await getAccount(connection, user1YesAta.address);
  console.log('User 1 YES shares:', user1YesAfter.amount.toString());

  const pool1 = await (program1.account as any).ammPool.fetch(pdas.poolPda);
  console.log('Pool reserves after User 1 bet:', pool1.reserves.map((r: any) => r.toNumber()));
  console.log('');

  // ============================================================
  // STEP 4: User 2 bets $10 on OUTCOME B (index 1)
  // ============================================================
  console.log('=== STEP 4: USER 2 BETS $10 ON OUTCOME B ===');

  const program2 = makeProgram(user2Keypair);

  // User 2 needs ATA for NO mint
  const user2NoAta = await getOrCreateAssociatedTokenAccount(
    connection, user2Keypair, noMint, user2Keypair.publicKey
  );
  // Also need User 2's USDC ATA address (already created above)
  const user2UsdcAta = await getOrCreateAssociatedTokenAccount(
    connection, user2Keypair, USDC_MINT, user2Keypair.publicKey
  );
  const user2PosPda = userPositionPda(user2Keypair.publicKey, pdas.buf);

  const swap2Tx = await (program2.methods as any)
    .depositAndSwap(new BN(MARKET_ID), 1, new BN(10_000_000), new BN(0))
    .accounts({
      user: user2Keypair.publicKey,
      globalState: globalStatePda,
      market: pdas.marketPda,
      pool: pdas.poolPda,
      vaultAuthority: pdas.vaultAuthPda,
      vault: pdas.vaultPda,
      userPosition: user2PosPda,
      userUsdc: user2UsdcAta.address,
      userOutcomeTokens: user2NoAta.address,
      outcomeMint: noMint,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .signers([user2Keypair])
    .rpc();

  console.log('User 2 Swap TX:', swap2Tx);

  const user2NoAfter = await getAccount(connection, user2NoAta.address);
  console.log('User 2 NO shares:', user2NoAfter.amount.toString());

  const pool2 = await (program1.account as any).ammPool.fetch(pdas.poolPda);
  console.log('Pool reserves after User 2 bet:', pool2.reserves.map((r: any) => r.toNumber()));
  console.log('');

  // ============================================================
  // STEP 5: Snapshot state before resolution
  // ============================================================
  console.log('=== STEP 5: STATE SNAPSHOT BEFORE RESOLUTION ===');

  const u1UsdcSnap = await getAccount(connection, user1Usdc.address);
  const u2UsdcSnap = await getAccount(connection, user2UsdcAta.address);
  const vaultSnap = await getAccount(connection, pdas.vaultPda);

  const pos1 = await (program1.account as any).userPosition.fetch(user1PosPda);
  const pos2 = await (program1.account as any).userPosition.fetch(user2PosPda);
  const poolSnap = await (program1.account as any).ammPool.fetch(pdas.poolPda);

  console.log('| Account   | USDC Balance     | YES Shares | NO Shares  | Cost Basis |');
  console.log('|-----------|------------------|------------|------------|------------|');
  console.log(`| User 1    | ${(Number(u1UsdcSnap.amount) / 1e6).toFixed(6).padStart(16)} | ${pos1.shares[0].toNumber().toString().padStart(10)} | ${pos1.shares[1].toNumber().toString().padStart(10)} | ${(pos1.costBasis.toNumber() / 1e6).toFixed(6).padStart(10)} |`);
  console.log(`| User 2    | ${(Number(u2UsdcSnap.amount) / 1e6).toFixed(6).padStart(16)} | ${pos2.shares[0].toNumber().toString().padStart(10)} | ${pos2.shares[1].toNumber().toString().padStart(10)} | ${(pos2.costBasis.toNumber() / 1e6).toFixed(6).padStart(10)} |`);
  console.log(`| Vault     | ${(Number(vaultSnap.amount) / 1e6).toFixed(6).padStart(16)} |            |            |            |`);
  console.log('');
  console.log('Pool reserves:', poolSnap.reserves.map((r: any) => r.toNumber()));
  console.log('Pool total_fees_collected:', poolSnap.totalFeesCollected.toNumber() / 1e6, 'USDC');
  console.log('Pool total_fees_treasury:', poolSnap.totalFeesTreasury.toNumber() / 1e6, 'USDC');
  console.log('Pool total_fees_resolution:', poolSnap.totalFeesResolution.toNumber() / 1e6, 'USDC');
  console.log('');

  // ============================================================
  // STEP 6: Wait for deadline + Halt + Resolve
  // ============================================================
  console.log('=== STEP 6: WAIT FOR DEADLINE + HALT + RESOLVE ===');

  const waitUntil = deadline + 5;
  while (true) {
    const remaining = waitUntil - Math.floor(Date.now() / 1000);
    if (remaining <= 0) break;
    const mins = Math.floor(remaining / 60);
    const secs = remaining % 60;
    process.stdout.write(`\r  ${mins}m ${secs.toString().padStart(2, '0')}s remaining...`);
    await sleep(remaining > 30 ? 30000 : 5000);
  }
  console.log('\n  Deadline passed!\n');

  // Halt market
  console.log('Transitioning Active -> Halted...');
  const oracleProgram = makeProgram(oracleKeypair);

  const haltTx = await (oracleProgram.methods as any)
    .updateMarketPhase(new BN(MARKET_ID))
    .accounts({
      market: pdas.marketPda,
    })
    .rpc();
  console.log('Halt TX:', haltTx);
  await connection.confirmTransaction(haltTx, 'confirmed');

  // Resolve: OUTCOME A (index 0) wins
  console.log('Resolving market with OUTCOME A (index 0) as winner...');
  const mockCid = 'QmTwoUserTest' + Date.now();

  const winningMint = market.outcomeMints[0];

  const resolveTx = await (oracleProgram.methods as any)
    .resolveMarket(
      new BN(MARKET_ID),
      {
        marketId: new BN(MARKET_ID),
        winningOutcome: 0,
        evidenceIpfs: mockCid,
        chartRegion: market.oracleSource.chartRegion,
        chartFrequency: market.oracleSource.chartFrequency,
        chartDate: market.oracleSource.chartDate,
        chartCategory: market.oracleSource.chartCategory,
      }
    )
    .accounts({
      oracle: oracleKeypair.publicKey,
      globalState: globalStatePda,
      market: pdas.marketPda,
      winningMint,
    })
    .signers([oracleKeypair])
    .rpc();

  console.log('Resolve TX:', resolveTx);

  const resolvedMarket = await (program1.account as any).market.fetch(pdas.marketPda);
  console.log('Phase:', Object.keys(resolvedMarket.phase)[0]);
  console.log('Winning Outcome:', resolvedMarket.winningOutcome, `(${resolvedMarket.outcomes[resolvedMarket.winningOutcome]})`);
  console.log('Oracle Source:', JSON.stringify(resolvedMarket.oracleSource));
  console.log('');

  // ============================================================
  // STEP 7: User 1 (winner) claims payout
  // ============================================================
  console.log('=== STEP 7: USER 1 (WINNER) CLAIMS PAYOUT ===');

  const u1UsdcBeforeClaim = await getAccount(connection, user1Usdc.address);
  const u1BalBefore = Number(u1UsdcBeforeClaim.amount) / 1e6;
  console.log('User 1 USDC before claim:', u1BalBefore);

  // User 1 needs winning token ATA (YES = index 0, already created)
  const claimTx1 = await (program1.methods as any)
    .claimPayout(new BN(MARKET_ID))
    .accounts({
      user: user1Keypair.publicKey,
      globalState: globalStatePda,
      market: pdas.marketPda,
      pool: pdas.poolPda,
      vaultAuthority: pdas.vaultAuthPda,
      vault: pdas.vaultPda,
      userPosition: user1PosPda,
      userUsdc: user1Usdc.address,
      winningMint: yesMint,
      userWinningTokens: user1YesAta.address,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers([user1Keypair])
    .rpc();

  console.log('User 1 Claim TX:', claimTx1);
  console.log('Explorer:', `https://explorer.solana.com/tx/${claimTx1}?cluster=devnet`);

  const u1UsdcAfterClaim = await getAccount(connection, user1Usdc.address);
  const u1BalAfter = Number(u1UsdcAfterClaim.amount) / 1e6;
  console.log('User 1 USDC after claim:', u1BalAfter);
  console.log('User 1 payout:', (u1BalAfter - u1BalBefore).toFixed(6), 'USDC');
  console.log('');

  // ============================================================
  // STEP 8: User 2 (loser) attempts claim
  // ============================================================
  console.log('=== STEP 8: USER 2 (LOSER) ATTEMPTS CLAIM ===');

  const u2UsdcBeforeClaim = await getAccount(connection, user2UsdcAta.address);
  const u2BalBefore = Number(u2UsdcBeforeClaim.amount) / 1e6;
  console.log('User 2 USDC before claim:', u2BalBefore);

  // User 2 needs a winning token ATA (YES mint, even though they have no YES tokens)
  const user2YesAta = await getOrCreateAssociatedTokenAccount(
    connection, user2Keypair, yesMint, user2Keypair.publicKey
  );

  try {
    const claimTx2 = await (program2.methods as any)
      .claimPayout(new BN(MARKET_ID))
      .accounts({
        user: user2Keypair.publicKey,
        globalState: globalStatePda,
        market: pdas.marketPda,
        pool: pdas.poolPda,
        vaultAuthority: pdas.vaultAuthPda,
        vault: pdas.vaultPda,
        userPosition: user2PosPda,
        userUsdc: user2UsdcAta.address,
        winningMint: yesMint,
        userWinningTokens: user2YesAta.address,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([user2Keypair])
      .rpc();

    console.log('User 2 Claim TX:', claimTx2);
    const u2UsdcAfterClaim = await getAccount(connection, user2UsdcAta.address);
    const u2BalAfter = Number(u2UsdcAfterClaim.amount) / 1e6;
    console.log('User 2 USDC after claim:', u2BalAfter);
    console.log('User 2 payout:', (u2BalAfter - u2BalBefore).toFixed(6), 'USDC (expected ~0)');
  } catch (err: any) {
    console.log('User 2 claim failed as expected:', err.message?.substring(0, 100));
    if (err.error?.errorCode?.code) {
      console.log('Error code:', err.error.errorCode.code);
    }
    console.log('User 2 payout: 0 USDC (loser gets nothing)');
  }
  console.log('');

  // ============================================================
  // STEP 9: Final accounting
  // ============================================================
  console.log('=== STEP 9: FINAL ACCOUNTING ===');

  const u1FinalUsdc = await getAccount(connection, user1Usdc.address);
  const u2FinalUsdc = await getAccount(connection, user2UsdcAta.address);
  const vaultFinal = await getAccount(connection, pdas.vaultPda);
  const poolFinal = await (program1.account as any).ammPool.fetch(pdas.poolPda);

  const u1Final = Number(u1FinalUsdc.amount) / 1e6;
  const u2Final = Number(u2FinalUsdc.amount) / 1e6;
  const vaultFinalBal = Number(vaultFinal.amount) / 1e6;
  const treasuryFees = poolFinal.totalFeesTreasury.toNumber() / 1e6;
  const totalFeesCollected = poolFinal.totalFeesCollected.toNumber() / 1e6;

  // Fetch treasury USDC balance if treasury is separate
  const globalState = await (program1.account as any).globalState.fetch(globalStatePda);
  console.log('Platform treasury:', globalState.platformTreasury.toBase58());
  console.log('Fee bps:', globalState.feeBps);

  // Net changes from trading only (we track the $10 deposits)
  const u1NetChange = u1Final - user1UsdcBefore;
  const u2NetChange = u2Final - user2UsdcBefore;

  console.log('');
  console.log('=== FINAL ACCOUNTING ===');
  console.log('| Account        | Before Trading | After Claims   | Net Change     |');
  console.log('|----------------|----------------|----------------|----------------|');
  console.log(`| User 1 USDC    | ${user1UsdcBefore.toFixed(6).padStart(14)} | ${u1Final.toFixed(6).padStart(14)} | ${(u1NetChange >= 0 ? '+' : '') + u1NetChange.toFixed(6).padStart(13)} |`);
  console.log(`| User 2 USDC    | ${user2UsdcBefore.toFixed(6).padStart(14)} | ${u2Final.toFixed(6).padStart(14)} | ${(u2NetChange >= 0 ? '+' : '') + u2NetChange.toFixed(6).padStart(13)} |`);
  console.log(`| Escrow Vault   | ${(0).toFixed(6).padStart(14)} | ${vaultFinalBal.toFixed(6).padStart(14)} |                |`);
  console.log('');
  console.log('Fee accounting (from AmmPool):');
  console.log('  Total fees collected:', totalFeesCollected, 'USDC');
  console.log('  Treasury fees:', treasuryFees, 'USDC');
  console.log('  Resolution fees:', poolFinal.totalFeesResolution.toNumber() / 1e6, 'USDC');
  console.log('');

  // Conservation check:
  // Both users deposited $10 each into the vault ($20 total).
  // After resolution: User1 payout + User2 payout + vault remainder + fees retained = should equal $20
  // Since fees are tracked in the pool but may or may not be in vault, we check:
  // total deposited = u1 net gain + u2 net loss should net to ~0 minus fees
  const totalDeposited = 20; // 10 + 10 USDC deposited
  const totalAfter = (u1Final - (user1UsdcBefore - 10)) + (u2Final - (user2UsdcBefore - 10)) + vaultFinalBal;
  const diff = Math.abs(totalDeposited - totalAfter);

  console.log('Conservation check:');
  console.log('  Total deposited into market: $20.00');
  console.log(`  User 1 received back: $${(u1Final - (user1UsdcBefore - 10)).toFixed(6)}`);
  console.log(`  User 2 received back: $${(u2Final - (user2UsdcBefore - 10)).toFixed(6)}`);
  console.log(`  Vault remainder: $${vaultFinalBal.toFixed(6)}`);
  console.log(`  Sum of outputs: $${totalAfter.toFixed(6)}`);
  console.log(`  Difference: $${diff.toFixed(6)}`);

  if (diff < 0.01) {
    console.log('\nCONSERVATION CHECK: PASS');
  } else {
    console.log(`\nCONSERVATION CHECK: FAIL (diff: $${diff.toFixed(6)})`);
  }

  console.log('');
  console.log('=== ALL TX SIGNATURES ===');
  console.log('Create Market:', createTx);
  console.log('User 1 Bet:   ', swap1Tx);
  console.log('User 2 Bet:   ', swap2Tx);
  console.log('Halt:         ', haltTx);
  console.log('Resolve:      ', resolveTx);
  console.log('User 1 Claim: ', claimTx1);
  console.log('');
  console.log('=== TWO-USER TEST COMPLETE ===');
}

main().catch(err => {
  console.error('\nTest failed:', err.message || err);
  if (err.logs) {
    console.error('Program logs:');
    err.logs.forEach((log: string) => console.error(`  ${log}`));
  }
  process.exit(1);
});
