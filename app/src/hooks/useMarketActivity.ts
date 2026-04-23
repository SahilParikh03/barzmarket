'use client';
import { useQuery } from '@tanstack/react-query';
import { useConnection } from '@solana/wallet-adapter-react';
import { PublicKey } from '@solana/web3.js';
import { PROGRAM_ID } from '@/lib/programId';
import bs58 from 'bs58';

export interface ActivityItem {
  signature: string;
  wallet: string;
  action: 'bought' | 'sold';
  shares: number;
  outcome: 'Yes' | 'No';
  pricePerShare: number;
  totalUsd: number;
  timestamp: number;
}

// Anchor discriminators
const DEPOSIT_AND_SWAP_DISC = [138, 139, 7, 220, 35, 165, 233, 122];
const SWAP_DISC = [248, 198, 158, 145, 225, 117, 135, 200];

const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

function matchDisc(data: Buffer, disc: number[]): boolean {
  return disc.every((v, i) => data[i] === v);
}

function getSharesFromBalanceChanges(
  tx: any,
  signer: string,
): number {
  const pre = tx.meta?.preTokenBalances || [];
  const post = tx.meta?.postTokenBalances || [];

  for (const p of post) {
    if (p.owner !== signer || p.mint === USDC_MINT) continue;
    const preBal = pre.find(
      (b: any) => b.accountIndex === p.accountIndex,
    );
    const preAmt = preBal ? Number(preBal.uiTokenAmount.amount) : 0;
    const postAmt = Number(p.uiTokenAmount.amount);
    const diff = postAmt - preAmt;
    if (diff > 0) return diff / 1e6;
  }
  return 0;
}

export function useMarketActivity(marketId: number | null) {
  const { connection } = useConnection();

  return useQuery({
    queryKey: ['activity', marketId],
    queryFn: async (): Promise<ActivityItem[]> => {
      if (marketId === null) return [];

      const marketIdBuf = Buffer.alloc(8);
      marketIdBuf.writeBigUInt64LE(BigInt(marketId));
      const [marketPda] = PublicKey.findProgramAddressSync(
        [Buffer.from('market'), marketIdBuf],
        PROGRAM_ID,
      );

      const signatures = await connection.getSignaturesForAddress(marketPda, {
        limit: 50,
      });
      console.log('[Activity] marketPda:', marketPda.toString(), 'signatures:', signatures.length);

      if (signatures.length === 0) return [];

      const txs = await connection.getParsedTransactions(
        signatures.map((s) => s.signature),
        { maxSupportedTransactionVersion: 0 },
      );
      console.log('[Activity] Parsed txs:', txs.length, 'non-null:', txs.filter(t => t !== null).length);

      const activities: ActivityItem[] = [];

      for (let i = 0; i < txs.length; i++) {
        const tx = txs[i];
        const sig = signatures[i];
        if (!tx || tx.meta?.err) continue;

        const signer =
          tx.transaction.message.accountKeys.find((k) => k.signer)?.pubkey.toString() || '';

        for (const ix of tx.transaction.message.instructions) {
          const ixProgramId = 'programId' in ix ? (ix as any).programId?.toString() : 'N/A';
          const hasData = 'data' in ix;
          console.log('[Activity] ix programId:', ixProgramId, 'hasData:', hasData, 'dataType:', hasData ? typeof (ix as any).data : 'N/A');
          if (!('programId' in ix) || !ix.programId.equals(PROGRAM_ID) || !hasData) {
            continue;
          }

          try {
            console.log('[Activity] ix.data type:', typeof (ix as any).data, 'value:', String((ix as any).data).slice(0, 80));
            const data = Buffer.from(bs58.decode(ix.data as string));

            if (matchDisc(data, DEPOSIT_AND_SWAP_DISC) && data.length >= 25) {
              const txMarketId = Number(data.readBigUInt64LE(8));
              if (txMarketId !== marketId) continue;

              const outcome = data[16];
              const usdcAmount = Number(data.readBigUInt64LE(17)) / 1e6;
              const sharesReceived = getSharesFromBalanceChanges(tx, signer);
              const pricePerShare =
                sharesReceived > 0 ? usdcAmount / sharesReceived : 0;

              activities.push({
                signature: sig.signature,
                wallet: signer,
                action: 'bought',
                shares: sharesReceived || usdcAmount,
                outcome: outcome === 0 ? 'Yes' : 'No',
                pricePerShare,
                totalUsd: usdcAmount,
                timestamp: sig.blockTime || 0,
              });
            } else if (matchDisc(data, SWAP_DISC) && data.length >= 25) {
              const txMarketId = Number(data.readBigUInt64LE(8));
              if (txMarketId !== marketId) continue;

              const outcomeIn = data[16];
              const amountIn = Number(data.readBigUInt64LE(17)) / 1e6;
              const sharesReceived = getSharesFromBalanceChanges(tx, signer);

              activities.push({
                signature: sig.signature,
                wallet: signer,
                action: 'sold',
                shares: amountIn,
                outcome: outcomeIn === 0 ? 'Yes' : 'No',
                pricePerShare: sharesReceived > 0 ? amountIn / sharesReceived : 0,
                totalUsd: amountIn,
                timestamp: sig.blockTime || 0,
              });
            }
          } catch (err) {
            console.error('[Activity] Failed to parse ix in tx', sig.signature, err);
          }
        }
      }

      return activities;
    },
    enabled: marketId !== null,
    refetchInterval: 60_000,
  });
}
