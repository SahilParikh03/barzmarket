'use client';
import { useQuery } from '@tanstack/react-query';
import { useWallet } from '@solana/wallet-adapter-react';
import { useProgram } from './useProgram';
import { PublicKey } from '@solana/web3.js';

export function useUserPosition(marketId: number | null) {
  const { program } = useProgram();
  const { publicKey } = useWallet();

  return useQuery({
    queryKey: ['position', publicKey?.toString(), marketId],
    queryFn: async () => {
      if (!program || !publicKey || marketId === null) return null;

      const marketIdBuf = Buffer.alloc(8);
      marketIdBuf.writeBigUInt64LE(BigInt(marketId));

      const [positionPda] = PublicKey.findProgramAddressSync(
        [Buffer.from('position'), publicKey.toBuffer(), marketIdBuf],
        program.programId
      );

      try {
        const account = await program.account.userPosition.fetch(positionPda);
        return {
          publicKey: positionPda,
          shares: account.shares.map((s: any) => BigInt(s.toString())),
          costBasis: BigInt(account.costBasis.toString()),
          claimed: account.claimed,
        };
      } catch {
        // Account doesn't exist yet
        return null;
      }
    },
    enabled: !!program && !!publicKey && marketId !== null,
    refetchInterval: 15_000,
  });
}
