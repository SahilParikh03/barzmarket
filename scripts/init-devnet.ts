import * as anchor from '@coral-xyz/anchor';
import { Program, AnchorProvider } from '@coral-xyz/anchor';
import {
  Connection, Keypair, PublicKey, SystemProgram, LAMPORTS_PER_SOL,
} from '@solana/web3.js';
import {
  createMint, getOrCreateAssociatedTokenAccount, TOKEN_PROGRAM_ID,
} from '@solana/spl-token';
import * as fs from 'fs';
import * as path from 'path';

const BN = anchor.BN;
const PROGRAM_ID = new PublicKey('Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ');

async function main() {
  // Load admin keypair (deployer)
  const adminRaw = JSON.parse(fs.readFileSync(
    path.resolve(process.env.HOME!, '.config/solana/id.json'), 'utf-8'
  ));
  const adminKeypair = Keypair.fromSecretKey(new Uint8Array(adminRaw));

  // Load oracle keypair
  const oracleRaw = JSON.parse(fs.readFileSync(
    path.resolve(__dirname, '../oracle/oracle-keypair.json'), 'utf-8'
  ));
  const oracleKeypair = Keypair.fromSecretKey(new Uint8Array(oracleRaw));

  const connection = new Connection('https://api.devnet.solana.com', 'confirmed');

  // Load IDL
  const idlPath = path.resolve(__dirname, '../target/idl/barzmarket.json');
  const idl = JSON.parse(fs.readFileSync(idlPath, 'utf-8'));

  const wallet = {
    publicKey: adminKeypair.publicKey,
    signTransaction: async (tx: any) => { tx.sign(adminKeypair); return tx; },
    signAllTransactions: async (txs: any[]) => { txs.forEach(tx => tx.sign(adminKeypair)); return txs; },
  } as any;

  const provider = new AnchorProvider(connection, wallet, { commitment: 'confirmed' });
  const program = new Program(idl, provider);

  console.log('Admin:', adminKeypair.publicKey.toBase58());
  console.log('Oracle:', oracleKeypair.publicKey.toBase58());
  console.log('Program:', PROGRAM_ID.toBase58());

  // === Step 1: Initialize GlobalState ===
  const [globalStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from('config')],
    PROGRAM_ID
  );

  const gsInfo = await connection.getAccountInfo(globalStatePda);
  if (gsInfo) {
    console.log('\nGlobalState already initialized:', globalStatePda.toBase58());
  } else {
    console.log('\nInitializing GlobalState...');
    const tx = await (program.methods as any)
      .initialize(
        200, // 2% fee (200 bps)
        oracleKeypair.publicKey,
        adminKeypair.publicKey, // treasury = admin for beta
      )
      .accounts({
        admin: adminKeypair.publicKey,
        globalState: globalStatePda,
        systemProgram: SystemProgram.programId,
      })
      .signers([adminKeypair])
      .rpc();
    console.log('GlobalState initialized:', globalStatePda.toBase58());
    console.log('Tx:', tx);
  }

  // === Step 2: Create a USDC mint for testing ===
  console.log('\nCreating test USDC mint...');
  const usdcMint = await createMint(
    connection,
    adminKeypair,
    adminKeypair.publicKey,
    null,
    6
  );
  console.log('Test USDC mint:', usdcMint.toBase58());

  // Update app/src/lib/programId.ts so the admin dashboard uses this mint
  const programIdTsPath = path.resolve(__dirname, '../app/src/lib/programId.ts');
  const programIdTs = fs.readFileSync(programIdTsPath, 'utf-8');
  const updatedProgramIdTs = programIdTs.replace(
    /export const USDC_MINT_DEVNET = new PublicKey\('[^']+'\)/,
    `export const USDC_MINT_DEVNET = new PublicKey('${usdcMint.toBase58()}')`
  );
  fs.writeFileSync(programIdTsPath, updatedProgramIdTs);
  console.log('Updated USDC_MINT_DEVNET in app/src/lib/programId.ts');

  // === Step 3: Create a test market ===
  const MARKET_ID = Date.now() % 1_000_000;
  const marketIdBuf = Buffer.alloc(8);
  marketIdBuf.writeBigUInt64LE(BigInt(MARKET_ID));

  const [marketPda] = PublicKey.findProgramAddressSync(
    [Buffer.from('market'), marketIdBuf],
    PROGRAM_ID
  );
  const [poolPda] = PublicKey.findProgramAddressSync(
    [Buffer.from('pool'), marketIdBuf],
    PROGRAM_ID
  );
  const [vaultAuthPda] = PublicKey.findProgramAddressSync(
    [Buffer.from('vault_authority'), marketIdBuf],
    PROGRAM_ID
  );
  const [vaultPda] = PublicKey.findProgramAddressSync(
    [Buffer.from('vault'), marketIdBuf],
    PROGRAM_ID
  );
  const [yesMintPda] = PublicKey.findProgramAddressSync(
    [Buffer.from('yes_mint'), marketIdBuf],
    PROGRAM_ID
  );
  const [noMintPda] = PublicKey.findProgramAddressSync(
    [Buffer.from('no_mint'), marketIdBuf],
    PROGRAM_ID
  );

  // Market deadline: 1 hour from now (short for testing)
  const deadline = Math.floor(Date.now() / 1000) + 3600;
  const haltOffset = 300; // halt 5 min before deadline

  console.log('\nCreating test market...');
  console.log('  Market ID:', MARKET_ID);

  const createTx = await (program.methods as any)
    .createMarket(new BN(MARKET_ID), {
      question: 'Test: Which song is #1 on Spotify US Daily?',
      outcomes: ['Song A (Test)', 'Song B (Test)'],
      oracleSource: {
        chartRegion: 'us',
        chartFrequency: 'daily',
        chartDate: new Date().toISOString().split('T')[0],
        chartCategory: 'songs',
      },
      resolutionDeadline: new BN(deadline),
      tradingHaltOffset: new BN(haltOffset),
      yesPriceBps: 5000, // 50/50 opening
    })
    .accounts({
      admin: adminKeypair.publicKey,
      globalState: globalStatePda,
      market: marketPda,
      pool: poolPda,
      vaultAuthority: vaultAuthPda,
      vault: vaultPda,
      usdcMint,
      yesMint: yesMintPda,
      noMint: noMintPda,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .signers([adminKeypair])
    .rpc();

  console.log('  Market PDA:', marketPda.toBase58());
  console.log('  Tx:', createTx);
  console.log('  Explorer: https://explorer.solana.com/tx/' + createTx + '?cluster=devnet');

  console.log('\n=== DEVNET INIT COMPLETE ===');
  console.log('Program ID:     ', PROGRAM_ID.toBase58());
  console.log('GlobalState PDA:', globalStatePda.toBase58());
  console.log('Oracle pubkey:  ', oracleKeypair.publicKey.toBase58());
  console.log('Test USDC mint: ', usdcMint.toBase58());
  console.log('Test Market PDA:', marketPda.toBase58());
  console.log('Test Market ID: ', MARKET_ID);
}

main().catch(err => {
  console.error('Init failed:', err);
  process.exit(1);
});
