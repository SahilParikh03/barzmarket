import * as anchor from '@coral-xyz/anchor';
import { Program, AnchorProvider } from '@coral-xyz/anchor';
import { Connection, Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID } from '@solana/spl-token';
import * as fs from 'fs';
import * as path from 'path';

const BN = anchor.BN;
const PROGRAM_ID = new PublicKey('Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ');
const USDC_MINT = new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');

async function main() {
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

  // Generate unique market ID
  const MARKET_ID = Date.now() % 10_000_000;
  const marketIdBuf = Buffer.alloc(8);
  marketIdBuf.writeBigUInt64LE(BigInt(MARKET_ID));

  // Derive all PDAs
  const [globalStatePda] = PublicKey.findProgramAddressSync([Buffer.from('config')], PROGRAM_ID);
  const [marketPda] = PublicKey.findProgramAddressSync([Buffer.from('market'), marketIdBuf], PROGRAM_ID);
  const [poolPda] = PublicKey.findProgramAddressSync([Buffer.from('pool'), marketIdBuf], PROGRAM_ID);
  const [vaultAuthPda] = PublicKey.findProgramAddressSync([Buffer.from('vault_authority'), marketIdBuf], PROGRAM_ID);
  const [vaultPda] = PublicKey.findProgramAddressSync([Buffer.from('vault'), marketIdBuf], PROGRAM_ID);
  const [yesMintPda] = PublicKey.findProgramAddressSync([Buffer.from('yes_mint'), marketIdBuf], PROGRAM_ID);
  const [noMintPda] = PublicKey.findProgramAddressSync([Buffer.from('no_mint'), marketIdBuf], PROGRAM_ID);

  // 5-minute deadline, 60-second halt offset
  const deadline = Math.floor(Date.now() / 1000) + 300; // 5 min
  const haltOffset = 60; // halt 1 min before deadline

  console.log('Creating test market...');
  console.log('Market ID:', MARKET_ID);
  console.log('Deadline:', new Date(deadline * 1000).toISOString());
  console.log('Halt time:', new Date((deadline - haltOffset) * 1000).toISOString());

  const txSig = await (program.methods as any)
    .createMarket(new BN(MARKET_ID), {
      question: 'Resolution Test Market',
      outcomes: ['OUTCOME A', 'OUTCOME B'],
      oracleSource: {
        chartRegion: 'us',
        chartFrequency: 'daily',
        chartDate: '2026-03-08',
        chartCategory: 'songs',
      },
      resolutionDeadline: new BN(deadline),
      tradingHaltOffset: new BN(haltOffset),
      yesPriceBps: 5000, // 50/50 even odds
    })
    .accounts({
      admin: adminKeypair.publicKey,
      globalState: globalStatePda,
      market: marketPda,
      pool: poolPda,
      vaultAuthority: vaultAuthPda,
      vault: vaultPda,
      usdcMint: USDC_MINT,
      yesMint: yesMintPda,
      noMint: noMintPda,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .signers([adminKeypair])
    .rpc();

  console.log('\nMarket created!');
  console.log('Market PDA:', marketPda.toBase58());
  console.log('Market ID:', MARKET_ID);
  console.log('TX:', txSig);
  console.log('Explorer:', `https://explorer.solana.com/tx/${txSig}?cluster=devnet`);

  // Verify
  const market = await (program.account as any).market.fetch(marketPda);
  console.log('\nVerification:');
  console.log('Phase:', Object.keys(market.phase)[0]);
  console.log('Question:', market.question);
  console.log('Outcomes:', market.outcomes);
}

main().catch(err => {
  console.error('Market creation failed:', err);
  if (err.logs) err.logs.forEach((l: string) => console.error('  ', l));
  process.exit(1);
});
