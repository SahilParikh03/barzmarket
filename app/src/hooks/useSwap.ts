'use client';
import { useState, useCallback } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { useConnection } from '@solana/wallet-adapter-react';
import { useProgram } from './useProgram';
import { PublicKey, SystemProgram } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddress, createAssociatedTokenAccountInstruction, ASSOCIATED_TOKEN_PROGRAM_ID } from '@solana/spl-token';
import BN from 'bn.js';
import { USDC_MINT } from '@/lib/programId';
import { toast } from './useToastStore';
import { recordReferralTrade } from './useReferral';

// Maps Anchor error codes to human-readable messages
const ANCHOR_ERROR_MESSAGES: Record<string, string> = {
  MarketNotActive: 'This market is not currently accepting trades.',
  BetCapExceeded: 'Maximum bet is $100 per market.',
  PositionCapExceeded: 'This trade would exceed the 30% position limit.',
  InsufficientShares: 'Not enough shares to complete this swap.',
  SolvencyCapExceeded: 'Solvency cap reached — try a smaller amount or the other side.',
  MarketNotResolved: 'Market has not been resolved yet.',
  AlreadyClaimed: 'You have already claimed your payout for this market.',
  Unauthorized: 'Your wallet is not authorized to perform this action.',
  ProgramPaused: 'The platform is currently paused.',
  InvalidOutcome: 'Invalid outcome selection.',
  Overflow: 'Arithmetic overflow — try a smaller amount.',
  TimelockNotExpired: 'Emergency refund timelock has not expired yet.',
  OracleSourceMismatch: 'Oracle data does not match market source configuration.',
  InvalidPhaseTransition: 'Cannot transition market to the requested phase.',
  MarketNotHalted: 'Market must be halted before it can be resolved.',
};

export function parseTransactionError(error: unknown): string {
  const msg = (error as { message?: string })?.message ?? '';

  // Anchor custom error — e.g. "Error Code: BetCapExceeded."
  const codeMatch = msg.match(/Error Code: (\w+)/);
  if (codeMatch) {
    const code = codeMatch[1];
    return ANCHOR_ERROR_MESSAGES[code] ?? `Transaction failed: ${code}`;
  }

  // User rejected the transaction in their wallet
  if (
    msg.includes('User rejected') ||
    msg.includes('Transaction cancelled') ||
    msg.includes('rejected the request')
  ) {
    return 'Transaction cancelled.';
  }

  // Insufficient SOL for fees
  if (msg.includes('insufficient funds') || msg.includes('0x1')) {
    return 'Insufficient SOL for transaction fees. Top up your wallet.';
  }

  // Network / RPC issues
  if (
    msg.includes('Network') ||
    msg.includes('fetch') ||
    msg.includes('timeout') ||
    msg.includes('429')
  ) {
    return 'Network error — check your connection and try again.';
  }

  return msg || 'Transaction failed. Please try again.';
}

export function useSwap(marketId: number | null) {
  const { program } = useProgram();
  const { publicKey } = useWallet();
  const { connection } = useConnection();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);

  const depositAndSwap = useCallback(
    async (
      outcome: 0 | 1,
      usdcAmount: number, // in dollars (e.g., 10 = $10)
      outcomeMints: PublicKey[],
      resolutionDeadline?: bigint,
    ) => {
      if (!program || !publicKey || !marketId) {
        const msg = 'Please connect your wallet first.';
        setError(msg);
        toast.error(msg);
        return;
      }

      // Client-side deadline check — block trades on expired markets
      if (resolutionDeadline !== undefined) {
        const nowSeconds = BigInt(Math.floor(Date.now() / 1000));
        if (nowSeconds > resolutionDeadline) {
          const msg = 'Trading closed — this market has passed its deadline.';
          setError(msg);
          toast.error(msg);
          return;
        }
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
        const userOutcomeTokens = await getAssociatedTokenAddress(
          outcomeMints[outcome],
          publicKey,
        );
        const outcomeMint = outcomeMints[outcome];

        // Ensure the user's outcome token ATA exists
        const ataInfo = await connection.getAccountInfo(userOutcomeTokens);
        const preInstructions = [];
        if (!ataInfo) {
          preInstructions.push(
            createAssociatedTokenAccountInstruction(
              publicKey,
              userOutcomeTokens,
              publicKey,
              outcomeMints[outcome],
            )
          );
        }

        const usdcLamports = new BN(Math.floor(usdcAmount * 1_000_000));

        // === DEBUG: simulate first to get full logs ===
        const simTx = await program.methods
          .depositAndSwap(new BN(marketId), outcome, usdcLamports, new BN(0))
          .accounts({
            user: publicKey,
            globalState: globalStatePda,
            market: marketPda,
            pool: poolPda,
            vaultAuthority: vaultAuthPda,
            vault: vaultPda,
            userPosition: positionPda,
            userUsdc,
            userOutcomeTokens,
            outcomeMint,
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          } as any)
          .preInstructions(preInstructions)
          .transaction();

        simTx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
        simTx.feePayer = publicKey;

        const sim = await connection.simulateTransaction(simTx);
        console.log('SIM LOGS:', JSON.stringify(sim.value.logs, null, 2));
        if (sim.value.err) {
          console.error('SIM ERROR:', JSON.stringify(sim.value.err, null, 2));
        }
        // === END DEBUG ===

        const tx = await program.methods
          .depositAndSwap(new BN(marketId), outcome, usdcLamports, new BN(0))
          .accounts({
            user: publicKey,
            globalState: globalStatePda,
            market: marketPda,
            pool: poolPda,
            vaultAuthority: vaultAuthPda,
            vault: vaultPda,
            userPosition: positionPda,
            userUsdc,
            userOutcomeTokens,
            outcomeMint,
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          } as any)
          .preInstructions(preInstructions)
          .rpc();

        setTxHash(tx);
        toast.success(`Bet placed! TX: ${tx.slice(0, 8)}…`);
        recordReferralTrade(publicKey.toBase58());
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

  return { depositAndSwap, loading, error, txHash };
}
