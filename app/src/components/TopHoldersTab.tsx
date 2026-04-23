'use client';
import { useMarketHolders, HolderData } from '@/hooks/useMarketHolders';

function truncateAddress(addr: string): string {
  return addr.slice(0, 4) + '...' + addr.slice(-4);
}

function HolderColumn({
  title,
  holders,
  colorClass,
}: {
  title: string;
  holders: HolderData[];
  colorClass: string;
}) {
  return (
    <div className="flex-1 min-w-0">
      <h4 className="text-sm font-semibold text-muted uppercase tracking-wide mb-3">
        {title} Holders
      </h4>
      {holders.length === 0 ? (
        <p className="text-sm text-muted/60">No holders yet</p>
      ) : (
        <div className="space-y-1.5">
          {holders.map((h, i) => (
            <div
              key={h.wallet}
              className="flex items-center justify-between text-sm py-1.5 px-2 rounded-lg hover:bg-[#1E2D4A]/40 transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-muted/50 text-xs font-price w-5 shrink-0">
                  {i + 1}
                </span>
                <span className="font-mono text-white text-xs truncate">
                  {truncateAddress(h.wallet)}
                </span>
              </div>
              <span className={`font-price font-semibold ${colorClass} shrink-0 ml-2`}>
                {(Number(h.shares) / 1e6).toFixed(2)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function TopHoldersTab({ marketId }: { marketId: number }) {
  const { data, isLoading } = useMarketHolders(marketId);

  if (isLoading) {
    return (
      <div className="space-y-3 animate-pulse">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="h-8 bg-[#1E2D4A]/50 rounded-lg" />
        ))}
      </div>
    );
  }

  const yesHolders = data?.yes ?? [];
  const noHolders = data?.no ?? [];

  return (
    <div className="flex gap-6">
      <HolderColumn title="Yes" holders={yesHolders} colorClass="text-emerald-400" />
      <div className="w-px bg-[#1E2D4A] shrink-0" />
      <HolderColumn title="No" holders={noHolders} colorClass="text-red-400" />
    </div>
  );
}
