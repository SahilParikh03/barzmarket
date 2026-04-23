interface PhaseBannerProps {
  phase: string;
  winningOutcome?: number | null;
  outcomeLabels?: string[];
}

export function PhaseIndicator({ phase, winningOutcome, outcomeLabels = ['YES', 'NO'] }: PhaseBannerProps) {
  if (phase === 'active') {
    return null; // No banner for active markets — show the swap UI normally
  }

  if (phase === 'halted') {
    return (
      <div className="bg-yellow-950/40 border border-yellow-500/30 rounded-xl p-4 mb-6">
        <div className="flex items-center gap-2">
          <span className="text-yellow-400 font-medium">Trading Closed</span>
        </div>
        <p className="text-zinc-400 text-sm mt-1">
          This market is halted. Oracle resolution is in progress — results expected within 2–4 hours.
        </p>
      </div>
    );
  }

  if (phase === 'resolved') {
    const winner =
      winningOutcome !== null && winningOutcome !== undefined
        ? outcomeLabels[winningOutcome]
        : 'Unknown';
    return (
      <div className="bg-blue-950/40 border border-blue-500/30 rounded-xl p-4 mb-6">
        <div className="flex items-center gap-2">
          <span className="text-blue-400 font-medium">Market Resolved</span>
        </div>
        <p className="text-zinc-400 text-sm mt-1">
          Winner: <span className="text-white font-medium">{winner}</span>.{' '}
          Connect your wallet to claim your payout.
        </p>
      </div>
    );
  }

  if (phase === 'refunded') {
    return (
      <div className="bg-zinc-800/40 border border-zinc-600 rounded-xl p-4 mb-6">
        <div className="flex items-center gap-2">
          <span className="text-zinc-400 font-medium">Market Refunded</span>
        </div>
        <p className="text-zinc-500 text-sm mt-1">
          This market was cancelled. Connect your wallet to claim your refund.
        </p>
      </div>
    );
  }

  return null;
}
