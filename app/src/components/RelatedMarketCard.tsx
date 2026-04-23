"use client";
import { useState, useEffect } from "react";

interface RelatedMarket {
  title: string;
  url: string;
  platform: string;
}

export default function RelatedMarketCard({ marketId }: { marketId: number | string | null }) {
  const [data, setData] = useState<RelatedMarket | null>(null);

  useEffect(() => {
    if (marketId == null) return;
    fetch(`/api/related-markets?marketId=${marketId}`)
      .then(r => {
        if (!r.ok) return null;
        return r.json();
      })
      .then(d => { if (d) setData(d); })
      .catch(() => {});
  }, [marketId]);

  if (!data) return null;

  return (
    <div className="bg-[#111D35] border border-[#1E2D4A] rounded-lg p-4">
      <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">
        Related Markets
      </h3>
      <p className="text-sm text-white font-medium mb-3">{data.title}</p>
      <a
        href={data.url}
        target="_blank"
        rel="noopener noreferrer"
        className="block w-full text-center py-2.5 px-4 bg-[#162240] hover:bg-[#1E2D4A] border border-[#1E2D4A] hover:border-blue-500/40 text-white text-sm font-medium rounded-lg transition-colors"
      >
        Trade on {data.platform} →
      </a>
    </div>
  );
}
