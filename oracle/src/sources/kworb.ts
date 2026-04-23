import axios from 'axios';
import * as cheerio from 'cheerio';

export interface ChartEntry {
  rank: number;
  title: string;
  artist: string;
  streams?: number;
  change?: string; // "NEW", "+3", "-1", etc.
}

export interface KworbChartResult {
  region: string;
  frequency: string;
  category: string;
  fetchedAt: string;
  entries: ChartEntry[];
  sourceUrl: string;
}

function buildKworbUrl(region: string, frequency: string, category: string): string {
  // category: "songs" or "albums"
  // region: "us", "global", "gb", etc.
  const freq = frequency === 'daily' ? 'daily' : 'weekly';

  // All charts (including global) use /spotify/country/ path
  if (category === 'albums') {
    return `https://kworb.net/spotify/country/${region}_${freq}_al.html`;
  }
  return `https://kworb.net/spotify/country/${region}_${freq}.html`;
}

export async function fetchKworbChart(
  region: string,
  frequency: string,
  date: string,
  category: string
): Promise<KworbChartResult> {
  const url = buildKworbUrl(region, frequency, category);

  const response = await axios.get(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; Barzmarket Oracle/1.0)',
      'Accept': 'text/html,application/xhtml+xml',
    },
    timeout: 15000,
  });

  const $ = cheerio.load(response.data as string);
  const entries: ChartEntry[] = [];

  // Kworb uses <table class="sortable"> for chart tables
  const table = $('table.sortable').first();

  if (table.length === 0) {
    throw new Error(`No chart table found at ${url}`);
  }

  table.find('tbody tr').each((_index, row) => {
    const cells = $(row).find('td');
    if (cells.length < 7) return;

    // Cell 0: position, Cell 1: change, Cell 2: "Artist - Title" combined
    const rankText = $(cells[0]).text().trim();
    const rank = parseInt(rankText, 10);
    if (isNaN(rank)) return;

    const change = $(cells[1]).text().trim() || undefined;

    // Cell 2 contains artist and title as separate <a> tags: "Artist - Title"
    const links = $(cells[2]).find('a');
    let artist = '';
    let title = '';
    if (links.length >= 2) {
      artist = $(links[0]).text().trim();
      title = $(links[1]).text().trim();
    } else {
      // Fallback: parse "Artist - Title" from text
      const fullText = $(cells[2]).text().trim();
      const dashIdx = fullText.indexOf(' - ');
      if (dashIdx > 0) {
        artist = fullText.slice(0, dashIdx).trim();
        title = fullText.slice(dashIdx + 3).trim();
      } else {
        title = fullText;
      }
    }

    // Cell 6: streams (formatted with commas)
    let streams: number | undefined;
    if (cells.length >= 7) {
      const streamsText = $(cells[6]).text().trim().replace(/,/g, '');
      const parsed = parseInt(streamsText, 10);
      if (!isNaN(parsed)) streams = parsed;
    }

    if (title) {
      entries.push({ rank, title, artist, streams, change });
    }
  });

  return {
    region,
    frequency,
    category,
    fetchedAt: new Date().toISOString(),
    entries: entries.slice(0, 200), // top 200
    sourceUrl: url,
  };
}

// Get the #1 entry from a chart
export async function getChartWinner(
  region: string,
  frequency: string,
  date: string,
  category: string
): Promise<ChartEntry | null> {
  const result = await fetchKworbChart(region, frequency, date, category);
  return result.entries.find(e => e.rank === 1) ?? null;
}

// Check if a specific title/artist appears in the top N
export function isInTopN(
  entries: ChartEntry[],
  titleOrArtist: string,
  topN: number
): boolean {
  const query = titleOrArtist.toLowerCase();
  return entries
    .filter(e => e.rank <= topN)
    .some(e =>
      e.title.toLowerCase().includes(query) ||
      e.artist.toLowerCase().includes(query)
    );
}
