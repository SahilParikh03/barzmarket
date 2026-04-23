'use client';
import { useQuery } from '@tanstack/react-query';
import { useProgram } from './useProgram';
import { PublicKey } from '@solana/web3.js';

export type MarketType = 'daily' | 'weekly' | 'monthly';

export interface MarketData {
  publicKey: PublicKey;
  marketId: bigint;
  question: string;
  outcomes: string[];
  phase: string;
  totalVolume: bigint;
  resolutionDeadline: bigint;
  winningOutcome: number | null;
  yesMintKey: PublicKey;
  noMintKey: PublicKey;
  marketType: MarketType;
}

// Allowlist: only these market IDs appear on the home page.
// Empty array = show all markets (filtering handled by isHiddenMarket in page.tsx).
const VISIBLE_MARKET_IDS: bigint[] = [];

export function useMarkets() {
  const { program } = useProgram();

  return useQuery({
    queryKey: ['markets'],
    queryFn: async (): Promise<MarketData[]> => {
      if (!program) return [];

      const accounts = await program.account.market.all();

      const all = accounts.map(({ publicKey, account }) => ({
        publicKey,
        marketId: BigInt(account.marketId.toString()),
        question: account.question,
        outcomes: account.outcomes,
        phase: Object.keys(account.phase)[0], // "active" | "halted" | "resolved" | "refunded"
        totalVolume: BigInt(account.totalVolume.toString()),
        resolutionDeadline: BigInt(account.resolutionDeadline.toString()),
        winningOutcome: account.winningOutcome !== null ? account.winningOutcome : null,
        yesMintKey: account.outcomeMints[0],
        noMintKey: account.outcomeMints[1],
        marketType: (account.oracleSource?.chartFrequency === 'weekly' ? 'weekly' : account.oracleSource?.chartFrequency === 'monthly' ? 'monthly' : 'daily') as MarketType,
      }));

      if (VISIBLE_MARKET_IDS.length === 0) return all;
      return all.filter(m => VISIBLE_MARKET_IDS.includes(m.marketId));
    },
    enabled: !!program,
    refetchInterval: 30_000,
  });
}

export function useMarket(marketId: number | null) {
  const { program } = useProgram();

  return useQuery({
    queryKey: ['market', marketId],
    queryFn: async () => {
      if (!program || marketId === null) return null;


      const marketIdBuf = Buffer.alloc(8);
      marketIdBuf.writeBigUInt64LE(BigInt(marketId));

      const [marketPda] = PublicKey.findProgramAddressSync(
        [Buffer.from('market'), marketIdBuf],
        program.programId
      );

      const account = await program.account.market.fetch(marketPda);
      return {
        publicKey: marketPda,
        marketId: BigInt(account.marketId.toString()),
        question: account.question,
        outcomes: account.outcomes,
        phase: Object.keys(account.phase)[0],
        totalVolume: BigInt(account.totalVolume.toString()),
        resolutionDeadline: BigInt(account.resolutionDeadline.toString()),
        winningOutcome: account.winningOutcome !== null ? account.winningOutcome : null,
        outcomeMints: account.outcomeMints,
        oracleSource: account.oracleSource,
        bump: account.bump,
      };
    },
    enabled: !!program && marketId !== null,
    refetchInterval: 15_000,
  });
}
