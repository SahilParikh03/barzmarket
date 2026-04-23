import axios from 'axios';

export interface SpotifyChartData {
  isrc: string;
  trackName: string;
  artistName: string;
  chartPosition: number;
  streams: number;
  date: string;
}

export interface SpotontackChartResponse {
  position: number | null;
  streams: number | null;
  trackName: string;
  artistName: string;
  available: boolean;
}

const SPOTONTRACK_BASE = 'https://api.spotontrack.com/v1';

export class SpotontrackClient {
  private apiKey: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  async getTrackChartData(
    isrc: string,
    region: string,
    date: string
  ): Promise<SpotontackChartResponse> {
    try {
      const response = await axios.get(`${SPOTONTRACK_BASE}/tracks/${isrc}/spotify/charts`, {
        params: { region, date },
        headers: { 'Authorization': `Bearer ${this.apiKey}` },
        timeout: 10000,
      });

      const data = response.data as any;
      return {
        position: data.position ?? null,
        streams: data.streams ?? null,
        trackName: data.track_name ?? data.trackName ?? '',
        artistName: data.artist_name ?? data.artistName ?? '',
        available: true,
      };
    } catch (err: any) {
      if (err.response?.status === 404 || err.response?.status === 403) {
        return { position: null, streams: null, trackName: '', artistName: '', available: false };
      }
      throw err;
    }
  }

  // Get the #1 track on a chart for cross-verification
  async getChartTop(
    region: string,
    frequency: string,
    date: string,
    category: string
  ): Promise<{ title: string; artist: string; position: number } | null> {
    try {
      const response = await axios.get(`${SPOTONTRACK_BASE}/charts/spotify`, {
        params: { region, frequency, date, category, limit: 1 },
        headers: { 'Authorization': `Bearer ${this.apiKey}` },
        timeout: 10000,
      });
      const items = (response.data as any)?.items ?? [];
      if (items.length === 0) return null;
      const top = items[0];
      return {
        title: top.track_name ?? top.title ?? '',
        artist: top.artist_name ?? top.artist ?? '',
        position: 1,
      };
    } catch {
      return null;
    }
  }
}

// Factory that returns a mock client when no API key is provided
export function createSpotontrackClient(apiKey?: string): SpotontrackClient | null {
  if (!apiKey) {
    console.warn('[Spotontrack] No API key configured — cross-verification will be skipped');
    return null;
  }
  return new SpotontrackClient(apiKey);
}
