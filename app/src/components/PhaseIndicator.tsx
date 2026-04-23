import { PublicKey } from '@solana/web3.js';

interface PhaseIndicatorProps {
  phase: string;
  winningOutcome?: number | null;
  outcomeLabels?: string[];
  publicKey?: PublicKey | null;
  position?: { shares: bigint[]; claimed: boolean } | null;
  onClaim?: () => void;
  claimLoading?: boolean;
  claimTxHash?: string | null;
  claimError?: string | null;
  deadlinePassed?: boolean;
}

export function PhaseIndicator({
  phase,
  winningOutcome,
  outcomeLabels = ['YES', 'NO'],
  publicKey,
  position,
  onClaim,
  claimLoading,
  claimTxHash,
  claimError,
  deadlinePassed,
}: PhaseIndicatorProps) {
  if (phase === 'active' && deadlinePassed) {
    return (
      <div className="bg-orange-950/40 border border-orange-500/30 rounded-xl p-4 mb-6">
        <span className="text-orange-400 font-medium">Trading Closed</span>
        <p className="text-zinc-400 text-sm mt-1">Deadline has passed &mdash; awaiting resolution.</p>
      </div>
    );
  }

  if (phase === 'active') return null;

  if (phase === 'halted') {
    return (
      <div className="bg-yellow-950/40 border border-yellow-500/30 rounded-xl p-4 mb-6">
        <span className="text-yellow-400 font-medium">Trading Closed</span>
        <p className="text-zinc-400 text-sm mt-1">Oracle resolution in progress &mdash; results within 2&ndash;4 hours.</p>
      </div>
    );
  }

  if (phase === 'resolved') {
    const winner = winningOutcome != null ? outcomeLabels[winningOutcome] : 'Unknown';
    const hasWinningShares =
      winningOutcome != null && position && position.shares[winningOutcome] > 0n;

    return (
      <div className="bg-blue-950/40 border border-blue-500/30 rounded-xl p-4 mb-6">
        <span className="text-blue-400 font-medium">Market Resolved &mdash; Winner: {winner}</span>

        {!publicKey && (
          <p className="text-zinc-400 text-sm mt-1">Connect your wallet to claim your payout.</p>
        )}

        {publicKey && !hasWinningShares && (
          <p className="text-zinc-400 text-sm mt-1">Nothing to claim &mdash; you don&apos;t hold the winning outcome.</p>
        )}

        {publicKey && hasWinningShares && position?.claimed && (
          <p className="text-emerald-400 text-sm mt-1 flex items-center gap-1.5">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            Payout claimed!
          </p>
        )}

        {publicKey && hasWinningShares && !position?.claimed && (
          <div className="mt-2 space-y-2">
            <button
              onClick={onClaim}
              disabled={claimLoading}
              className="bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors"
            >
              {claimLoading ? 'Claiming...' : 'Claim Payout'}
            </button>
            {claimTxHash && (
              <p className="text-emerald-400 text-xs">TX: {claimTxHash.slice(0, 8)}...</p>
            )}
            {claimError && (
              <p className="text-red-400 text-xs">{claimError}</p>
            )}
          </div>
        )}
      </div>
    );
  }

  if (phase === 'refunded') {
    const hasShares = position && (position.shares[0] > 0n || position.shares[1] > 0n);

    return (
      <div className="bg-zinc-800/40 border border-zinc-600 rounded-xl p-4 mb-6">
        <span className="text-zinc-400 font-medium">Market Refunded</span>

        {!publicKey && (
          <p className="text-zinc-500 text-sm mt-1">Connect your wallet to claim your refund.</p>
        )}

        {publicKey && !hasShares && (
          <p className="text-zinc-500 text-sm mt-1">Nothing to claim &mdash; you don&apos;t have a position in this market.</p>
        )}

        {publicKey && hasShares && position?.claimed && (
          <p className="text-emerald-400 text-sm mt-1 flex items-center gap-1.5">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            Refund claimed!
          </p>
        )}

        {publicKey && hasShares && !position?.claimed && (
          <div className="mt-2 space-y-2">
            <button
              onClick={onClaim}
              disabled={claimLoading}
              className="bg-zinc-600 hover:bg-zinc-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors"
            >
              {claimLoading ? 'Claiming...' : 'Claim Refund'}
            </button>
            {claimTxHash && (
              <p className="text-emerald-400 text-xs">TX: {claimTxHash.slice(0, 8)}...</p>
            )}
            {claimError && (
              <p className="text-red-400 text-xs">{claimError}</p>
            )}
          </div>
        )}
      </div>
    );
  }

  return null;
}
