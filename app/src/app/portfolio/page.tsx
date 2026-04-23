'use client';
import { useState, useEffect, useCallback } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { useMarkets } from '@/hooks/useMarkets';
import { useUserPosition } from '@/hooks/useUserPosition';
import { usePool } from '@/hooks/usePool';
import { useResolvedPayout } from '@/hooks/useResolvedPayout';
import type { MarketData } from '@/hooks/useMarkets';
import { SharePnlButton } from '@/components/SharePnlButton';
import Link from 'next/link';

function PositionRow({ market }: { market: MarketData }) {
  const { data: position } = useUserPosition(Number(market.marketId));
  const { data: pool } = usePool(Number(market.marketId));
  const winningMintKey = market.winningOutcome === 0 ? market.yesMintKey : market.winningOutcome === 1 ? market.noMintKey : undefined;
  const { data: resolvedPayout } = useResolvedPayout(Number(market.marketId), market.phase, market.winningOutcome, winningMintKey);

  if (!position || (position.shares[0] === 0n && position.shares[1] === 0n)) return null;

  const yesShares = Number(position.shares[0]) / 1_000_000;
  const noShares  = Number(position.shares[1]) / 1_000_000;
  const costBasis = (Number(position.costBasis) / 1_000_000).toFixed(2);

  // Determine effective phase: if on-chain is "active" but deadline passed, show "Ended"
  const nowSeconds = BigInt(Math.floor(Date.now() / 1000));
  const deadlinePassed = nowSeconds > market.resolutionDeadline;
  const effectivePhase = market.phase === 'active' && deadlinePassed ? 'ended' : market.phase;

  const phaseStyles: Record<string, string> = {
    resolved: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
    halted:   'bg-yellow-500/10 text-yellow-400 border-yellow-500/20',
    active:   'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
    ended:    'bg-orange-500/10 text-orange-400 border-orange-500/20',
    refunded: 'bg-zinc-500/10 text-zinc-400 border-zinc-500/20',
  };
  const phaseLabels: Record<string, string> = {
    resolved: 'Resolved', halted: 'Halted', active: 'Active', ended: 'Ended', refunded: 'Refunded',
  };

  return (
    <Link href={`/market/${market.marketId.toString()}`}>
      <div className="bg-[#111D35] border border-[#1E2D4A] rounded-card p-4 hover:border-blue-500/30 transition-all duration-200 cursor-pointer card-glow group">
        <div className="flex items-start gap-4">
          <div className="flex-1 min-w-0">
            <p className="text-white text-sm font-semibold mb-2.5 group-hover:text-blue-100 transition-colors line-clamp-2">
              {market.question}
            </p>
            <div className="flex items-center gap-2.5 flex-wrap">
              {yesShares > 0 && (
                <span className="text-xs font-semibold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full font-price">
                  {yesShares.toFixed(2)} YES
                </span>
              )}
              {noShares > 0 && (
                <span className="text-xs font-semibold text-red-400 bg-red-500/10 border border-red-500/20 px-2 py-0.5 rounded-full font-price">
                  {noShares.toFixed(2)} NO
                </span>
              )}
              <span className="text-xs text-muted">
                Cost: <span className="text-white font-price">${costBasis}</span>
              </span>
              {position.claimed && (
                <span className="text-xs text-muted bg-[#0B1426] border border-[#1E2D4A] px-2 py-0.5 rounded-full">
                  Claimed
                </span>
              )}
              {!position.claimed && (market.phase === 'resolved' || market.phase === 'refunded') && (
                <span className="text-xs font-semibold text-blue-400 bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded-full">
                  Claim →
                </span>
              )}
              <SharePnlButton
                question={market.question}
                outcomes={market.outcomes}
                shares={position.shares as [bigint, bigint]}
                costBasis={position.costBasis}
                phase={market.phase}
                winningOutcome={market.winningOutcome}
                yesPriceBps={pool?.yesPriceBps ?? 5000}
                vaultBalance={resolvedPayout?.vaultBalance}
                winningMintSupply={resolvedPayout?.winningMintSupply}
                variant="inline"
              />
            </div>
          </div>
          <span className={`shrink-0 text-xs font-semibold px-2.5 py-1 rounded-full border ${
            phaseStyles[effectivePhase] ?? phaseStyles['active']
          }`}>
            {phaseLabels[effectivePhase] ?? 'Active'}
          </span>
        </div>
      </div>
    </Link>
  );
}

function ReferralSection({ walletAddress }: { walletAddress: string }) {
  const [refCode, setRefCode] = useState<string | null>(null);
  const [referralUrl, setReferralUrl] = useState<string | null>(null);
  const [stats, setStats] = useState<{ visitors: number; wallets: number; trades: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/referrals/user/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ wallet_address: walletAddress }),
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (cancelled) return;
        setRefCode(data.code);
        setReferralUrl(data.referral_url);
      } catch {
        if (!cancelled) setError(true);
      }
    })();
    return () => { cancelled = true; };
  }, [walletAddress]);

  useEffect(() => {
    if (!refCode) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/referrals/user/stats?code=${refCode}`);
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (!cancelled) setStats(data);
      } catch {
        // stats are non-critical, leave null
      }
    })();
    return () => { cancelled = true; };
  }, [refCode]);

  const handleCopy = useCallback(() => {
    if (!referralUrl) return;
    navigator.clipboard.writeText(referralUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [referralUrl]);

  if (error) return null;
  if (!refCode || !referralUrl) return null;

  return (
    <div className="mt-8">
      <div className="bg-[#111D35] border border-[#1E2D4A] rounded-card p-4">
        <p className="text-white text-sm font-semibold mb-3">Your Referral Link</p>
        <div className="flex items-center gap-2 mb-3">
          <div className="flex-1 min-w-0 bg-[#0B1426] border border-[#1E2D4A] rounded-lg px-3 py-2">
            <p className="text-blue-400 text-xs font-mono truncate">{referralUrl}</p>
          </div>
          <button
            onClick={handleCopy}
            className="shrink-0 text-xs font-semibold px-3 py-2 rounded-lg border transition-all duration-200 bg-blue-500/10 text-blue-400 border-blue-500/20 hover:bg-blue-500/20"
          >
            {copied ? 'Copied!' : 'Copy'}
          </button>
        </div>
        {stats && (
          <div className="flex items-center gap-4 mb-2">
            <div className="text-center">
              <p className="text-white text-sm font-semibold font-price">{stats.visitors}</p>
              <p className="text-muted text-[11px]">Visitors</p>
            </div>
            <div className="w-px h-6 bg-[#1E2D4A]" />
            <div className="text-center">
              <p className="text-white text-sm font-semibold font-price">{stats.wallets}</p>
              <p className="text-muted text-[11px]">Wallets</p>
            </div>
            <div className="w-px h-6 bg-[#1E2D4A]" />
            <div className="text-center">
              <p className="text-white text-sm font-semibold font-price">{stats.trades}</p>
              <p className="text-muted text-[11px]">Trades</p>
            </div>
          </div>
        )}
        <p className="text-muted text-[11px]">Earn rewards by referring traders to Barz</p>
      </div>
    </div>
  );
}

function EmptySoundwave() {
  const heights = [6, 10, 16, 22, 16, 10, 6];
  return (
    <div className="flex justify-center items-end gap-[3px] mb-4 opacity-25" style={{ height: '28px' }}>
      {heights.map((h, i) => (
        <span key={i} className="soundwave-bar" style={{ height: `${h}px` }} />
      ))}
    </div>
  );
}

export default function Portfolio() {
  const { publicKey } = useWallet();
  const { data: markets, isLoading } = useMarkets();

  if (!publicKey) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <EmptySoundwave />
        <p className="text-white font-semibold mb-1">Connect your wallet</p>
        <p className="text-muted text-sm">Connect your Solana wallet to view your portfolio</p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-[2rem] font-bold text-white mb-2 tracking-tight">Portfolio</h1>
        <p className="text-muted text-sm">Your open positions and trade history</p>
      </div>

      <ReferralSection walletAddress={publicKey.toBase58()} />

      {isLoading && (
        <div className="space-y-3">
          {[1, 2, 3].map(i => (
            <div
              key={i}
              className="bg-[#111D35] border border-[#1E2D4A] rounded-card p-4 animate-pulse"
              style={{ height: '80px' }}
            />
          ))}
        </div>
      )}

      {markets && (
        <div className="space-y-3">
          {markets.map(market => (
            <PositionRow key={market.publicKey.toString()} market={market} />
          ))}
        </div>
      )}

      {markets?.length === 0 && (
        <div className="bg-[#111D35] border border-[#1E2D4A] rounded-card p-14 text-center">
          <EmptySoundwave />
          <p className="text-muted text-sm mb-3">No positions yet.</p>
          <Link href="/" className="text-blue-400 hover:text-blue-300 text-sm font-semibold transition-colors">
            Browse markets →
          </Link>
        </div>
      )}
    </div>
  );
}
