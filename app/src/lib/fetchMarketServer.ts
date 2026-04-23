import { Connection, PublicKey, clusterApiUrl } from '@solana/web3.js';
import { Program } from '@coral-xyz/anchor';
import idl from './idl.json';

const PROGRAM_ID = new PublicKey('Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ');

function getConnection() {
  const endpoint = process.env.NEXT_PUBLIC_RPC_ENDPOINT || clusterApiUrl('mainnet-beta');
  return new Connection(endpoint, 'confirmed');
}

export async function fetchMarketServer(marketId: number) {
  try {
    const connection = getConnection();
    const program = new Program(idl as any, { connection });

    const marketIdBuf = Buffer.alloc(8);
    marketIdBuf.writeBigUInt64LE(BigInt(marketId));
    const [marketPda] = PublicKey.findProgramAddressSync(
      [Buffer.from('market'), marketIdBuf],
      PROGRAM_ID,
    );

    const account = await (program.account as any).market.fetch(marketPda);
    return {
      question: account.question as string,
      outcomes: account.outcomes as string[],
    };
  } catch {
    return null;
  }
}
