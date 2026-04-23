import * as anchor from '@coral-xyz/anchor';
import { Program, AnchorProvider } from '@coral-xyz/anchor';
import { Connection, Keypair, PublicKey } from '@solana/web3.js';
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
  const userKeypairPath = process.argv[3] || path.resolve(process.env.HOME!, '.config/solana/id.json');

  if (!marketPubkeyStr) {
    console.error('Usage: npx ts-node scripts/test-claim.ts <MARKET_PUBKEY> [user_keypair_path]');
    process.exit(1);
  }

  const marketPubkey = new PublicKey(marketPubkeyStr);

  const userRaw = JSON.parse(fs.readFileSync(userKeypairPath, 'utf-8'));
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

  // Fetch market
  const market = await (program.account as any).market.fetch(marketPubkey);
  const marketId = market.marketId.toNumber();
  const winningOutcome = market.winningOutcome;

  console.log('User:', userKeypair.publicKey.toBase58());
  console.log('Market ID:', marketId);
  console.log('Winning Outcome:', winningOutcome, `(${market.outcomes[winningOutcome]})`);

  // Derive PDAs
  const marketIdBuf = Buffer.alloc(8);
  marketIdBuf.writeBigUInt64LE(BigInt(marketId));

  const [globalStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from('config')], PROGRAM_ID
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
    [Buffer.from('position'), userKeypair.publicKey.toBuffer(), marketIdBuf], PROGRAM_ID
  );

  // Fetch user position
  try {
    const position = await (program.account as any).userPosition.fetch(userPositionPda);
    console.log('\n=== USER POSITION ===');
    console.log('Shares:', position.shares.map((s: any) => s.toNumber()));
    console.log('Cost Basis:', position.costBasis.toNumber() / 1e6, 'USDC');
    console.log('Claimed:', position.claimed);
  } catch (err) {
    console.error('No UserPosition found for this user on this market');
    process.exit(1);
  }

  // Get winning mint
  const winningMint: PublicKey = market.outcomeMints[winningOutcome];
  console.log('Winning Mint:', winningMint.toBase58());

  // Get/create user token accounts
  const userUsdc = await getOrCreateAssociatedTokenAccount(
    connection, userKeypair, USDC_MINT, userKeypair.publicKey
  );
  const userWinningTokens = await getOrCreateAssociatedTokenAccount(
    connection, userKeypair, winningMint, userKeypair.publicKey
  );

  // Before balance
  const beforeBalance = Number(userUsdc.amount) / 1e6;
  console.log('\nUSDC Balance BEFORE claim:', beforeBalance, 'USDC');

  // Call claim_payout
  console.log('\nCalling claim_payout...');
  try {
    const txSig = await (program.methods as any)
      .claimPayout(new BN(marketId))
      .accounts({
        user: userKeypair.publicKey,
        globalState: globalStatePda,
        market: marketPubkey,
        pool: poolPda,
        vaultAuthority: vaultAuthPda,
        vault: vaultPda,
        userPosition: userPositionPda,
        userUsdc: userUsdc.address,
        winningMint,
        userWinningTokens: userWinningTokens.address,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([userKeypair])
      .rpc();

    console.log('Claim TX:', txSig);
    console.log('Explorer:', `https://explorer.solana.com/tx/${txSig}?cluster=devnet`);

    // After balance
    const updatedUsdc = await getAccount(connection, userUsdc.address);
    const afterBalance = Number(updatedUsdc.amount) / 1e6;
    console.log('\nUSDC Balance AFTER claim:', afterBalance, 'USDC');
    console.log('Payout amount:', (afterBalance - beforeBalance).toFixed(6), 'USDC');
  } catch (err: any) {
    console.error('Claim failed:', err.message);
    if (err.logs) {
      console.error('Program logs:');
      err.logs.forEach((log: string) => console.error(`  ${log}`));
    }
    process.exit(1);
  }
}

main().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
