'use client';
import { useQuery } from '@tanstack/react-query';
import { useProgram } from './useProgram';
import { PublicKey } from '@solana/web3.js';

export function usePool(marketId: number | null) {
  const { program } = useProgram();

  return useQuery({
    queryKey: ['pool', marketId],
    queryFn: async () => {
      if (!program || marketId === null) return null;

      const marketIdBuf = Buffer.alloc(8);
      marketIdBuf.writeBigUInt64LE(BigInt(marketId));

      const [poolPda] = PublicKey.findProgramAddressSync(
        [Buffer.from('pool'), marketIdBuf],
        program.programId
      );

      const account = await program.account.ammPool.fetch(poolPda);

      const reserves = account.reserves.map((r: any) => BigInt(r.toString()));
      const virtualOffsets = account.virtualOffsets.map((v: any) => BigInt(v.toString()));

      // Calculate current YES price: no_reserve / (yes_reserve + no_reserve)
      const yesEffective = reserves[0] + virtualOffsets[0];
      const noEffective = reserves[1] + virtualOffsets[1];
      const total = yesEffective + noEffective;
      const yesPriceBps = total > 0n ? Number(noEffective * 10000n / total) : 5000;

      return {
        publicKey: poolPda,
        reserves,
        virtualOffsets,
        feeBps: account.feeBps,
        totalFeesCollected: BigInt(account.totalFeesCollected.toString()),
        yesPriceBps,
        noPriceBps: 10000 - yesPriceBps,
      };
    },
    enabled: !!program && marketId !== null,
    refetchInterval: 10_000,
  });
}
