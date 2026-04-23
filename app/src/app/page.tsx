'use client';
import { useState, useEffect } from 'react';
import { MarketCard, PlaceholderCard } from '@/components/MarketCard';
import { HowItWorksButton } from '@/components/HowItWorks';

import { useMarkets } from '@/hooks/useMarkets';
import { usePool } from '@/hooks/usePool';
import type { MarketData } from '@/hooks/useMarkets';
import { useNavStore } from '@/hooks/useNavStore';
import { useAllMarketImages } from '@/hooks/useMarketImages';
import { FeaturedMarket } from '@/components/FeaturedMarket';

function MarketCardWithPool({ market, images }: { market: MarketData; images?: { outcomeA: string | null; outcomeB: string | null } | null }) {
  const { data: pool } = usePool(Number(market.marketId));
  return <MarketCard market={market} yesPriceBps={pool?.yesPriceBps ?? 5000} images={images} />;
}

function EmptySoundwave() {
  const heights = [4, 8, 14, 20, 14, 8, 4];
  return (
    <div className="flex justify-center items-end gap-[3px] mb-4 opacity-25" style={{ height: '24px' }}>
      {heights.map((h, i) => (
        <span key={i} className="soundwave-bar" style={{ height: `${h}px` }} />
      ))}
    </div>
  );
}

const BLOCKED_MARKET_IDS: bigint[] = [534741n, 819303n, 606731n];

function isHiddenMarket(market: MarketData): boolean {
  if (BLOCKED_MARKET_IDS.includes(market.marketId)) return true;
  // Hide refunded markets
  if (market.phase === 'refunded') return true;
  // Hide zero-volume, past-deadline markets with generic YES/NO labels
  const nowSeconds = BigInt(Math.floor(Date.now() / 1000));
  const deadlinePassed = nowSeconds > market.resolutionDeadline;
  if (
    Number(market.totalVolume) === 0 &&
    deadlinePassed &&
    (market.outcomes[0] === 'YES' && market.outcomes[1] === 'NO')
  ) return true;
  return false;
}

function matchesSearch(market: MarketData, query: string): boolean {
  if (!query.trim()) return true;
  const q = query.toLowerCase();
  return (
    market.question.toLowerCase().includes(q) ||
    market.outcomes.some(o => o.toLowerCase().includes(q))
  );
}

/** Fill grid to minimum count so layout doesn't look sparse */
function PlaceholderCards({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <PlaceholderCard key={`placeholder-${i}`} />
      ))}
    </>
  );
}

export default function Home() {
  const { data: markets, isLoading, error } = useMarkets();
  const { data: allImages } = useAllMarketImages();
  const [, setTick] = useState(0);
  const { activeTab, searchQuery } = useNavStore();

  // Tick every 30s for countdown updates
  useEffect(() => {
    const interval = setInterval(() => setTick(t => t + 1), 30000);
    return () => clearInterval(interval);
  }, []);

  // Base filter: not hidden, not resolved
  const nonResolved = markets?.filter(
    m => !isHiddenMarket(m) && m.phase !== 'resolved'
  ) ?? [];

  // Apply tab filter (Live = all active; Daily/Weekly/Monthly = filter by marketType)
  const tabFiltered = activeTab === 'live'
    ? nonResolved
    : nonResolved.filter(m => m.marketType === activeTab);

  // Apply search filter
  const activeMarkets = tabFiltered.filter(m => matchesSearch(m, searchQuery));

  const activeCount = activeMarkets.length;
  const placeholderCount = activeCount > 0 && activeCount < 4 ? 4 - activeCount : 0;

  return (
    <div>
      {/* Hero */}
      <div className="flex items-start justify-between mb-8">
        <div>
          <h1 className="text-[2rem] font-bold text-white mb-2 tracking-tight leading-tight">
            Bet on the charts.
          </h1>
          <p className="text-muted text-sm max-w-md leading-relaxed">
            Real USDC. 24-hour markets. Predict which artists will chart on Spotify.
          </p>
        </div>
        <div className="flex flex-col items-end gap-3">
          <HowItWorksButton />
        </div>
      </div>

      {/* Featured Market Hero */}
      <FeaturedMarket />

      {/* Section header */}
      <div id="active-markets" className="flex items-center justify-between mb-3">
        <h2 className="text-xs font-semibold text-muted uppercase tracking-widest">Active Markets</h2>
        {markets && (
          <span className="text-xs text-navy-400">
            {activeCount} market{activeCount !== 1 ? 's' : ''}
          </span>
        )}
      </div>

      {/* Loading skeletons */}
      {isLoading && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map(i => (
            <div
              key={i}
              className="bg-navy-800 border border-navy-600/50 rounded-lg animate-pulse"
              style={{ height: '200px' }}
            />
          ))}
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="bg-red-950/25 border border-red-800/40 rounded-lg p-4 text-red-400 text-sm">
          Failed to load markets. Make sure your wallet is connected to devnet.
        </div>
      )}

      {/* Empty state */}
      {markets && activeCount === 0 && (
        <div className="bg-navy-800 border border-navy-600/50 rounded-lg p-14 text-center">
          <EmptySoundwave />
          <p className="text-muted text-sm">No active markets yet. Check back soon.</p>
        </div>
      )}

      {/* Active market grid */}
      {markets && activeCount > 0 && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {activeMarkets.map(market => (
              <MarketCardWithPool key={market.publicKey.toString()} market={market} images={allImages?.[market.marketId.toString()] ?? null} />
            ))}

            {/* Placeholder cards for sparse grids */}
            <PlaceholderCards count={placeholderCount} />
          </div>
        </>
      )}

    </div>
  );
}
