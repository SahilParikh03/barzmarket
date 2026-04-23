import { fetchKworbChart, ChartEntry, KworbChartResult } from './sources/kworb';
import { SpotontrackClient } from './sources/spotontrack';

export interface MarketResolutionInput {
  marketId: number;
  question: string;
  outcomes: string[];  // e.g. ["Album A", "Album B"] or ["YES", "NO"]
  oracleSource: {
    chartRegion: string;
    chartFrequency: string;
    chartDate: string;
    chartCategory: string;
  };
  // For "which is #1" markets: compare outcomes against chart #1
  // For "will X chart" markets: check if outcome 0's subject appears in chart
  resolutionMode: 'compare_top' | 'top_n_check';
  topN?: number; // for top_n_check mode
}

export interface ResolutionResult {
  confident: boolean;
  winningOutcome: number;  // index into outcomes[]
  reasoning: string;
  kworbData: KworbChartResult;
  spotontrackVerified: boolean;
  spotontrackData?: any;
}

export async function resolveMarket(
  input: MarketResolutionInput,
  spotontrack: SpotontrackClient | null
): Promise<ResolutionResult> {
  const { oracleSource } = input;

  // Step 1: Fetch Kworb chart
  console.log(`[Resolver] Fetching Kworb chart: ${oracleSource.chartRegion} ${oracleSource.chartFrequency} ${oracleSource.chartCategory}`);
  const kworbData = await fetchKworbChart(
    oracleSource.chartRegion,
    oracleSource.chartFrequency,
    oracleSource.chartDate,
    oracleSource.chartCategory
  );

  if (kworbData.entries.length === 0) {
    throw new Error(`No chart data found from Kworb for ${JSON.stringify(oracleSource)}`);
  }

  let winningOutcome = 0;
  let reasoning = '';
  let confident = true;

  if (input.resolutionMode === 'compare_top') {
    // Find which outcome label matches the #1 chart entry
    const topEntry = kworbData.entries[0];

    // Try to match outcomes against chart entries
    const matchScores = input.outcomes.map(outcome => {
      const query = outcome.toLowerCase();
      // Check if chart #1 title or artist matches
      if (
        topEntry.title.toLowerCase().includes(query) ||
        topEntry.artist.toLowerCase().includes(query) ||
        query.includes(topEntry.title.toLowerCase()) ||
        query.includes(topEntry.artist.toLowerCase())
      ) {
        return 10; // strong match
      }
      // Check top 3 for weaker match
      for (let i = 1; i < Math.min(3, kworbData.entries.length); i++) {
        const entry = kworbData.entries[i];
        if (entry.title.toLowerCase().includes(query) || entry.artist.toLowerCase().includes(query)) {
          return 5 - i;
        }
      }
      return 0;
    });

    const maxScore = Math.max(...matchScores);
    winningOutcome = matchScores.indexOf(maxScore);

    if (maxScore === 0) {
      // No clear match — use position 0 (YES) as default but flag as not confident
      confident = false;
      reasoning = `No clear match found. Chart #1: "${topEntry.title}" by "${topEntry.artist}". Outcomes: ${input.outcomes.join(', ')}. Manual review required.`;
    } else {
      reasoning = `Chart #1: "${topEntry.title}" by "${topEntry.artist}" matches outcome "${input.outcomes[winningOutcome]}"`;
    }
  } else if (input.resolutionMode === 'top_n_check') {
    // YES/NO market: does outcome[0]'s subject appear in top N?
    const topN = input.topN ?? 50;
    const subject = input.outcomes[0]; // YES outcome label contains the search subject
    const query = subject.toLowerCase();

    const found = kworbData.entries
      .filter((e: ChartEntry) => e.rank <= topN)
      .some((e: ChartEntry) =>
        e.title.toLowerCase().includes(query) ||
        e.artist.toLowerCase().includes(query)
      );

    winningOutcome = found ? 0 : 1; // 0=YES (appeared), 1=NO (didn't appear)
    reasoning = found
      ? `"${subject}" found in top ${topN} chart entries`
      : `"${subject}" NOT found in top ${topN} chart entries`;
  }

  // Step 2: Cross-verify with Spotontrack (optional)
  let spotontrackVerified = false;
  let spotontrackData: any = null;

  if (spotontrack) {
    try {
      const spotTop = await spotontrack.getChartTop(
        oracleSource.chartRegion,
        oracleSource.chartFrequency,
        oracleSource.chartDate,
        oracleSource.chartCategory
      );

      if (spotTop) {
        spotontrackData = spotTop;
        const kworbTop = kworbData.entries[0];
        // Sources agree if titles are similar
        const agree = spotTop.title.toLowerCase().includes(kworbTop.title.toLowerCase().slice(0, 10)) ||
          kworbTop.title.toLowerCase().includes(spotTop.title.toLowerCase().slice(0, 10));
        spotontrackVerified = agree;
        if (!agree) {
          confident = false;
          reasoning += ` [CONFLICT: Kworb #1="${kworbTop.title}" vs Spotontrack #1="${spotTop.title}"]`;
        }
      }
    } catch (err) {
      console.warn('[Resolver] Spotontrack verification failed:', err);
    }
  }

  return {
    confident,
    winningOutcome,
    reasoning,
    kworbData,
    spotontrackVerified,
    spotontrackData,
  };
}
