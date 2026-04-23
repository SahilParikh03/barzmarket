import * as anchor from '@coral-xyz/anchor';
import { Program, AnchorProvider } from '@coral-xyz/anchor';
import {
  Connection, Keypair, PublicKey, SystemProgram,
} from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID, getOrCreateAssociatedTokenAccount, mintTo, getAccount,
} from '@solana/spl-token';
import * as fs from 'fs';
import * as path from 'path';

const BN = anchor.BN;
const PROGRAM_ID = new PublicKey('Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ');
const USDC_MINT = new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');

async function main() {
  const marketId = process.argv[2];
  if (!marketId) {
    console.error('Usage: npx ts-node scripts/test-swap.ts <MARKET_ID>');
    process.exit(1);
  }
  const MARKET_ID = parseInt(marketId, 10);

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

  console.log('User:', adminKeypair.publicKey.toBase58());
  console.log('Market ID:', MARKET_ID);

  // Derive PDAs
  const marketIdBuf = Buffer.alloc(8);
  marketIdBuf.writeBigUInt64LE(BigInt(MARKET_ID));

  const [globalStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from('config')], PROGRAM_ID
  );
  const [marketPda] = PublicKey.findProgramAddressSync(
    [Buffer.from('market'), marketIdBuf], PROGRAM_ID
  );
  const [poolPda] = PublicKey.findProgramAddressSync(
    [Buffer.from('pool'), marketIdBuf], PROGRAM_ID
  );
  const [vaultAuthPda] = PublicKey.findProgramAddressSync(
    [Buffer.from('vault_authority'), marketIdBuf], PROGRAM_ID
  );
  const [vaultPda] = PublicKey.findProgramAddressSync(
    [Buffer.from('vault'), marketIdBuf], PROGRAM_ID
  );
  const [userPositionPda] = PublicKey.findProgramAddressSync(
    [Buffer.from('position'), adminKeypair.publicKey.toBuffer(), marketIdBuf], PROGRAM_ID
  );

  // Fetch market to get YES mint
  const marketAccount = await (program.account as any).market.fetch(marketPda);
  const yesMint: PublicKey = (marketAccount as any).outcomeMints[0];
  console.log('YES Mint:', yesMint.toBase58());

  // Ensure user has USDC -- mint 10 USDC if balance < 2
  const userUsdc = await getOrCreateAssociatedTokenAccount(
    connection, adminKeypair, USDC_MINT, adminKeypair.publicKey
  );
  console.log('User USDC ATA:', userUsdc.address.toBase58());

  if (userUsdc.amount < BigInt(2_000_000)) {
    console.log('Minting 10 USDC to user...');
    await mintTo(
      connection, adminKeypair, USDC_MINT,
      userUsdc.address, adminKeypair, 10_000_000
    );
    console.log('Minted 10 USDC');
  } else {
    console.log(`User USDC balance: ${Number(userUsdc.amount) / 1e6} USDC`);
  }

  // Get or create user's YES token ATA
  const userYes = await getOrCreateAssociatedTokenAccount(
    connection, adminKeypair, yesMint, adminKeypair.publicKey
  );
  console.log('User YES ATA:', userYes.address.toBase58());

  // deposit_and_swap: $1 on YES (outcome=0), no slippage check
  const USDC_AMOUNT = 1_000_000; // $1
  console.log(`\nSwapping $1 USDC for YES shares...`);

  const txSig = await (program.methods as any)
    .depositAndSwap(new BN(MARKET_ID), 0, new BN(USDC_AMOUNT), new BN(0))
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

  console.log('TX:', txSig);

  // Confirm
  const confirm = await connection.confirmTransaction(txSig, 'confirmed');
  if (confirm.value.err) {
    throw new Error(`TX failed: ${JSON.stringify(confirm.value.err)}`);
  }

  // Check position exists
  const posInfo = await connection.getAccountInfo(userPositionPda);
  if (!posInfo) throw new Error('UserPosition not found after swap!');
  console.log('UserPosition PDA exists:', userPositionPda.toBase58());

  // Check YES token balance
  const yesAccount = await getAccount(connection, userYes.address);
  console.log(`YES shares received: ${yesAccount.amount.toString()}`);

  console.log('\n=== SWAP SUCCESSFUL ===');
  console.log('Explorer:', `https://explorer.solana.com/tx/${txSig}?cluster=devnet`);
}

main().catch(err => {
  console.error('Swap failed:', err);
  process.exit(1);
});
