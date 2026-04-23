import * as anchor from '@coral-xyz/anchor';
import { Program, AnchorProvider } from '@coral-xyz/anchor';
import {
  Connection, Keypair, PublicKey, SystemProgram,
} from '@solana/web3.js';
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

  console.log('Admin:', adminKeypair.publicKey.toBase58());
  console.log('Program:', PROGRAM_ID.toBase58());
  console.log('USDC Mint:', USDC_MINT.toBase58());

  // Derive GlobalState PDA (must already exist)
  const [globalStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from('config')],
    PROGRAM_ID
  );

  const gsInfo = await connection.getAccountInfo(globalStatePda);
  if (!gsInfo) {
    throw new Error('GlobalState not initialized! Run init-devnet.ts first.');
  }
  console.log('GlobalState:', globalStatePda.toBase58());

  // Market ID from timestamp
  const MARKET_ID = Date.now() % 1_000_000;
  const marketIdBuf = Buffer.alloc(8);
  marketIdBuf.writeBigUInt64LE(BigInt(MARKET_ID));

  // Derive all PDAs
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
  const [yesMintPda] = PublicKey.findProgramAddressSync(
    [Buffer.from('yes_mint'), marketIdBuf], PROGRAM_ID
  );
  const [noMintPda] = PublicKey.findProgramAddressSync(
    [Buffer.from('no_mint'), marketIdBuf], PROGRAM_ID
  );

  // 24 hours from now
  const deadline = Math.floor(Date.now() / 1000) + 86400;
  // Halt 1 hour before deadline
  const haltOffset = 3600;

  console.log('\nCreating "Artist of the Year 2026" market...');
  console.log('  Market ID:', MARKET_ID);

  const txSig = await (program.methods as any)
    .createMarket(new BN(MARKET_ID), {
      question: 'Which Artist Will Receive Artist of The Year 2026?',
      outcomes: ['BAD BUNNY', 'JAY Z'],
      oracleSource: {
        chartRegion: 'us',
        chartFrequency: 'daily',
        chartDate: '2026-03-08',
        chartCategory: 'songs',
      },
      resolutionDeadline: new BN(deadline),
      tradingHaltOffset: new BN(haltOffset),
      yesPriceBps: 5500,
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

  console.log('  TX:', txSig);

  // Confirm and verify
  console.log('\nVerifying on-chain accounts...');
  const confirm = await connection.confirmTransaction(txSig, 'confirmed');
  if (confirm.value.err) {
    throw new Error(`TX failed: ${JSON.stringify(confirm.value.err)}`);
  }

  const checks = [
    ['Market PDA', marketPda],
    ['Pool PDA', poolPda],
    ['Vault', vaultPda],
    ['YES Mint', yesMintPda],
    ['NO Mint', noMintPda],
  ] as const;

  for (const [label, pubkey] of checks) {
    const info = await connection.getAccountInfo(pubkey);
    if (!info) throw new Error(`${label} not found on-chain!`);
    console.log(`  ${label}: ${pubkey.toBase58()} (${info.data.length} bytes)`);
  }

  console.log('\n=== MARKET CREATED SUCCESSFULLY ===');
  console.log('Market ID:      ', MARKET_ID);
  console.log('Market PDA:     ', marketPda.toBase58());
  console.log('Pool PDA:       ', poolPda.toBase58());
  console.log('Vault Authority:', vaultAuthPda.toBase58());
  console.log('Vault:          ', vaultPda.toBase58());
  console.log('YES Mint:       ', yesMintPda.toBase58());
  console.log('NO Mint:        ', noMintPda.toBase58());
  console.log('Explorer:', `https://explorer.solana.com/tx/${txSig}?cluster=devnet`);
  console.log('\nAdd to VISIBLE_MARKET_IDS:', `${MARKET_ID}n`);
}

main().catch(err => {
  console.error('Failed:', err);
  process.exit(1);
});
