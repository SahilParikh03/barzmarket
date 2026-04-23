'use client';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import Link from 'next/link';
import { useMarket, useMarkets } from '@/hooks/useMarkets';
import { usePool } from '@/hooks/usePool';
import { useMarketActivity, ActivityItem } from '@/hooks/useMarketActivity';
import { shouldShowVolume } from '@/lib/volumeThreshold';

interface FeaturedConfig {
  marketId: number;
  artistImage: string;
  newsSnippet: string;
}

function timeRemaining(deadlineSeconds: bigint): string {
  const now = BigInt(Math.floor(Date.now() / 1000));
  const diff = deadlineSeconds - now;
  if (diff <= 0n) return 'Ended';
  const hours = Number(diff / 3600n);
  const minutes = Number((diff % 3600n) / 60n);
  if (hours > 24) return `${Math.floor(hours / 24)}d ${hours % 24}h left`;
  if (hours > 0) return `${hours}h ${minutes}m left`;
  return `${minutes}m left`;
}

function marketTypeLabel(marketType: string): string {
  switch (marketType) {
    case 'daily': return 'Daily Chart';
    case 'weekly': return 'Weekly';
    case 'monthly': return 'Monthly';
    default: return 'Market';
  }
}

const FLOAT_DURATION = 3500; // ms
const STAGGER_DELAY = 1200; // ms between trades
const MAX_INITIAL_TRADES = 4;

interface FloatingTrade {
  id: string;
  totalUsd: number;
  outcome: 'Yes' | 'No';
  delay: number; // ms delay before animation starts
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function scheduleFloats(
  items: { signature: string; totalUsd: number; outcome: 'Yes' | 'No' }[],
  suffix: string,
  setTrades: React.Dispatch<React.SetStateAction<FloatingTrade[]>>,
) {
  const shuffled = shuffle(items);
  const timers: NodeJS.Timeout[] = [];
  shuffled.forEach((t, i) => {
    // Add trade after stagger delay — it animates immediately on mount
    timers.push(setTimeout(() => {
      const id = t.signature + suffix + '-' + i;
      setTrades(prev => [...prev, { id, totalUsd: t.totalUsd, outcome: t.outcome, delay: 0 }]);
      // Remove after animation completes
      timers.push(setTimeout(() => {
        setTrades(prev => prev.filter(tr => tr.id !== id));
      }, FLOAT_DURATION + 200));
    }, i * STAGGER_DELAY));
  });
  return timers;
}

function FloatingTrades({ marketId }: { marketId: number }) {
  const { data: activity } = useMarketActivity(marketId);
  const [trades, setTrades] = useState<FloatingTrade[]>([]);
  const seenSigs = useRef<Set<string>>(new Set());
  const initialized = useRef(false);
  const timersRef = useRef<NodeJS.Timeout[]>([]);

  useEffect(() => {
    return () => { timersRef.current.forEach(clearTimeout); };
  }, []);

  useEffect(() => {
    if (!activity || activity.length === 0) return;

    if (!initialized.current) {
      initialized.current = true;
      const initial = activity.slice(0, MAX_INITIAL_TRADES);
      initial.forEach(t => seenSigs.current.add(t.signature));
      timersRef.current = scheduleFloats(initial, '-init', setTrades);
      return;
    }

    const newOnes = activity.filter(t => !seenSigs.current.has(t.signature));
    if (newOnes.length === 0) return;
    newOnes.forEach(t => seenSigs.current.add(t.signature));
    const newTimers = scheduleFloats(newOnes.slice(0, 5), '', setTrades);
    timersRef.current.push(...newTimers);
  }, [activity]);

  return (
    <>
      <style>{`
        @keyframes floatUp {
          0% { opacity: 1; transform: translateY(0); }
          70% { opacity: 0.7; }
          100% { opacity: 0; transform: translateY(-70px); }
        }
      `}</style>
      {trades.map(t => (
        <span
          key={t.id}
          className="absolute pointer-events-none z-30 font-semibold"
          style={{
            bottom: '10%',
            left: '18%',
            fontSize: '15px',
            color: t.outcome === 'Yes' ? '#4ade80' : '#ef4444',
            textShadow: '0 1px 4px rgba(0,0,0,0.8)',
            animation: `floatUp ${FLOAT_DURATION}ms ease-out forwards`,
          }}
        >
          +${t.totalUsd.toFixed(2)}
        </span>
      ))}
    </>
  );
}

function FeaturedSlide({ config }: { config: FeaturedConfig }) {
  const { data: market } = useMarket(config.marketId);
  const { data: pool } = usePool(config.marketId);

  if (!market) {
    return (
      <div className="bg-navy-800 border border-navy-600/50 rounded-xl animate-pulse" style={{ height: '340px' }} />
    );
  }

  const yesPriceBps = pool?.yesPriceBps ?? 5000;
  const yesPrice = (yesPriceBps / 10000).toFixed(2);
  const noPrice = ((10000 - yesPriceBps) / 10000).toFixed(2);
  const yesPct = Math.round(yesPriceBps / 100);
  const noPct = Math.round((10000 - yesPriceBps) / 100);
  const volume = (Number(market.totalVolume) / 1_000_000).toFixed(2);
  const timeLeft = timeRemaining(market.resolutionDeadline);
  const labelA = market.outcomes[0] ?? 'YES';
  const labelB = market.outcomes[1] ?? 'NO';
  const mType = Object.keys(market as any).includes('marketType')
    ? (market as any).marketType
    : 'daily';

  return (
    <div className="flex flex-col md:flex-row gap-6 md:gap-0">
      {/* Left: Market data */}
      <div className="md:w-[50%] flex flex-col justify-center order-2 md:order-1">
        <h3 className="text-2xl md:text-3xl font-bold text-white leading-tight mb-5">
          {market.question}
        </h3>

        {/* Outcome boxes */}
        <div className="flex gap-3 mb-4">
          <Link
            href={`/market/${config.marketId}`}
            className="group flex-1 rounded-lg p-3 border bg-navy-900/60 border-navy-600/40 hover:bg-brand-blue/10 hover:border-brand-blue/40 transition-all"
          >
            <span className="text-xs text-muted uppercase tracking-wide font-semibold block mb-1 group-hover:text-white transition-colors">{labelA}</span>
            <span className="text-white font-mono font-bold text-lg block">${yesPrice}</span>
            <span className="text-xs font-mono font-semibold inline-block mt-1 px-2 py-0.5 rounded-full bg-teal-400/20 text-teal-400">
              {yesPct}%
            </span>
          </Link>
          <Link
            href={`/market/${config.marketId}`}
            className="group flex-1 rounded-lg p-3 border bg-navy-900/60 border-navy-600/40 hover:bg-brand-blue/10 hover:border-brand-blue/40 transition-all"
          >
            <span className="text-xs text-muted uppercase tracking-wide font-semibold block mb-1 group-hover:text-white transition-colors">{labelB}</span>
            <span className="text-white font-mono font-bold text-lg block">${noPrice}</span>
            <span className="text-xs font-mono font-semibold inline-block mt-1 px-2 py-0.5 rounded-full bg-teal-400/20 text-teal-400">
              {noPct}%
            </span>
          </Link>
        </div>

        {/* Meta line */}
        <div className="flex items-center gap-2 text-xs text-muted font-mono mb-4">
          {shouldShowVolume(market.totalVolume) && (
            <>
              <span>Vol ${volume}</span>
              <span className="text-navy-500">&middot;</span>
            </>
          )}
          <span>{marketTypeLabel(mType)}</span>
          <span className="text-navy-500">&middot;</span>
          <span>{timeLeft}</span>
        </div>

        {/* News snippet */}
        <p className="text-sm text-muted leading-relaxed mb-5">
          {config.newsSnippet}
        </p>

        {/* CTA */}
        <Link
          href={`/market/${config.marketId}`}
          className="inline-flex items-center gap-2 text-white font-semibold text-sm px-5 py-2.5 rounded-lg transition-all duration-200 w-fit"
          style={{ background: 'linear-gradient(135deg, rgba(59,130,246,0.8), rgba(37,99,235,0.8))' }}
          onMouseEnter={e => { e.currentTarget.style.background = 'linear-gradient(135deg, #3B82F6, #2563EB)'; e.currentTarget.style.boxShadow = '0 0 12px rgba(59,130,246,0.3)'; }}
          onMouseLeave={e => { e.currentTarget.style.background = 'linear-gradient(135deg, rgba(59,130,246,0.8), rgba(37,99,235,0.8))'; e.currentTarget.style.boxShadow = 'none'; }}
        >
          Bet Now
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
          </svg>
        </Link>
      </div>

      {/* Right: Artist image */}
      <div className="md:w-[50%] relative order-1 md:order-2 overflow-hidden" style={{ minHeight: '150px' }}>
        <div className="relative w-full h-[150px] md:h-[380px] flex items-center justify-center">
          <img
            src={config.artistImage}
            alt={`${labelA} vs ${labelB}`}
            className="h-full object-contain drop-shadow-2xl"
          />
          {/* Top gradient blend */}
          <div className="absolute top-0 left-0 right-0 h-16 bg-gradient-to-b from-navy-800 to-transparent z-20 pointer-events-none" />
          {/* Bottom gradient blend */}
          <div className="absolute bottom-0 left-0 right-0 h-16 bg-gradient-to-t from-navy-800 to-transparent z-20 pointer-events-none" />
          {/* Floating trade feed */}
          <FloatingTrades marketId={config.marketId} />
        </div>
      </div>
    </div>
  );
}

export function FeaturedMarket() {
  const [rawConfigs, setRawConfigs] = useState<FeaturedConfig[]>([]);
  const [current, setCurrent] = useState(0);
  const [hovered, setHovered] = useState(false);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const { data: markets } = useMarkets();

  useEffect(() => {
    fetch('/api/featured')
      .then(r => r.json())
      .then((data: FeaturedConfig[]) => {
        if (Array.isArray(data) && data.length > 0) setRawConfigs(data);
      })
      .catch(() => {});
  }, []);

  // Filter out resolved/refunded markets
  const configs = useMemo(() => {
    if (!markets || markets.length === 0) return rawConfigs;
    return rawConfigs.filter(c => {
      const m = markets.find(mk => Number(mk.marketId) === c.marketId);
      if (!m) return true; // keep if not found on-chain yet
      return m.phase !== 'resolved' && m.phase !== 'refunded';
    });
  }, [rawConfigs, markets]);

  const total = configs.length;

  const next = useCallback(() => {
    setCurrent(c => (c + 1) % total);
  }, [total]);

  const prev = useCallback(() => {
    setCurrent(c => (c - 1 + total) % total);
  }, [total]);

  // Auto-advance every 8s, pause on hover
  useEffect(() => {
    if (total <= 1 || hovered) {
      if (intervalRef.current) clearInterval(intervalRef.current);
      intervalRef.current = null;
      return;
    }
    intervalRef.current = setInterval(next, 8000);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [total, hovered, next]);

  if (configs.length === 0) return null;

  return (
    <div
      className="bg-navy-800 border border-navy-600/50 rounded-xl p-6 md:p-8 mb-8 hover:shadow-[0_0_20px_rgba(59,130,246,0.2)] transition-all duration-300 overflow-hidden relative"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Header row */}
      <div className="flex items-center justify-between mb-5">
        <span className="text-[10px] font-semibold text-muted uppercase tracking-[0.15em]">
          &#9670; Featured
        </span>
        {total > 1 && (
          <div className="flex items-center gap-3">
            <span className="text-xs text-navy-400 font-mono">{current + 1} of {total}</span>
            <div className="flex gap-1">
              <button
                onClick={prev}
                className="w-7 h-7 rounded-md bg-navy-700 hover:bg-navy-600 flex items-center justify-center text-muted hover:text-white transition-colors"
                aria-label="Previous featured market"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                </svg>
              </button>
              <button
                onClick={next}
                className="w-7 h-7 rounded-md bg-navy-700 hover:bg-navy-600 flex items-center justify-center text-muted hover:text-white transition-colors"
                aria-label="Next featured market"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Slide */}
      <FeaturedSlide config={configs[current]} />
    </div>
  );
}
