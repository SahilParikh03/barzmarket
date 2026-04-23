'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { MarketData } from '@/hooks/useMarkets';
import { shouldShowVolume } from '@/lib/volumeThreshold';

interface MarketCardProps {
  market: MarketData;
  yesPriceBps?: number;
  images?: { coverImage?: string | null; outcomeA: string | null; outcomeB: string | null } | null;
}

function PhaseBadge({ phase, deadlinePassed }: { phase: string; deadlinePassed?: boolean }) {
  if (phase === 'active' && !deadlinePassed) {
    return (
      <span className="flex items-center gap-1.5 text-[10px] font-semibold text-emerald-400">
        <span className="relative flex h-2 w-2">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
        </span>
        Live
      </span>
    );
  }
  if (phase === 'active' && deadlinePassed) {
    return (
      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full border bg-orange-500/10 text-orange-400 border-orange-500/25">
        Ended
      </span>
    );
  }
  const styles: Record<string, string> = {
    halted:   'bg-yellow-500/10 text-yellow-400 border-yellow-500/25',
    resolved: 'bg-blue-500/10 text-blue-400 border-blue-500/25',
    refunded: 'bg-[#1E2D4A] text-muted border-[#2A3F5F]',
  };
  const labels: Record<string, string> = {
    halted: 'Halted', resolved: 'Resolved', refunded: 'Refunded',
  };
  return (
    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full border ${styles[phase] ?? styles['halted']}`}>
      {labels[phase] ?? 'Unknown'}
    </span>
  );
}

function timeRemaining(deadlineSeconds: bigint): string {
  const now = BigInt(Math.floor(Date.now() / 1000));
  const diff = deadlineSeconds - now;
  if (diff <= 0n) return 'Ended';
  const hours = Number(diff / 3600n);
  const minutes = Number((diff % 3600n) / 60n);
  if (hours > 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function marketTypeLabel(marketType: string): string {
  switch (marketType) {
    case 'daily': return 'Daily Chart';
    case 'weekly': return 'Weekly';
    case 'monthly': return 'Monthly';
    default: return 'Market';
  }
}

function isNewMarket(market: MarketData): boolean {
  const now = BigInt(Math.floor(Date.now() / 1000));
  const hoursToDeadline = Number((market.resolutionDeadline - now) / 3600n);
  if (market.marketType === 'daily') return hoursToDeadline > 20;
  if (market.marketType === 'weekly') return hoursToDeadline > 144; // 6 days
  if (market.marketType === 'monthly') return hoursToDeadline > 648; // 27 days
  return false;
}

export function MarketCard({ market, yesPriceBps = 5000, images }: MarketCardProps) {
  const router = useRouter();
  const yesPrice = yesPriceBps / 10000;
  const noPrice = (10000 - yesPriceBps) / 10000;
  const yesUsd = yesPrice.toFixed(2);
  const noUsd = noPrice.toFixed(2);
  const yesPct = Math.round(yesPriceBps / 100);
  const noPct = Math.round((10000 - yesPriceBps) / 100);
  const volume = (Number(market.totalVolume) / 1_000_000).toFixed(2);
  const timeLeft = timeRemaining(market.resolutionDeadline);
  const nowSeconds = BigInt(Math.floor(Date.now() / 1000));
  const deadlinePassed = nowSeconds > market.resolutionDeadline;

  const labelA = market.outcomes[0] ?? 'YES';
  const labelB = market.outcomes[1] ?? 'NO';

  const isResolved = market.phase === 'resolved';
  const winnerIdx = market.winningOutcome;
  const hasCover = !!images?.coverImage;
  const isNew = !isResolved && !deadlinePassed && isNewMarket(market);

  const leadingA = yesPriceBps >= 5000;
  const leadingPct = leadingA ? yesPct : noPct;

  return (
    <Link href={`/market/${market.marketId.toString()}`}>
      <div className="bg-navy-800 border border-navy-600/50 rounded-lg hover:border-brand-blue/60 hover:shadow-[0_0_15px_rgba(59,130,246,0.3)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 cursor-pointer group overflow-hidden">

        {/* Banner image (only if cover exists) — full image, no overlay */}
        {hasCover && (
          <img
            src={images!.coverImage!}
            alt=""
            className="w-full object-cover object-center"
            style={{ aspectRatio: '3.5 / 1' }}
          />
        )}

        <div className="p-4">
          {/* Header: badges, title, meta */}
          <div className="flex items-start gap-3 mb-3">
            {/* Thumbnail (only when no cover) */}
            {!hasCover && (
              <div className="w-10 h-10 rounded-lg bg-navy-700 flex items-center justify-center shrink-0">
                <svg className="w-4 h-4 text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
                </svg>
              </div>
            )}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <PhaseBadge phase={market.phase} deadlinePassed={deadlinePassed} />
                {isNew && (
                  <span className="text-brand-blue text-[10px] uppercase tracking-wider font-semibold">&#10022; NEW</span>
                )}
              </div>
              <h3 className="text-white font-semibold text-sm leading-tight line-clamp-2 group-hover:text-blue-100 transition-colors">
                {market.question}
              </h3>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-[10px] text-navy-400 font-mono">{marketTypeLabel(market.marketType)}</span>
                <span className="text-navy-500">&middot;</span>
                <span className="text-[10px] text-navy-400 font-mono">
                  {timeLeft === 'Ended' ? 'Ended' : `${timeLeft} left`}
                </span>
              </div>
            </div>
            {/* Leading percentage badge */}
            <div className="bg-navy-700 rounded-full w-10 h-10 flex items-center justify-center shrink-0">
              <span className="text-xs font-mono font-bold text-white">{leadingPct}%</span>
            </div>
          </div>

          {/* Outcome rows */}
          <div className="space-y-2">
            {/* Outcome A */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                router.push(`/market/${market.marketId.toString()}?side=0`);
              }}
              className={`w-full flex items-center gap-3 rounded-[10px] p-2.5 cursor-pointer border transition-all duration-200 relative overflow-hidden ${
                isResolved && winnerIdx === 0
                  ? 'bg-emerald-500/10 border-emerald-500/30'
                  : isResolved && winnerIdx === 1
                  ? 'bg-navy-900/50 opacity-50 border-[#1e2a45]'
                  : 'bg-navy-900/50 border-[#1e2a45] outcome-row-green'
              }`}
            >
              {images?.outcomeA ? (
                <img src={images.outcomeA} alt="" className="w-8 h-8 rounded-full object-cover ring-2 ring-navy-600 shrink-0" />
              ) : (
                <div className="w-8 h-8 rounded-full bg-navy-700 flex items-center justify-center text-xs text-muted shrink-0">
                  {labelA.charAt(0).toUpperCase()}
                </div>
              )}
              <span className="text-sm text-white uppercase tracking-wide font-medium flex-1 min-w-0 truncate text-left">
                {labelA}
              </span>
              <span className={`text-sm font-mono font-bold ${leadingA ? 'text-emerald-400' : 'text-red-400'}`}>
                {yesPct}%
              </span>
              <span className={`text-sm font-mono font-bold ${leadingA ? 'text-emerald-400' : 'text-red-400'}`}>
                ${yesUsd}
              </span>
            </button>

            {/* Outcome B */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                router.push(`/market/${market.marketId.toString()}?side=1`);
              }}
              className={`w-full flex items-center gap-3 rounded-[10px] p-2.5 cursor-pointer border transition-all duration-200 relative overflow-hidden ${
                isResolved && winnerIdx === 1
                  ? 'bg-emerald-500/10 border-emerald-500/30'
                  : isResolved && winnerIdx === 0
                  ? 'bg-navy-900/50 opacity-50 border-[#1e2a45]'
                  : 'bg-navy-900/50 border-[#1e2a45] outcome-row-red'
              }`}
            >
              {images?.outcomeB ? (
                <img src={images.outcomeB} alt="" className="w-8 h-8 rounded-full object-cover ring-2 ring-navy-600 shrink-0" />
              ) : (
                <div className="w-8 h-8 rounded-full bg-navy-700 flex items-center justify-center text-xs text-muted shrink-0">
                  {labelB.charAt(0).toUpperCase()}
                </div>
              )}
              <span className="text-sm text-white uppercase tracking-wide font-medium flex-1 min-w-0 truncate text-left">
                {labelB}
              </span>
              <span className={`text-sm font-mono font-bold ${!leadingA ? 'text-emerald-400' : 'text-red-400'}`}>
                {noPct}%
              </span>
              <span className={`text-sm font-mono font-bold ${!leadingA ? 'text-emerald-400' : 'text-red-400'}`}>
                ${noUsd}
              </span>
            </button>
          </div>

          {/* Footer */}
          <div className="flex items-center gap-2 border-t border-navy-600/30 pt-3 mt-3">
            {shouldShowVolume(market.totalVolume) && (
              <>
                <span className="text-[11px] text-muted font-mono">
                  Vol ${volume}
                </span>
                <span className="text-navy-500">&middot;</span>
              </>
            )}
            <span className="text-[11px] text-muted">
              Spotify US Daily
            </span>
            <span className="flex-1" />
            <span className="text-[11px] text-muted font-mono">
              {new Date(Number(market.resolutionDeadline) * 1000).toLocaleDateString('en-CA')}
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}

/** Placeholder card for sparse grids */
export function PlaceholderCard() {
  return (
    <div className="border border-dashed border-navy-600/50 rounded-lg flex items-center justify-center p-8">
      <span className="text-sm text-navy-400">More markets dropping soon</span>
    </div>
  );
}
