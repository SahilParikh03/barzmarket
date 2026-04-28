'use client';
import { useEffect, useRef, useState } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { useSwap } from '@/hooks/useSwap';
import { PublicKey } from '@solana/web3.js';
import { trackEvent } from '@/lib/analytics';

interface SwapPanelProps {
  marketId: number;
  yesPriceBps: number;
  outcomeLabels: string[];
  outcomeMints: PublicKey[];
  phase: string;
  resolutionDeadline: bigint;
  initialSide?: 0 | 1;
  question?: string;
}

export function SwapPanel({ marketId, yesPriceBps, outcomeLabels, outcomeMints, phase, resolutionDeadline, initialSide, question }: SwapPanelProps) {
  const { publicKey } = useWallet();
  const [selectedOutcome, setSelectedOutcome] = useState<0 | 1>(initialSide ?? 0);
  const [amount, setAmount] = useState('');
  const { depositAndSwap, loading, error, txHash } = useSwap(marketId);

  const nowSeconds = BigInt(Math.floor(Date.now() / 1000));
  const deadlinePassed = nowSeconds > resolutionDeadline;
  const isActive = phase === 'active' && !deadlinePassed;
  const yesUsdPrice = yesPriceBps / 10000;
  const noUsdPrice  = (10000 - yesPriceBps) / 10000;
  const selectedUsdPrice = selectedOutcome === 0 ? yesUsdPrice : noUsdPrice;

  const estimatedShares = amount && parseFloat(amount) > 0
    ? (parseFloat(amount) / selectedUsdPrice).toFixed(2)
    : '0.00';

  const handleSwap = async () => {
    if (!amount || parseFloat(amount) <= 0) return;
    await depositAndSwap(selectedOutcome, parseFloat(amount), outcomeMints, resolutionDeadline);
  };

  const lastTrackedTx = useRef<string | null>(null);
  useEffect(() => {
    if (!txHash || txHash === lastTrackedTx.current) return;
    lastTrackedTx.current = txHash;
    const usd = parseFloat(amount);
    const oddsUsd = selectedOutcome === 0 ? yesPriceBps / 10000 : (10000 - yesPriceBps) / 10000;
    trackEvent('bet_placed', {
      market_id: marketId,
      side: outcomeLabels[selectedOutcome] ?? (selectedOutcome === 0 ? 'YES' : 'NO'),
      side_index: selectedOutcome,
      amount_usd: Number.isFinite(usd) ? usd : undefined,
      odds: Number(oddsUsd.toFixed(4)),
    });
  }, [txHash, amount, marketId, outcomeLabels, selectedOutcome, yesPriceBps]);

  if (!isActive) {
    return (
      <div className="bg-[#111D35] border border-[#1E2D4A] rounded-card p-5">
        <p className="text-muted text-sm text-center py-6">
          {deadlinePassed && phase === 'active'
            ? 'Trading closed — awaiting resolution.'
            : 'Trading is not available in this market\u0027s current phase.'}
        </p>
      </div>
    );
  }

  const yesSelected = selectedOutcome === 0;
  const canSubmit = !loading && !!amount && parseFloat(amount) > 0;

  return (
    <div className="bg-[#111D35] border border-[#1E2D4A] rounded-card p-5 space-y-4">
      <h3 className="text-white font-semibold text-sm leading-snug line-clamp-2">{question?.trim() || 'Place a Bet'}</h3>

      {/* Outcome selector */}
      <div className="flex gap-2">
        <button
          onClick={() => setSelectedOutcome(0)}
          className={`flex-1 py-2.5 rounded-lg font-semibold text-sm transition-all ${
            yesSelected
              ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/20'
              : 'bg-[#0B1426] border border-[#1E2D4A] text-muted hover:text-white hover:border-emerald-500/30'
          }`}
        >
          {outcomeLabels[0] ?? 'YES'}
        </button>
        <button
          onClick={() => setSelectedOutcome(1)}
          className={`flex-1 py-2.5 rounded-lg font-semibold text-sm transition-all ${
            !yesSelected
              ? 'bg-red-500 text-white shadow-lg shadow-red-500/20'
              : 'bg-[#0B1426] border border-[#1E2D4A] text-muted hover:text-white hover:border-red-500/30'
          }`}
        >
          {outcomeLabels[1] ?? 'NO'}
        </button>
      </div>

      {/* Amount input */}
      <div>
        <label className="text-[11px] font-semibold text-muted mb-1.5 block uppercase tracking-wider">
          Amount
        </label>
        <div className="relative">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted text-sm font-medium select-none">$</span>
          <input
            type="number"
            value={amount}
            onChange={e => setAmount(e.target.value)}
            placeholder="0.00"
            max="100"
            min="0"
            step="1"
            className="w-full bg-[#0B1426] border border-[#1E2D4A] rounded-lg px-3 py-3 pl-7 pr-14 text-white text-base font-medium focus:outline-none focus:border-blue-500/50 focus:ring-1 focus:ring-blue-500/15 transition-all placeholder-navy-400 font-price"
          />
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted text-xs font-semibold select-none">
            USDC
          </span>
        </div>
        <p className="text-navy-400 text-[11px] mt-1">Max $100 per market</p>
      </div>

      {/* Quick amounts */}
      <div className="flex gap-2">
        {[10, 25, 100].map(v => (
          <button
            key={v}
            onClick={() => setAmount(v.toString())}
            className="flex-1 py-1.5 text-xs font-semibold bg-[#0B1426] hover:bg-[#162240] border border-[#1E2D4A] text-muted hover:text-white rounded-lg transition-all"
          >
            ${v}
          </button>
        ))}
      </div>

      {/* Quote */}
      <div className="bg-[#0B1426] border border-[#1E2D4A] rounded-lg p-3 space-y-2">
        <div className="flex justify-between text-xs">
          <span className="text-muted">You receive</span>
          <span className="text-white font-semibold font-price">{estimatedShares} shares</span>
        </div>
        <div className="flex justify-between text-xs">
          <span className="text-muted">Price per share</span>
          <span className="text-white font-semibold font-price">${selectedUsdPrice.toFixed(2)}</span>
        </div>
      </div>

      {/* Submit */}
      {!publicKey ? (
        <div className="bg-[#0B1426] border border-[#1E2D4A] rounded-lg py-3 text-center text-muted text-sm">
          Connect wallet to trade
        </div>
      ) : (
        <button
          onClick={handleSwap}
          disabled={!canSubmit}
          className={`w-full py-3 rounded-lg font-semibold text-sm transition-all ${
            canSubmit
              ? 'bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-500 hover:to-blue-400 text-white shadow-lg shadow-blue-500/20'
              : 'bg-[#1E2D4A] text-navy-400 cursor-not-allowed'
          }`}
        >
          {loading ? (
            <span className="flex items-center justify-center gap-2">
              <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              Submitting...
            </span>
          ) : (
            `Buy ${outcomeLabels[selectedOutcome] ?? (yesSelected ? 'YES' : 'NO')} @ $${selectedUsdPrice.toFixed(2)}`
          )}
        </button>
      )}

      {/* PNL — naive payout breakdown (Polymarket "To Win" convention) */}
      {amount && parseFloat(amount) > 0 && (() => {
        const betAmount = parseFloat(amount);
        const pricePerShare = selectedUsdPrice;
        const validPrice = pricePerShare > 0 && pricePerShare < 1;
        const sharesReceived = validPrice ? betAmount / pricePerShare : null;
        const toWin = sharesReceived !== null ? sharesReceived - betAmount : null;
        const roiPercent = toWin !== null ? (toWin / betAmount) * 100 : null;
        const dash = '—';
        return (
          <div className="bg-[#0B1426] border border-[#1E2D4A] rounded-lg p-3 space-y-2">
            <div className="flex justify-between text-xs">
              <span className="text-navy-400">Shares</span>
              <span className="text-white font-semibold font-price transition-colors duration-150">
                {sharesReceived !== null ? sharesReceived.toFixed(2) : dash}
              </span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-navy-400">To Win</span>
              <span className="text-brand-blue font-semibold font-price transition-colors duration-150">
                {toWin !== null ? `$${toWin.toFixed(2)}` : dash}
              </span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-navy-400">ROI</span>
              <span className="text-brand-blue font-semibold font-price transition-colors duration-150">
                {roiPercent !== null ? `+${roiPercent.toFixed(1)}%` : dash}
              </span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-navy-400">Breakeven</span>
              <span className="text-muted font-semibold font-price">
                {validPrice ? `$${pricePerShare.toFixed(2)}` : dash}
              </span>
            </div>
          </div>
        );
      })()}

      {/* Feedback */}
      {error && (
        <div className="bg-red-950/20 border border-red-800/35 rounded-lg p-3 text-red-400 text-xs">
          {error}
        </div>
      )}
      {txHash && (
        <div className="bg-emerald-950/20 border border-emerald-800/35 rounded-lg p-3 text-emerald-400 text-xs">
          Transaction submitted! {txHash.slice(0, 8)}...
        </div>
      )}

      <p className="!mt-3 text-[11px] text-muted opacity-50 tracking-wider text-center">
        Trade on barzmarket.io
      </p>
    </div>
  );
}
