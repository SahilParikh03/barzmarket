'use client';

interface PriceChartProps {
  yesPriceBps: number;
  noPriceBps: number;
  marketId: number;
  outcomeLabels?: string[];
}

export function PriceChart({ yesPriceBps, noPriceBps, outcomeLabels }: PriceChartProps) {
  const yesPrice = (yesPriceBps / 100).toFixed(0);
  const noPrice = (noPriceBps / 100).toFixed(0);
  const labelA = outcomeLabels?.[0] ?? 'YES';
  const labelB = outcomeLabels?.[1] ?? 'NO';

  return (
    <div className="bg-[#111D35] border border-[#1E2D4A] rounded-card p-5">
      <h3 className="text-white font-medium mb-4">Current Prices</h3>

      {/* Price bars */}
      <div className="space-y-3 mb-4">
        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="text-emerald-400 font-medium">{labelA}</span>
            <span className="text-emerald-400 font-bold">{yesPrice}&cent;</span>
          </div>
          <div className="h-2 bg-[#1E2D4A] rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-500 rounded-full transition-all duration-500"
              style={{ width: `${yesPriceBps / 100}%` }}
            />
          </div>
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="text-red-400 font-medium">{labelB}</span>
            <span className="text-red-400 font-bold">{noPrice}&cent;</span>
          </div>
          <div className="h-2 bg-[#1E2D4A] rounded-full overflow-hidden">
            <div
              className="h-full bg-red-500 rounded-full transition-all duration-500"
              style={{ width: `${noPriceBps / 100}%` }}
            />
          </div>
        </div>
      </div>

      <p className="text-navy-400 text-xs">
        Prices update as users trade. Powered by bonding curve.
      </p>
    </div>
  );
}
