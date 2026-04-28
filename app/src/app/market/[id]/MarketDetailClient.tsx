'use client';
import { useParams, useSearchParams } from 'next/navigation';
import { useWallet } from '@solana/wallet-adapter-react';
import { useQueryClient } from '@tanstack/react-query';
import { useMarket } from '@/hooks/useMarkets';
import { usePool } from '@/hooks/usePool';
import { useUserPosition } from '@/hooks/useUserPosition';
import { useClaim } from '@/hooks/useClaim';
import { SwapPanel } from '@/components/SwapPanel';
import { MarketInfo } from '@/components/MarketInfo';
import { PriceChart } from '@/components/PriceChart';
import { PhaseIndicator } from '@/components/PhaseIndicator';
import { MarketTabs } from '@/components/MarketTabs';
import { SharePnlButton } from '@/components/SharePnlButton';
import { CopyLinkButton } from '@/components/CopyLinkButton';
import { useResolvedPayout } from '@/hooks/useResolvedPayout';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import RelatedMarketCard from '@/components/RelatedMarketCard';
import { useResolutionCriteria } from '@/hooks/useResolutionCriteria';
import { useMarketImages } from '@/hooks/useMarketImages';
import { trackEvent } from '@/lib/analytics';

export default function MarketDetailClient() {
  const params = useParams();
  const searchParams = useSearchParams();
  const marketId = params?.id ? parseInt(params.id as string) : null;
  const sideParam = searchParams.get('side');
  const initialSide: 0 | 1 | undefined = sideParam === '0' ? 0 : sideParam === '1' ? 1 : undefined;

  const { publicKey } = useWallet();
  const queryClient = useQueryClient();
  const { data: market, isLoading: marketLoading } = useMarket(marketId);
  const { data: pool } = usePool(marketId);
  const { data: position } = useUserPosition(marketId);
  const { claimPayout, claimRefund, loading: claimLoading, error: claimError, txHash: claimTxHash } = useClaim(marketId);
  const winningMintKey = market?.winningOutcome != null && market.outcomeMints ? market.outcomeMints[market.winningOutcome] : undefined;
  const { data: resolvedPayout } = useResolvedPayout(marketId, market?.phase, market?.winningOutcome ?? null, winningMintKey);
  const { data: customCriteria } = useResolutionCriteria(marketId);
  const { data: images } = useMarketImages(marketId?.toString());

  const prevTxHash = useRef(claimTxHash);
  useEffect(() => {
    if (claimTxHash && claimTxHash !== prevTxHash.current) {
      prevTxHash.current = claimTxHash;
      queryClient.invalidateQueries({ queryKey: ['position', publicKey?.toString(), marketId] });
    }
  }, [claimTxHash, queryClient, publicKey, marketId]);

  useEffect(() => {
    if (!market || marketId == null) return;
    const question = market.question;
    const id = marketId;
    const t = window.setTimeout(() => {
      trackEvent('market_viewed', { market_id: id, market_question: question });
    }, 15_000);
    return () => window.clearTimeout(t);
  }, [market, marketId]);

  if (marketLoading) {
    return (
      <div className="animate-pulse space-y-4">
        <div className="h-6 bg-[#111D35] rounded w-24 mb-5" />
        <div className="h-8 bg-[#111D35] rounded w-3/4" />
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 mt-6">
          <div className="lg:col-span-3 space-y-4">
            <div className="h-52 bg-[#111D35] rounded-card" />
            <div className="h-32 bg-[#111D35] rounded-card" />
          </div>
          <div className="lg:col-span-2 h-72 bg-[#111D35] rounded-card" />
        </div>
      </div>
    );
  }

  if (!market) {
    return (
      <div className="text-center py-24">
        <p className="text-muted mb-3">Market not found.</p>
        <Link href="/" className="text-blue-400 hover:text-blue-300 text-sm font-medium transition-colors">
          &larr; Back to markets
        </Link>
      </div>
    );
  }

  const nowSeconds = BigInt(Math.floor(Date.now() / 1000));
  const deadlinePassed = nowSeconds > market.resolutionDeadline;

  const handleClaim = () => {
    if (market.phase === 'resolved' && market.winningOutcome != null && market.outcomeMints) {
      claimPayout(market.outcomeMints, market.winningOutcome);
    } else if (market.phase === 'refunded') {
      claimRefund();
    }
  };

  const yesPriceBps = pool?.yesPriceBps ?? 5000;
  const noPriceBps = pool?.noPriceBps ?? 5000;
  const labelA = market.outcomes[0] ?? 'YES';
  const labelB = market.outcomes[1] ?? 'NO';
  const yesUsd = (yesPriceBps / 10000).toFixed(2);
  const noUsd = (noPriceBps / 10000).toFixed(2);
  const yesPct = yesPriceBps / 100;
  const noPct = noPriceBps / 100;
  const isResolved = market.phase === 'resolved';
  const winnerIdx = market.winningOutcome;

  return (
    <div>
      {/* Breadcrumb */}
      <div className="mb-5">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-muted hover:text-white text-sm transition-colors group"
        >
          <svg
            className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
          All markets
        </Link>
      </div>

      {/* Title + Share */}
      <div className="flex items-start gap-4 mb-3">
        {images?.coverImage ? (
          <img src={images.coverImage} alt="" className="w-14 h-14 rounded-xl object-cover ring-2 ring-navy-600 shrink-0" />
        ) : (
          <div className="w-14 h-14 rounded-xl bg-navy-700 flex items-center justify-center shrink-0">
            <svg className="w-6 h-6 text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
            </svg>
          </div>
        )}
        <h1 className="text-2xl font-bold text-white leading-snug tracking-tight flex-1">
          {market.question}
        </h1>
        {marketId !== null && <CopyLinkButton marketId={marketId} />}
      </div>

      {/* Resolution Criteria */}
      <div className="bg-[#0B1426] border border-[#1E2D4A] rounded-lg px-4 py-3 mb-5">
        <div className="flex items-start gap-2.5">
          <svg className="w-4 h-4 text-violet-400 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <div>
            <span className="text-zinc-500 text-xs uppercase tracking-wider font-medium">Resolution Criteria</span>
            <p className="text-zinc-300 text-sm mt-0.5">
              {customCriteria || 'Resolves via verified Spotify streaming data.'}
            </p>
          </div>
        </div>
      </div>

      {/* Head-to-head hero */}
      <div className="bg-[#111D35] border border-[#1E2D4A] rounded-card p-6 mb-5">
        <div className="flex items-stretch gap-4">
          {/* Artist A */}
          <div className={`flex-1 rounded-xl p-4 border text-center transition-all ${
            isResolved && winnerIdx === 0
              ? 'border-emerald-500/50 bg-emerald-500/10 shadow-[0_0_16px_rgba(16,185,129,0.15)]'
              : isResolved && winnerIdx === 1
              ? 'border-[#1E2D4A] bg-[#0B1426]/50 opacity-50'
              : 'border-[#1E2D4A] bg-[#0B1426]'
          }`}>
            {images?.outcomeA ? (
              <img src={images.outcomeA} alt="" className="w-16 h-16 rounded-full object-cover ring-2 ring-navy-600 mb-2 mx-auto" />
            ) : (
              <div className="w-16 h-16 rounded-full bg-navy-700 flex items-center justify-center text-lg text-muted mb-2 mx-auto">
                {labelA.charAt(0).toUpperCase()}
              </div>
            )}
            <div className="text-sm font-bold text-white uppercase tracking-wide mb-2">
              {labelA}
            </div>
            <div className="text-2xl font-bold font-price text-emerald-400 mb-2">
              ${yesUsd}
            </div>
            <div className="h-2 bg-[#1E2D4A] rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                style={{ width: `${yesPct}%` }}
              />
            </div>
            <div className="text-xs text-muted mt-1.5 font-price">{yesPct.toFixed(0)}%</div>
          </div>

          {/* VS */}
          <div className="flex items-center">
            <span className="text-sm font-bold text-navy-400 tracking-wider">VS</span>
          </div>

          {/* Artist B */}
          <div className={`flex-1 rounded-xl p-4 border text-center transition-all ${
            isResolved && winnerIdx === 1
              ? 'border-emerald-500/50 bg-emerald-500/10 shadow-[0_0_16px_rgba(16,185,129,0.15)]'
              : isResolved && winnerIdx === 0
              ? 'border-[#1E2D4A] bg-[#0B1426]/50 opacity-50'
              : 'border-[#1E2D4A] bg-[#0B1426]'
          }`}>
            {images?.outcomeB ? (
              <img src={images.outcomeB} alt="" className="w-16 h-16 rounded-full object-cover ring-2 ring-navy-600 mb-2 mx-auto" />
            ) : (
              <div className="w-16 h-16 rounded-full bg-navy-700 flex items-center justify-center text-lg text-muted mb-2 mx-auto">
                {labelB.charAt(0).toUpperCase()}
              </div>
            )}
            <div className="text-sm font-bold text-white uppercase tracking-wide mb-2">
              {labelB}
            </div>
            <div className="text-2xl font-bold font-price text-red-400 mb-2">
              ${noUsd}
            </div>
            <div className="h-2 bg-[#1E2D4A] rounded-full overflow-hidden">
              <div
                className="h-full bg-red-500 rounded-full transition-all duration-500"
                style={{ width: `${noPct}%` }}
              />
            </div>
            <div className="text-xs text-muted mt-1.5 font-price">{noPct.toFixed(0)}%</div>
          </div>
        </div>
      </div>

      {/* Phase banner */}
      <div className="mb-5">
        <PhaseIndicator
          phase={market.phase}
          winningOutcome={market.winningOutcome}
          outcomeLabels={market.outcomes}
          publicKey={publicKey}
          position={position}
          onClaim={handleClaim}
          claimLoading={claimLoading}
          claimTxHash={claimTxHash}
          claimError={claimError}
          deadlinePassed={deadlinePassed}
        />
      </div>

      {/* User position */}
      {position && (position.shares[0] > 0n || position.shares[1] > 0n) && (
        <div className="bg-blue-500/5 border border-blue-500/20 rounded-card p-4 mb-6 flex items-center gap-3">
          <div className="w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0" />
          <div className="flex items-center gap-2.5 flex-wrap text-sm flex-1">
            <span className="text-muted font-medium">Your position:</span>
            {position.shares[0] > 0n && (
              <span className="text-emerald-400 font-semibold font-price">
                {(Number(position.shares[0]) / 1e6).toFixed(2)} {labelA}
              </span>
            )}
            {position.shares[1] > 0n && (
              <span className="text-red-400 font-semibold font-price">
                {(Number(position.shares[1]) / 1e6).toFixed(2)} {labelB}
              </span>
            )}
            <span className="text-muted">
              &middot; Cost: <span className="text-white font-price">${(Number(position.costBasis) / 1e6).toFixed(2)}</span>
            </span>
          </div>
          <SharePnlButton
            question={market.question}
            outcomes={market.outcomes}
            shares={position.shares as [bigint, bigint]}
            costBasis={position.costBasis}
            phase={market.phase}
            winningOutcome={market.winningOutcome}
            yesPriceBps={yesPriceBps}
            vaultBalance={resolvedPayout?.vaultBalance}
            winningMintSupply={resolvedPayout?.winningMintSupply}
            variant="button"
          />
        </div>
      )}

      {/* Main layout: 60 / 40 */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Left: chart + info */}
        <div className="lg:col-span-3 space-y-4">
          <PriceChart
            yesPriceBps={yesPriceBps}
            noPriceBps={noPriceBps}
            marketId={Number(market.marketId)}
            outcomeLabels={market.outcomes}
          />
          <MarketInfo
            question={market.question}
            oracleSource={market.oracleSource as { chartRegion: string; chartFrequency: string; chartDate: string; chartCategory: string } | undefined}
            resolutionDeadline={market.resolutionDeadline}
            resolutionCriteria={customCriteria}
          />
          <RelatedMarketCard marketId={marketId} />
          <MarketTabs marketId={Number(market.marketId)} />
        </div>

        {/* Right: swap panel (sticky) */}
        <div className="lg:col-span-2">
          <div className="lg:sticky lg:top-24">
            {market.outcomeMints && (
              <SwapPanel
                marketId={Number(market.marketId)}
                yesPriceBps={yesPriceBps}
                outcomeLabels={market.outcomes}
                outcomeMints={market.outcomeMints}
                phase={market.phase}
                resolutionDeadline={market.resolutionDeadline}
                initialSide={initialSide}
                question={market.question}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
