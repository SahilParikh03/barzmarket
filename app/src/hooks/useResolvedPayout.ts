'use client';
import { useQuery } from '@tanstack/react-query';
import { useConnection } from '@solana/wallet-adapter-react';
import { PublicKey } from '@solana/web3.js';
import { useProgram } from './useProgram';

/**
 * For resolved markets, fetches the vault USDC balance and winning mint supply
 * so the frontend can compute the exact payout a user would receive.
 *
 * payout = user_winning_shares * vault_balance / total_winning_supply
 */
export function useResolvedPayout(
  marketId: number | null,
  phase: string | undefined,
  winningOutcome: number | null,
  winningMintKey: PublicKey | undefined,
) {
  const { connection } = useConnection();
  const { program } = useProgram();

  return useQuery({
    queryKey: ['resolvedPayout', marketId, winningOutcome],
    queryFn: async () => {
      if (!program || marketId === null || winningOutcome === null || !winningMintKey) {
        return null;
      }

      const marketIdBuf = Buffer.alloc(8);
      marketIdBuf.writeBigUInt64LE(BigInt(marketId));

      const [vaultPda] = PublicKey.findProgramAddressSync(
        [Buffer.from('vault'), marketIdBuf],
        program.programId,
      );

      // Fetch vault balance and winning mint supply in parallel
      const [vaultInfo, mintSupply] = await Promise.all([
        connection.getTokenAccountBalance(vaultPda),
        connection.getTokenSupply(winningMintKey),
      ]);

      const vaultBalance = BigInt(vaultInfo.value.amount);
      const winningMintSupply = BigInt(mintSupply.value.amount);

      return { vaultBalance, winningMintSupply };
    },
    enabled: !!program && marketId !== null && phase === 'resolved' && winningOutcome !== null && !!winningMintKey,
    refetchInterval: 30_000,
  });
}
