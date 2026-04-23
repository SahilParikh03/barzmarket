import { useQuery } from '@tanstack/react-query';

interface MarketImages {
  coverImage?: string | null;
  outcomeA: string | null;
  outcomeB: string | null;
}

export function useMarketImages(marketId: string | undefined) {
  return useQuery<MarketImages | null>({
    queryKey: ['market-images', marketId],
    queryFn: async () => {
      if (!marketId) return null;
      const res = await fetch(`/api/market-images?marketId=${marketId}`);
      return res.json();
    },
    enabled: !!marketId,
  });
}

export function useAllMarketImages() {
  return useQuery<Record<string, MarketImages>>({
    queryKey: ['market-images', 'all'],
    queryFn: async () => {
      const res = await fetch('/api/market-images');
      return res.json();
    },
    staleTime: 60_000,
  });
}
