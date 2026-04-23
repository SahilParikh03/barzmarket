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
  const connection = new Connection('https://api.devnet.solana.com', 'confirmed');

  const adminRaw = JSON.parse(fs.readFileSync(
    path.resolve(process.env.HOME!, '.config/solana/id.json'), 'utf-8'
  ));
  const adminKeypair = Keypair.fromSecretKey(new Uint8Array(adminRaw));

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

  const [globalStatePda] = PublicKey.findProgramAddressSync([Buffer.from('config')], PROGRAM_ID);

  const MARKET_ID = Date.now() % 100_000_000;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(MARKET_ID));

  const [marketPda] = PublicKey.findProgramAddressSync([Buffer.from('market'), buf], PROGRAM_ID);
  const [poolPda] = PublicKey.findProgramAddressSync([Buffer.from('pool'), buf], PROGRAM_ID);
  const [vaultAuthPda] = PublicKey.findProgramAddressSync([Buffer.from('vault_authority'), buf], PROGRAM_ID);
  const [vaultPda] = PublicKey.findProgramAddressSync([Buffer.from('vault'), buf], PROGRAM_ID);
  const [yesMintPda] = PublicKey.findProgramAddressSync([Buffer.from('yes_mint'), buf], PROGRAM_ID);
  const [noMintPda] = PublicKey.findProgramAddressSync([Buffer.from('no_mint'), buf], PROGRAM_ID);

  const deadline = Math.floor(Date.now() / 1000) + 300; // 5 min from now
  const haltOffset = 60;

  console.log('Creating 5-minute test market...');
  console.log('  Market ID:', MARKET_ID);
  console.log('  Deadline:', new Date(deadline * 1000).toISOString());

  const tx = await (program.methods as any)
    .createMarket(new BN(MARKET_ID), {
      question: 'UI Test Market — 5 min',
      outcomes: ['YES', 'NO'],
      oracleSource: {
        chartRegion: 'us',
        chartFrequency: 'daily',
        chartDate: new Date().toISOString().split('T')[0],
        chartCategory: 'songs',
      },
      resolutionDeadline: new BN(deadline),
      tradingHaltOffset: new BN(haltOffset),
      yesPriceBps: 5000,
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

  console.log('  TX:', tx);
  console.log('  Market PDA:', marketPda.toBase58());
  console.log('  Explorer:', `https://explorer.solana.com/tx/${tx}?cluster=devnet`);
  console.log('');
  console.log(`Add ${MARKET_ID}n to VISIBLE_MARKET_IDS in app/src/hooks/useMarkets.ts`);
}

main().catch(err => {
  console.error('Failed:', err.message || err);
  if (err.logs) err.logs.forEach((l: string) => console.error('  ', l));
  process.exit(1);
});
