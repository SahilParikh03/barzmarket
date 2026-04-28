import * as anchor from '@coral-xyz/anchor';
import { Program, AnchorProvider } from '@coral-xyz/anchor';
import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import { getAccount } from '@solana/spl-token';
import * as fs from 'fs';
import * as path from 'path';

const BN = anchor.BN;

const PROGRAM_ID = new PublicKey('Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ');
const RPC_URL    = 'https://mainnet.helius-rpc.com/?api-key=9fc0ac85-b309-48c5-8a9f-6c7adfb2c219';

// failed: 456623, 938190, 147392, 627218, 871965
// success: 636630
const TARGET_IDS = [456623n, 938190n, 147392n, 627218n, 871965n, 636630n];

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
    path.resolve('/root/barz/barzmarket/target/idl/barzmarket.json'), 'utf-8'
  ));

  const wallet = {
    publicKey: adminKeypair.publicKey,
    signTransaction: async (tx: any) => { tx.sign(adminKeypair); return tx; },
    signAllTransactions: async (txs: any[]) => { txs.forEach(tx => tx.sign(adminKeypair)); return txs; },
  } as any;
  const provider = new AnchorProvider(connection, wallet, { commitment: 'confirmed' });
  const program = new Program(idl, provider);

  console.log('marketId       | phase     | treasFee  | resoFee   | sumCounter | vaultBal   | delta(vault-counter) | resCount(positions)');
  console.log('---------------+-----------+-----------+-----------+------------+------------+----------------------+--------------------');

  for (const id of TARGET_IDS) {
    const idBN = new BN(id.toString());
    const idBuf = idBN.toArrayLike(Buffer, 'le', 8);

    const [marketPda] = PublicKey.findProgramAddressSync(
      [Buffer.from('market'), idBuf], PROGRAM_ID,
    );
    const [poolPda] = PublicKey.findProgramAddressSync(
      [Buffer.from('pool'), idBuf], PROGRAM_ID,
    );
    const [vaultPda] = PublicKey.findProgramAddressSync(
      [Buffer.from('vault'), idBuf], PROGRAM_ID,
    );

    let market: any, pool: any, vault: any;
    try {
      market = await (program.account as any).market.fetch(marketPda);
      pool   = await (program.account as any).ammPool.fetch(poolPda);
      vault  = await getAccount(connection, vaultPda);
    } catch (e) {
      console.log(`${id.toString().padStart(14)} | FETCH FAILED: ${(e as Error).message}`);
      continue;
    }

    const phase = Object.keys(market.phase)[0];
    const treas = BigInt(pool.totalFeesTreasury.toString());
    const reso  = BigInt(pool.totalFeesResolution.toString());
    const sum   = treas + reso;
    const vbal  = vault.amount; // bigint
    const delta = vbal - sum;

    // Count user positions for this market (via getProgramAccounts memcmp on UserPosition.market field)
    // UserPosition layout: 8 disc + 32 user + 32 market...
    let positionCount = '?';
    try {
      const positions = await connection.getProgramAccounts(PROGRAM_ID, {
        commitment: 'confirmed',
        filters: [
          { memcmp: { offset: 8 + 32, bytes: marketPda.toBase58() } },
        ],
      });
      let cbTotal = 0n, claimedCount = 0, ys = 0n, ns = 0n, payTotal = 0n;
      for (const p of positions) {
        const d = p.account.data;
        if (d.length < 114) continue;
        const yes = d.readBigUInt64LE(72);
        const no = d.readBigUInt64LE(80);
        const cb = d.readBigUInt64LE(88);
        const claimed = d.readUInt8(104) === 1;
        let payout = 0n;
        try { payout = d.readBigUInt64LE(106); } catch {}
        ys += yes; ns += no; cbTotal += cb;
        if (claimed) claimedCount++;
        payTotal += payout;
      }
      positionCount = `${positions.length} (claimed=${claimedCount} cb=${fmtUsdc(cbTotal)} y=${ys} n=${ns} paid=${fmtUsdc(payTotal)})`;
    } catch (e) {
      positionCount = `err:${(e as Error).message.slice(0,30)}`;
    }

    console.log(
      `${id.toString().padStart(14)} | ${phase.padEnd(9)} | ${fmtUsdc(treas).padStart(9)} | ${fmtUsdc(reso).padStart(9)} | ${fmtUsdc(sum).padStart(10)} | ${fmtUsdc(vbal).padStart(10)} | ${fmtUsdc(delta).padStart(20)} | ${positionCount}`
    );
  }

  // Also check global state for fee_bps history — useful sanity
  const [gsPda] = PublicKey.findProgramAddressSync([Buffer.from('config')], PROGRAM_ID);
  const gs: any = await (program.account as any).globalState.fetch(gsPda);
  console.log(`\nglobalState.feeBps = ${gs.feeBps}`);
  console.log(`globalState.platformTreasury = ${gs.platformTreasury.toBase58()}`);
}

async function inspectMarketTxs(connection: Connection, marketId: bigint) {
  const idBuf = new BN(marketId.toString()).toArrayLike(Buffer, 'le', 8);
  const [vaultPda] = PublicKey.findProgramAddressSync([Buffer.from('vault'), idBuf], PROGRAM_ID);
  console.log(`\n=== Tx history for market ${marketId} vault ${vaultPda.toBase58()} ===`);
  const sigs = await connection.getSignaturesForAddress(vaultPda, { limit: 100 });
  console.log(`  ${sigs.length} signatures touching vault`);
  // Find claim_payout txs by inspecting logs (Instruction: ClaimPayout)
  let claimCount = 0;
  for (const s of sigs.slice(0, 30)) {
    const tx = await connection.getTransaction(s.signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
    if (!tx?.meta?.logMessages) continue;
    const logs = tx.meta.logMessages;
    const ix = logs.find(l => l.includes('Instruction:'));
    claimCount++;
    // Extract pre/post token balances of vault
    const vaultIdx = tx.transaction.message.staticAccountKeys?.findIndex(k => k.equals(vaultPda));
    const pre = tx.meta.preTokenBalances?.find(b => b.accountIndex === vaultIdx);
    const post = tx.meta.postTokenBalances?.find(b => b.accountIndex === vaultIdx);
    const preAmt = pre ? BigInt(pre.uiTokenAmount.amount) : null;
    const postAmt = post ? BigInt(post.uiTokenAmount.amount) : null;
    const transferred = preAmt !== null && postAmt !== null ? preAmt - postAmt : null;
    console.log(`  ${ix?.replace('Program log: ','') ?? '?'} sig=${s.signature.slice(0,12)}... slot=${tx.slot} vaultPre=${preAmt!==null?fmtUsdc(preAmt):'?'} vaultPost=${postAmt!==null?fmtUsdc(postAmt):'?'} delta=${transferred!==null?fmtUsdc(-transferred):'?'}`);
  }
  console.log(`  total claim txs scanned: ${claimCount}`);
}

async function inspectMintsAndPositions(marketId: bigint) {
  const adminRaw = JSON.parse(fs.readFileSync(path.resolve(process.env.HOME!, '.config/solana/id.json'), 'utf-8'));
  const adminKeypair = Keypair.fromSecretKey(new Uint8Array(adminRaw));
  const connection = new Connection(RPC_URL, 'confirmed');
  const idl = JSON.parse(fs.readFileSync(path.resolve('/root/barz/barzmarket/target/idl/barzmarket.json'), 'utf-8'));
  const wallet = { publicKey: adminKeypair.publicKey, signTransaction: async (tx: any) => { tx.sign(adminKeypair); return tx; }, signAllTransactions: async (txs: any[]) => { txs.forEach(tx => tx.sign(adminKeypair)); return txs; } } as any;
  const provider = new AnchorProvider(connection, wallet, { commitment: 'confirmed' });
  const program = new Program(idl, provider);

  const idBuf = new BN(marketId.toString()).toArrayLike(Buffer, 'le', 8);
  const [marketPda] = PublicKey.findProgramAddressSync([Buffer.from('market'), idBuf], PROGRAM_ID);
  const [yesMintPda] = PublicKey.findProgramAddressSync([Buffer.from('yes_mint'), idBuf], PROGRAM_ID);
  const [noMintPda] = PublicKey.findProgramAddressSync([Buffer.from('no_mint'), idBuf], PROGRAM_ID);

  const market: any = await (program.account as any).market.fetch(marketPda);
  const yesMint: any = await (program.account as any).mint?.fetch?.(yesMintPda).catch(() => null);
  // Use spl-token Mint
  const { getMint } = await import('@solana/spl-token');
  const yMint = await getMint(connection, yesMintPda);
  const nMint = await getMint(connection, noMintPda);

  console.log(`\n=== mints + positions for market ${marketId} ===`);
  console.log(`  winningOutcome: ${JSON.stringify(market.winningOutcome)}`);
  console.log(`  YES mint supply: ${yMint.supply} (${fmtUsdc(yMint.supply)})`);
  console.log(`  NO  mint supply: ${nMint.supply} (${fmtUsdc(nMint.supply)})`);

  const positions = await connection.getProgramAccounts(PROGRAM_ID, {
    commitment: 'confirmed',
    filters: [{ memcmp: { offset: 8 + 32, bytes: marketPda.toBase58() } }],
  });
  console.log(`  positions (${positions.length}):`);
  for (const p of positions) {
    const d = p.account.data;
    if (d.length < 114) continue;
    const user = new PublicKey(d.subarray(8, 40));
    const yes = d.readBigUInt64LE(72);
    const no = d.readBigUInt64LE(80);
    const cb = d.readBigUInt64LE(88);
    const claimed = d.readUInt8(104) === 1;
    let payout = 0n; try { payout = d.readBigUInt64LE(106); } catch {}
    console.log(`    user=${user.toBase58().slice(0,8)}... yes=${yes} no=${no} cb=${fmtUsdc(cb)} claimed=${claimed} paid=${fmtUsdc(payout)}`);
  }
}

async function fullPortfolio() {
  const adminRaw = JSON.parse(fs.readFileSync(path.resolve(process.env.HOME!, '.config/solana/id.json'), 'utf-8'));
  const adminKeypair = Keypair.fromSecretKey(new Uint8Array(adminRaw));
  const connection = new Connection(RPC_URL, 'confirmed');
  const idl = JSON.parse(fs.readFileSync(path.resolve('/root/barz/barzmarket/target/idl/barzmarket.json'), 'utf-8'));
  const wallet = { publicKey: adminKeypair.publicKey, signTransaction: async (tx: any) => { tx.sign(adminKeypair); return tx; }, signAllTransactions: async (txs: any[]) => { txs.forEach(tx => tx.sign(adminKeypair)); return txs; } } as any;
  const provider = new AnchorProvider(connection, wallet, { commitment: 'confirmed' });
  const program = new Program(idl, provider);

  const marketEntries = await (program.account as any).market.all();
  console.log(`\n=== Full audit of ${marketEntries.length} markets ===`);
  console.log('marketId    | phase    | counter   | vaultBal  | delta       | swept?');
  console.log('------------+----------+-----------+-----------+-------------+-------');

  let stuckFees = 0n, sweepable = 0n;
  for (const entry of marketEntries) {
    const account: any = entry.account;
    const marketId: anchor.BN = account.marketId;
    const idBuf = marketId.toArrayLike(Buffer, 'le', 8);
    const [poolPda] = PublicKey.findProgramAddressSync([Buffer.from('pool'), idBuf], PROGRAM_ID);
    const [vaultPda] = PublicKey.findProgramAddressSync([Buffer.from('vault'), idBuf], PROGRAM_ID);
    let pool: any, vault: any;
    try {
      pool = await (program.account as any).ammPool.fetch(poolPda);
      vault = await getAccount(connection, vaultPda);
    } catch { continue; }
    const phase = Object.keys(account.phase)[0];
    const treas = BigInt(pool.totalFeesTreasury.toString());
    const reso  = BigInt(pool.totalFeesResolution.toString());
    const sum = treas + reso;
    const vbal = vault.amount;
    const delta = vbal - sum;
    const sweepable_ = sum > 0n && vbal >= sum;
    if (sum > 0n) {
      if (sweepable_) sweepable += sum;
      else stuckFees += sum;
    }
    if (sum > 0n) {
      console.log(`${marketId.toString().padStart(11)} | ${phase.padEnd(8)} | ${fmtUsdc(sum).padStart(9)} | ${fmtUsdc(vbal).padStart(9)} | ${fmtUsdc(delta).padStart(11)} | ${sweepable_ ? 'YES' : 'NO (stuck)'}`);
    }
  }
  console.log(`\nSweepable now : ${fmtUsdc(sweepable)} USDC across pools where vault >= counter`);
  console.log(`Stuck         : ${fmtUsdc(stuckFees)} USDC across pools where vault < counter (drained by claim_payout bug)`);
}

main().then(async () => {
  const connection = new Connection(RPC_URL, 'confirmed');
  await fullPortfolio();
}).catch(e => { console.error(e); process.exit(1); });
