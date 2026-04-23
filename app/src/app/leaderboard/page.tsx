'use client';
import { useState, useEffect } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';

interface LeaderboardEntry {
  wallet: string;
  total_pnl: number;
  markets_traded: number;
  wins: number;
  losses: number;
  win_rate: number;
}

interface LeaderboardData {
  updated_at: string;
  leaderboard: LeaderboardEntry[];
}

function truncateWallet(wallet: string): string {
  return `${wallet.slice(0, 4)}...${wallet.slice(-4)}`;
}

function timeAgo(isoString: string): string {
  const diff = Date.now() - new Date(isoString).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'just now';
  if (minutes === 1) return '1 minute ago';
  return `${minutes} minutes ago`;
}

export default function Leaderboard() {
  const { publicKey } = useWallet();
  const [data, setData] = useState<LeaderboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/leaderboard')
      .then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then(d => {
        setData(d);
        setLoading(false);
      })
      .catch(() => {
        setError('Failed to load leaderboard. Please try again later.');
        setLoading(false);
      });
  }, []);

  const connectedWallet = publicKey?.toString();

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-[2rem] font-bold text-white mb-2 tracking-tight">Leaderboard</h1>
        <p className="text-muted text-sm">Ranked by total PNL across all resolved markets</p>
      </div>

      {data && (
        <p className="text-xs text-muted mb-4">
          Last updated: {timeAgo(data.updated_at)}
        </p>
      )}

      {loading && (
        <div className="space-y-2">
          {[1, 2, 3, 4, 5].map(i => (
            <div
              key={i}
              className="bg-[#111D35] border border-[#1E2D4A] rounded-card animate-pulse"
              style={{ height: '52px' }}
            />
          ))}
        </div>
      )}

      {error && (
        <div className="bg-red-500/10 border border-red-500/20 text-red-400 rounded-card p-4 text-sm">
          {error}
        </div>
      )}

      {!loading && !error && data?.leaderboard.length === 0 && (
        <div className="bg-[#111D35] border border-[#1E2D4A] rounded-card p-14 text-center">
          <p className="text-muted text-sm">
            No trades resolved yet. Start trading to appear on the leaderboard.
          </p>
        </div>
      )}

      {!loading && !error && data && data.leaderboard.length > 0 && (
        <div className="bg-[#111D35] border border-[#1E2D4A] rounded-card overflow-hidden">
          <table className="w-full">
            <thead>
              <tr className="border-b border-[#1E2D4A]">
                <th className="text-left text-xs text-muted font-semibold px-4 py-3 w-12">Rank</th>
                <th className="text-left text-xs text-muted font-semibold px-4 py-3">Wallet</th>
                <th className="text-right text-xs text-muted font-semibold px-4 py-3">Total PNL</th>
                <th className="text-right text-xs text-muted font-semibold px-4 py-3 hidden sm:table-cell">Markets</th>
                <th className="text-right text-xs text-muted font-semibold px-4 py-3 hidden sm:table-cell">Win Rate</th>
              </tr>
            </thead>
            <tbody>
              {data.leaderboard.map((entry, i) => {
                const isMe = connectedWallet === entry.wallet;
                const isPositive = entry.total_pnl >= 0;
                return (
                  <tr
                    key={entry.wallet}
                    className={`border-b border-[#1E2D4A] last:border-0 transition-colors ${
                      isMe ? 'bg-blue-500/10' : 'hover:bg-[#0B1426]/40'
                    }`}
                  >
                    <td className="px-4 py-3 text-sm font-medium text-muted">#{i + 1}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-sm font-mono ${
                          isMe ? 'text-blue-400 font-semibold' : 'text-white'
                        }`}
                      >
                        {truncateWallet(entry.wallet)}
                        {isMe && (
                          <span className="ml-2 text-xs text-blue-400/70">(you)</span>
                        )}
                      </span>
                    </td>
                    <td
                      className={`px-4 py-3 text-right text-sm font-semibold font-price ${
                        isPositive ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {isPositive ? '+' : ''}
                      {entry.total_pnl.toFixed(2)} USDC
                    </td>
                    <td className="px-4 py-3 text-right text-sm text-muted hidden sm:table-cell">
                      {entry.markets_traded}
                    </td>
                    <td className="px-4 py-3 text-right text-sm text-white hidden sm:table-cell">
                      {entry.win_rate.toFixed(1)}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
