import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { Barzmarket } from "../target/types/barzmarket";
import {
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  getAccount,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { SystemProgram } from "@solana/web3.js";
import { assert } from "chai";

// Helper: convert a numeric market_id to an 8-byte little-endian buffer (u64 LE)
function marketIdToBytes(id: number): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(id));
  return buf;
}

// Helper: derive all PDAs for a given market_id
function deriveMarketPdas(programId: anchor.web3.PublicKey, marketId: number) {
  const marketIdBuf = marketIdToBytes(marketId);

  const [globalStatePda] = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("config")],
    programId
  );
  const [marketPda] = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("market"), marketIdBuf],
    programId
  );
  const [poolPda] = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("pool"), marketIdBuf],
    programId
  );
  const [vaultAuthorityPda] = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("vault_authority"), marketIdBuf],
    programId
  );
  const [vaultPda] = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("vault"), marketIdBuf],
    programId
  );
  const [yesMintPda] = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("yes_mint"), marketIdBuf],
    programId
  );
  const [noMintPda] = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("no_mint"), marketIdBuf],
    programId
  );

  return {
    globalStatePda,
    marketPda,
    poolPda,
    vaultAuthorityPda,
    vaultPda,
    yesMintPda,
    noMintPda,
  };
}

describe("barzmarket", () => {
  // Configure the client to use the local cluster
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.Barzmarket as Program<Barzmarket>;

  // Keypairs used across tests
  const oracleKeypair = anchor.web3.Keypair.generate();
  const treasuryKeypair = anchor.web3.Keypair.generate();

  // Derive global state PDA once (shared across all tests)
  const [globalStatePda] = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("config")],
    program.programId
  );

  // USDC mint created once and reused
  let usdcMint: anchor.web3.PublicKey;

  // -------------------------------------------------------------------------
  // Test 1: Initialize global state
  // -------------------------------------------------------------------------
  it("initialize global state", async () => {
    await program.methods
      .initialize(
        200,                          // fee_bps: 2%
        oracleKeypair.publicKey,      // oracle_authority
        treasuryKeypair.publicKey     // platform_treasury
      )
      .accounts({
        admin: provider.wallet.publicKey,
        globalState: globalStatePda,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .rpc();

    const globalState = await program.account.globalState.fetch(globalStatePda);

    assert.ok(
      globalState.admin.equals(provider.wallet.publicKey),
      "admin should be provider wallet"
    );
    assert.equal(globalState.feeBps, 200, "feeBps should be 200");
    assert.equal(globalState.paused, false, "paused should be false");
    assert.ok(
      globalState.oracleAuthority.equals(oracleKeypair.publicKey),
      "oracleAuthority should match"
    );
    assert.ok(
      globalState.platformTreasury.equals(treasuryKeypair.publicKey),
      "platformTreasury should match"
    );

    console.log("Global state initialized at:", globalStatePda.toBase58());
  });

  // -------------------------------------------------------------------------
  // Test 2: Create market (market_id = 1)
  // -------------------------------------------------------------------------
  it("create market", async () => {
    // Create a fake USDC mint owned by the provider wallet
    usdcMint = await createMint(
      provider.connection,
      (provider.wallet as anchor.Wallet).payer,  // payer/signer
      provider.wallet.publicKey,                  // mint authority
      null,                                       // freeze authority
      6                                           // decimals
    );
    console.log("USDC mint created:", usdcMint.toBase58());

    const MARKET_ID = 1;
    const { marketPda, poolPda, vaultAuthorityPda, vaultPda, yesMintPda, noMintPda } =
      deriveMarketPdas(program.programId, MARKET_ID);

    const resolutionDeadline = Math.floor(Date.now() / 1000) + 7200; // 2 hours from now

    await program.methods
      .createMarket(new anchor.BN(MARKET_ID), {
        question: "Will YES win?",
        outcomes: ["YES", "NO"],
        oracleSource: {
          chartRegion: "us",
          chartFrequency: "daily",
          chartDate: "2026-03-02",
          chartCategory: "songs",
        },
        resolutionDeadline: new anchor.BN(resolutionDeadline),
        tradingHaltOffset: new anchor.BN(3600),
        yesPriceBps: 5000,
      })
      .accounts({
        admin: provider.wallet.publicKey,
        globalState: globalStatePda,
        market: marketPda,
        pool: poolPda,
        vaultAuthority: vaultAuthorityPda,
        vault: vaultPda,
        usdcMint: usdcMint,
        yesMint: yesMintPda,
        noMint: noMintPda,
        tokenProgram: anchor.utils.token.TOKEN_PROGRAM_ID,
        systemProgram: anchor.web3.SystemProgram.programId,
        rent: anchor.web3.SYSVAR_RENT_PUBKEY,
      })
      .rpc();

    // Fetch and assert market account
    const market = await program.account.market.fetch(marketPda);
    assert.equal(market.marketId.toNumber(), MARKET_ID, "marketId should be 1");
    assert.equal(market.question, "Will YES win?", "question should match");
    assert.deepEqual(market.outcomes, ["YES", "NO"], "outcomes should match");
    assert.ok("active" in market.phase, "market phase should be Active");
    assert.equal(
      market.resolutionDeadline.toNumber(),
      resolutionDeadline,
      "resolutionDeadline should match"
    );
    assert.equal(
      market.tradingHaltOffset.toNumber(),
      3600,
      "tradingHaltOffset should be 3600"
    );
    assert.ok(
      market.authority.equals(provider.wallet.publicKey),
      "authority should be admin"
    );

    // Fetch and assert AMM pool account
    const pool = await program.account.ammPool.fetch(poolPda);
    // With yesPriceBps = 5000 (50 cents):
    //   yes_offset = 1_000_000_000 * (10000 - 5000) / 10000 = 500_000_000
    //   no_offset  = 1_000_000_000 * 5000 / 10000            = 500_000_000
    assert.equal(
      pool.virtualOffsets[0].toNumber(),
      500_000_000,
      "yes virtual offset should be 500M"
    );
    assert.equal(
      pool.virtualOffsets[1].toNumber(),
      500_000_000,
      "no virtual offset should be 500M"
    );

    console.log("Market created at:", marketPda.toBase58());
    console.log("AMM pool created at:", poolPda.toBase58());
  });

  // -------------------------------------------------------------------------
  // Test 3: update_market_phase fails before halt deadline
  // -------------------------------------------------------------------------
  it("update_market_phase fails before deadline", async () => {
    const MARKET_ID = 1;
    const { marketPda } = deriveMarketPdas(program.programId, MARKET_ID);

    let failed = false;
    try {
      await program.methods
        .updateMarketPhase(new anchor.BN(MARKET_ID))
        .accounts({
          market: marketPda,
        })
        .rpc();
    } catch (e: any) {
      failed = true;
      const errStr = e.toString();
      assert.ok(
        errStr.includes("InvalidPhaseTransition") ||
          errStr.includes("invalidPhaseTransition") ||
          errStr.includes("6012"),
        `Expected InvalidPhaseTransition error, got: ${errStr}`
      );
    }

    assert.ok(failed, "update_market_phase should have failed before halt time");
    console.log("update_market_phase correctly rejected before deadline");
  });

  // -------------------------------------------------------------------------
  // Test 4: resolve_market fails with wrong oracle signer
  // -------------------------------------------------------------------------
  it("resolve_market fails with wrong oracle signer", async () => {
    // We'll use a second market with a very short deadline so it's in Halted state.
    // But for this test we just need to confirm the oracle authority check fires.
    // We'll attempt resolve on market_id=1 which is still Active — the oracle
    // check (UnauthorizedOracle) fires before the phase check in the program code.
    const MARKET_ID = 1;
    const { marketPda } = deriveMarketPdas(program.programId, MARKET_ID);

    const wrongOracle = anchor.web3.Keypair.generate();

    // Airdrop SOL to wrong oracle so it can sign
    const airdropSig = await provider.connection.requestAirdrop(
      wrongOracle.publicKey,
      anchor.web3.LAMPORTS_PER_SOL
    );
    await provider.connection.confirmTransaction(airdropSig);

    let failed = false;
    try {
      await program.methods
        .resolveMarket(new anchor.BN(MARKET_ID), {
          marketId: new anchor.BN(MARKET_ID),
          winningOutcome: 0,
          evidenceIpfs: "QmFakeHash",
          chartRegion: "us",
          chartFrequency: "daily",
          chartDate: "2026-03-02",
          chartCategory: "songs",
        })
        .accounts({
          oracle: wrongOracle.publicKey,
          globalState: globalStatePda,
          market: marketPda,
          winningMint: yesMintPda,
        })
        .signers([wrongOracle])
        .rpc();
    } catch (e: any) {
      failed = true;
      const errStr = e.toString();
      assert.ok(
        errStr.includes("UnauthorizedOracle") ||
          errStr.includes("unauthorizedOracle") ||
          errStr.includes("6006"),
        `Expected UnauthorizedOracle error, got: ${errStr}`
      );
    }

    assert.ok(failed, "resolve_market should have failed with wrong oracle");
    console.log("resolve_market correctly rejected wrong oracle signer");
  });

  // -------------------------------------------------------------------------
  // Test 5: Full lifecycle — create short-deadline market, halt, then resolve
  //
  //  market_id = 2
  //  resolution_deadline = now + 12  (12 seconds from now)
  //  trading_halt_offset = 8         (halt at: now + 12 - 8 = now + 4)
  //
  //  Steps:
  //   1. Create the market
  //   2. Sleep 5 seconds  → past halt_time (now+4) but before deadline (now+12)
  //   3. update_market_phase → succeeds, phase becomes Halted
  //   4. Sleep 8 more seconds → past deadline (now+12)
  //   5. resolve_market with correct oracle → succeeds, phase becomes Resolved
  // -------------------------------------------------------------------------
  it("resolve_market succeeds with correct oracle after manual halt", async () => {
    const MARKET_ID = 2;
    const { marketPda, poolPda, vaultAuthorityPda, vaultPda, yesMintPda, noMintPda } =
      deriveMarketPdas(program.programId, MARKET_ID);

    const now = Math.floor(Date.now() / 1000);
    const resolutionDeadline = now + 12;   // 12 seconds from now
    const tradingHaltOffset = 8;           // halt at now+4 (12 - 8 = 4 seconds from now)

    // Create market_id=2 with a short-fuse deadline
    await program.methods
      .createMarket(new anchor.BN(MARKET_ID), {
        question: "Will YES win quickly?",
        outcomes: ["YES", "NO"],
        oracleSource: {
          chartRegion: "us",
          chartFrequency: "daily",
          chartDate: "2026-03-02",
          chartCategory: "songs",
        },
        resolutionDeadline: new anchor.BN(resolutionDeadline),
        tradingHaltOffset: new anchor.BN(tradingHaltOffset),
        yesPriceBps: 5000,
      })
      .accounts({
        admin: provider.wallet.publicKey,
        globalState: globalStatePda,
        market: marketPda,
        pool: poolPda,
        vaultAuthority: vaultAuthorityPda,
        vault: vaultPda,
        usdcMint: usdcMint,
        yesMint: yesMintPda,
        noMint: noMintPda,
        tokenProgram: anchor.utils.token.TOKEN_PROGRAM_ID,
        systemProgram: anchor.web3.SystemProgram.programId,
        rent: anchor.web3.SYSVAR_RENT_PUBKEY,
      })
      .rpc();

    console.log("Short-deadline market (id=2) created. Waiting 5s for halt window...");
    // Sleep 5 seconds — now past halt_time (now+4), still before deadline (now+12)
    await new Promise((r) => setTimeout(r, 5000));

    // update_market_phase should now succeed (we're past halt_time)
    await program.methods
      .updateMarketPhase(new anchor.BN(MARKET_ID))
      .accounts({
        market: marketPda,
      })
      .rpc();

    const marketAfterHalt = await program.account.market.fetch(marketPda);
    assert.ok(
      "halted" in marketAfterHalt.phase,
      "market phase should be Halted after update_market_phase"
    );
    console.log("Market halted successfully. Waiting 8s for resolution deadline...");

    // Sleep 8 more seconds — now past deadline (now+12)
    await new Promise((r) => setTimeout(r, 8000));

    // resolve_market with the correct oracle signer
    await program.methods
      .resolveMarket(new anchor.BN(MARKET_ID), {
        marketId: new anchor.BN(MARKET_ID),
        winningOutcome: 0,              // YES wins
        evidenceIpfs: "QmRealEvidence",
        chartRegion: "us",
        chartFrequency: "daily",
        chartDate: "2026-03-02",
        chartCategory: "songs",
      })
      .accounts({
        oracle: oracleKeypair.publicKey,
        globalState: globalStatePda,
        market: marketPda,
        winningMint: yesMintPda,
      })
      .signers([oracleKeypair])
      .rpc();

    const resolvedMarket = await program.account.market.fetch(marketPda);
    assert.ok(
      "resolved" in resolvedMarket.phase,
      "market phase should be Resolved"
    );
    assert.equal(
      resolvedMarket.winningOutcome,
      0,
      "winning outcome should be 0 (YES)"
    );
    assert.equal(
      resolvedMarket.resolutionEvidenceIpfs,
      "QmRealEvidence",
      "evidence IPFS should be stored"
    );

    console.log("Market resolved successfully! Winning outcome:", resolvedMarket.winningOutcome);
  });

  // -------------------------------------------------------------------------
  // Phase 3 trading tests
  // -------------------------------------------------------------------------

  // Shared state for Phase 3 tests (market_id = 3)
  const MARKET_ID_3 = 3;
  let userB: anchor.web3.Keypair;
  let userAUsdcAccount: anchor.web3.PublicKey;
  let userBUsdcAccount: anchor.web3.PublicKey;
  let userAYesAccount: anchor.web3.PublicKey;
  let userANoAccount: anchor.web3.PublicKey;
  let userBYesAccount: anchor.web3.PublicKey;
  let userBNoAccount: anchor.web3.PublicKey;

  // PDAs for market_id=3
  const market3IdBuf = marketIdToBytes(MARKET_ID_3);
  const [marketPda3] = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("market"), market3IdBuf],
    program.programId
  );
  const [poolPda3] = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("pool"), market3IdBuf],
    program.programId
  );
  const [vaultAuthPda3] = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("vault_authority"), market3IdBuf],
    program.programId
  );
  const [vaultPda3] = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("vault"), market3IdBuf],
    program.programId
  );
  const [yesMintPda3] = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("yes_mint"), market3IdBuf],
    program.programId
  );
  const [noMintPda3] = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("no_mint"), market3IdBuf],
    program.programId
  );
  const [userAPositionPda3] = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("position"), provider.wallet.publicKey.toBuffer(), market3IdBuf],
    program.programId
  );

  // -------------------------------------------------------------------------
  // Phase 3 setup: create market_id=3 and fund users
  // -------------------------------------------------------------------------
  it("Phase 3: setup — create market_id=3 and fund users", async () => {
    // Create market_id=3
    const resolutionDeadline3 = Math.floor(Date.now() / 1000) + 7200;
    await program.methods
      .createMarket(new anchor.BN(MARKET_ID_3), {
        question: "Will YES win on market 3?",
        outcomes: ["YES", "NO"],
        oracleSource: {
          chartRegion: "us",
          chartFrequency: "daily",
          chartDate: "2026-03-02",
          chartCategory: "songs",
        },
        resolutionDeadline: new anchor.BN(resolutionDeadline3),
        tradingHaltOffset: new anchor.BN(3600),
        yesPriceBps: 5000,
      })
      .accounts({
        admin: provider.wallet.publicKey,
        globalState: globalStatePda,
        market: marketPda3,
        pool: poolPda3,
        vaultAuthority: vaultAuthPda3,
        vault: vaultPda3,
        usdcMint: usdcMint,
        yesMint: yesMintPda3,
        noMint: noMintPda3,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
        rent: anchor.web3.SYSVAR_RENT_PUBKEY,
      })
      .rpc();
    console.log("Market_id=3 created at:", marketPda3.toBase58());

    // Create userB keypair and airdrop 2 SOL
    userB = anchor.web3.Keypair.generate();
    const airdropSig = await provider.connection.requestAirdrop(
      userB.publicKey,
      2 * anchor.web3.LAMPORTS_PER_SOL
    );
    await provider.connection.confirmTransaction(airdropSig);
    console.log("userB created and funded:", userB.publicKey.toBase58());

    // Get or create userA USDC ATA and mint $100
    const userAUsdcAta = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      (provider.wallet as anchor.Wallet).payer,
      usdcMint,
      provider.wallet.publicKey
    );
    userAUsdcAccount = userAUsdcAta.address;
    await mintTo(
      provider.connection,
      (provider.wallet as anchor.Wallet).payer,
      usdcMint,
      userAUsdcAccount,
      provider.wallet.publicKey,
      100_000_000  // $100
    );
    console.log("Minted $100 USDC to userA:", userAUsdcAccount.toBase58());

    // Get or create userB USDC ATA and mint $100
    const userBUsdcAta = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      (provider.wallet as anchor.Wallet).payer,
      usdcMint,
      userB.publicKey
    );
    userBUsdcAccount = userBUsdcAta.address;
    await mintTo(
      provider.connection,
      (provider.wallet as anchor.Wallet).payer,
      usdcMint,
      userBUsdcAccount,
      provider.wallet.publicKey,
      100_000_000  // $100
    );
    console.log("Minted $100 USDC to userB:", userBUsdcAccount.toBase58());

    // Create YES/NO token accounts for userA
    const userAYesAta = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      (provider.wallet as anchor.Wallet).payer,
      yesMintPda3,
      provider.wallet.publicKey
    );
    userAYesAccount = userAYesAta.address;

    const userANoAta = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      (provider.wallet as anchor.Wallet).payer,
      noMintPda3,
      provider.wallet.publicKey
    );
    userANoAccount = userANoAta.address;

    // Create YES/NO token accounts for userB
    const userBYesAta = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      (provider.wallet as anchor.Wallet).payer,
      yesMintPda3,
      userB.publicKey
    );
    userBYesAccount = userBYesAta.address;

    const userBNoAta = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      (provider.wallet as anchor.Wallet).payer,
      noMintPda3,
      userB.publicKey
    );
    userBNoAccount = userBNoAta.address;

    console.log("All token accounts created for userA and userB");

    // Pre-seed the vault for market_id=3 to satisfy the 30% position cap.
    // The cap requires: cost_basis <= 30% of (vault_balance + usdc_amount).
    // Seeding with $100 means: for a $10 deposit, cap = 30% of ($100 + $10) = $33 > $10. Pass.
    // For $15 deposit after $10 is in vault: cap = 30% of ($110 + $15) = $37.50 > $15. Pass.
    await mintTo(
      provider.connection,
      (provider.wallet as anchor.Wallet).payer,
      usdcMint,
      vaultPda3,
      provider.wallet.publicKey,
      100_000_000  // seed vault with $100
    );
    console.log("Seeded market_id=3 vault with $100 USDC");
  });

  // -------------------------------------------------------------------------
  // Test 6: Phase 3: deposit_and_swap — user A buys YES
  // -------------------------------------------------------------------------
  it("Phase 3: deposit_and_swap — user A buys YES", async () => {
    await program.methods
      .depositAndSwap(
        new anchor.BN(MARKET_ID_3),
        0,                        // outcome: YES
        new anchor.BN(10_000_000), // $10
        new anchor.BN(0)           // no slippage check
      )
      .accounts({
        user: provider.wallet.publicKey,
        globalState: globalStatePda,
        market: marketPda3,
        pool: poolPda3,
        vaultAuthority: vaultAuthPda3,
        vault: vaultPda3,
        userPosition: userAPositionPda3,
        userUsdc: userAUsdcAccount,
        userOutcomeTokens: userAYesAccount,
        outcomeMint: yesMintPda3,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    // Assert userA received YES tokens
    const yesTokenAcct = await getAccount(provider.connection, userAYesAccount);
    assert.ok(
      yesTokenAcct.amount > BigInt(0),
      "userA should have received YES tokens"
    );
    console.log("userA YES token balance:", yesTokenAcct.amount.toString());

    // Assert userA position
    const userAPos = await program.account.userPosition.fetch(userAPositionPda3);
    assert.equal(
      userAPos.costBasis.toNumber(),
      10_000_000,
      "userA costBasis should be 10_000_000"
    );
    assert.ok(
      userAPos.shares[0] > 0,
      "userA YES shares should be > 0"
    );
    console.log("userA position shares[0] (YES):", userAPos.shares[0].toString());
    console.log("userA costBasis:", userAPos.costBasis.toNumber());
  });

  // -------------------------------------------------------------------------
  // Test 7: Phase 3: deposit_and_swap — user B buys NO
  // -------------------------------------------------------------------------
  it("Phase 3: deposit_and_swap — user B buys NO", async () => {
    const [userBPositionPda3] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("position"), userB.publicKey.toBuffer(), market3IdBuf],
      program.programId
    );

    await program.methods
      .depositAndSwap(
        new anchor.BN(MARKET_ID_3),
        1,                        // outcome: NO
        new anchor.BN(15_000_000), // $15
        new anchor.BN(0)           // no slippage check
      )
      .accounts({
        user: userB.publicKey,
        globalState: globalStatePda,
        market: marketPda3,
        pool: poolPda3,
        vaultAuthority: vaultAuthPda3,
        vault: vaultPda3,
        userPosition: userBPositionPda3,
        userUsdc: userBUsdcAccount,
        userOutcomeTokens: userBNoAccount,
        outcomeMint: noMintPda3,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([userB])
      .rpc();

    // Assert userB received NO tokens
    const noTokenAcct = await getAccount(provider.connection, userBNoAccount);
    assert.ok(
      noTokenAcct.amount > BigInt(0),
      "userB should have received NO tokens"
    );
    console.log("userB NO token balance:", noTokenAcct.amount.toString());

    // Assert userB position
    const userBPos = await program.account.userPosition.fetch(userBPositionPda3);
    assert.equal(
      userBPos.costBasis.toNumber(),
      15_000_000,
      "userB costBasis should be 15_000_000"
    );
    assert.ok(
      userBPos.shares[1] > 0,
      "userB NO shares should be > 0"
    );
    console.log("userB position shares[1] (NO):", userBPos.shares[1].toString());
    console.log("userB costBasis:", userBPos.costBasis.toNumber());
  });

  // -------------------------------------------------------------------------
  // Test 8: Phase 3: bet cap enforced
  // UserA tries to deposit $20 more (cost_basis would be $10+$20=$30 > $25 cap)
  // -------------------------------------------------------------------------
  it("Phase 3: bet cap enforced", async () => {
    let failed = false;
    try {
      await program.methods
        .depositAndSwap(
          new anchor.BN(MARKET_ID_3),
          0,                        // outcome: YES
          new anchor.BN(20_000_000), // $20 (would put userA at $30 total, over $25 cap)
          new anchor.BN(0)
        )
        .accounts({
          user: provider.wallet.publicKey,
          globalState: globalStatePda,
          market: marketPda3,
          pool: poolPda3,
          vaultAuthority: vaultAuthPda3,
          vault: vaultPda3,
          userPosition: userAPositionPda3,
          userUsdc: userAUsdcAccount,
          userOutcomeTokens: userAYesAccount,
          outcomeMint: yesMintPda3,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .rpc();
    } catch (e: any) {
      failed = true;
      const errStr = e.toString();
      assert.ok(
        errStr.includes("BetCapExceeded") ||
          errStr.includes("betCapExceeded") ||
          errStr.includes("6003"),
        `Expected BetCapExceeded error, got: ${errStr}`
      );
      console.log("Bet cap correctly enforced:", errStr.substring(0, 120));
    }
    assert.ok(failed, "deposit should have failed due to bet cap");
  });

  // -------------------------------------------------------------------------
  // Test 9: Phase 3: full claim cycle — YES wins
  //
  //   market_id = 4
  //   resolution_deadline = now + 12
  //   trading_halt_offset = 8  (halt at now+4)
  //
  //   userA buys YES, userB buys NO, market resolves YES wins.
  //   userA claims → receives USDC (> $10 since they win the pool).
  //   userB claims with YES mint (winning_mint) → succeeds, $0 payout.
  // -------------------------------------------------------------------------
  it("Phase 3: full claim cycle — YES wins", async () => {
    const MARKET_ID_4 = 4;
    const market4IdBuf = marketIdToBytes(MARKET_ID_4);

    // Derive PDAs for market_id=4
    const [marketPda4] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("market"), market4IdBuf],
      program.programId
    );
    const [poolPda4] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("pool"), market4IdBuf],
      program.programId
    );
    const [vaultAuthPda4] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("vault_authority"), market4IdBuf],
      program.programId
    );
    const [vaultPda4] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("vault"), market4IdBuf],
      program.programId
    );
    const [yesMintPda4] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("yes_mint"), market4IdBuf],
      program.programId
    );
    const [noMintPda4] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("no_mint"), market4IdBuf],
      program.programId
    );
    const [userAPositionPda4] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("position"), provider.wallet.publicKey.toBuffer(), market4IdBuf],
      program.programId
    );
    const [userBPositionPda4] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("position"), userB.publicKey.toBuffer(), market4IdBuf],
      program.programId
    );

    // --- Create market_id=4 with short deadline ---
    const now = Math.floor(Date.now() / 1000);
    const resolutionDeadline4 = now + 12;
    const tradingHaltOffset4 = 8; // halt at now+4

    await program.methods
      .createMarket(new anchor.BN(MARKET_ID_4), {
        question: "Will YES win on market 4?",
        outcomes: ["YES", "NO"],
        oracleSource: {
          chartRegion: "us",
          chartFrequency: "daily",
          chartDate: "2026-03-02",
          chartCategory: "songs",
        },
        resolutionDeadline: new anchor.BN(resolutionDeadline4),
        tradingHaltOffset: new anchor.BN(tradingHaltOffset4),
        yesPriceBps: 5000,
      })
      .accounts({
        admin: provider.wallet.publicKey,
        globalState: globalStatePda,
        market: marketPda4,
        pool: poolPda4,
        vaultAuthority: vaultAuthPda4,
        vault: vaultPda4,
        usdcMint: usdcMint,
        yesMint: yesMintPda4,
        noMint: noMintPda4,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
        rent: anchor.web3.SYSVAR_RENT_PUBKEY,
      })
      .rpc();
    console.log("Market_id=4 created (short deadline).");

    // Pre-seed the vault for market_id=4 to satisfy the 30% position cap.
    // Seeding $100: cap for $10 deposit = 30% of ($100 + $10) = $33 > $10. Pass.
    await mintTo(
      provider.connection,
      (provider.wallet as anchor.Wallet).payer,
      usdcMint,
      vaultPda4,
      provider.wallet.publicKey,
      100_000_000  // seed vault with $100
    );
    console.log("Seeded market_id=4 vault with $100 USDC");

    // --- Create token accounts for market_id=4 ---
    const userAYesAcct4 = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      (provider.wallet as anchor.Wallet).payer,
      yesMintPda4,
      provider.wallet.publicKey
    );
    const userANoAcct4 = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      (provider.wallet as anchor.Wallet).payer,
      noMintPda4,
      provider.wallet.publicKey
    );
    const userBYesAcct4 = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      (provider.wallet as anchor.Wallet).payer,
      yesMintPda4,
      userB.publicKey
    );
    const userBNoAcct4 = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      (provider.wallet as anchor.Wallet).payer,
      noMintPda4,
      userB.publicKey
    );

    // --- userA deposits $10 and buys YES on market 4 ---
    await program.methods
      .depositAndSwap(
        new anchor.BN(MARKET_ID_4),
        0,                        // YES
        new anchor.BN(10_000_000), // $10
        new anchor.BN(0)
      )
      .accounts({
        user: provider.wallet.publicKey,
        globalState: globalStatePda,
        market: marketPda4,
        pool: poolPda4,
        vaultAuthority: vaultAuthPda4,
        vault: vaultPda4,
        userPosition: userAPositionPda4,
        userUsdc: userAUsdcAccount,
        userOutcomeTokens: userAYesAcct4.address,
        outcomeMint: yesMintPda4,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    console.log("userA bought YES on market 4 ($10).");

    // --- userB deposits $10 and buys NO on market 4 ---
    await program.methods
      .depositAndSwap(
        new anchor.BN(MARKET_ID_4),
        1,                        // NO
        new anchor.BN(10_000_000), // $10
        new anchor.BN(0)
      )
      .accounts({
        user: userB.publicKey,
        globalState: globalStatePda,
        market: marketPda4,
        pool: poolPda4,
        vaultAuthority: vaultAuthPda4,
        vault: vaultPda4,
        userPosition: userBPositionPda4,
        userUsdc: userBUsdcAccount,
        userOutcomeTokens: userBNoAcct4.address,
        outcomeMint: noMintPda4,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([userB])
      .rpc();
    console.log("userB bought NO on market 4 ($10).");

    // Record userA USDC balance before claiming
    const userAUsdcBefore = await getAccount(provider.connection, userAUsdcAccount);
    console.log("userA USDC before claim:", userAUsdcBefore.amount.toString());

    // --- Wait 5 seconds to enter halt window ---
    console.log("Waiting 5s for halt window (market 4)...");
    await new Promise((r) => setTimeout(r, 5000));

    // --- Transition market to Halted ---
    await program.methods
      .updateMarketPhase(new anchor.BN(MARKET_ID_4))
      .accounts({
        market: marketPda4,
      })
      .rpc();

    const marketAfterHalt4 = await program.account.market.fetch(marketPda4);
    assert.ok(
      "halted" in marketAfterHalt4.phase,
      "market 4 should be Halted"
    );
    console.log("Market 4 halted. Waiting 8s for resolution deadline...");

    // --- Wait 8 more seconds to pass resolution deadline ---
    await new Promise((r) => setTimeout(r, 8000));

    // --- Resolve market 4: YES wins ---
    await program.methods
      .resolveMarket(new anchor.BN(MARKET_ID_4), {
        marketId: new anchor.BN(MARKET_ID_4),
        winningOutcome: 0, // YES wins
        evidenceIpfs: "QmYESWins",
        chartRegion: "us",
        chartFrequency: "daily",
        chartDate: "2026-03-02",
        chartCategory: "songs",
      })
      .accounts({
        oracle: oracleKeypair.publicKey,
        globalState: globalStatePda,
        market: marketPda4,
        winningMint: yesMintPda4,
      })
      .signers([oracleKeypair])
      .rpc();

    const resolvedMarket4 = await program.account.market.fetch(marketPda4);
    assert.ok("resolved" in resolvedMarket4.phase, "market 4 should be Resolved");
    assert.equal(resolvedMarket4.winningOutcome, 0, "winning outcome should be YES (0)");
    console.log("Market 4 resolved. YES wins!");

    // --- userB claims FIRST (loser: NO tokens, passes winning YES mint) ---
    // userB has 0 YES shares → payout = 0. Call succeeds as long as YES supply > 0
    // (userA still holds YES tokens at this point).
    const userBUsdcBeforeClaim = await getAccount(provider.connection, userBUsdcAccount);
    await program.methods
      .claimPayout(new anchor.BN(MARKET_ID_4))
      .accounts({
        user: userB.publicKey,
        globalState: globalStatePda,
        market: marketPda4,
        pool: poolPda4,
        vaultAuthority: vaultAuthPda4,
        vault: vaultPda4,
        userPosition: userBPositionPda4,
        userUsdc: userBUsdcAccount,
        winningMint: yesMintPda4,
        userWinningTokens: userBYesAcct4.address,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([userB])
      .rpc();

    // Assert userB USDC balance did NOT increase (loser gets $0)
    const userBUsdcAfter = await getAccount(provider.connection, userBUsdcAccount);
    assert.equal(
      userBUsdcAfter.amount,
      userBUsdcBeforeClaim.amount,
      `userB USDC should be unchanged (loser gets $0): before=${userBUsdcBeforeClaim.amount}, after=${userBUsdcAfter.amount}`
    );
    console.log("userB USDC after claim (loser):", userBUsdcAfter.amount.toString(), "(unchanged — no payout)");

    // Assert userB position is claimed
    const userBPos4 = await program.account.userPosition.fetch(userBPositionPda4);
    assert.ok(userBPos4.claimed, "userB position should be marked as claimed");

    // --- userA claims payout (winner: YES) ---
    await program.methods
      .claimPayout(new anchor.BN(MARKET_ID_4))
      .accounts({
        user: provider.wallet.publicKey,
        globalState: globalStatePda,
        market: marketPda4,
        pool: poolPda4,
        vaultAuthority: vaultAuthPda4,
        vault: vaultPda4,
        userPosition: userAPositionPda4,
        userUsdc: userAUsdcAccount,
        winningMint: yesMintPda4,
        userWinningTokens: userAYesAcct4.address,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();

    // Assert userA USDC balance increased
    const userAUsdcAfter = await getAccount(provider.connection, userAUsdcAccount);
    console.log("userA USDC after claim:", userAUsdcAfter.amount.toString());
    assert.ok(
      userAUsdcAfter.amount > userAUsdcBefore.amount,
      `userA USDC should have increased: before=${userAUsdcBefore.amount}, after=${userAUsdcAfter.amount}`
    );
    const payout = Number(userAUsdcAfter.amount) - Number(userAUsdcBefore.amount);
    console.log(`userA payout: ${payout} (${payout / 1_000_000} USDC)`);
    assert.ok(payout > 0, "userA payout should be > 0");

    // Assert userA position is claimed
    const userAPos4 = await program.account.userPosition.fetch(userAPositionPda4);
    assert.ok(userAPos4.claimed, "userA position should be marked as claimed");

    console.log("Full claim cycle complete: userA won, userB got $0.");
  });

  // -------------------------------------------------------------------------
  // Test A: Phase 4: update_config — non-admin cannot update
  // -------------------------------------------------------------------------
  it("Phase 4: update_config — non-admin cannot update", async () => {
    const nonAdmin = anchor.web3.Keypair.generate();

    // Airdrop SOL to nonAdmin so it can sign
    const airdropSig = await provider.connection.requestAirdrop(
      nonAdmin.publicKey,
      anchor.web3.LAMPORTS_PER_SOL
    );
    await provider.connection.confirmTransaction(airdropSig);

    let failed = false;
    try {
      await program.methods
        .updateConfig({
          newFeeBps: null,
          newOracleAuthority: null,
          newPlatformTreasury: null,
          newPaused: null,
        })
        .accounts({
          admin: nonAdmin.publicKey,
          globalState: globalStatePda,
        })
        .signers([nonAdmin])
        .rpc();
    } catch (e: any) {
      failed = true;
      const errStr = e.toString();
      assert.ok(
        errStr.includes("Unauthorized") ||
          errStr.includes("unauthorized") ||
          errStr.includes("6013") ||
          errStr.includes("ConstraintHasOne"),
        `Expected Unauthorized error, got: ${errStr}`
      );
      console.log("Non-admin correctly rejected:", errStr.substring(0, 120));
    }
    assert.ok(failed, "update_config should have failed for non-admin");
  });

  // -------------------------------------------------------------------------
  // Test B: Phase 4: update_config — admin can pause program
  // -------------------------------------------------------------------------
  it("Phase 4: update_config — admin can pause program", async () => {
    // Pause the program
    await program.methods
      .updateConfig({
        newFeeBps: null,
        newOracleAuthority: null,
        newPlatformTreasury: null,
        newPaused: true,
      })
      .accounts({
        admin: provider.wallet.publicKey,
        globalState: globalStatePda,
      })
      .rpc();

    const globalStatePaused = await program.account.globalState.fetch(globalStatePda);
    assert.equal(globalStatePaused.paused, true, "program should be paused");
    console.log("Program paused successfully");

    // Unpause so other tests are not broken
    await program.methods
      .updateConfig({
        newFeeBps: null,
        newOracleAuthority: null,
        newPlatformTreasury: null,
        newPaused: false,
      })
      .accounts({
        admin: provider.wallet.publicKey,
        globalState: globalStatePda,
      })
      .rpc();

    const globalStateUnpaused = await program.account.globalState.fetch(globalStatePda);
    assert.equal(globalStateUnpaused.paused, false, "program should be unpaused");
    console.log("Program unpaused successfully");
  });

  // -------------------------------------------------------------------------
  // Test C: Phase 4: emergency_refund — timelock prevents early call
  //
  // market_id=2 was halted in Test 5, then resolved. We cannot use it for
  // testing the EmergencyRefundTooEarly path since it is already Resolved.
  // Instead we create a new market (market_id=5), halt it immediately (using
  // a 0-second halt offset so halt_time = now), then call emergency_refund
  // right away — the 48-hour timelock must reject it.
  // -------------------------------------------------------------------------
  it("Phase 4: emergency_refund — timelock prevents early call", async () => {
    const MARKET_ID_5 = 5;
    const market5IdBuf = marketIdToBytes(MARKET_ID_5);

    const [marketPda5] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("market"), market5IdBuf],
      program.programId
    );
    const [poolPda5] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("pool"), market5IdBuf],
      program.programId
    );
    const [vaultAuthPda5] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("vault_authority"), market5IdBuf],
      program.programId
    );
    const [vaultPda5] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("vault"), market5IdBuf],
      program.programId
    );
    const [yesMintPda5] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("yes_mint"), market5IdBuf],
      program.programId
    );
    const [noMintPda5] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("no_mint"), market5IdBuf],
      program.programId
    );

    // Create market_id=5 with a very short deadline so we can halt it quickly
    // resolution_deadline = now + 8, trading_halt_offset = 7 → halt at now+1
    const now5 = Math.floor(Date.now() / 1000);
    await program.methods
      .createMarket(new anchor.BN(MARKET_ID_5), {
        question: "Emergency refund test market?",
        outcomes: ["YES", "NO"],
        oracleSource: {
          chartRegion: "us",
          chartFrequency: "daily",
          chartDate: "2026-03-02",
          chartCategory: "songs",
        },
        resolutionDeadline: new anchor.BN(now5 + 8),
        tradingHaltOffset: new anchor.BN(7),  // halt at now5+1
        yesPriceBps: 5000,
      })
      .accounts({
        admin: provider.wallet.publicKey,
        globalState: globalStatePda,
        market: marketPda5,
        pool: poolPda5,
        vaultAuthority: vaultAuthPda5,
        vault: vaultPda5,
        usdcMint: usdcMint,
        yesMint: yesMintPda5,
        noMint: noMintPda5,
        tokenProgram: anchor.utils.token.TOKEN_PROGRAM_ID,
        systemProgram: anchor.web3.SystemProgram.programId,
        rent: anchor.web3.SYSVAR_RENT_PUBKEY,
      })
      .rpc();
    console.log("Market_id=5 created for emergency refund test.");

    // Wait 2 seconds to pass halt time (now5+1)
    await new Promise((r) => setTimeout(r, 2000));

    // Transition market_id=5 to Halted
    await program.methods
      .updateMarketPhase(new anchor.BN(MARKET_ID_5))
      .accounts({
        market: marketPda5,
      })
      .rpc();

    const mkt5 = await program.account.market.fetch(marketPda5);
    assert.ok("halted" in mkt5.phase, "market_id=5 should be Halted");
    console.log("Market_id=5 halted. Attempting emergency_refund (should fail with timelock)...");

    // Attempt emergency_refund immediately — must fail with EmergencyRefundTooEarly
    let failed = false;
    try {
      await program.methods
        .emergencyRefund(new anchor.BN(MARKET_ID_5))
        .accounts({
          admin: provider.wallet.publicKey,
          globalState: globalStatePda,
          market: marketPda5,
        })
        .rpc();
    } catch (e: any) {
      failed = true;
      const errStr = e.toString();
      assert.ok(
        errStr.includes("EmergencyRefundTooEarly") ||
          errStr.includes("emergencyRefundTooEarly") ||
          errStr.includes("6011"),
        `Expected EmergencyRefundTooEarly error, got: ${errStr}`
      );
      console.log("Emergency refund correctly rejected by timelock:", errStr.substring(0, 120));
    }
    assert.ok(failed, "emergency_refund should have failed due to 48h timelock");
  });

  // =========================================================================
  // admin_void_market tests
  // =========================================================================

  // -------------------------------------------------------------------------
  // Test: Admin voids an Active market → phase becomes Refunded
  // -------------------------------------------------------------------------
  it("admin_void_market — voids Active market", async () => {
    const MARKET_ID_6 = 6;
    const mid = marketIdToBytes(MARKET_ID_6);
    const pdas = deriveMarketPdas(program.programId, MARKET_ID_6);

    const now = Math.floor(Date.now() / 1000);
    await program.methods
      .createMarket(new anchor.BN(MARKET_ID_6), {
        question: "Void test Active market?",
        outcomes: ["YES", "NO"],
        oracleSource: {
          chartRegion: "us",
          chartFrequency: "daily",
          chartDate: "2026-03-02",
          chartCategory: "songs",
        },
        resolutionDeadline: new anchor.BN(now + 7200),
        tradingHaltOffset: new anchor.BN(3600),
        yesPriceBps: 5000,
      })
      .accounts({
        admin: provider.wallet.publicKey,
        globalState: globalStatePda,
        market: pdas.marketPda,
        pool: pdas.poolPda,
        vaultAuthority: pdas.vaultAuthorityPda,
        vault: pdas.vaultPda,
        usdcMint: usdcMint,
        yesMint: pdas.yesMintPda,
        noMint: pdas.noMintPda,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
        rent: anchor.web3.SYSVAR_RENT_PUBKEY,
      })
      .rpc();

    // Confirm market is Active
    let mkt = await program.account.market.fetch(pdas.marketPda);
    assert.ok("active" in mkt.phase, "market should be Active before void");

    // Admin voids the Active market
    await program.methods
      .adminVoidMarket(new anchor.BN(MARKET_ID_6), "Artist removed song from streaming")
      .accounts({
        admin: provider.wallet.publicKey,
        globalState: globalStatePda,
        market: pdas.marketPda,
      })
      .rpc();

    mkt = await program.account.market.fetch(pdas.marketPda);
    assert.ok("refunded" in mkt.phase, "market should be Refunded after void");
    console.log("Active market voided successfully → Refunded");
  });

  // -------------------------------------------------------------------------
  // Test: Admin voids a Halted market → phase becomes Refunded (no timelock)
  // -------------------------------------------------------------------------
  it("admin_void_market — voids Halted market instantly (no timelock)", async () => {
    const MARKET_ID_7 = 7;
    const pdas = deriveMarketPdas(program.programId, MARKET_ID_7);

    const now = Math.floor(Date.now() / 1000);
    // halt at now+1
    await program.methods
      .createMarket(new anchor.BN(MARKET_ID_7), {
        question: "Void test Halted market?",
        outcomes: ["YES", "NO"],
        oracleSource: {
          chartRegion: "us",
          chartFrequency: "daily",
          chartDate: "2026-03-02",
          chartCategory: "songs",
        },
        resolutionDeadline: new anchor.BN(now + 8),
        tradingHaltOffset: new anchor.BN(7),
        yesPriceBps: 5000,
      })
      .accounts({
        admin: provider.wallet.publicKey,
        globalState: globalStatePda,
        market: pdas.marketPda,
        pool: pdas.poolPda,
        vaultAuthority: pdas.vaultAuthorityPda,
        vault: pdas.vaultPda,
        usdcMint: usdcMint,
        yesMint: pdas.yesMintPda,
        noMint: pdas.noMintPda,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
        rent: anchor.web3.SYSVAR_RENT_PUBKEY,
      })
      .rpc();

    // Wait for halt time
    await new Promise((r) => setTimeout(r, 2000));

    await program.methods
      .updateMarketPhase(new anchor.BN(MARKET_ID_7))
      .accounts({ market: pdas.marketPda })
      .rpc();

    let mkt = await program.account.market.fetch(pdas.marketPda);
    assert.ok("halted" in mkt.phase, "market should be Halted");

    // Admin voids instantly — no 48h wait required
    await program.methods
      .adminVoidMarket(new anchor.BN(MARKET_ID_7), "Oracle data unavailable")
      .accounts({
        admin: provider.wallet.publicKey,
        globalState: globalStatePda,
        market: pdas.marketPda,
      })
      .rpc();

    mkt = await program.account.market.fetch(pdas.marketPda);
    assert.ok("refunded" in mkt.phase, "market should be Refunded after void");
    console.log("Halted market voided instantly (no timelock) → Refunded");
  });

  // -------------------------------------------------------------------------
  // Test: Cannot void a Resolved market
  // -------------------------------------------------------------------------
  it("admin_void_market — fails on Resolved market", async () => {
    // market_id=2 was resolved in earlier test
    const MARKET_ID_2 = 2;
    const pdas = deriveMarketPdas(program.programId, MARKET_ID_2);

    let failed = false;
    try {
      await program.methods
        .adminVoidMarket(new anchor.BN(MARKET_ID_2), "Trying to void resolved")
        .accounts({
          admin: provider.wallet.publicKey,
          globalState: globalStatePda,
          market: pdas.marketPda,
        })
        .rpc();
    } catch (e: any) {
      failed = true;
      const errStr = e.toString();
      assert.ok(
        errStr.includes("MarketNotVoidable") ||
          errStr.includes("marketNotVoidable") ||
          errStr.includes("6018"),
        `Expected MarketNotVoidable error, got: ${errStr}`
      );
    }
    assert.ok(failed, "void should fail on Resolved market");
    console.log("Correctly rejected void on Resolved market");
  });

  // -------------------------------------------------------------------------
  // Test: Cannot void an already Refunded market
  // -------------------------------------------------------------------------
  it("admin_void_market — fails on already Refunded market", async () => {
    // market_id=6 was voided (Refunded) above
    const MARKET_ID_6 = 6;
    const pdas = deriveMarketPdas(program.programId, MARKET_ID_6);

    let failed = false;
    try {
      await program.methods
        .adminVoidMarket(new anchor.BN(MARKET_ID_6), "Double void attempt")
        .accounts({
          admin: provider.wallet.publicKey,
          globalState: globalStatePda,
          market: pdas.marketPda,
        })
        .rpc();
    } catch (e: any) {
      failed = true;
      const errStr = e.toString();
      assert.ok(
        errStr.includes("MarketNotVoidable") ||
          errStr.includes("marketNotVoidable") ||
          errStr.includes("6018"),
        `Expected MarketNotVoidable error, got: ${errStr}`
      );
    }
    assert.ok(failed, "void should fail on already Refunded market");
    console.log("Correctly rejected void on already Refunded market");
  });

  // -------------------------------------------------------------------------
  // Test: Non-admin cannot void a market
  // -------------------------------------------------------------------------
  it("admin_void_market — non-admin rejected", async () => {
    // market_id=1 is still Active
    const MARKET_ID_1 = 1;
    const pdas = deriveMarketPdas(program.programId, MARKET_ID_1);

    const nonAdmin = anchor.web3.Keypair.generate();
    const airdropSig = await provider.connection.requestAirdrop(
      nonAdmin.publicKey,
      anchor.web3.LAMPORTS_PER_SOL
    );
    await provider.connection.confirmTransaction(airdropSig);

    let failed = false;
    try {
      await program.methods
        .adminVoidMarket(new anchor.BN(MARKET_ID_1), "Non-admin attempt")
        .accounts({
          admin: nonAdmin.publicKey,
          globalState: globalStatePda,
          market: pdas.marketPda,
        })
        .signers([nonAdmin])
        .rpc();
    } catch (e: any) {
      failed = true;
      const errStr = e.toString();
      assert.ok(
        errStr.includes("Unauthorized") ||
          errStr.includes("unauthorized") ||
          errStr.includes("ConstraintHasOne") ||
          errStr.includes("6013"),
        `Expected Unauthorized error, got: ${errStr}`
      );
    }
    assert.ok(failed, "non-admin should not be able to void");
    console.log("Correctly rejected non-admin void attempt");
  });

  // -------------------------------------------------------------------------
  // Test: Void reason exceeds 200 chars
  // -------------------------------------------------------------------------
  it("admin_void_market — rejects reason > 200 chars", async () => {
    // market_id=1 is still Active
    const MARKET_ID_1 = 1;
    const pdas = deriveMarketPdas(program.programId, MARKET_ID_1);

    const longReason = "x".repeat(201);

    let failed = false;
    try {
      await program.methods
        .adminVoidMarket(new anchor.BN(MARKET_ID_1), longReason)
        .accounts({
          admin: provider.wallet.publicKey,
          globalState: globalStatePda,
          market: pdas.marketPda,
        })
        .rpc();
    } catch (e: any) {
      failed = true;
      const errStr = e.toString();
      assert.ok(
        errStr.includes("VoidReasonTooLong") ||
          errStr.includes("voidReasonTooLong") ||
          errStr.includes("6019"),
        `Expected VoidReasonTooLong error, got: ${errStr}`
      );
    }
    assert.ok(failed, "void should fail with reason > 200 chars");
    console.log("Correctly rejected void reason > 200 chars");
  });

  // -------------------------------------------------------------------------
  // Test: Full void + claim_refund flow — user gets cost_basis back
  // -------------------------------------------------------------------------
  it("admin_void_market — full void + claim_refund flow", async () => {
    const MARKET_ID_8 = 8;
    const mid = marketIdToBytes(MARKET_ID_8);
    const pdas = deriveMarketPdas(program.programId, MARKET_ID_8);

    const [userAPositionPda8] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("position"), provider.wallet.publicKey.toBuffer(), mid],
      program.programId
    );

    const now = Math.floor(Date.now() / 1000);
    await program.methods
      .createMarket(new anchor.BN(MARKET_ID_8), {
        question: "Void + refund test market?",
        outcomes: ["YES", "NO"],
        oracleSource: {
          chartRegion: "us",
          chartFrequency: "daily",
          chartDate: "2026-03-02",
          chartCategory: "songs",
        },
        resolutionDeadline: new anchor.BN(now + 7200),
        tradingHaltOffset: new anchor.BN(3600),
        yesPriceBps: 5000,
      })
      .accounts({
        admin: provider.wallet.publicKey,
        globalState: globalStatePda,
        market: pdas.marketPda,
        pool: pdas.poolPda,
        vaultAuthority: pdas.vaultAuthorityPda,
        vault: pdas.vaultPda,
        usdcMint: usdcMint,
        yesMint: pdas.yesMintPda,
        noMint: pdas.noMintPda,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
        rent: anchor.web3.SYSVAR_RENT_PUBKEY,
      })
      .rpc();

    // Seed vault
    await mintTo(
      provider.connection,
      (provider.wallet as anchor.Wallet).payer,
      usdcMint,
      pdas.vaultPda,
      provider.wallet.publicKey,
      100_000_000
    );

    // Create YES token account for userA
    const userAYesAcct8 = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      (provider.wallet as anchor.Wallet).payer,
      pdas.yesMintPda,
      provider.wallet.publicKey
    );

    // userA deposits $10 and buys YES
    await program.methods
      .depositAndSwap(
        new anchor.BN(MARKET_ID_8),
        0,
        new anchor.BN(10_000_000),
        new anchor.BN(0)
      )
      .accounts({
        user: provider.wallet.publicKey,
        globalState: globalStatePda,
        market: pdas.marketPda,
        pool: pdas.poolPda,
        vaultAuthority: pdas.vaultAuthorityPda,
        vault: pdas.vaultPda,
        userPosition: userAPositionPda8,
        userUsdc: userAUsdcAccount,
        userOutcomeTokens: userAYesAcct8.address,
        outcomeMint: pdas.yesMintPda,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    // Verify cost_basis
    const posBefore = await program.account.userPosition.fetch(userAPositionPda8);
    assert.equal(posBefore.costBasis.toNumber(), 10_000_000, "cost_basis should be $10");

    // Record USDC balance before refund
    const usdcBefore = await getAccount(provider.connection, userAUsdcAccount);

    // Admin voids the market
    await program.methods
      .adminVoidMarket(new anchor.BN(MARKET_ID_8), "Data source compromised")
      .accounts({
        admin: provider.wallet.publicKey,
        globalState: globalStatePda,
        market: pdas.marketPda,
      })
      .rpc();

    // User claims refund immediately
    await program.methods
      .claimRefund(new anchor.BN(MARKET_ID_8))
      .accounts({
        user: provider.wallet.publicKey,
        market: pdas.marketPda,
        pool: pdas.poolPda,
        vaultAuthority: pdas.vaultAuthorityPda,
        vault: pdas.vaultPda,
        userPosition: userAPositionPda8,
        userUsdc: userAUsdcAccount,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();

    // Verify refund: user got $10 back
    const usdcAfter = await getAccount(provider.connection, userAUsdcAccount);
    const refundAmount = Number(usdcAfter.amount) - Number(usdcBefore.amount);
    assert.equal(refundAmount, 10_000_000, "user should receive exactly $10 back");

    // Verify position is claimed and zeroed out
    const posAfter = await program.account.userPosition.fetch(userAPositionPda8);
    assert.ok(posAfter.claimed, "position should be marked claimed");
    assert.equal(posAfter.costBasis.toNumber(), 0, "cost_basis should be zeroed");
    assert.deepEqual(
      posAfter.shares.map((s: any) => s.toNumber ? s.toNumber() : Number(s)),
      [0, 0],
      "shares should be zeroed"
    );

    console.log("Full void + claim_refund flow: user got $10 back ✓");
  });
});
