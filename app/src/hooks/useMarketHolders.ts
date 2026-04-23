'use client';
import { useQuery } from '@tanstack/react-query';
import { useProgram } from './useProgram';
import { PublicKey } from '@solana/web3.js';

export interface HolderData {
  wallet: string;
  shares: bigint;
}

export function useMarketHolders(marketId: number | null) {
  const { program } = useProgram();

  return useQuery({
    queryKey: ['holders', marketId],
    queryFn: async (): Promise<{ yes: HolderData[]; no: HolderData[] }> => {
      if (!program || marketId === null) return { yes: [], no: [] };

      const marketIdBuf = Buffer.alloc(8);
      marketIdBuf.writeBigUInt64LE(BigInt(marketId));
      const [marketPda] = PublicKey.findProgramAddressSync(
        [Buffer.from('market'), marketIdBuf],
        program.programId
      );

      const allPositions = await program.account.userPosition.all();

      const yesHolders: HolderData[] = [];
      const noHolders: HolderData[] = [];

      for (const { account } of allPositions) {
        if (!account.market.equals(marketPda)) continue;

        const shares0 = BigInt(account.shares[0].toString());
        const shares1 = BigInt(account.shares[1].toString());
        const wallet = account.user.toString();

        if (shares0 > 0n) {
          yesHolders.push({ wallet, shares: shares0 });
        }
        if (shares1 > 0n) {
          noHolders.push({ wallet, shares: shares1 });
        }
      }

      yesHolders.sort((a, b) => (b.shares > a.shares ? 1 : b.shares < a.shares ? -1 : 0));
      noHolders.sort((a, b) => (b.shares > a.shares ? 1 : b.shares < a.shares ? -1 : 0));

      return { yes: yesHolders, no: noHolders };
    },
    enabled: !!program && marketId !== null,
    refetchInterval: 30_000,
  });
}
