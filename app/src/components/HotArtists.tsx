'use client';
import { useState, useEffect } from 'react';

interface Artist {
  name: string;
  dailyStreams: string;
}

interface HotArtistsData {
  updated: string;
  artists: Artist[];
}

export function HotArtists() {
  const [data, setData] = useState<HotArtistsData | null>(null);

  useEffect(() => {
    fetch('/hot-artists.json')
      .then(r => r.json())
      .then(setData)
      .catch(() => {});
  }, []);

  if (!data) return null;

  return (
    <div className="bg-[#111D35] border border-[#1E2D4A] rounded-card p-4">
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-xs font-semibold text-muted uppercase tracking-widest">Hot Artists</h2>
        <svg className="w-3.5 h-3.5 text-navy-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
        </svg>
      </div>

      {/* Artist rows */}
      <div className="space-y-1">
        {data.artists.map((artist, i) => (
          <a
            key={artist.name}
            href={`https://x.com/search?q=${encodeURIComponent(artist.name)}&src=typed_query`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 px-2 py-2 rounded-md hover:bg-[#1A2A45] transition-colors group"
          >
            <span className="text-xs font-bold text-teal-400 w-4 shrink-0">{i + 1}</span>
            <span className="flex-1 text-sm text-white font-medium truncate group-hover:text-teal-300 transition-colors">
              {artist.name}
            </span>
            <span className="text-xs text-muted shrink-0">
              {artist.dailyStreams} daily 🔥
            </span>
          </a>
        ))}
      </div>

      {/* Footer */}
      <div className="mt-3 pt-3 border-t border-[#1E2D4A]">
        <button className="text-xs text-navy-400 hover:text-muted transition-colors">
          Explore all →
        </button>
      </div>
    </div>
  );
}
