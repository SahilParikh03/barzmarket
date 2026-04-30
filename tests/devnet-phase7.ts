/**
 * Phase 7 devnet E2E for the post-audit patch bundle.
 *
 * Scenarios:
 *   1. claim_payout golden path + InsufficientVault wiring
 *   2. claim_refund per-user net-of-fee formula (no race)
 *   3. F36 resolve_market empty-side rejection
 *
 * Run:
 *   ANCHOR_PROVIDER_URL=https://api.devnet.solana.com \
 *   ANCHOR_WALLET=/root/.config/solana/id.json \
 *   npx ts-node -P tsconfig.json tests/devnet-phase7.ts
 */

import * as anchor from "@coral-xyz/anchor";
import { BN } from "@coral-xyz/anchor";
import {
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  getAccount,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
} from "@solana/web3.js";
import * as fs from "fs";
import * as os from "os";
import { strict as assert } from "assert";

const PROGRAM_ID = new PublicKey("Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ");
const ORACLE_PATH = "/root/barz/barzmarket/oracle/oracle-keypair.json";

let passCount = 0;
let failCount = 0;
function pass(label: string, detail?: string) {
  passCount++;
  console.log(`  PASS  ${label}${detail ? "  | " + detail : ""}`);
}
function fail(label: string, detail: string): never {
  failCount++;
  console.log(`  FAIL  ${label}  | ${detail}`);
  throw new Error(`FAIL: ${label} — ${detail}`);
}
function section(t: string) {
  console.log(`\n${"=".repeat(70)}\n  ${t}\n${"=".repeat(70)}`);
}
function info(label: string, v?: any) {
  console.log(`        ${label}${v !== undefined ? ": " + v : ""}`);
}
function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function loadKp(p: string): Keypair {
  return Keypair.fromSecretKey(
    new Uint8Array(JSON.parse(fs.readFileSync(p, "utf-8")))
  );
}

function marketIdToBytes(id: bigint): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(id);
  return buf;
}

function pdas(programId: PublicKey, marketId: bigint) {
  const b = marketIdToBytes(marketId);
  const find = (seeds: Buffer[]) =>
    PublicKey.findProgramAddressSync(seeds, programId)[0];
  return {
    globalState: find([Buffer.from("config")]),
    market: find([Buffer.from("market"), b]),
    pool: find([Buffer.from("pool"), b]),
    vaultAuthority: find([Buffer.from("vault_authority"), b]),
    vault: find([Buffer.from("vault"), b]),
    yesMint: find([Buffer.from("yes_mint"), b]),
    noMint: find([Buffer.from("no_mint"), b]),
    userPosition: (user: PublicKey) =>
      find([Buffer.from("position"), user.toBuffer(), b]),
  };
}

async function main() {
  section("Phase 7 devnet E2E — patch bundle verification");

  const walletPath = process.env.ANCHOR_WALLET || `${os.homedir()}/.config/solana/id.json`;
  const rpcUrl = process.env.ANCHOR_PROVIDER_URL || "https://api.devnet.solana.com";
  const admin = loadKp(walletPath);
  const oracle = loadKp(ORACLE_PATH);

  const connection = new anchor.web3.Connection(rpcUrl, "confirmed");
  const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(admin), {
    commitment: "confirmed",
  });
  anchor.setProvider(provider);
  const idl = JSON.parse(
    fs.readFileSync(`${__dirname}/../target/idl/barzmarket.json`, "utf-8")
  );
  const program = new anchor.Program(idl, provider) as any;

  info("RPC", rpcUrl);
  info("Program ID", PROGRAM_ID.toBase58());
  info("Admin", admin.publicKey.toBase58());
  info("Oracle", oracle.publicKey.toBase58());

  // Verify global state oracle matches
  const [gsPda] = PublicKey.findProgramAddressSync([Buffer.from("config")], PROGRAM_ID);
  const gs = await program.account.globalState.fetch(gsPda);
  if (!gs.oracleAuthority.equals(oracle.publicKey)) {
    fail("global state oracle check", `expected ${oracle.publicKey.toBase58()}, got ${gs.oracleAuthority.toBase58()}`);
  }
  pass("global state oracle authority matches oracle keypair");

  // Two test users — reuse pre-funded devnet keypairs (airdrop is rate-limited)
  const userA = loadKp("/root/barz/barzmarket/test-userA-keypair.json");
  const userB = loadKp("/root/barz/barzmarket/test-userB-keypair.json");
  // Top up from admin if needed (each user needs ~0.05 SOL for txs + ATA rent)
  for (const u of [userA, userB]) {
    const bal = await connection.getBalance(u.publicKey);
    if (bal < 0.15 * LAMPORTS_PER_SOL) {
      const need = Math.ceil(0.2 * LAMPORTS_PER_SOL - bal);
      const tx = new anchor.web3.Transaction().add(
        SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: u.publicKey, lamports: need })
      );
      await provider.sendAndConfirm(tx, [admin]);
    }
  }
  info("UserA", userA.publicKey.toBase58());
  info("UserB", userB.publicKey.toBase58());

  const usdcMint = await createMint(connection, admin, admin.publicKey, null, 6);
  info("Mock USDC mint", usdcMint.toBase58());

  // Fund users with USDC
  const FUND = 200 * 1_000_000; // $200 each
  const userAUsdc = (await getOrCreateAssociatedTokenAccount(connection, admin, usdcMint, userA.publicKey)).address;
  const userBUsdc = (await getOrCreateAssociatedTokenAccount(connection, admin, usdcMint, userB.publicKey)).address;
  await mintTo(connection, admin, usdcMint, userAUsdc, admin, FUND);
  await mintTo(connection, admin, usdcMint, userBUsdc, admin, FUND);

  // Treasury USDC ATA (admin == platform_treasury per global state)
  const treasuryUsdc = (await getOrCreateAssociatedTokenAccount(connection, admin, usdcMint, admin.publicKey)).address;

  const userAProgram = new anchor.Program(
    idl,
    new anchor.AnchorProvider(connection, new anchor.Wallet(userA), { commitment: "confirmed" })
  ) as any;
  const userBProgram = new anchor.Program(
    idl,
    new anchor.AnchorProvider(connection, new anchor.Wallet(userB), { commitment: "confirmed" })
  ) as any;

  // Common helper: create a market with short deadline
  async function createMarket(marketId: bigint, deadlineSecsFromNow: number, haltOffset: number, yesPriceBps: number) {
    const p = pdas(PROGRAM_ID, marketId);
    const deadline = Math.floor(Date.now() / 1000) + deadlineSecsFromNow;
    const today = new Date().toISOString().split("T")[0];
    await program.methods
      .createMarket(new BN(marketId.toString()), {
        question: "Phase 7 patch verification market",
        outcomes: ["YES", "NO"],
        oracleSource: {
          chartRegion: "us",
          chartFrequency: "daily",
          chartDate: today,
          chartCategory: "songs",
        },
        resolutionDeadline: new BN(deadline),
        tradingHaltOffset: new BN(haltOffset),
        yesPriceBps,
      })
      .accounts({
        admin: admin.publicKey,
        globalState: gsPda,
        market: p.market,
        pool: p.pool,
        vaultAuthority: p.vaultAuthority,
        vault: p.vault,
        usdcMint,
        yesMint: p.yesMint,
        noMint: p.noMint,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([admin])
      .rpc();
    return { p, deadline, today };
  }

  async function deposit(prog: any, signer: Keypair, signerUsdc: PublicKey, marketId: bigint, p: any, outcome: 0 | 1, dollars: number) {
    const outcomeMint = outcome === 0 ? p.yesMint : p.noMint;
    const userOutAta = await getOrCreateAssociatedTokenAccount(connection, admin, outcomeMint, signer.publicKey);
    await prog.methods
      .depositAndSwap(new BN(marketId.toString()), outcome, new BN(dollars * 1_000_000), new BN(0))
      .accounts({
        user: signer.publicKey,
        globalState: gsPda,
        market: p.market,
        pool: p.pool,
        vaultAuthority: p.vaultAuthority,
        vault: p.vault,
        userPosition: p.userPosition(signer.publicKey),
        userUsdc: signerUsdc,
        userOutcomeTokens: userOutAta.address,
        outcomeMint,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([signer])
      .rpc();
  }

  async function haltMarket(marketId: bigint, p: any, deadline: number, haltOffset: number) {
    const target = deadline - haltOffset;
    const now = Math.floor(Date.now() / 1000);
    const waitMs = Math.max(0, (target - now + 2) * 1000);
    if (waitMs > 0) {
      info(`waiting ${Math.ceil(waitMs / 1000)}s for halt window`);
      await sleep(waitMs);
    }
    await program.methods.updateMarketPhase(new BN(marketId.toString()))
      .accounts({ market: p.market }).rpc();
    const m = await program.account.market.fetch(p.market);
    return Object.keys(m.phase)[0];
  }

  // ────────────────────────────────────────────────────────────────────────
  section("Test 1 — claim_payout golden path + withdraw_fees");

  const M1 = BigInt(Date.now()) * 1000n + 1n;
  const t1 = await createMarket(M1, 25, 5, 4500);
  pass("test1 create_market", `market_id=${M1}`);

  await deposit(userAProgram, userA, userAUsdc, M1, t1.p, 0, 20); // YES $20
  await deposit(userBProgram, userB, userBUsdc, M1, t1.p, 1, 20); // NO  $20
  pass("test1 deposits placed", "userA $20 YES, userB $20 NO");

  const phase1 = await haltMarket(M1, t1.p, t1.deadline, 5);
  if (phase1 !== "halted") fail("test1 halt", `phase=${phase1}`);
  pass("test1 market halted");

  // Wait until past deadline so resolve_market deadline check passes
  const wait1 = Math.max(0, (t1.deadline - Math.floor(Date.now() / 1000) + 2) * 1000);
  if (wait1 > 0) { info(`waiting ${Math.ceil(wait1 / 1000)}s for deadline`); await sleep(wait1); }

  // Resolve YES wins, pass winning_mint = YES
  await program.methods
    .resolveMarket(new BN(M1.toString()), {
      marketId: new BN(M1.toString()),
      winningOutcome: 0,
      evidenceIpfs: "Qm" + "test1".padEnd(44, "x"),
      chartRegion: "us",
      chartFrequency: "daily",
      chartDate: t1.today,
      chartCategory: "songs",
    })
    .accounts({
      oracle: oracle.publicKey,
      globalState: gsPda,
      market: t1.p.market,
      winningMint: t1.p.yesMint,
    })
    .signers([oracle])
    .rpc();
  pass("test1 resolve_market YES (winning_mint passed)");

  // Pool fee state for invariants
  const pool1 = await program.account.ammPool.fetch(t1.p.pool);
  const reservedFees1 = BigInt(pool1.totalFeesTreasury.toString()) + BigInt(pool1.totalFeesResolution.toString());
  info("reserved_fees", reservedFees1.toString());

  // userA claim
  const userAUsdcBefore = (await getAccount(connection, userAUsdc)).amount;
  const yesAtaA = await getOrCreateAssociatedTokenAccount(connection, admin, t1.p.yesMint, userA.publicKey);
  await userAProgram.methods.claimPayout(new BN(M1.toString()))
    .accounts({
      user: userA.publicKey,
      globalState: gsPda,
      market: t1.p.market,
      pool: t1.p.pool,
      vaultAuthority: t1.p.vaultAuthority,
      vault: t1.p.vault,
      userPosition: t1.p.userPosition(userA.publicKey),
      userUsdc: userAUsdc,
      winningMint: t1.p.yesMint,
      userWinningTokens: yesAtaA.address,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers([userA])
    .rpc();
  const userAUsdcAfter = (await getAccount(connection, userAUsdc)).amount;
  const userAPayout = userAUsdcAfter - userAUsdcBefore;
  info("userA payout (USDC base units)", userAPayout.toString());
  if (userAPayout <= 0n) fail("test1 userA claim", `payout=${userAPayout}`);
  pass("test1 userA claim_payout succeeded", `+${userAPayout} base`);

  // userB (NO loser) does not need to claim — they hold no YES shares.
  // After userA's full burn, winning_mint.supply == 0 and any further claim_payout
  // would correctly hit NothingToClaim. Skipping.

  // Vault should now equal reserved_fees (within rounding)
  const vault1After = (await getAccount(connection, t1.p.vault)).amount;
  info("vault remaining", vault1After.toString());
  info("reserved_fees", reservedFees1.toString());
  const drift1 = vault1After > reservedFees1 ? vault1After - reservedFees1 : reservedFees1 - vault1After;
  // Per the new payout math, leftover is whatever was rounded down; <=10 base = 10 µ-cents tolerance
  if (drift1 > 10n) fail("test1 vault==reserved_fees", `drift=${drift1}`);
  pass("test1 vault drained to reserved_fees", `drift=${drift1}`);

  // withdraw_fees should sweep treasury share
  const treasuryBefore1 = (await getAccount(connection, treasuryUsdc)).amount;
  await program.methods.withdrawFees(new BN(M1.toString()))
    .accounts({
      admin: admin.publicKey,
      globalState: gsPda,
      market: t1.p.market,
      pool: t1.p.pool,
      vaultAuthority: t1.p.vaultAuthority,
      vault: t1.p.vault,
      treasuryUsdc,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers([admin])
    .rpc();
  const treasuryAfter1 = (await getAccount(connection, treasuryUsdc)).amount;
  const swept1 = treasuryAfter1 - treasuryBefore1;
  info("treasury swept", swept1.toString());
  if (swept1 <= 0n) fail("test1 withdraw_fees", `swept=${swept1}`);
  pass("test1 withdraw_fees swept treasury portion");

  // ────────────────────────────────────────────────────────────────────────
  section("Test 2 — claim_refund per-user net-of-fee formula");

  const M2 = BigInt(Date.now()) * 1000n + 2n;
  const t2 = await createMarket(M2, 9999, 5, 4500); // long deadline; we'll use admin_void
  pass("test2 create_market", `market_id=${M2}`);

  // Equal $25 deposits on opposite sides
  const BET = 25;
  await deposit(userAProgram, userA, userAUsdc, M2, t2.p, 0, BET);
  await deposit(userBProgram, userB, userBUsdc, M2, t2.p, 1, BET);
  pass("test2 deposits placed", `each $${BET}`);

  // Snapshot cost_basis for each
  const posA = await program.account.userPosition.fetch(t2.p.userPosition(userA.publicKey));
  const posB = await program.account.userPosition.fetch(t2.p.userPosition(userB.publicKey));
  const cbA = BigInt(posA.costBasis.toString());
  const cbB = BigInt(posB.costBasis.toString());
  info("userA cost_basis", cbA.toString());
  info("userB cost_basis", cbB.toString());

  // Admin void
  await program.methods.adminVoidMarket(new BN(M2.toString()), "phase7 verification void")
    .accounts({ admin: admin.publicKey, globalState: gsPda, market: t2.p.market })
    .signers([admin]).rpc();
  const m2state = await program.account.market.fetch(t2.p.market);
  if (Object.keys(m2state.phase)[0] !== "refunded") fail("test2 admin_void", `phase=${Object.keys(m2state.phase)[0]}`);
  pass("test2 admin_void_market → Refunded");

  const feeBps = BigInt(gs.feeBps);
  const expectA = (cbA * (10000n - feeBps)) / 10000n;
  const expectB = (cbB * (10000n - feeBps)) / 10000n;
  info("expected userA refund", expectA.toString());
  info("expected userB refund", expectB.toString());

  // userA claim (first claimant)
  const aBefore = (await getAccount(connection, userAUsdc)).amount;
  await userAProgram.methods.claimRefund(new BN(M2.toString()))
    .accounts({
      user: userA.publicKey,
      market: t2.p.market,
      pool: t2.p.pool,
      vaultAuthority: t2.p.vaultAuthority,
      vault: t2.p.vault,
      userPosition: t2.p.userPosition(userA.publicKey),
      userUsdc: userAUsdc,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers([userA]).rpc();
  const aAfter = (await getAccount(connection, userAUsdc)).amount;
  const aDelta = aAfter - aBefore;
  info("userA refund actual", aDelta.toString());
  if (aDelta !== expectA) fail("test2 userA refund formula", `expected=${expectA}, actual=${aDelta}`);
  pass("test2 userA refund == cost_basis * (10000-fee_bps)/10000");

  // userB claim (second claimant) — must be SAME formula, no race
  const bBefore = (await getAccount(connection, userBUsdc)).amount;
  await userBProgram.methods.claimRefund(new BN(M2.toString()))
    .accounts({
      user: userB.publicKey,
      market: t2.p.market,
      pool: t2.p.pool,
      vaultAuthority: t2.p.vaultAuthority,
      vault: t2.p.vault,
      userPosition: t2.p.userPosition(userB.publicKey),
      userUsdc: userBUsdc,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers([userB]).rpc();
  const bAfter = (await getAccount(connection, userBUsdc)).amount;
  const bDelta = bAfter - bBefore;
  info("userB refund actual", bDelta.toString());
  if (bDelta !== expectB) fail("test2 userB refund formula", `expected=${expectB}, actual=${bDelta}`);
  pass("test2 userB refund == cost_basis * (10000-fee_bps)/10000 (no race)");

  // withdraw_fees should sweep what's left ≈ reserved_fees
  const treasuryBefore2 = (await getAccount(connection, treasuryUsdc)).amount;
  await program.methods.withdrawFees(new BN(M2.toString()))
    .accounts({
      admin: admin.publicKey,
      globalState: gsPda,
      market: t2.p.market,
      pool: t2.p.pool,
      vaultAuthority: t2.p.vaultAuthority,
      vault: t2.p.vault,
      treasuryUsdc,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers([admin]).rpc();
  const treasuryAfter2 = (await getAccount(connection, treasuryUsdc)).amount;
  const swept2 = treasuryAfter2 - treasuryBefore2;
  info("treasury swept (test2)", swept2.toString());
  if (swept2 <= 0n) fail("test2 withdraw_fees", `swept=${swept2}`);
  pass("test2 withdraw_fees swept reserved fees post-refund");

  // ────────────────────────────────────────────────────────────────────────
  section("Test 3 — F36 empty-side rejection");

  const M3 = BigInt(Date.now()) * 1000n + 3n;
  const t3 = await createMarket(M3, 25, 5, 4500);
  pass("test3 create_market", `market_id=${M3}`);

  // Only userA deposits, only on YES — NO side has zero shares
  await deposit(userAProgram, userA, userAUsdc, M3, t3.p, 0, 15);
  pass("test3 single-sided deposit (YES only)");

  // Confirm NO mint supply == 0
  const noMintInfo = await connection.getTokenSupply(t3.p.noMint);
  info("NO mint supply (should be 0)", noMintInfo.value.amount);
  if (noMintInfo.value.amount !== "0") fail("test3 NO supply precondition", `supply=${noMintInfo.value.amount}`);

  const phase3 = await haltMarket(M3, t3.p, t3.deadline, 5);
  if (phase3 !== "halted") fail("test3 halt", `phase=${phase3}`);
  pass("test3 market halted");

  const wait3 = Math.max(0, (t3.deadline - Math.floor(Date.now() / 1000) + 2) * 1000);
  if (wait3 > 0) { info(`waiting ${Math.ceil(wait3 / 1000)}s for deadline`); await sleep(wait3); }

  // Attempt to resolve with NO (empty side) — must fail with NoWinningShares (6022)
  let rejected = false;
  try {
    await program.methods
      .resolveMarket(new BN(M3.toString()), {
        marketId: new BN(M3.toString()),
        winningOutcome: 1, // NO
        evidenceIpfs: "Qm" + "test3-no".padEnd(44, "x"),
        chartRegion: "us",
        chartFrequency: "daily",
        chartDate: t3.today,
        chartCategory: "songs",
      })
      .accounts({
        oracle: oracle.publicKey,
        globalState: gsPda,
        market: t3.p.market,
        winningMint: t3.p.noMint,
      })
      .signers([oracle]).rpc();
  } catch (e: any) {
    rejected = true;
    const msg = e.toString();
    info("rejection error", msg.split("\n")[0]);
    if (!msg.includes("NoWinningShares") && !msg.includes("6022")) {
      fail("test3 wrong error code", `expected NoWinningShares (6022), got: ${msg.split("\n")[0]}`);
    }
  }
  if (!rejected) fail("test3 empty-side resolve", "expected rejection but tx succeeded");
  pass("test3 empty-side resolve rejected with NoWinningShares ✓");

  // Now resolve with YES — should succeed
  await program.methods
    .resolveMarket(new BN(M3.toString()), {
      marketId: new BN(M3.toString()),
      winningOutcome: 0, // YES
      evidenceIpfs: "Qm" + "test3-yes".padEnd(44, "x"),
      chartRegion: "us",
      chartFrequency: "daily",
      chartDate: t3.today,
      chartCategory: "songs",
    })
    .accounts({
      oracle: oracle.publicKey,
      globalState: gsPda,
      market: t3.p.market,
      winningMint: t3.p.yesMint,
    })
    .signers([oracle]).rpc();
  pass("test3 resolve YES (non-empty side) succeeded");

  // userA claim
  const yesAtaA3 = await getOrCreateAssociatedTokenAccount(connection, admin, t3.p.yesMint, userA.publicKey);
  const aBefore3 = (await getAccount(connection, userAUsdc)).amount;
  await userAProgram.methods.claimPayout(new BN(M3.toString()))
    .accounts({
      user: userA.publicKey,
      globalState: gsPda,
      market: t3.p.market,
      pool: t3.p.pool,
      vaultAuthority: t3.p.vaultAuthority,
      vault: t3.p.vault,
      userPosition: t3.p.userPosition(userA.publicKey),
      userUsdc: userAUsdc,
      winningMint: t3.p.yesMint,
      userWinningTokens: yesAtaA3.address,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers([userA]).rpc();
  const aAfter3 = (await getAccount(connection, userAUsdc)).amount;
  const aDelta3 = aAfter3 - aBefore3;
  info("userA payout (test3)", aDelta3.toString());
  if (aDelta3 <= 0n) fail("test3 claim", `payout=${aDelta3}`);
  pass("test3 claim_payout after correct-side resolution");

  console.log(`\n${"=".repeat(70)}`);
  console.log(`  RESULTS: ${passCount} PASS / ${failCount} FAIL`);
  console.log(`${"=".repeat(70)}\n`);
}

main().catch((err) => {
  console.error("\n✗ Phase 7 E2E ABORTED:", err?.message ?? err);
  console.error("    Pass count before failure:", passCount);
  process.exit(1);
});
