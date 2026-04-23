'use client';
import { useState } from 'react';
import { useMarketActivity, ActivityItem } from '@/hooks/useMarketActivity';

function truncateAddress(addr: string): string {
  return addr.slice(0, 4) + '...' + addr.slice(-4);
}

function relativeTime(timestamp: number): string {
  const diff = Math.floor(Date.now() / 1000) - timestamp;
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

const MIN_AMOUNT_OPTIONS = [
  { label: 'Min amount', value: 0 },
  { label: '$1+', value: 1 },
  { label: '$5+', value: 5 },
  { label: '$10+', value: 10 },
  { label: '$25+', value: 25 },
];

const FILTER_OPTIONS = [
  { label: 'All', value: 'all' },
  { label: 'Buys', value: 'bought' },
  { label: 'Sells', value: 'sold' },
];

function ActivityRow({ item }: { item: ActivityItem }) {
  const isBuy = item.action === 'bought';
  const amountColor = isBuy ? 'text-emerald-400' : 'text-red-400';

  return (
    <div className="flex items-center justify-between text-sm py-2.5 px-2 rounded-lg hover:bg-[#1E2D4A]/40 transition-colors border-b border-[#1E2D4A]/30 last:border-0">
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <span className="font-mono text-white text-xs">
          {truncateAddress(item.wallet)}
        </span>
        <span className={`text-xs font-medium ${amountColor}`}>
          {item.action}
        </span>
        <span className={`font-price font-semibold ${amountColor}`}>
          {item.shares.toFixed(2)}
        </span>
        <span className={`text-xs font-semibold ${
          item.outcome === 'Yes' ? 'text-emerald-400' : 'text-red-400'
        }`}>
          {item.outcome}
        </span>
        {item.pricePerShare > 0 && (
          <span className="text-muted text-xs font-price">
            @ ${item.pricePerShare.toFixed(2)}
          </span>
        )}
        <span className="text-muted text-xs font-price">
          (${item.totalUsd.toFixed(2)})
        </span>
      </div>
      <span className="text-muted text-xs shrink-0 ml-2">
        {relativeTime(item.timestamp)}
      </span>
    </div>
  );
}

export function ActivityTab({ marketId }: { marketId: number }) {
  const { data, isLoading } = useMarketActivity(marketId);
  const [actionFilter, setActionFilter] = useState('all');
  const [minAmount, setMinAmount] = useState(0);

  const filtered = (data ?? []).filter((item) => {
    if (actionFilter !== 'all' && item.action !== actionFilter) return false;
    if (item.totalUsd < minAmount) return false;
    return true;
  });

  return (
    <div>
      {/* Header with filters and Live indicator */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="bg-[#0B1426] border border-[#1E2D4A] rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-blue-500"
          >
            {FILTER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <select
            value={minAmount}
            onChange={(e) => setMinAmount(Number(e.target.value))}
            className="bg-[#0B1426] border border-[#1E2D4A] rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-blue-500"
          >
            {MIN_AMOUNT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="relative flex h-2.5 w-2.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-500" />
          </span>
          <span className="text-xs font-semibold text-red-400 uppercase tracking-wide">
            Live
          </span>
        </div>
      </div>

      {/* Activity list */}
      {isLoading ? (
        <div className="space-y-3 animate-pulse">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-10 bg-[#1E2D4A]/50 rounded-lg" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-muted/60 text-center py-8">
          No activity found
        </p>
      ) : (
        <div>
          {filtered.map((item) => (
            <ActivityRow key={item.signature} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}
