'use client';
import { useState, useEffect, useMemo } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';

const PAGE_SIZE = 10;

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

type Rank = 1 | 2 | 3;

const PODIUM_STYLES: Record<Rank, {
  accent: string;
  border: string;
  ringHover: string;
  badgeBg: string;
  glow: string;
  label: string;
}> = {
  1: {
    accent: 'text-[#FFD700]',
    border: 'border-[#FFD700]/40',
    ringHover: 'hover:border-[#FFD700]/60',
    badgeBg: 'bg-[#FFD700]/20',
    glow: 'shadow-[0_8px_32px_rgba(255,215,0,0.12)]',
    label: '1st',
  },
  2: {
    accent: 'text-[#C0C0C0]',
    border: 'border-[#C0C0C0]/30',
    ringHover: 'hover:border-[#C0C0C0]/50',
    badgeBg: 'bg-[#C0C0C0]/20',
    glow: '',
    label: '2nd',
  },
  3: {
    accent: 'text-[#CD7F32]',
    border: 'border-[#CD7F32]/30',
    ringHover: 'hover:border-[#CD7F32]/50',
    badgeBg: 'bg-[#CD7F32]/20',
    glow: '',
    label: '3rd',
  },
};

function CrownIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 16"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M2 14 L4 4 L8 8 L12 2 L16 8 L20 4 L22 14 Z" />
      <rect x="2" y="14" width="20" height="1.5" />
    </svg>
  );
}

interface PodiumCardProps {
  rank: Rank;
  entry: LeaderboardEntry;
  isMe: boolean;
}

function PodiumCard({ rank, entry, isMe }: PodiumCardProps) {
  const style = PODIUM_STYLES[rank];
  const isFirst = rank === 1;
  const isPositive = entry.total_pnl >= 0;
  return (
    <div
      className={`bg-[#111D35] border rounded-card transition-all duration-200 hover:-translate-y-0.5 ${
        style.border
      } ${style.ringHover} ${style.glow} ${
        isFirst ? 'p-5 md:p-6' : 'p-4 md:p-5'
      } ${isMe ? 'ring-1 ring-blue-500/40' : ''}`}
    >
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <div
            className={`flex items-center justify-center rounded-full font-bold ${
              style.badgeBg
            } ${style.accent} ${
              isFirst ? 'w-9 h-9 text-base' : 'w-8 h-8 text-sm'
            }`}
          >
            {rank}
          </div>
          <span className={`text-[10px] font-bold uppercase tracking-wider ${style.accent}`}>
            {style.label}
          </span>
        </div>
        {isFirst && <CrownIcon className={`w-5 h-3.5 ${style.accent}`} />}
      </div>

      <div className="mb-3">
        <p className={`font-mono text-white ${isFirst ? 'text-sm' : 'text-xs'}`}>
          {`${entry.wallet.slice(0, 4)}...${entry.wallet.slice(-4)}`}
          {isMe && <span className="ml-2 text-[10px] text-blue-400/80">(you)</span>}
        </p>
      </div>

      <div className="mb-3">
        <p className="text-[10px] font-semibold text-muted uppercase tracking-wider mb-1">
          Total PNL
        </p>
        <p
          className={`font-price font-bold ${
            isPositive ? 'text-emerald-400' : 'text-red-400'
          } ${isFirst ? 'text-2xl md:text-3xl' : 'text-xl md:text-2xl'}`}
        >
          {isPositive ? '+' : ''}
          {entry.total_pnl.toFixed(2)}
          <span className={`ml-1 ${isFirst ? 'text-sm' : 'text-xs'} text-muted font-normal`}>
            USDC
          </span>
        </p>
      </div>

      <div className="flex items-center justify-between text-xs pt-3 border-t border-[#1E2D4A]">
        <div>
          <p className="text-[10px] text-muted uppercase tracking-wider">Markets</p>
          <p className="text-white font-semibold">{entry.markets_traded}</p>
        </div>
        <div className="text-right">
          <p className="text-[10px] text-muted uppercase tracking-wider">Win Rate</p>
          <p className="text-white font-semibold">{entry.win_rate.toFixed(1)}%</p>
        </div>
      </div>
    </div>
  );
}

type PageItem = number | 'ellipsis-left' | 'ellipsis-right';

function buildPageItems(currentPage: number, totalPages: number): PageItem[] {
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const items: PageItem[] = [1];
  if (currentPage > 2) items.push('ellipsis-left');
  if (currentPage !== 1 && currentPage !== totalPages) items.push(currentPage);
  if (currentPage < totalPages - 1) items.push('ellipsis-right');
  items.push(totalPages);
  return items;
}

export default function Leaderboard() {
  const { publicKey } = useWallet();
  const [data, setData] = useState<LeaderboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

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

  const podiumEntries = useMemo(
    () => data?.leaderboard.slice(0, 3) ?? [],
    [data],
  );
  const tableEntries = useMemo(
    () => data?.leaderboard.slice(3) ?? [],
    [data],
  );
  const tableTotal = tableEntries.length;
  const totalPages = Math.max(1, Math.ceil(tableTotal / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * PAGE_SIZE;
  const pagedEntries = useMemo(
    () => tableEntries.slice(startIndex, startIndex + PAGE_SIZE),
    [tableEntries, startIndex],
  );
  const tableRankOffset = podiumEntries.length;
  const showPagination = tableTotal > PAGE_SIZE;
  const pageItems = useMemo(
    () => (showPagination ? buildPageItems(safePage, totalPages) : []),
    [showPagination, safePage, totalPages],
  );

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
        <>
          {podiumEntries.length === 1 && (
            <div className="mb-6 flex justify-center">
              <div className="w-full max-w-sm">
                <PodiumCard
                  rank={1}
                  entry={podiumEntries[0]}
                  isMe={connectedWallet === podiumEntries[0].wallet}
                />
              </div>
            </div>
          )}

          {podiumEntries.length === 2 && (
            <div className="mb-6 grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4 md:items-end max-w-2xl mx-auto">
              <div className="md:order-2">
                <PodiumCard
                  rank={1}
                  entry={podiumEntries[0]}
                  isMe={connectedWallet === podiumEntries[0].wallet}
                />
              </div>
              <div className="md:order-1">
                <PodiumCard
                  rank={2}
                  entry={podiumEntries[1]}
                  isMe={connectedWallet === podiumEntries[1].wallet}
                />
              </div>
            </div>
          )}

          {podiumEntries.length === 3 && (
            <div className="mb-6 grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4 md:items-end">
              <div className="md:order-2">
                <PodiumCard
                  rank={1}
                  entry={podiumEntries[0]}
                  isMe={connectedWallet === podiumEntries[0].wallet}
                />
              </div>
              <div className="md:order-1">
                <PodiumCard
                  rank={2}
                  entry={podiumEntries[1]}
                  isMe={connectedWallet === podiumEntries[1].wallet}
                />
              </div>
              <div className="md:order-3">
                <PodiumCard
                  rank={3}
                  entry={podiumEntries[2]}
                  isMe={connectedWallet === podiumEntries[2].wallet}
                />
              </div>
            </div>
          )}

          {tableEntries.length > 0 && (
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
                {pagedEntries.map((entry, i) => {
                  const isMe = connectedWallet === entry.wallet;
                  const isPositive = entry.total_pnl >= 0;
                  const rank = tableRankOffset + startIndex + i + 1;
                  return (
                    <tr
                      key={entry.wallet}
                      className={`border-b border-[#1E2D4A] last:border-0 transition-colors ${
                        isMe ? 'bg-blue-500/10' : 'hover:bg-[#0B1426]/40'
                      }`}
                    >
                      <td className="px-4 py-3 text-sm font-medium text-muted">#{rank}</td>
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

          {showPagination && (
            <div className="mt-4 flex items-center justify-between gap-3 flex-wrap">
              <p className="text-xs text-muted">
                Page {safePage} of {totalPages}
              </p>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  disabled={safePage === 1}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all ${
                    safePage === 1
                      ? 'bg-[#1E2D4A] border-[#1E2D4A] text-navy-400 cursor-not-allowed'
                      : 'bg-[#0B1426] hover:bg-[#162240] border-[#1E2D4A] text-muted hover:text-white'
                  }`}
                >
                  Previous
                </button>
                <div className="flex items-center gap-1">
                  {pageItems.map((item, idx) => {
                    if (item === 'ellipsis-left' || item === 'ellipsis-right') {
                      return (
                        <span
                          key={`${item}-${idx}`}
                          className="px-2 text-xs text-muted select-none"
                        >
                          …
                        </span>
                      );
                    }
                    const isActive = item === safePage;
                    return (
                      <button
                        key={item}
                        onClick={() => setCurrentPage(item)}
                        className={`min-w-[2rem] px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-all ${
                          isActive
                            ? 'bg-blue-500/15 border-blue-500/40 text-blue-400'
                            : 'bg-[#0B1426] hover:bg-[#162240] border-[#1E2D4A] text-muted hover:text-white'
                        }`}
                      >
                        {item}
                      </button>
                    );
                  })}
                </div>
                <button
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  disabled={safePage === totalPages}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all ${
                    safePage === totalPages
                      ? 'bg-[#1E2D4A] border-[#1E2D4A] text-navy-400 cursor-not-allowed'
                      : 'bg-[#0B1426] hover:bg-[#162240] border-[#1E2D4A] text-muted hover:text-white'
                  }`}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
