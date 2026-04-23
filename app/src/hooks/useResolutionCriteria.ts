import { useQuery } from '@tanstack/react-query';

export function useResolutionCriteria(marketId: number | null) {
  return useQuery<string | null>({
    queryKey: ['resolution-criteria', marketId],
    queryFn: async () => {
      if (marketId == null) return null;
      const res = await fetch(`/api/resolution-criteria?marketId=${marketId}`);
      return res.json();
    },
    enabled: marketId != null,
  });
}
