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

async function main() {
  const marketPubkeyStr = process.argv[2];
  const marketIdStr = process.argv[3];
  const outcomeStr = process.argv[4] || '0';
  const amountStr = process.argv[5] || '10000000'; // $10 default
  const keypairPath = process.argv[6] || path.resolve(process.env.HOME!, '.config/solana/id.json');

  if (!marketPubkeyStr || !marketIdStr) {
    console.error('Usage: npx ts-node scripts/test-trade.ts <MARKET_PDA> <MARKET_ID> <outcome> <amount_lamports> [keypair_path]');
    process.exit(1);
  }

  const marketPubkey = new PublicKey(marketPubkeyStr);
  const MARKET_ID = parseInt(marketIdStr, 10);
  const outcome = parseInt(outcomeStr, 10);
  const usdcAmount = parseInt(amountStr, 10);

  const userRaw = JSON.parse(fs.readFileSync(keypairPath, 'utf-8'));
  const userKeypair = Keypair.fromSecretKey(new Uint8Array(userRaw));

  const connection = new Connection('https://api.devnet.solana.com', 'confirmed');
  const idl = JSON.parse(fs.readFileSync(
    path.resolve(__dirname, '../target/idl/barzmarket.json'), 'utf-8'
  ));

  const wallet = {
    publicKey: userKeypair.publicKey,
    signTransaction: async (tx: any) => { tx.sign(userKeypair); return tx; },
    signAllTransactions: async (txs: any[]) => { txs.forEach(tx => tx.sign(userKeypair)); return txs; },
  } as any;

  const provider = new AnchorProvider(connection, wallet, { commitment: 'confirmed' });
  const program = new Program(idl, provider);

  console.log('User:', userKeypair.publicKey.toBase58());
  console.log('Market PDA:', marketPubkey.toBase58());
  console.log('Market ID:', MARKET_ID);
  console.log('Outcome:', outcome);
  console.log('Amount:', usdcAmount / 1e6, 'USDC');

  // Derive PDAs
  const marketIdBuf = Buffer.alloc(8);
  marketIdBuf.writeBigUInt64LE(BigInt(MARKET_ID));

  const [globalStatePda] = PublicKey.findProgramAddressSync([Buffer.from('config')], PROGRAM_ID);
  const [poolPda] = PublicKey.findProgramAddressSync([Buffer.from('pool'), marketIdBuf], PROGRAM_ID);
  const [vaultAuthPda] = PublicKey.findProgramAddressSync([Buffer.from('vault_authority'), marketIdBuf], PROGRAM_ID);
  const [vaultPda] = PublicKey.findProgramAddressSync([Buffer.from('vault'), marketIdBuf], PROGRAM_ID);
  const [userPositionPda] = PublicKey.findProgramAddressSync(
    [Buffer.from('position'), userKeypair.publicKey.toBuffer(), marketIdBuf], PROGRAM_ID
  );

  // Fetch market for mints
  const market = await (program.account as any).market.fetch(marketPubkey);
  const outcomeMint: PublicKey = market.outcomeMints[outcome];
  console.log('Outcome Mint:', outcomeMint.toBase58());

  // Get/create token accounts
  const userUsdc = await getOrCreateAssociatedTokenAccount(
    connection, userKeypair, USDC_MINT, userKeypair.publicKey
  );
  const userOutcomeTokens = await getOrCreateAssociatedTokenAccount(
    connection, userKeypair, outcomeMint, userKeypair.publicKey
  );

  console.log('User USDC balance:', Number(userUsdc.amount) / 1e6, 'USDC');

  // Execute deposit_and_swap
  const txSig = await (program.methods as any)
    .depositAndSwap(new BN(MARKET_ID), outcome, new BN(usdcAmount), new BN(0))
    .accounts({
      user: userKeypair.publicKey,
      globalState: globalStatePda,
      market: marketPubkey,
      pool: poolPda,
      vaultAuthority: vaultAuthPda,
      vault: vaultPda,
      userPosition: userPositionPda,
      userUsdc: userUsdc.address,
      userOutcomeTokens: userOutcomeTokens.address,
      outcomeMint,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .signers([userKeypair])
    .rpc();

  console.log('\nTX:', txSig);

  // Fetch results
  const updatedTokens = await getAccount(connection, userOutcomeTokens.address);
  console.log('Shares received:', updatedTokens.amount.toString());

  const pool = await (program.account as any).ammPool.fetch(poolPda);
  console.log('Pool reserves:', pool.reserves.map((r: any) => r.toNumber()));

  const position = await (program.account as any).userPosition.fetch(userPositionPda);
  console.log('User position shares:', position.shares.map((s: any) => s.toNumber()));
  console.log('User position cost_basis:', position.costBasis.toNumber() / 1e6, 'USDC');
}

main().catch(err => {
  console.error('Trade failed:', err);
  if (err.logs) err.logs.forEach((l: string) => console.error('  ', l));
  process.exit(1);
});
