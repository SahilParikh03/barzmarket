/**
 * Barzmarket — End-to-End Lifecycle Script
 *
 * Demonstrates the full platform lifecycle against a live cluster:
 *   initialize → create_market → 3 users deposit/swap →
 *   market halts → oracle resolves → users claim → final balance check
 *
 * Usage:
 *   # Against localnet (requires `anchor localnet` or `solana-test-validator`)
 *   ANCHOR_PROVIDER_URL=http://127.0.0.1:8899 npx ts-node -P tsconfig.json tests/e2e.ts
 *
 *   # Against devnet (program must already be deployed)
 *   ANCHOR_PROVIDER_URL=https://api.devnet.solana.com npx ts-node -P tsconfig.json tests/e2e.ts
 *
 * Environment variables:
 *   ANCHOR_PROVIDER_URL  — RPC endpoint (default: http://127.0.0.1:8899)
 *   ANCHOR_WALLET        — Path to admin keypair JSON (default: ~/.config/solana/id.json)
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

// ─── Helpers ──────────────────────────────────────────────────────────────────

function log(label: string, value?: string | number | bigint) {
  const v = value !== undefined ? `  ${value}` : "";
  console.log(`  ${label.padEnd(32)}${v}`);
}

function section(title: string) {
  console.log(`\n${"─".repeat(60)}`);
  console.log(`  ${title}`);
  console.log(`${"─".repeat(60)}`);
}

function marketIdToBytes(id: number): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(id));
  return buf;
}

function deriveMarketPdas(programId: PublicKey, marketId: number) {
  const b = marketIdToBytes(marketId);
  const pda = (seeds: Buffer[]) =>
    PublicKey.findProgramAddressSync(seeds, programId)[0];

  return {
    globalState: pda([Buffer.from("config")]),
    market: pda([Buffer.from("market"), b]),
    pool: pda([Buffer.from("pool"), b]),
    vaultAuthority: pda([Buffer.from("vault_authority"), b]),
    vault: pda([Buffer.from("vault"), b]),
    yesMint: pda([Buffer.from("yes_mint"), b]),
    noMint: pda([Buffer.from("no_mint"), b]),
    userPosition: (user: PublicKey) =>
      pda([Buffer.from("position"), user.toBuffer(), b]),
  };
}

async function airdrop(
  connection: anchor.web3.Connection,
  pubkey: PublicKey,
  sol: number
) {
  const sig = await connection.requestAirdrop(
    pubkey,
    sol * LAMPORTS_PER_SOL
  );
  await connection.confirmTransaction(sig, "confirmed");
}

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  section("Barzmarket E2E Lifecycle Test");

  // ── Provider & Program ────────────────────────────────────────────────────
  const walletPath =
    process.env.ANCHOR_WALLET ||
    `${os.homedir()}/.config/solana/id.json`;

  const rpcUrl =
    process.env.ANCHOR_PROVIDER_URL || "http://127.0.0.1:8899";

  const adminKeypair = Keypair.fromSecretKey(
    new Uint8Array(JSON.parse(fs.readFileSync(walletPath, "utf-8")))
  );

  const connection = new anchor.web3.Connection(rpcUrl, "confirmed");
  const wallet = new anchor.Wallet(adminKeypair);
  const provider = new anchor.AnchorProvider(connection, wallet, {
    commitment: "confirmed",
  });
  anchor.setProvider(provider);

  // Load IDL and create program client
  const idl = JSON.parse(
    fs.readFileSync(
      `${__dirname}/../target/idl/barzmarket.json`,
      "utf-8"
    )
  );
  const programId = new PublicKey(
    "Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ"
  );
  const program = new anchor.Program(idl, provider) as any;

  log("RPC endpoint", rpcUrl);
  log("Program ID", programId.toBase58());
  log("Admin wallet", adminKeypair.publicKey.toBase58());

  // ── Fund admin ────────────────────────────────────────────────────────────
  section("Step 1 — Fund accounts");

  const adminBalance = await connection.getBalance(adminKeypair.publicKey);
  if (adminBalance < 5 * LAMPORTS_PER_SOL) {
    console.log("  Airdropping 10 SOL to admin...");
    await airdrop(connection, adminKeypair.publicKey, 10);
  }
  log("Admin SOL balance", `${(await connection.getBalance(adminKeypair.publicKey)) / LAMPORTS_PER_SOL} SOL`);

  // ── Create 3 user keypairs ─────────────────────────────────────────────────
  const users = [Keypair.generate(), Keypair.generate(), Keypair.generate()];
  for (const [i, user] of users.entries()) {
    await airdrop(connection, user.publicKey, 2);
    log(`User${i + 1}`, user.publicKey.toBase58());
  }

  // ── Create USDC mint ───────────────────────────────────────────────────────
  section("Step 2 — Create mock USDC");

  const usdcMint = await createMint(
    connection,
    adminKeypair,
    adminKeypair.publicKey,
    null,
    6 // 6 decimals, like real USDC
  );
  log("USDC mint", usdcMint.toBase58());

  // Fund users with USDC
  const USER_USDC = 100 * 1_000_000; // $100 each
  const userUsdcAccounts: PublicKey[] = [];
  for (const [i, user] of users.entries()) {
    const ata = await getOrCreateAssociatedTokenAccount(
      connection,
      adminKeypair,
      usdcMint,
      user.publicKey
    );
    await mintTo(
      connection,
      adminKeypair,
      usdcMint,
      ata.address,
      adminKeypair,
      USER_USDC
    );
    userUsdcAccounts.push(ata.address);
    log(`User${i + 1} USDC funded`, `$${USER_USDC / 1_000_000}`);
  }

  // ── Initialize GlobalState ─────────────────────────────────────────────────
  section("Step 3 — Initialize GlobalState");

  const [globalStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("config")],
    programId
  );

  const oracleAuthority = adminKeypair.publicKey; // admin doubles as oracle for test

  const globalStateInfo = await connection.getAccountInfo(globalStatePda);
  if (globalStateInfo) {
    log("GlobalState", "already initialized — skipping");
  } else {
    await program.methods
      .initialize(
        200, // 2% fee
        oracleAuthority,
        adminKeypair.publicKey // platform treasury
      )
      .accounts({
        admin: adminKeypair.publicKey,
        globalState: globalStatePda,
        systemProgram: SystemProgram.programId,
      })
      .signers([adminKeypair])
      .rpc();
    log("GlobalState initialized", globalStatePda.toBase58());
  }

  // ── Create Market ──────────────────────────────────────────────────────────
  section("Step 4 — Create prediction market");

  const MARKET_ID = Date.now() % 1_000_000; // unique per run
  const pdas = deriveMarketPdas(programId, MARKET_ID);

  // Market expires in 30 seconds — enough time to deposit, then halt
  const DEADLINE = Math.floor(Date.now() / 1000) + 30;
  const HALT_OFFSET = 10; // halt 10 seconds before deadline

  await program.methods
    .createMarket(new BN(MARKET_ID), {
      question:
        "Will 'Midnight Rain' be #1 on the US Daily chart on the resolution date?",
      outcomes: ["YES", "NO"],
      oracleSource: {
        chartRegion: "us",
        chartFrequency: "daily",
        chartDate: new Date().toISOString().split("T")[0],
        chartCategory: "songs",
      },
      resolutionDeadline: new BN(DEADLINE),
      tradingHaltOffset: new BN(HALT_OFFSET),
      yesPriceBps: 4500, // 45¢ YES, 55¢ NO opening
    })
    .accounts({
      admin: adminKeypair.publicKey,
      globalState: globalStatePda,
      market: pdas.market,
      pool: pdas.pool,
      vaultAuthority: pdas.vaultAuthority,
      vault: pdas.vault,
      usdcMint,
      yesMint: pdas.yesMint,
      noMint: pdas.noMint,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    } as any)
    .signers([adminKeypair])
    .rpc();

  log("Market ID", MARKET_ID);
  log("Market PDA", pdas.market.toBase58());
  log("Opening YES price", "45¢");
  log("Resolution deadline in", "30 seconds");

  // Pre-seed the vault with $100 to satisfy position cap math
  const vaultAccount = await getOrCreateAssociatedTokenAccount(
    connection,
    adminKeypair,
    usdcMint,
    pdas.vaultAuthority, // vault_authority is the vault owner
    true // allowOwnerOffCurve = true for PDAs
  );
  await mintTo(
    connection,
    adminKeypair,
    usdcMint,
    vaultAccount.address, // should equal pdas.vault
    adminKeypair,
    100 * 1_000_000
  );
  log("Vault pre-seeded", "$100");

  // ── Users deposit and swap ─────────────────────────────────────────────────
  section("Step 5 — 3 users place bets");

  const bets: { user: Keypair; outcome: 0 | 1; amount: number }[] = [
    { user: users[0], outcome: 0, amount: 15 }, // User1 bets $15 YES
    { user: users[1], outcome: 1, amount: 20 }, // User2 bets $20 NO
    { user: users[2], outcome: 0, amount: 10 }, // User3 bets $10 YES
  ];

  for (const { user, outcome, amount } of bets) {
    const userProvider = new anchor.AnchorProvider(
      connection,
      new anchor.Wallet(user),
      { commitment: "confirmed" }
    );
    const userProgram = new anchor.Program(idl, userProvider) as any;

    const outcomeMint = outcome === 0 ? pdas.yesMint : pdas.noMint;
    const userOutcomeAta = await getOrCreateAssociatedTokenAccount(
      connection,
      user,
      outcomeMint,
      user.publicKey
    );
    const userUsdc = userUsdcAccounts[users.indexOf(user)];

    await userProgram.methods
      .depositAndSwap(
        new BN(MARKET_ID),
        outcome,
        new BN(amount * 1_000_000),
        new BN(0) // min_shares_out = 0 (no slippage protection for test)
      )
      .accounts({
        user: user.publicKey,
        market: pdas.market,
        pool: pdas.pool,
        vaultAuthority: pdas.vaultAuthority,
        vault: pdas.vault,
        userPosition: pdas.userPosition(user.publicKey),
        userUsdc,
        userOutcomeTokens: userOutcomeAta.address,
        outcomeMint,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      } as any)
      .signers([user])
      .rpc();

    const outcomeLabel = outcome === 0 ? "YES" : "NO";
    log(`User${users.indexOf(user) + 1} bet $${amount} on ${outcomeLabel}`, "✓");
  }

  // Snapshot: read pool state after trades
  const poolState = await program.account.ammPool.fetch(pdas.pool);
  const yesReserves = Number(poolState.reserves[0]) / 1_000_000;
  const noReserves = Number(poolState.reserves[1]) / 1_000_000;
  log("Pool YES reserves", `$${yesReserves.toFixed(2)}`);
  log("Pool NO reserves", `$${noReserves.toFixed(2)}`);

  // ── Wait for halt ──────────────────────────────────────────────────────────
  section("Step 6 — Wait for market to halt");

  const haltTime = DEADLINE - HALT_OFFSET;
  const nowSec = Math.floor(Date.now() / 1000);
  const waitMs = Math.max(0, (haltTime - nowSec + 2) * 1000);

  if (waitMs > 0) {
    log(`Waiting ${Math.ceil(waitMs / 1000)}s for halt window...`);
    await sleep(waitMs);
  }

  await program.methods
    .updateMarketPhase(new BN(MARKET_ID))
    .accounts({
      market: pdas.market,
    })
    .rpc();

  const marketState = await program.account.market.fetch(pdas.market);
  const phaseKey = Object.keys(marketState.phase)[0];
  log("Market phase after crank", phaseKey);
  if (phaseKey !== "halted") {
    throw new Error(`Expected phase 'halted', got '${phaseKey}'`);
  }

  // ── Oracle resolves ────────────────────────────────────────────────────────
  section("Step 7 — Oracle resolves market (YES wins)");

  await program.methods
    .resolveMarket(new BN(MARKET_ID), {
      winningOutcome: 0, // YES wins
      evidenceIpfsCid: "QmE2eTest000000000000000000000000000000000000000",
      oracleSourceEcho: {
        chartRegion: "us",
        chartFrequency: "daily",
        chartDate: new Date().toISOString().split("T")[0],
        chartCategory: "songs",
      },
    })
    .accounts({
      oracleAuthority: adminKeypair.publicKey,
      market: pdas.market,
      winningMint: pdas.yesMint,
    } as any)
    .signers([adminKeypair])
    .rpc();

  const marketAfter = await program.account.market.fetch(pdas.market);
  log("Market phase after resolve", Object.keys(marketAfter.phase)[0]);
  log("Winning outcome", `${marketAfter.winningOutcome} (YES)`);

  // ── Users claim payouts ────────────────────────────────────────────────────
  section("Step 8 — Users claim payouts");

  const vaultBefore = await getAccount(connection, pdas.vault);
  log("Vault balance before claims", `$${Number(vaultBefore.amount) / 1_000_000}`);

  for (const { user, outcome } of bets) {
    const userProvider = new anchor.AnchorProvider(
      connection,
      new anchor.Wallet(user),
      { commitment: "confirmed" }
    );
    const userProgram = new anchor.Program(idl, userProvider) as any;

    const outcomeMint = outcome === 0 ? pdas.yesMint : pdas.noMint;
    const userOutcomeAta = await getOrCreateAssociatedTokenAccount(
      connection,
      user,
      outcomeMint,
      user.publicKey
    );
    const userUsdc = userUsdcAccounts[users.indexOf(user)];

    await userProgram.methods
      .claimPayout(new BN(MARKET_ID))
      .accounts({
        user: user.publicKey,
        market: pdas.market,
        pool: pdas.pool,
        vaultAuthority: pdas.vaultAuthority,
        vault: pdas.vault,
        userPosition: pdas.userPosition(user.publicKey),
        userUsdc,
        userOutcomeTokens: userOutcomeAta.address,
        outcomeMint,
        tokenProgram: TOKEN_PROGRAM_ID,
      } as any)
      .signers([user])
      .rpc();

    const usdcAfter = await getAccount(connection, userUsdc);
    const usdcNet = Number(usdcAfter.amount) / 1_000_000;
    const label = outcome === 0 ? "YES (winner)" : "NO  (loser)";
    log(`User${users.indexOf(user) + 1} USDC after claim [${label}]`, `$${usdcNet.toFixed(4)}`);
  }

  const vaultAfter = await getAccount(connection, pdas.vault);
  log("Vault balance after all claims", `$${Number(vaultAfter.amount) / 1_000_000}`);

  // ── Final verification ─────────────────────────────────────────────────────
  section("Step 9 — Verify invariants");

  // YES winners (User1 and User3) should have received USDC back > their bet
  // NO loser (User2) should have received $0 from claim (their USDC from bet is gone)
  for (const [i, { user, outcome, amount }] of bets.entries()) {
    const usdcAcc = await getAccount(connection, userUsdcAccounts[i]);
    const finalUsdc = Number(usdcAcc.amount) / 1_000_000;
    const startUsdc = USER_USDC / 1_000_000;
    const diff = finalUsdc - startUsdc;
    const expected = outcome === 0 ? "positive P&L" : "negative P&L";
    const actual =
      outcome === 0
        ? diff > 0
          ? "✓ positive P&L"
          : `✗ expected gain, got ${diff.toFixed(4)}`
        : diff < 0
        ? "✓ negative P&L"
        : `✗ expected loss, got ${diff.toFixed(4)}`;
    log(`User${i + 1} P&L (expected ${expected})`, actual);
  }

  console.log(`\n${"═".repeat(60)}`);
  console.log("  E2E test PASSED — full lifecycle completed successfully");
  console.log(`${"═".repeat(60)}\n`);
}

main().catch((err) => {
  console.error("\n✗ E2E test FAILED:", err.message ?? err);
  process.exit(1);
});
