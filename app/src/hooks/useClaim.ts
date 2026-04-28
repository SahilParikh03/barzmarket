'use client';
import { useState, useCallback } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { useConnection } from '@solana/wallet-adapter-react';
import { useProgram } from './useProgram';
import { PublicKey } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddress } from '@solana/spl-token';
import BN from 'bn.js';
import { USDC_MINT } from '@/lib/programId';
import { toast } from './useToastStore';
import { parseTransactionError } from './useSwap';

export function useClaim(marketId: number | null) {
  const { program } = useProgram();
  const { publicKey } = useWallet();
  const { connection } = useConnection();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);

  const claimPayout = useCallback(
    async (outcomeMints: PublicKey[], winningOutcome: number) => {
      if (!program || !publicKey || marketId === null) {
        const msg = 'Please connect your wallet first.';
        setError(msg);
        toast.error(msg);
        return;
      }

      setLoading(true);
      setError(null);
      setTxHash(null);

      try {
        const marketIdBuf = Buffer.alloc(8);
        marketIdBuf.writeBigUInt64LE(BigInt(marketId));

        const [marketPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('market'), marketIdBuf],
          program.programId,
        );
        const [poolPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('pool'), marketIdBuf],
          program.programId,
        );
        const [vaultAuthPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('vault_authority'), marketIdBuf],
          program.programId,
        );
        const [vaultPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('vault'), marketIdBuf],
          program.programId,
        );
        const [positionPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('position'), publicKey.toBuffer(), marketIdBuf],
          program.programId,
        );
        const [globalStatePda] = PublicKey.findProgramAddressSync(
          [Buffer.from('config')],
          program.programId,
        );

        const userUsdc = await getAssociatedTokenAddress(USDC_MINT, publicKey);
        const winningMint = outcomeMints[winningOutcome];
        const userWinningTokens = await getAssociatedTokenAddress(winningMint, publicKey);

        const tx = await program.methods
          .claimPayout(new BN(marketId))
          .accounts({
            user: publicKey,
            globalState: globalStatePda,
            market: marketPda,
            pool: poolPda,
            vaultAuthority: vaultAuthPda,
            vault: vaultPda,
            userPosition: positionPda,
            userUsdc,
            winningMint,
            userWinningTokens,
            tokenProgram: TOKEN_PROGRAM_ID,
          } as any)
          .rpc();

        setTxHash(tx);
        toast.success(`Payout claimed! TX: ${tx.slice(0, 8)}...`);
      } catch (e: unknown) {
        const message = parseTransactionError(e);
        setError(message);
        toast.error(message);
      } finally {
        setLoading(false);
      }
    },
    [program, publicKey, marketId, connection],
  );

  const claimRefund = useCallback(
    async () => {
      if (!program || !publicKey || marketId === null) {
        const msg = 'Please connect your wallet first.';
        setError(msg);
        toast.error(msg);
        return;
      }

      setLoading(true);
      setError(null);
      setTxHash(null);

      try {
        const marketIdBuf = Buffer.alloc(8);
        marketIdBuf.writeBigUInt64LE(BigInt(marketId));

        const [marketPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('market'), marketIdBuf],
          program.programId,
        );
        const [poolPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('pool'), marketIdBuf],
          program.programId,
        );
        const [vaultAuthPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('vault_authority'), marketIdBuf],
          program.programId,
        );
        const [vaultPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('vault'), marketIdBuf],
          program.programId,
        );
        const [positionPda] = PublicKey.findProgramAddressSync(
          [Buffer.from('position'), publicKey.toBuffer(), marketIdBuf],
          program.programId,
        );

        const userUsdc = await getAssociatedTokenAddress(USDC_MINT, publicKey);

        const tx = await program.methods
          .claimRefund(new BN(marketId))
          .accounts({
            user: publicKey,
            market: marketPda,
            pool: poolPda,
            vaultAuthority: vaultAuthPda,
            vault: vaultPda,
            userPosition: positionPda,
            userUsdc,
            tokenProgram: TOKEN_PROGRAM_ID,
          } as any)
          .rpc();

        setTxHash(tx);
        toast.success(`Refund claimed! TX: ${tx.slice(0, 8)}...`);
      } catch (e: unknown) {
        const message = parseTransactionError(e);
        setError(message);
        toast.error(message);
      } finally {
        setLoading(false);
      }
    },
    [program, publicKey, marketId, connection],
  );

  return { claimPayout, claimRefund, loading, error, txHash };
}
