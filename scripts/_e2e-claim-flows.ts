/**
 * Devnet end-to-end test for claim_payout + claim_refund flows.
 *
 * Verifies the fee-reservation fix in claim_refund.rs:
 *   - claim_payout already reserves fees (existing behavior)
 *   - claim_refund now also reserves fees (new behavior)
 *   - withdraw_fees still drains exactly the reserved fees and zeros counters
 *
 * Prints PASS/FAIL per assertion. Exits non-zero on first FAIL.
 */
import * as anchor from '@coral-xyz/anchor';
import { Program, AnchorProvider } from '@coral-xyz/anchor';
import {
  Connection, Keypair, PublicKey, SystemProgram, LAMPORTS_PER_SOL,
  Transaction, sendAndConfirmTransaction,
} from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID, createMint, getOrCreateAssociatedTokenAccount, mintTo, getAccount,
} from '@solana/spl-token';
import * as fs from 'fs';
import * as path from 'path';

const BN = anchor.BN;
const PROGRAM_ID = new PublicKey('Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ');
const RPC = 'https://api.devnet.solana.com';

let stepCounter = 0;
function logStep(name: string) {
  stepCounter += 1;
  console.log(`\n=== STEP ${stepCounter}: ${name} ===`);
}
function pass(msg: string) { console.log(`PASS: ${msg}`); }
function fail(msg: string): never {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
}
function expect(cond: boolean, msg: string) {
  if (cond) pass(msg); else fail(msg);
}

function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }

function makeWallet(kp: Keypair) {
  return {
    publicKey: kp.publicKey,
    signTransaction: async (tx: any) => { tx.sign(kp); return tx; },
    signAllTransactions: async (txs: any[]) => { txs.forEach(t => t.sign(kp)); return txs; },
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

  // === Load keypairs ===
  const adminRaw = JSON.parse(fs.readFileSync(
    path.resolve(process.env.HOME!, '.config/solana/id.json'), 'utf-8'
  ));
  const admin = Keypair.fromSecretKey(new Uint8Array(adminRaw));

  const oracleRaw = JSON.parse(fs.readFileSync(
    path.resolve(__dirname, '../oracle/oracle-keypair.json'), 'utf-8'
  ));
  const oracle = Keypair.fromSecretKey(new Uint8Array(oracleRaw));

  // Cache user keypairs across runs (easier debugging, same SOL/USDC balances)
  function loadOrCreateUser(filename: string) {
    const p = path.resolve(__dirname, `../${filename}`);
    if (fs.existsSync(p)) {
      return Keypair.fromSecretKey(new Uint8Array(JSON.parse(fs.readFileSync(p, 'utf-8'))));
    }
    const kp = Keypair.generate();
    fs.writeFileSync(p, JSON.stringify(Array.from(kp.secretKey)));
    return kp;
  }
  const userA = loadOrCreateUser('test-userA-keypair.json');
  const userB = loadOrCreateUser('test-userB-keypair.json');

  const idl = JSON.parse(fs.readFileSync(
    path.resolve(__dirname, '../target/idl/barzmarket.json'), 'utf-8'
  ));

  function makeProgram(kp: Keypair) {
    const provider = new AnchorProvider(connection, makeWallet(kp), { commitment: 'confirmed' });
    return new Program(idl, provider);
  }

  const programAdmin = makeProgram(admin);
  const programA = makeProgram(userA);
  const programB = makeProgram(userB);
  const programOracle = makeProgram(oracle);

  const [globalStatePda] = PublicKey.findProgramAddressSync([Buffer.from('config')], PROGRAM_ID);

  console.log('Admin:    ', admin.publicKey.toBase58());
  console.log('Oracle:   ', oracle.publicKey.toBase58());
  console.log('User A:   ', userA.publicKey.toBase58());
  console.log('User B:   ', userB.publicKey.toBase58());
  console.log('GlobalState:', globalStatePda.toBase58());

  // === Fund users with SOL ===
  logStep('Fund test users with SOL');
  for (const u of [userA, userB]) {
    const bal = await connection.getBalance(u.publicKey);
    if (bal < 0.3 * LAMPORTS_PER_SOL) {
      console.log(`  Transferring 0.5 SOL to ${u.publicKey.toBase58().slice(0, 8)}…`);
      const tx = new Transaction().add(SystemProgram.transfer({
        fromPubkey: admin.publicKey, toPubkey: u.publicKey, lamports: 0.5 * LAMPORTS_PER_SOL,
      }));
      await sendAndConfirmTransaction(connection, tx, [admin]);
    } else {
      console.log(`  ${u.publicKey.toBase58().slice(0, 8)}… already has ${(bal / LAMPORTS_PER_SOL).toFixed(3)} SOL`);
    }
  }

  // === Create fresh test USDC mint (admin = mint authority) ===
  logStep('Create fresh test USDC-like mint (6 decimals)');
  const usdcMint = await createMint(connection, admin, admin.publicKey, null, 6);
  console.log('  USDC test mint:', usdcMint.toBase58());

  // === Create USDC ATAs and mint to users + admin ===
  logStep('Create USDC ATAs and fund users');
  const adminUsdc = await getOrCreateAssociatedTokenAccount(connection, admin, usdcMint, admin.publicKey);
  const userAUsdc = await getOrCreateAssociatedTokenAccount(connection, admin, usdcMint, userA.publicKey);
  const userBUsdc = await getOrCreateAssociatedTokenAccount(connection, admin, usdcMint, userB.publicKey);

  // Mint 100 USDC to each user (10^8 micro-USDC)
  await mintTo(connection, admin, usdcMint, userAUsdc.address, admin, 100_000_000);
  await mintTo(connection, admin, usdcMint, userBUsdc.address, admin, 100_000_000);
  console.log('  Minted 100 USDC each to A and B');

  // ============================================================
  // PHASE A: claim_payout flow
  // ============================================================
  console.log('\n##############################################');
  console.log('### PHASE A: claim_payout flow             ###');
  console.log('##############################################');

  logStep('A1: Create Market A (binary YES/NO, 90s deadline)');
  const MARKET_A = (Date.now() % 100_000_000) * 10 + 1;
  const pdasA = deriveMarketPdas(MARKET_A);
  const deadlineA = Math.floor(Date.now() / 1000) + 90;
  const haltOffsetA = 30;

  console.log('  Market ID:', MARKET_A);
  console.log('  Deadline :', new Date(deadlineA * 1000).toISOString());

  const txCreateA = await (programAdmin.methods as any)
    .createMarket(new BN(MARKET_A), {
      question: 'E2E test market A — claim_payout flow',
      outcomes: ['YES', 'NO'],
      oracleSource: { chartRegion: 'us', chartFrequency: 'daily', chartDate: '2026-04-28', chartCategory: 'songs' },
      resolutionDeadline: new BN(deadlineA),
      tradingHaltOffset: new BN(haltOffsetA),
      yesPriceBps: 5000,
    })
    .accounts({
      admin: admin.publicKey, globalState: globalStatePda,
      market: pdasA.marketPda, pool: pdasA.poolPda,
      vaultAuthority: pdasA.vaultAuthPda, vault: pdasA.vaultPda,
      usdcMint, yesMint: pdasA.yesMintPda, noMint: pdasA.noMintPda,
      tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
    })
    .signers([admin]).rpc();
  console.log('  Create TX:', txCreateA);

  const marketA = await (programAdmin.account as any).market.fetch(pdasA.marketPda);
  const yesMintA: PublicKey = marketA.outcomeMints[0];
  const noMintA: PublicKey = marketA.outcomeMints[1];

  // ATAs for outcome tokens
  const userAYesA = await getOrCreateAssociatedTokenAccount(connection, admin, yesMintA, userA.publicKey);
  const userBNoA = await getOrCreateAssociatedTokenAccount(connection, admin, noMintA, userA.publicKey);  // pre-create
  const userAYesAta = await getOrCreateAssociatedTokenAccount(connection, userA, yesMintA, userA.publicKey);
  const userBNoAta = await getOrCreateAssociatedTokenAccount(connection, userB, noMintA, userB.publicKey);
  const userAPosA = userPositionPda(userA.publicKey, pdasA.buf);
  const userBPosA = userPositionPda(userB.publicKey, pdasA.buf);

  async function swapA(prog: Program, kp: Keypair, outcomeIdx: 0 | 1, usdcInMicro: number, ataAddr: PublicKey, kpUsdc: PublicKey, mint: PublicKey, posPda: PublicKey) {
    return (prog.methods as any)
      .depositAndSwap(new BN(MARKET_A), outcomeIdx, new BN(usdcInMicro), new BN(0))
      .accounts({
        user: kp.publicKey, globalState: globalStatePda,
        market: pdasA.marketPda, pool: pdasA.poolPda,
        vaultAuthority: pdasA.vaultAuthPda, vault: pdasA.vaultPda,
        userPosition: posPda, userUsdc: kpUsdc,
        userOutcomeTokens: ataAddr, outcomeMint: mint,
        tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
      })
      .signers([kp]).rpc();
  }

  logStep('A2: User A buys YES — 3 trades');
  for (const amt of [10_000_000, 5_000_000, 3_000_000]) {
    const tx = await swapA(programA, userA, 0, amt, userAYesAta.address, userAUsdc.address, yesMintA, userAPosA);
    console.log(`  +${amt / 1e6} USDC → YES, tx ${tx.slice(0, 12)}…`);
  }

  logStep('A3: User B buys NO — 3 trades');
  for (const amt of [10_000_000, 5_000_000, 3_000_000]) {
    const tx = await swapA(programB, userB, 1, amt, userBNoAta.address, userBUsdc.address, noMintA, userBPosA);
    console.log(`  +${amt / 1e6} USDC → NO,  tx ${tx.slice(0, 12)}…`);
  }

  // Snapshot pool/vault before resolution
  const poolBeforeResolve = await (programAdmin.account as any).ammPool.fetch(pdasA.poolPda);
  const vaultBeforeResolve = await getAccount(connection, pdasA.vaultPda);
  console.log('\n  Vault USDC          :', Number(vaultBeforeResolve.amount) / 1e6);
  console.log('  totalFeesTreasury   :', poolBeforeResolve.totalFeesTreasury.toNumber() / 1e6);
  console.log('  totalFeesResolution :', poolBeforeResolve.totalFeesResolution.toNumber() / 1e6);
  console.log('  totalFeesCollected  :', poolBeforeResolve.totalFeesCollected.toNumber() / 1e6);

  logStep('A4: Wait for deadline, halt, resolve YES wins');
  while (true) {
    const remaining = deadlineA + 5 - Math.floor(Date.now() / 1000);
    if (remaining <= 0) break;
    process.stdout.write(`\r  ${remaining}s until past deadline…  `);
    await sleep(remaining > 15 ? 10000 : 3000);
  }
  console.log('\n  Deadline passed.');

  // Halt
  const haltTx = await (programOracle.methods as any)
    .updateMarketPhase(new BN(MARKET_A))
    .accounts({ market: pdasA.marketPda }).rpc();
  await connection.confirmTransaction(haltTx, 'confirmed');
  console.log('  Halt TX:', haltTx);

  // Resolve YES (outcome 0)
  const resolveTx = await (programOracle.methods as any)
    .resolveMarket(new BN(MARKET_A), {
      marketId: new BN(MARKET_A), winningOutcome: 0,
      evidenceIpfs: 'QmE2EclaimPayoutTest' + Date.now(),
      chartRegion: marketA.oracleSource.chartRegion,
      chartFrequency: marketA.oracleSource.chartFrequency,
      chartDate: marketA.oracleSource.chartDate,
      chartCategory: marketA.oracleSource.chartCategory,
    })
    .accounts({ oracle: oracle.publicKey, globalState: globalStatePda, market: pdasA.marketPda, winningMint: marketA.outcomeMints[0] })
    .signers([oracle]).rpc();
  console.log('  Resolve TX:', resolveTx);
  await connection.confirmTransaction(resolveTx, 'confirmed');

  logStep('A5: User A claims payout');
  const userAUsdcBefore = await getAccount(connection, userAUsdc.address);
  const claimTx = await (programA.methods as any)
    .claimPayout(new BN(MARKET_A))
    .accounts({
      user: userA.publicKey, globalState: globalStatePda,
      market: pdasA.marketPda, pool: pdasA.poolPda,
      vaultAuthority: pdasA.vaultAuthPda, vault: pdasA.vaultPda,
      userPosition: userAPosA, userUsdc: userAUsdc.address,
      winningMint: yesMintA, userWinningTokens: userAYesAta.address,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers([userA]).rpc();
  await connection.confirmTransaction(claimTx, 'confirmed');
  const userAUsdcAfter = await getAccount(connection, userAUsdc.address);
  const payout = Number(userAUsdcAfter.amount) - Number(userAUsdcBefore.amount);
  console.log('  Claim TX:', claimTx);
  console.log('  User A payout:', payout / 1e6, 'USDC');
  expect(payout > 0, `User A received non-zero payout (${payout / 1e6} USDC)`);

  logStep('A6: Verify vault USDC ≈ reserved fees (rounding < 10 micro-USDC)');
  const vaultPostClaim = await getAccount(connection, pdasA.vaultPda);
  const poolPostClaim = await (programAdmin.account as any).ammPool.fetch(pdasA.poolPda);
  const reserved = poolPostClaim.totalFeesTreasury.toNumber() + poolPostClaim.totalFeesResolution.toNumber();
  const vaultAmt = Number(vaultPostClaim.amount);
  const dust = vaultAmt - reserved;
  console.log('  Vault              :', vaultAmt / 1e6, 'USDC');
  console.log('  totalFeesTreasury  :', poolPostClaim.totalFeesTreasury.toNumber() / 1e6);
  console.log('  totalFeesResolution:', poolPostClaim.totalFeesResolution.toNumber() / 1e6);
  console.log('  reserved sum       :', reserved / 1e6);
  console.log('  dust (vault−reserved):', dust, 'micro-USDC');
  expect(dust >= 0 && dust < 10, `vault matches reserved fees within <10 micro-USDC dust (actual: ${dust})`);

  logStep('A7: Admin calls withdraw_fees');
  const adminUsdcBeforeWd = await getAccount(connection, adminUsdc.address);
  const wdTx = await (programAdmin.methods as any)
    .withdrawFees(new BN(MARKET_A))
    .accounts({
      admin: admin.publicKey, globalState: globalStatePda,
      market: pdasA.marketPda, pool: pdasA.poolPda,
      vaultAuthority: pdasA.vaultAuthPda, vault: pdasA.vaultPda,
      treasuryUsdc: adminUsdc.address, tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers([admin]).rpc();
  await connection.confirmTransaction(wdTx, 'confirmed');
  console.log('  Withdraw TX:', wdTx);

  logStep('A8: Verify vault zero, admin USDC delta, counters reset');
  const vaultAfterWd = await getAccount(connection, pdasA.vaultPda);
  const adminUsdcAfterWd = await getAccount(connection, adminUsdc.address);
  const poolAfterWd = await (programAdmin.account as any).ammPool.fetch(pdasA.poolPda);
  const adminDelta = Number(adminUsdcAfterWd.amount) - Number(adminUsdcBeforeWd.amount);
  console.log('  Vault after wd     :', Number(vaultAfterWd.amount) / 1e6, 'USDC');
  console.log('  Admin USDC delta   :', adminDelta / 1e6, 'USDC (expected ≈', reserved / 1e6, ')');
  console.log('  totalFeesTreasury  :', poolAfterWd.totalFeesTreasury.toNumber());
  console.log('  totalFeesResolution:', poolAfterWd.totalFeesResolution.toNumber());
  expect(Number(vaultAfterWd.amount) <= dust, 'vault drained (≤ pre-existing dust)');
  expect(adminDelta === reserved, `admin USDC delta == reserved fees (delta=${adminDelta}, reserved=${reserved})`);
  expect(poolAfterWd.totalFeesTreasury.toNumber() === 0, 'totalFeesTreasury reset to 0');
  expect(poolAfterWd.totalFeesResolution.toNumber() === 0, 'totalFeesResolution reset to 0');

  console.log('\n>>> PHASE A: claim_payout flow PASSED <<<');

  // ============================================================
  // PHASE B: claim_refund flow
  // ============================================================
  console.log('\n##############################################');
  console.log('### PHASE B: claim_refund flow             ###');
  console.log('##############################################');

  logStep('B1: Create Market B (will be voided, not resolved)');
  const MARKET_B = (Date.now() % 100_000_000) * 10 + 2;
  const pdasB = deriveMarketPdas(MARKET_B);
  const deadlineB = Math.floor(Date.now() / 1000) + 600; // long deadline; we void instead

  console.log('  Market ID:', MARKET_B);
  const txCreateB = await (programAdmin.methods as any)
    .createMarket(new BN(MARKET_B), {
      question: 'E2E test market B — claim_refund flow',
      outcomes: ['YES', 'NO'],
      oracleSource: { chartRegion: 'us', chartFrequency: 'daily', chartDate: '2026-04-28', chartCategory: 'songs' },
      resolutionDeadline: new BN(deadlineB),
      tradingHaltOffset: new BN(30),
      yesPriceBps: 5000,
    })
    .accounts({
      admin: admin.publicKey, globalState: globalStatePda,
      market: pdasB.marketPda, pool: pdasB.poolPda,
      vaultAuthority: pdasB.vaultAuthPda, vault: pdasB.vaultPda,
      usdcMint, yesMint: pdasB.yesMintPda, noMint: pdasB.noMintPda,
      tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
    })
    .signers([admin]).rpc();
  console.log('  Create TX:', txCreateB);

  const marketB = await (programAdmin.account as any).market.fetch(pdasB.marketPda);
  const yesMintB: PublicKey = marketB.outcomeMints[0];
  const noMintB: PublicKey = marketB.outcomeMints[1];

  const userAYesAtaB = await getOrCreateAssociatedTokenAccount(connection, userA, yesMintB, userA.publicKey);
  const userANoAtaB = await getOrCreateAssociatedTokenAccount(connection, userA, noMintB, userA.publicKey);
  const userBYesAtaB = await getOrCreateAssociatedTokenAccount(connection, userB, yesMintB, userB.publicKey);
  const userBNoAtaB = await getOrCreateAssociatedTokenAccount(connection, userB, noMintB, userB.publicKey);
  const userAPosB = userPositionPda(userA.publicKey, pdasB.buf);
  const userBPosB = userPositionPda(userB.publicKey, pdasB.buf);

  async function swapB(prog: Program, kp: Keypair, outcomeIdx: 0 | 1, usdcInMicro: number, ataAddr: PublicKey, kpUsdc: PublicKey, mint: PublicKey, posPda: PublicKey) {
    return (prog.methods as any)
      .depositAndSwap(new BN(MARKET_B), outcomeIdx, new BN(usdcInMicro), new BN(0))
      .accounts({
        user: kp.publicKey, globalState: globalStatePda,
        market: pdasB.marketPda, pool: pdasB.poolPda,
        vaultAuthority: pdasB.vaultAuthPda, vault: pdasB.vaultPda,
        userPosition: posPda, userUsdc: kpUsdc,
        userOutcomeTokens: ataAddr, outcomeMint: mint,
        tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
      })
      .signers([kp]).rpc();
  }

  logStep('B2: Both users trade both sides (4 swaps total → fees accumulate)');
  await swapB(programA, userA, 0, 5_000_000, userAYesAtaB.address, userAUsdc.address, yesMintB, userAPosB);
  await swapB(programA, userA, 1, 3_000_000, userANoAtaB.address, userAUsdc.address, noMintB, userAPosB);
  await swapB(programB, userB, 0, 4_000_000, userBYesAtaB.address, userBUsdc.address, yesMintB, userBPosB);
  await swapB(programB, userB, 1, 6_000_000, userBNoAtaB.address, userBUsdc.address, noMintB, userBPosB);
  console.log('  4 swaps complete');

  const poolPreVoid = await (programAdmin.account as any).ammPool.fetch(pdasB.poolPda);
  const vaultPreVoid = await getAccount(connection, pdasB.vaultPda);
  const reservedB = poolPreVoid.totalFeesTreasury.toNumber() + poolPreVoid.totalFeesResolution.toNumber();
  console.log('  Vault              :', Number(vaultPreVoid.amount) / 1e6, 'USDC');
  console.log('  reserved fees      :', reservedB / 1e6, 'USDC');

  logStep('B3: Admin voids market via admin_void_market');
  const voidTx = await (programAdmin.methods as any)
    .adminVoidMarket(new BN(MARKET_B), 'E2E refund test')
    .accounts({ admin: admin.publicKey, globalState: globalStatePda, market: pdasB.marketPda })
    .signers([admin]).rpc();
  await connection.confirmTransaction(voidTx, 'confirmed');
  console.log('  Void TX:', voidTx);
  const marketBPostVoid = await (programAdmin.account as any).market.fetch(pdasB.marketPda);
  expect(Object.keys(marketBPostVoid.phase)[0] === 'refunded', 'market phase is Refunded');

  logStep('B4: User A calls claim_refund (with new pool PDA)');
  const userAUsdcBeforeRefund = await getAccount(connection, userAUsdc.address);
  const refundTx = await (programA.methods as any)
    .claimRefund(new BN(MARKET_B))
    .accounts({
      user: userA.publicKey,
      market: pdasB.marketPda,
      pool: pdasB.poolPda,
      vaultAuthority: pdasB.vaultAuthPda,
      vault: pdasB.vaultPda,
      userPosition: userAPosB,
      userUsdc: userAUsdc.address,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers([userA]).rpc();
  await connection.confirmTransaction(refundTx, 'confirmed');
  console.log('  Refund TX:', refundTx);
  const userAUsdcAfterRefund = await getAccount(connection, userAUsdc.address);
  const refundDelta = Number(userAUsdcAfterRefund.amount) - Number(userAUsdcBeforeRefund.amount);
  console.log('  User A refund:', refundDelta / 1e6, 'USDC');
  expect(refundDelta > 0, `User A received non-zero refund (${refundDelta / 1e6} USDC)`);

  logStep('B5: Verify vault ≥ reserved fees after refund');
  const vaultPostRefund = await getAccount(connection, pdasB.vaultPda);
  const poolPostRefund = await (programAdmin.account as any).ammPool.fetch(pdasB.poolPda);
  const reservedPostRefund = poolPostRefund.totalFeesTreasury.toNumber() + poolPostRefund.totalFeesResolution.toNumber();
  console.log('  Vault              :', Number(vaultPostRefund.amount) / 1e6, 'USDC');
  console.log('  reserved fees      :', reservedPostRefund / 1e6, 'USDC');
  expect(Number(vaultPostRefund.amount) >= reservedPostRefund,
    `vault (${Number(vaultPostRefund.amount)}) ≥ reserved fees (${reservedPostRefund}) — fee-reservation fix works`);

  logStep('B6: User B claims refund too (drains the rest of cost_basis)');
  const ub2BeforeRefund = await getAccount(connection, userBUsdc.address);
  const refundTxB = await (programB.methods as any)
    .claimRefund(new BN(MARKET_B))
    .accounts({
      user: userB.publicKey,
      market: pdasB.marketPda,
      pool: pdasB.poolPda,
      vaultAuthority: pdasB.vaultAuthPda,
      vault: pdasB.vaultPda,
      userPosition: userBPosB,
      userUsdc: userBUsdc.address,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers([userB]).rpc();
  await connection.confirmTransaction(refundTxB, 'confirmed');
  const ub2AfterRefund = await getAccount(connection, userBUsdc.address);
  console.log('  User B refund:', (Number(ub2AfterRefund.amount) - Number(ub2BeforeRefund.amount)) / 1e6, 'USDC');

  // After both refunds, vault should still be ≥ reserved fees
  const vaultPostBothRefunds = await getAccount(connection, pdasB.vaultPda);
  console.log('  Vault after both refunds:', Number(vaultPostBothRefunds.amount) / 1e6, 'USDC');
  console.log('  reserved fees           :', reservedPostRefund / 1e6, 'USDC');
  expect(Number(vaultPostBothRefunds.amount) >= reservedPostRefund,
    'vault still ≥ reserved fees after both users refund');

  logStep('B7: Admin withdraw_fees and verify counters reset');
  const adminBeforeWdB = await getAccount(connection, adminUsdc.address);
  const wdTxB = await (programAdmin.methods as any)
    .withdrawFees(new BN(MARKET_B))
    .accounts({
      admin: admin.publicKey, globalState: globalStatePda,
      market: pdasB.marketPda, pool: pdasB.poolPda,
      vaultAuthority: pdasB.vaultAuthPda, vault: pdasB.vaultPda,
      treasuryUsdc: adminUsdc.address, tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers([admin]).rpc();
  await connection.confirmTransaction(wdTxB, 'confirmed');
  console.log('  Withdraw TX:', wdTxB);

  const adminAfterWdB = await getAccount(connection, adminUsdc.address);
  const adminDeltaB = Number(adminAfterWdB.amount) - Number(adminBeforeWdB.amount);
  const poolAfterWdB = await (programAdmin.account as any).ammPool.fetch(pdasB.poolPda);
  console.log('  Admin USDC delta   :', adminDeltaB / 1e6, 'USDC (expected', reservedPostRefund / 1e6, ')');
  console.log('  totalFeesTreasury  :', poolAfterWdB.totalFeesTreasury.toNumber());
  console.log('  totalFeesResolution:', poolAfterWdB.totalFeesResolution.toNumber());
  expect(adminDeltaB === reservedPostRefund, `admin USDC delta == reserved fees (delta=${adminDeltaB}, reserved=${reservedPostRefund})`);
  expect(poolAfterWdB.totalFeesTreasury.toNumber() === 0, 'totalFeesTreasury reset to 0');
  expect(poolAfterWdB.totalFeesResolution.toNumber() === 0, 'totalFeesResolution reset to 0');

  console.log('\n>>> PHASE B: claim_refund flow PASSED <<<');

  console.log('\n==============================================');
  console.log('=== ALL E2E TESTS PASSED ON DEVNET ===');
  console.log('==============================================');
  console.log('Market A (claim_payout):', pdasA.marketPda.toBase58());
  console.log('Market B (claim_refund):', pdasB.marketPda.toBase58());
}

main().catch(err => {
  console.error('\nE2E FAILED:', err.message || err);
  if (err.logs) {
    console.error('Program logs:');
    err.logs.forEach((l: string) => console.error(`  ${l}`));
  }
  process.exit(1);
});
