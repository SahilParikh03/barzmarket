/**
 * Test 3 Step 6: Verify a UI-created market and attempt a $1 trade.
 * Usage: npx ts-node scripts/verify-and-trade.ts <MARKET_ID>
 */
import * as anchor from '@coral-xyz/anchor';
import { Program, AnchorProvider } from '@coral-xyz/anchor';
import { Connection, Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID, getOrCreateAssociatedTokenAccount, getAccount,
} from '@solana/spl-token';
import * as fs from 'fs';
import * as path from 'path';

const BN = anchor.BN;
const PROGRAM_ID = new PublicKey('Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ');
const USDC_MINT = new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
const GLOBAL_STATE = new PublicKey('4Zdbsi6ZuiWQsmh3WHnJo6NAnSJAN44uPaLyzXr4L4CG');

async function main() {
  const marketIdArg = process.argv[2];
  if (!marketIdArg) {
    console.error('Usage: npx ts-node scripts/verify-and-trade.ts <MARKET_ID>');
    process.exit(1);
  }
  const MARKET_ID = parseInt(marketIdArg, 10);

  const adminRaw = JSON.parse(fs.readFileSync(
    path.resolve(process.env.HOME!, '.config/solana/id.json'), 'utf-8'
  ));
  const adminKeypair = Keypair.fromSecretKey(new Uint8Array(adminRaw));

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

  // Derive market PDA from ID
  const marketIdBuf = Buffer.alloc(8);
  marketIdBuf.writeBigUInt64LE(BigInt(MARKET_ID));
  const [marketPda] = PublicKey.findProgramAddressSync([Buffer.from('market'), marketIdBuf], PROGRAM_ID);
  const [poolPda] = PublicKey.findProgramAddressSync([Buffer.from('pool'), marketIdBuf], PROGRAM_ID);
  const [vaultAuthPda] = PublicKey.findProgramAddressSync([Buffer.from('vault_authority'), marketIdBuf], PROGRAM_ID);
  const [vaultPda] = PublicKey.findProgramAddressSync([Buffer.from('vault'), marketIdBuf], PROGRAM_ID);
  const [yesMintPda] = PublicKey.findProgramAddressSync([Buffer.from('yes_mint'), marketIdBuf], PROGRAM_ID);
  const [noMintPda] = PublicKey.findProgramAddressSync([Buffer.from('no_mint'), marketIdBuf], PROGRAM_ID);
  const [userPositionPda] = PublicKey.findProgramAddressSync(
    [Buffer.from('position'), adminKeypair.publicKey.toBuffer(), marketIdBuf], PROGRAM_ID
  );

  console.log('=== STEP 1: Verify Market PDA Exists ===');
  console.log('Market ID:', MARKET_ID);
  console.log('Derived Market PDA:', marketPda.toBase58());

  const marketInfo = await connection.getAccountInfo(marketPda);
  if (!marketInfo) {
    console.error('FAIL: Market account not found on-chain!');
    process.exit(1);
  }
  console.log('Market account exists, size:', marketInfo.data.length, 'bytes');

  // Fetch and display market data
  const market = await (program.account as any).market.fetch(marketPda);
  console.log('\nMarket data:');
  console.log('  Question:', market.question);
  console.log('  Outcomes:', market.outcomes);
  console.log('  Phase:', Object.keys(market.phase)[0]);
  console.log('  Deadline:', new Date(market.resolutionDeadline.toNumber() * 1000).toISOString());
  console.log('  Oracle Source:', JSON.stringify(market.oracleSource));

  console.log('\n=== STEP 2: Debug Swap Diagnostic (11 accounts) ===');

  // Check all 11 accounts needed for deposit_and_swap
  const accounts = [
    { name: 'User (signer)', key: adminKeypair.publicKey },
    { name: 'GlobalState', key: GLOBAL_STATE },
    { name: 'Market', key: marketPda },
    { name: 'Pool', key: poolPda },
    { name: 'VaultAuthority', key: vaultAuthPda },
    { name: 'Vault', key: vaultPda },
    { name: 'UserPosition', key: userPositionPda },
    { name: 'YesMint', key: yesMintPda },
    { name: 'NoMint', key: noMintPda },
  ];

  let allGood = true;
  for (const { name, key } of accounts) {
    const info = await connection.getAccountInfo(key);
    const status = info ? `OK (${info.data.length} bytes, owner: ${info.owner.toBase58().slice(0, 8)}...)` : 'NOT FOUND';
    if (!info && name !== 'UserPosition') allGood = false; // UserPosition is init_if_needed
    console.log(`  [${info ? 'OK' : name === 'UserPosition' ? 'INIT' : 'FAIL'}] ${name}: ${key.toBase58().slice(0, 20)}... ${status}`);
  }

  // Check user USDC ATA
  const userUsdc = await getOrCreateAssociatedTokenAccount(connection, adminKeypair, USDC_MINT, adminKeypair.publicKey);
  console.log(`  [OK] UserUSDC ATA: ${userUsdc.address.toBase58().slice(0, 20)}... balance: ${Number(userUsdc.amount) / 1e6} USDC`);

  // Check user YES token ATA
  const yesMint = market.outcomeMints[0];
  const userYes = await getOrCreateAssociatedTokenAccount(connection, adminKeypair, yesMint, adminKeypair.publicKey);
  console.log(`  [OK] UserYES ATA: ${userYes.address.toBase58().slice(0, 20)}... balance: ${Number(userYes.amount) / 1e6}`);

  if (!allGood) {
    console.error('\nFAIL: Some required accounts are missing!');
    process.exit(1);
  }

  console.log('\n=== STEP 3: Attempt $1 deposit_and_swap ===');
  const USDC_AMOUNT = 1_000_000; // $1

  try {
    const txSig = await (program.methods as any)
      .depositAndSwap(new BN(MARKET_ID), 0, new BN(USDC_AMOUNT), new BN(0))
      .accounts({
        user: adminKeypair.publicKey,
        globalState: GLOBAL_STATE,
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

    console.log('SUCCESS! TX:', txSig);
    console.log('Explorer:', `https://explorer.solana.com/tx/${txSig}?cluster=devnet`);

    // Verify position
    const position = await (program.account as any).userPosition.fetch(userPositionPda);
    console.log('Position shares:', position.shares.map((s: any) => s.toNumber()));

    const yesBalance = await getAccount(connection, userYes.address);
    console.log('YES token balance:', yesBalance.amount.toString());

    console.log('\n=== ALL CHECKS PASSED ===');
  } catch (err: any) {
    console.error('\nFAIL: Trade failed!');
    console.error('Error:', err.message);
    if (err.logs) {
      console.error('Program logs:');
      err.logs.forEach((log: string) => console.error('  ', log));
    }
    process.exit(1);
  }
}

main().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
