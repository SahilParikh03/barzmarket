import * as anchor from '@coral-xyz/anchor';
import { Program, AnchorProvider } from '@coral-xyz/anchor';
import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID, getOrCreateAssociatedTokenAccount, getAccount } from '@solana/spl-token';
import * as fs from 'fs';
import * as path from 'path';

const BN = anchor.BN;
const PROGRAM_ID   = new PublicKey('Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ');
const USDC_MINT    = new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
const NEW_TREASURY = new PublicKey('CkhJ3j2TDWH5evhtfZRSNKrcmVaZ4vcf9a1WKNkZhvdo');
const RPC_URL      = 'https://mainnet.helius-rpc.com/?api-key=9fc0ac85-b309-48c5-8a9f-6c7adfb2c219';

// The 5 sweepable pools identified by diagnostic (vault >= counter):
//   600967  counter=0.60  vault=30      (resolved, partially claimed)
//   841762  counter=0.20  vault=10      (resolved, partially claimed)
//   335025  counter=2.00  vault=100     (active)
//   623280  counter=0.40  vault=20      (resolved, partially claimed)
//   849308  counter=0.02  vault=1       (resolved, partially claimed)
const TARGET_IDS: bigint[] = [600967n, 841762n, 335025n, 623280n, 849308n];

const PER_POOL_DELAY_MS = 2000;

function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }

function fmtUsdc(raw: bigint | anchor.BN | number): string {
  const n = typeof raw === 'number' ? BigInt(raw)
    : typeof raw === 'bigint' ? raw
    : BigInt(raw.toString());
  const million = 1000000n;
  const sign = n < 0n ? '-' : '';
  const abs = n < 0n ? -n : n;
  const whole = abs / million;
  const frac = (abs % million).toString().padStart(6, '0');
  return `${sign}${whole}.${frac}`;
}

async function main() {
  const adminRaw = JSON.parse(fs.readFileSync(
    path.resolve(process.env.HOME!, '.config/solana/id.json'), 'utf-8'
  ));
  const adminKeypair = Keypair.fromSecretKey(new Uint8Array(adminRaw));

  const connection = new Connection(RPC_URL, 'confirmed');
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

  console.log('=== targeted sweep: only pools where vault >= counter ===');
  console.log(`Admin       : ${adminKeypair.publicKey.toBase58()}`);
  console.log(`NEW_TREASURY: ${NEW_TREASURY.toBase58()}`);
  console.log(`Targets     : ${TARGET_IDS.map(String).join(', ')}`);

  const [globalStatePda] = PublicKey.findProgramAddressSync([Buffer.from('config')], PROGRAM_ID);
  const gs: any = await (program.account as any).globalState.fetch(globalStatePda);
  if (!gs.admin.equals(adminKeypair.publicKey)) {
    console.error(`ABORT: globalState.admin mismatch.`);
    process.exit(1);
  }
  if (!gs.platformTreasury.equals(NEW_TREASURY)) {
    console.error(`ABORT: platformTreasury (${gs.platformTreasury.toBase58()}) is not NEW_TREASURY.`);
    process.exit(1);
  }

  const treasuryAta = await getOrCreateAssociatedTokenAccount(
    connection, adminKeypair, USDC_MINT, NEW_TREASURY, true,
  );
  console.log(`Treasury ATA: ${treasuryAta.address.toBase58()}`);

  const beforeAcct = await getAccount(connection, treasuryAta.address);
  const beforeBal = beforeAcct.amount;
  console.log(`Treasury USDC before: ${fmtUsdc(beforeBal)}\n`);

  type Result = { marketId: string; status: 'ok' | 'skipped' | 'fail'; sig?: string; amount: bigint; error?: string };
  const results: Result[] = [];

  for (let i = 0; i < TARGET_IDS.length; i++) {
    const id = TARGET_IDS[i];
    const idBN = new BN(id.toString());
    const idBuf = idBN.toArrayLike(Buffer, 'le', 8);

    const [marketPda] = PublicKey.findProgramAddressSync([Buffer.from('market'), idBuf], PROGRAM_ID);
    const [poolPda] = PublicKey.findProgramAddressSync([Buffer.from('pool'), idBuf], PROGRAM_ID);
    const [vaultAuthPda] = PublicKey.findProgramAddressSync([Buffer.from('vault_authority'), idBuf], PROGRAM_ID);
    const [vaultPda] = PublicKey.findProgramAddressSync([Buffer.from('vault'), idBuf], PROGRAM_ID);

    let pool: any, vault: any;
    try {
      pool = await (program.account as any).ammPool.fetch(poolPda);
      vault = await getAccount(connection, vaultPda);
    } catch (e) {
      console.log(`[${i+1}/${TARGET_IDS.length}] marketId=${id}: fetch failed (${(e as Error).message}). Skipping.`);
      results.push({ marketId: id.toString(), status: 'fail', amount: 0n, error: (e as Error).message });
      continue;
    }

    const treas = BigInt(pool.totalFeesTreasury.toString());
    const reso  = BigInt(pool.totalFeesResolution.toString());
    const counter = treas + reso;
    const vbal = vault.amount;

    const label = `[${i+1}/${TARGET_IDS.length}] marketId=${id}`;
    console.log(`${label}: counter=${fmtUsdc(counter)} vault=${fmtUsdc(vbal)}`);

    if (counter === 0n) {
      console.log(`  skipped: counter is 0`);
      results.push({ marketId: id.toString(), status: 'skipped', amount: 0n });
      continue;
    }
    if (vbal < counter) {
      console.log(`  SKIPPED: vault < counter (drained, would fail). Not attempting.`);
      results.push({ marketId: id.toString(), status: 'skipped', amount: counter, error: 'vault < counter' });
      continue;
    }

    try {
      const sig = await (program.methods as any)
        .withdrawFees(idBN)
        .accounts({
          admin: adminKeypair.publicKey,
          globalState: globalStatePda,
          market: marketPda,
          pool: poolPda,
          vaultAuthority: vaultAuthPda,
          vault: vaultPda,
          treasuryUsdc: treasuryAta.address,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([adminKeypair])
        .rpc();
      console.log(`  ok. moved ${fmtUsdc(counter)} USDC. tx=${sig}`);
      results.push({ marketId: id.toString(), status: 'ok', sig, amount: counter });
    } catch (err) {
      const msg = (err as Error).message ?? String(err);
      console.log(`  FAILED: ${msg.slice(0, 200)}`);
      results.push({ marketId: id.toString(), status: 'fail', amount: counter, error: msg });
    }

    if (i < TARGET_IDS.length - 1) await sleep(PER_POOL_DELAY_MS);
  }

  // Verify counters zeroed for OK pools
  console.log('\n--- post-sweep verification ---');
  for (const r of results) {
    if (r.status !== 'ok') continue;
    const idBN = new BN(r.marketId);
    const idBuf = idBN.toArrayLike(Buffer, 'le', 8);
    const [poolPda] = PublicKey.findProgramAddressSync([Buffer.from('pool'), idBuf], PROGRAM_ID);
    const pool: any = await (program.account as any).ammPool.fetch(poolPda);
    const t = BigInt(pool.totalFeesTreasury.toString());
    const r2 = BigInt(pool.totalFeesResolution.toString());
    if (t !== 0n || r2 !== 0n) {
      console.log(`  WARN marketId=${r.marketId}: counters not zero post-sweep (treas=${fmtUsdc(t)} reso=${fmtUsdc(r2)})`);
    } else {
      console.log(`  ok  marketId=${r.marketId}: counters zeroed`);
    }
  }

  const afterAcct = await getAccount(connection, treasuryAta.address);
  const afterBal = afterAcct.amount;
  const delta = afterBal - beforeBal;
  const expected = results.filter(x => x.status === 'ok').reduce((a, x) => a + x.amount, 0n);

  const okCount = results.filter(x => x.status === 'ok').length;
  const failCount = results.filter(x => x.status === 'fail').length;
  const skippedCount = results.filter(x => x.status === 'skipped').length;

  console.log('\n=== FINAL SUMMARY ===');
  console.log(`Pools attempted    : ${TARGET_IDS.length}`);
  console.log(`Pools swept (ok)   : ${okCount}`);
  console.log(`Pools failed       : ${failCount}`);
  console.log(`Pools skipped      : ${skippedCount}`);
  for (const r of results) {
    const tag = r.status === 'ok' ? 'ok ' : r.status === 'fail' ? 'FAIL' : 'skip';
    console.log(`  ${tag}  marketId=${r.marketId.padStart(8)}  amount=${fmtUsdc(r.amount).padStart(10)}  ${r.sig ? 'sig=' + r.sig.slice(0, 12) + '...' : (r.error ?? '')}`);
  }
  console.log(`\nUSDC moved this run    : ${fmtUsdc(delta)}`);
  console.log(`USDC expected to move  : ${fmtUsdc(expected)}`);
  console.log(`Dev wallet USDC before : ${fmtUsdc(beforeBal)}`);
  console.log(`Dev wallet USDC after  : ${fmtUsdc(afterBal)}`);

  if (delta !== expected) {
    console.error(`\nWARN: delta != expected. Investigate.`);
    process.exit(1);
  }
}

main().catch(err => { console.error('sweep failed:', err); process.exit(1); });
