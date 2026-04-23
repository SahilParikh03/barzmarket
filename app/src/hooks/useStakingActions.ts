'use client';
import { useState, useCallback } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { useAnchor } from '@/providers/AnchorProvider';
import { PublicKey, SystemProgram } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddress } from '@solana/spl-token';
import BN from 'bn.js';
import { toast } from './useToastStore';
import { parseTransactionError } from './useSwap';

const STAKING_ERROR_MESSAGES: Record<string, string> = {
  BelowMinimumStake: 'Stake amount is below the 250,000 BARZ minimum.',
  InvalidLockTier: 'Invalid lock tier selected.',
  ActiveStakeExists: 'You already have an active stake.',
  ProgramPaused: 'Staking is currently paused.',
  LockNotExpired: 'Your lock period has not expired yet.',
  Unauthorized: 'You are not authorized to perform this action.',
  NoStakers: 'There are no active stakers.',
  MathOverflow: 'Calculation overflow — try a smaller amount.',
  InsufficientRewards: 'Insufficient rewards available.',
};

function parseStakingError(error: unknown): string {
  const msg = (error as { message?: string })?.message ?? '';

  const codeMatch = msg.match(/Error Code: (\w+)/);
  if (codeMatch) {
    const code = codeMatch[1];
    return STAKING_ERROR_MESSAGES[code] ?? `Transaction failed: ${code}`;
  }

  return parseTransactionError(error);
}

export function useStake() {
  const { signerStakingProgram } = useAnchor();
  const { publicKey } = useWallet();
  const [loading, setLoading] = useState(false);

  const stake = useCallback(
    async (amount: number, lockTier: number) => {
      if (!signerStakingProgram || !publicKey) {
        toast.error('Please connect your wallet first.');
        return;
      }

      setLoading(true);
      try {
        const [globalPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('staking_global')],
          signerStakingProgram.programId,
        );

        const globalAccount = await (signerStakingProgram.account as any).stakingGlobalState.fetch(globalPda);
        const barzMint = globalAccount.barzMint as PublicKey;

        const [stakeAccountPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('stake'), publicKey.toBuffer()],
          signerStakingProgram.programId,
        );

        const userBarzAta = await getAssociatedTokenAddress(barzMint, publicKey);

        const [barzVaultPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('barz_vault')],
          signerStakingProgram.programId,
        );

        const amountLamports = new BN(Math.floor(amount * 1_000_000));

        const tx = await signerStakingProgram.methods
          .stake(amountLamports, lockTier)
          .accounts({
            user: publicKey,
            stakingGlobal: globalPda,
            stakeAccount: stakeAccountPda,
            userBarzAta,
            barzVault: barzVaultPda,
            barzMint,
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          } as any)
          .rpc();

        toast.success(`Staked successfully! TX: ${tx.slice(0, 8)}...`);
      } catch (e: unknown) {
        toast.error(parseStakingError(e));
      } finally {
        setLoading(false);
      }
    },
    [signerStakingProgram, publicKey],
  );

  return { stake, loading };
}

export function useUnstake() {
  const { signerStakingProgram } = useAnchor();
  const { publicKey } = useWallet();
  const [loading, setLoading] = useState(false);

  const unstake = useCallback(
    async () => {
      if (!signerStakingProgram || !publicKey) {
        toast.error('Please connect your wallet first.');
        return;
      }

      setLoading(true);
      try {
        const [globalPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('staking_global')],
          signerStakingProgram.programId,
        );

        const globalAccount = await (signerStakingProgram.account as any).stakingGlobalState.fetch(globalPda);
        const barzMint = globalAccount.barzMint as PublicKey;

        const [stakeAccountPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('stake'), publicKey.toBuffer()],
          signerStakingProgram.programId,
        );

        const userBarzAta = await getAssociatedTokenAddress(barzMint, publicKey);

        const [barzVaultPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('barz_vault')],
          signerStakingProgram.programId,
        );

        const [rewardVaultPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('reward_vault')],
          signerStakingProgram.programId,
        );

        const tx = await signerStakingProgram.methods
          .unstake()
          .accounts({
            user: publicKey,
            stakingGlobal: globalPda,
            stakeAccount: stakeAccountPda,
            userBarzAta,
            barzVault: barzVaultPda,
            rewardVault: rewardVaultPda,
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          } as any)
          .rpc();

        toast.success(`Unstaked successfully! TX: ${tx.slice(0, 8)}...`);
      } catch (e: unknown) {
        toast.error(parseStakingError(e));
      } finally {
        setLoading(false);
      }
    },
    [signerStakingProgram, publicKey],
  );

  return { unstake, loading };
}

export function useClaimRewards() {
  const { signerStakingProgram } = useAnchor();
  const { publicKey } = useWallet();
  const [loading, setLoading] = useState(false);

  const claimRewards = useCallback(
    async () => {
      if (!signerStakingProgram || !publicKey) {
        toast.error('Please connect your wallet first.');
        return;
      }

      setLoading(true);
      try {
        const [globalPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('staking_global')],
          signerStakingProgram.programId,
        );

        const [stakeAccountPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('stake'), publicKey.toBuffer()],
          signerStakingProgram.programId,
        );

        const [rewardVaultPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('reward_vault')],
          signerStakingProgram.programId,
        );

        const tx = await signerStakingProgram.methods
          .claim_rewards()
          .accounts({
            user: publicKey,
            stakingGlobal: globalPda,
            stakeAccount: stakeAccountPda,
            rewardVault: rewardVaultPda,
            systemProgram: SystemProgram.programId,
          } as any)
          .rpc();

        toast.success(`Rewards claimed! TX: ${tx.slice(0, 8)}...`);
      } catch (e: unknown) {
        toast.error(parseStakingError(e));
      } finally {
        setLoading(false);
      }
    },
    [signerStakingProgram, publicKey],
  );

  return { claimRewards, loading };
}
