import * as anchor from '@coral-xyz/anchor';
import { Program, AnchorProvider } from '@coral-xyz/anchor';
import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID,
  getOrCreateAssociatedTokenAccount,
  getAccount,
} from '@solana/spl-token';
import * as fs from 'fs';
import * as path from 'path';
import * as readline from 'readline';

const BN = anchor.BN;

const PROGRAM_ID   = new PublicKey('Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ');
const USDC_MINT    = new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
const NEW_TREASURY = new PublicKey('CkhJ3j2TDWH5evhtfZRSNKrcmVaZ4vcf9a1WKNkZhvdo');
const RPC_URL      = 'https://mainnet.helius-rpc.com/?api-key=9fc0ac85-b309-48c5-8a9f-6c7adfb2c219';

const PER_POOL_DELAY_MS = 2000;

function prompt(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(question, ans => { rl.close(); resolve(ans); }));
}

function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }

function fmtUsdc(raw: anchor.BN | bigint | number): string {
  const n = typeof raw === 'number' ? BigInt(raw)
    : typeof raw === 'bigint' ? raw
    : BigInt(raw.toString());
  const million = BigInt(1000000);
  const whole = n / million;
  const frac = (n % million).toString().padStart(6, '0');
  return `${whole}.${frac}`;
}

function marketIdBuf(marketId: anchor.BN): Buffer {
  return marketId.toArrayLike(Buffer, 'le', 8);
}

async function main() {
  console.log('=== barzmarket fee sweep ===');
  console.log('Cluster RPC :', RPC_URL);
  console.log('Program     :', PROGRAM_ID.toBase58());
  console.log('USDC mint   :', USDC_MINT.toBase58());
  console.log('NEW_TREASURY:', NEW_TREASURY.toBase58());
  console.log('Starting in 5s — ctrl-C to abort if any of the above looks wrong.');
  await sleep(5000);

  // ---- Setup ----
  const adminRaw = JSON.parse(fs.readFileSync(
    path.resolve(process.env.HOME!, '.config/solana/id.json'), 'utf-8'
  ));
  const adminKeypair = Keypair.fromSecretKey(new Uint8Array(adminRaw));

  const connection = new Connection(RPC_URL, 'confirmed');

  const idlPath = path.resolve(__dirname, '../target/idl/barzmarket.json');
  const idl = JSON.parse(fs.readFileSync(idlPath, 'utf-8'));

  const wallet = {
    publicKey: adminKeypair.publicKey,
    signTransaction: async (tx: any) => { tx.sign(adminKeypair); return tx; },
    signAllTransactions: async (txs: any[]) => { txs.forEach(tx => tx.sign(adminKeypair)); return txs; },
  } as any;

  const provider = new AnchorProvider(connection, wallet, { commitment: 'confirmed' });
  const program = new Program(idl, provider);

  console.log('\nAdmin keypair (loaded):', adminKeypair.publicKey.toBase58());

  // ============================================================
  // PHASE 1 — read-only audit
  // ============================================================
  console.log('\n--- PHASE 1: audit (read-only) ---');

  const [globalStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from('config')],
    PROGRAM_ID,
  );

  const gs: any = await (program.account as any).globalState.fetch(globalStatePda);
  console.log('GlobalState PDA   :', globalStatePda.toBase58());
  console.log('  admin           :', gs.admin.toBase58());
  console.log('  oracleAuthority :', gs.oracleAuthority.toBase58());
  console.log('  platformTreasury:', gs.platformTreasury.toBase58());
  console.log('  feeBps          :', gs.feeBps);
  console.log('  paused          :', gs.paused);
  console.log('  bump            :', gs.bump);

  // Hard-stop checks BEFORE any writes.
  if (!gs.admin.equals(adminKeypair.publicKey)) {
    console.error(`\nABORT: globalState.admin (${gs.admin.toBase58()}) does not match the loaded keypair (${adminKeypair.publicKey.toBase58()}). This machine cannot sign admin instructions for this program.`);
    process.exit(1);
  }

  const treasuryIsKnown =
    gs.platformTreasury.equals(adminKeypair.publicKey) ||
    gs.platformTreasury.equals(NEW_TREASURY);
  if (!treasuryIsKnown) {
    console.error(`\nABORT: platformTreasury is ${gs.platformTreasury.toBase58()}, which is neither the admin keypair nor the configured NEW_TREASURY (${NEW_TREASURY.toBase58()}). Refusing to proceed — the operator should investigate before sweeping or repointing.`);
    process.exit(1);
  }

  if (gs.paused) {
    console.warn('\nWARN: globalState.paused === true. Admin instructions still work, but trades are halted.');
  }

  // Enumerate markets, then derive + fetch pools
  const marketEntries = await (program.account as any).market.all();
  console.log(`\nFound ${marketEntries.length} markets. Fetching pools...`);

  type PoolRow = {
    marketId: anchor.BN;
    marketPda: PublicKey;
    poolPda: PublicKey;
    vaultPda: PublicKey;
    vaultAuthPda: PublicKey;
    treasuryFees: anchor.BN;
    resolutionFees: anchor.BN;
    sum: anchor.BN;
  };

  const rows: PoolRow[] = [];
  for (const entry of marketEntries) {
    const account: any = entry.account;
    const marketId: anchor.BN = account.marketId;
    const idBuf = marketIdBuf(marketId);

    const [poolPda] = PublicKey.findProgramAddressSync(
      [Buffer.from('pool'), idBuf],
      PROGRAM_ID,
    );
    const [vaultAuthPda] = PublicKey.findProgramAddressSync(
      [Buffer.from('vault_authority'), idBuf],
      PROGRAM_ID,
    );
    const [vaultPda] = PublicKey.findProgramAddressSync(
      [Buffer.from('vault'), idBuf],
      PROGRAM_ID,
    );

    let pool: any;
    try {
      pool = await (program.account as any).ammPool.fetch(poolPda);
    } catch (err) {
      console.warn(`  marketId=${marketId.toString()}: pool fetch failed (skipping):`, (err as Error).message);
      continue;
    }

    const treasuryFees: anchor.BN = pool.totalFeesTreasury;
    const resolutionFees: anchor.BN = pool.totalFeesResolution;
    const sum = treasuryFees.add(resolutionFees);

    rows.push({
      marketId,
      marketPda: entry.publicKey,
      poolPda,
      vaultPda,
      vaultAuthPda,
      treasuryFees,
      resolutionFees,
      sum,
    });
  }

  rows.sort((a, b) => b.sum.cmp(a.sum));

  console.log('\nPer-pool fee balances:');
  console.log('  marketId           | treasury (USDC) | resolution (USDC) | sum (USDC)');
  console.log('  -------------------+-----------------+-------------------+------------');
  let grand = new BN(0);
  for (const r of rows) {
    console.log(
      `  ${r.marketId.toString().padStart(18)} | ${fmtUsdc(r.treasuryFees).padStart(15)} | ${fmtUsdc(r.resolutionFees).padStart(17)} | ${fmtUsdc(r.sum).padStart(10)}`
    );
    grand = grand.add(r.sum);
  }
  const nonZero = rows.filter(r => !r.sum.isZero());
  console.log(`\n  Pools with fees     : ${nonZero.length} / ${rows.length}`);
  console.log(`  Grand total to sweep: ${fmtUsdc(grand)} USDC`);

  if (grand.isZero()) {
    console.log('\nNothing to sweep. Exiting cleanly without changes.');
    return;
  }

  // ============================================================
  // PHASE 2 — repoint platform_treasury
  // ============================================================
  console.log('\n--- PHASE 2: repoint platform_treasury ---');
  console.log(`  Current : ${gs.platformTreasury.toBase58()}`);
  console.log(`  Target  : ${NEW_TREASURY.toBase58()}`);

  if (gs.platformTreasury.equals(NEW_TREASURY)) {
    console.log('  Already set to NEW_TREASURY. Skipping update_config.');
  } else {
    const ans1 = await prompt(`Type 'REPOINT' to call update_config: `);
    if (ans1.trim() !== 'REPOINT') {
      console.error('Confirmation not received. Aborting.');
      process.exit(1);
    }

    const updTx = await (program.methods as any)
      .updateConfig({
        newFeeBps: null,
        newOracleAuthority: null,
        newPlatformTreasury: NEW_TREASURY,
        newPaused: null,
      })
      .accounts({
        admin: adminKeypair.publicKey,
        globalState: globalStatePda,
      })
      .signers([adminKeypair])
      .rpc();
    console.log(`  update_config tx: ${updTx}`);

    const gs2: any = await (program.account as any).globalState.fetch(globalStatePda);
    if (!gs2.platformTreasury.equals(NEW_TREASURY)) {
      console.error(`  ABORT: post-update treasury is ${gs2.platformTreasury.toBase58()}, expected ${NEW_TREASURY.toBase58()}.`);
      process.exit(1);
    }
    console.log('  Verified. platformTreasury =', gs2.platformTreasury.toBase58());
  }

  // ============================================================
  // PHASE 3 — sweep fees
  // ============================================================
  console.log('\n--- PHASE 3: sweep fees ---');
  console.log(`  Pools to sweep: ${nonZero.length}`);
  console.log(`  Destination   : USDC ATA owned by ${NEW_TREASURY.toBase58()}`);

  const ans2 = await prompt(`Type 'SWEEP' to withdraw fees from ${nonZero.length} pool(s): `);
  if (ans2.trim() !== 'SWEEP') {
    console.error('Confirmation not received. Aborting (treasury is already repointed).');
    process.exit(1);
  }

  const treasuryAta = await getOrCreateAssociatedTokenAccount(
    connection,
    adminKeypair,
    USDC_MINT,
    NEW_TREASURY,
    true, // allowOwnerOffCurve = true is safe even for normal wallets
  );
  console.log(`  Dev wallet USDC ATA: ${treasuryAta.address.toBase58()}`);

  const beforeAcct = await getAccount(connection, treasuryAta.address);
  const beforeBal = beforeAcct.amount; // bigint
  console.log(`  ATA balance before: ${fmtUsdc(beforeBal)} USDC`);

  type SweepResult = { marketId: string; status: 'ok' | 'fail'; sig?: string; amount: anchor.BN; error?: string };
  const results: SweepResult[] = [];

  for (let i = 0; i < nonZero.length; i++) {
    const r = nonZero[i];
    const label = `[${i + 1}/${nonZero.length}] marketId=${r.marketId.toString()}`;
    console.log(`\n${label}: sweeping ${fmtUsdc(r.sum)} USDC...`);

    try {
      const sig = await (program.methods as any)
        .withdrawFees(r.marketId)
        .accounts({
          admin: adminKeypair.publicKey,
          globalState: globalStatePda,
          market: r.marketPda,
          pool: r.poolPda,
          vaultAuthority: r.vaultAuthPda,
          vault: r.vaultPda,
          treasuryUsdc: treasuryAta.address,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([adminKeypair])
        .rpc();
      console.log(`  ok. tx=${sig}`);
      results.push({ marketId: r.marketId.toString(), status: 'ok', sig, amount: r.sum });
    } catch (err) {
      const msg = (err as Error).message ?? String(err);
      console.error(`  FAILED: ${msg}`);
      results.push({ marketId: r.marketId.toString(), status: 'fail', amount: r.sum, error: msg });
    }

    if (i < nonZero.length - 1) {
      await sleep(PER_POOL_DELAY_MS);
    }
  }

  // ============================================================
  // PHASE 4 — verification & summary
  // ============================================================
  console.log('\n--- PHASE 4: verify & summarize ---');

  let postZeroFailures = 0;
  for (const r of nonZero) {
    const pool: any = await (program.account as any).ammPool.fetch(r.poolPda);
    const t: anchor.BN = pool.totalFeesTreasury;
    const res: anchor.BN = pool.totalFeesResolution;
    if (!t.isZero() || !res.isZero()) {
      postZeroFailures++;
      console.warn(`  marketId=${r.marketId.toString()}: counters not zero (treasury=${fmtUsdc(t)}, resolution=${fmtUsdc(res)})`);
    }
  }

  const afterAcct = await getAccount(connection, treasuryAta.address);
  const afterBal = afterAcct.amount;
  const delta = afterBal - beforeBal;

  const expectedDelta = results
    .filter(x => x.status === 'ok')
    .reduce((acc, x) => acc.add(x.amount), new BN(0));
  const expectedDeltaBigInt = BigInt(expectedDelta.toString());

  console.log(`\n  ATA balance before : ${fmtUsdc(beforeBal)} USDC`);
  console.log(`  ATA balance after  : ${fmtUsdc(afterBal)} USDC`);
  console.log(`  Delta              : ${fmtUsdc(delta)} USDC`);
  console.log(`  Expected delta     : ${fmtUsdc(expectedDeltaBigInt)} USDC`);

  const okCount = results.filter(x => x.status === 'ok').length;
  const failCount = results.filter(x => x.status === 'fail').length;

  console.log('\n=== FINAL SUMMARY ===');
  console.log(`  platformTreasury : ${NEW_TREASURY.toBase58()}`);
  console.log(`  Pools attempted  : ${nonZero.length}`);
  console.log(`  Pools succeeded  : ${okCount}`);
  console.log(`  Pools failed     : ${failCount}`);
  if (failCount > 0) {
    console.log('  Failed marketIds :', results.filter(x => x.status === 'fail').map(x => x.marketId).join(', '));
  }
  console.log(`  Total moved      : ${fmtUsdc(expectedDeltaBigInt)} USDC`);
  console.log(`  Dev wallet USDC  : ${fmtUsdc(afterBal)}`);

  const allGood = failCount === 0 && postZeroFailures === 0 && delta === expectedDeltaBigInt;
  if (!allGood) {
    console.error('\nVerification FAILED. See warnings above. Re-run to retry remaining pools.');
    process.exit(1);
  }
  console.log('\nAll pools swept and verified. Done.');
}

main().catch(err => {
  console.error('sweep-fees-to-dev failed:', err);
  process.exit(1);
});
