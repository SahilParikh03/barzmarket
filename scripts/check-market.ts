import * as anchor from '@coral-xyz/anchor';
import { Program, AnchorProvider } from '@coral-xyz/anchor';
import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import { getAccount } from '@solana/spl-token';
import * as fs from 'fs';
import * as path from 'path';

const PROGRAM_ID = new PublicKey('Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ');

async function main() {
  const marketPubkey = new PublicKey(process.argv[2] || 'EjC2Mmke5FFcpSWzzWrD7U3CPKh6iCyghvkMZvDdWVxX');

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

  // Fetch market
  const market = await (program.account as any).market.fetch(marketPubkey);
  const phase = Object.keys(market.phase)[0];
  const deadline = market.resolutionDeadline.toNumber();
  const now = Math.floor(Date.now() / 1000);

  console.log('=== MARKET STATE ===');
  console.log('Address:', marketPubkey.toBase58());
  console.log('Question:', market.question);
  console.log('Phase:', phase);
  console.log('Resolution Deadline:', new Date(deadline * 1000).toISOString());
  console.log('Deadline passed:', now > deadline ? 'YES' : `NO (${deadline - now}s remaining)`);
  console.log('Outcomes:', market.outcomes);
  console.log('Oracle Source:', JSON.stringify(market.oracleSource));
  console.log('Market ID:', market.marketId.toNumber());
  console.log('Winning Outcome:', market.winningOutcome);
  console.log('Resolution Evidence IPFS:', market.resolutionEvidenceIpfs);
  console.log('Trading Halt Offset:', market.tradingHaltOffset.toNumber(), 'seconds');

  const haltTime = deadline - market.tradingHaltOffset.toNumber();
  console.log('Halt time:', new Date(haltTime * 1000).toISOString());
  console.log('Past halt time:', now > haltTime ? 'YES' : 'NO');

  // If active and past halt time, transition
  if (phase === 'active' && now > haltTime) {
    console.log('\n>>> Market is Active but past halt time. Calling update_market_phase...');
    const marketId = market.marketId.toNumber();
    const marketIdBuf = Buffer.alloc(8);
    marketIdBuf.writeBigUInt64LE(BigInt(marketId));
    const [marketPda] = PublicKey.findProgramAddressSync(
      [Buffer.from('market'), marketIdBuf], PROGRAM_ID
    );

    const txSig = await (program.methods as any)
      .updateMarketPhase(new anchor.BN(marketId))
      .accounts({ market: marketPda })
      .rpc();

    console.log('Phase transition TX:', txSig);

    // Re-fetch
    const updated = await (program.account as any).market.fetch(marketPubkey);
    console.log('New phase:', Object.keys(updated.phase)[0]);
  }
}

main().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
