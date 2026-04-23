'use client';
import { useQuery } from '@tanstack/react-query';
import { useAnchor } from '@/providers/AnchorProvider';
import { useWallet } from '@solana/wallet-adapter-react';
import { PublicKey } from '@solana/web3.js';

export interface StakingGlobalData {
  admin: PublicKey;
  barzMint: PublicKey;
  totalWeightedShares: bigint;
  totalStaked: bigint;
  totalStakers: number;
  rewardIndex: bigint;
  lastRewardDeposit: bigint;
  isPaused: boolean;
}

export interface StakeAccountData {
  owner: PublicKey;
  amount: bigint;
  weightedShares: bigint;
  lockTier: number;
  lockStart: bigint;
  lockEnd: bigint;
  rewardDebt: bigint;
}

export function useStaking() {
  const { stakingProgram } = useAnchor();
  const { publicKey } = useWallet();

  return useQuery({
    queryKey: ['staking', publicKey?.toString()],
    queryFn: async (): Promise<{
      global: StakingGlobalData;
      stakeAccount: StakeAccountData | null;
    }> => {
      if (!stakingProgram) throw new Error('Staking program not available');

      const [globalPda] = PublicKey.findProgramAddressSync(
        [Buffer.from('staking_global')],
        stakingProgram.programId,
      );

      const globalAccount = await (stakingProgram.account as any).stakingGlobalState.fetch(globalPda);

      const global: StakingGlobalData = {
        admin: globalAccount.admin,
        barzMint: globalAccount.barzMint,
        totalWeightedShares: BigInt(globalAccount.totalWeightedShares.toString()),
        totalStaked: BigInt(globalAccount.totalStaked.toString()),
        totalStakers: globalAccount.totalStakers,
        rewardIndex: BigInt(globalAccount.rewardIndex.toString()),
        lastRewardDeposit: BigInt(globalAccount.lastRewardDeposit.toString()),
        isPaused: globalAccount.isPaused,
      };

      let stakeAccount: StakeAccountData | null = null;

      if (publicKey) {
        try {
          const [stakePda] = PublicKey.findProgramAddressSync(
            [Buffer.from('stake'), publicKey.toBuffer()],
            stakingProgram.programId,
          );

          const account = await (stakingProgram.account as any).stakeAccount.fetch(stakePda);

          stakeAccount = {
            owner: account.owner,
            amount: BigInt(account.amount.toString()),
            weightedShares: BigInt(account.weightedShares.toString()),
            lockTier: account.lockTier,
            lockStart: BigInt(account.lockStart.toString()),
            lockEnd: BigInt(account.lockEnd.toString()),
            rewardDebt: BigInt(account.rewardDebt.toString()),
          };
        } catch {
          // Account doesn't exist yet — user hasn't staked
          stakeAccount = null;
        }
      }

      return { global, stakeAccount };
    },
    enabled: !!stakingProgram,
    refetchInterval: 15_000,
  });
}
