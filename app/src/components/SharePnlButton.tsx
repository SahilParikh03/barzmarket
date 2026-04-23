'use client';
import { useState, useCallback } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';


interface SharePnlButtonProps {
  question: string;
  outcomes: string[];             // e.g. ["YES", "NO"] or ["Bruno Mars", "Taylor Swift"]
  shares: [bigint, bigint];       // [YES shares raw, NO shares raw]
  costBasis: bigint;              // raw lamports (divide by 1e6)
  phase: string;                  // "active" | "halted" | "resolved" | "refunded"
  winningOutcome: number | null;
  /** Current YES price in basis points (0-10000) */
  yesPriceBps: number;
  /** Vault USDC balance (raw, 6 decimals) — needed for resolved payout calc */
  vaultBalance?: bigint;
  /** Total supply of the winning outcome mint (raw, 6 decimals) */
  winningMintSupply?: bigint;
  /** Whether to render inline (portfolio) or as a standalone button */
  variant?: 'inline' | 'button';
}

export function SharePnlButton({
  question,
  outcomes,
  shares,
  costBasis,
  phase,
  winningOutcome,
  yesPriceBps,
  vaultBalance,
  winningMintSupply,
  variant = 'button',
}: SharePnlButtonProps) {
  const { publicKey, wallet } = useWallet();
  const [showMenu, setShowMenu] = useState(false);
  const [loading, setLoading] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  const hasPosition = shares[0] > 0n || shares[1] > 0n;
  if (!hasPosition || !publicKey) return null;

  const labelA = outcomes[0] ?? 'YES';
  const labelB = outcomes[1] ?? 'NO';
  const isBinary = labelA === 'YES' && labelB === 'NO';
  const isResolved = phase === 'resolved';

  // Determine which side the user holds (primary position)
  const holdsYes = shares[0] > 0n;
  const outcomeIdx = holdsYes ? 0 : 1;
  const sharesHeld = Number(shares[outcomeIdx]) / 1e6;
  const cost = Number(costBasis) / 1e6;

  // Entry = total cost paid for the position
  const entry = cost;

  // Current value or payout
  let valueAmount: number;
  let valueLabel: 'Payout' | 'Value';
  let status: 'won' | 'lost' | 'active';

  if (isResolved) {
    const userWon = winningOutcome === outcomeIdx;
    if (userWon && vaultBalance !== undefined && winningMintSupply !== undefined && winningMintSupply > 0n) {
      const rawShares = shares[outcomeIdx];
      const payoutRaw = rawShares * vaultBalance / winningMintSupply;
      valueAmount = Number(payoutRaw) / 1e6;
      status = 'won';
    } else if (userWon) {
      valueAmount = 0;
      status = 'won';
    } else {
      valueAmount = 0;
      status = 'lost';
    }
    valueLabel = 'Payout';
  } else {
    valueAmount = 0;
    valueLabel = 'Value';
    status = 'active';
  }

  const isActive = status === 'active';
  const pnlUsd = valueAmount - cost;
  const pnlPercent = cost > 0 ? (pnlUsd / cost) * 100 : 0;

  // Badge label
  let outcomeBadge: string;
  if (isBinary) {
    outcomeBadge = holdsYes ? 'YES' : 'NO';
  } else {
    const outcomeName = holdsYes ? labelA : labelB;
    const side = holdsYes ? 'YES' : 'NO';
    outcomeBadge = `${outcomeName} (${side})`;
  }

  // Wallet display name
  const walletDisplayName =
    wallet?.adapter?.name && wallet.adapter.name !== 'Phantom'
      ? wallet.adapter.name
      : publicKey.toString();

  const pnlSign = pnlUsd >= 0 ? '+' : '-';
  const amount = `${pnlSign}$${Math.abs(pnlUsd).toFixed(2)}`;

  const tweetText = status === 'won'
    ? `Just won ${amount} on @Barzmarket 🎵`
    : status === 'lost'
      ? `Down ${amount} on @Barzmarket — next time 🎵`
      : `I have a position on @Barzmarket 🎵`;

  // Fetch PNG from the server-side API route
  const renderCard = useCallback(async (): Promise<Blob> => {
    const params = new URLSearchParams({
      pnl: pnlUsd.toString(),
      pnlPercent: pnlPercent.toString(),
      outcome: outcomeBadge,
      entry: entry.toString(),
      value: valueAmount.toString(),
      shares: sharesHeld.toString(),
      wallet: walletDisplayName,
      marketQuestion: question,
      won: (status === 'won').toString(),
      resolved: isResolved.toString(),
    });

    const res = await fetch(`/api/share-card?${params}`);
    if (!res.ok) throw new Error(`Share card API error: ${res.status}`);
    return res.blob();
  }, [pnlUsd, pnlPercent, outcomeBadge, entry, valueAmount, sharesHeld, walletDisplayName, question, status, isResolved]);

  const handleCopyToClipboard = useCallback(async () => {
    setLoading(true);
    try {
      const blob = await renderCard();
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': blob }),
      ]);
      setCopyFeedback('Copied!');
      setTimeout(() => setCopyFeedback(null), 2000);
    } catch (err) {
      console.error('Failed to copy PNL card:', err);
      setCopyFeedback('Failed to copy');
      setTimeout(() => setCopyFeedback(null), 2000);
    } finally {
      setLoading(false);
      setShowMenu(false);
    }
  }, [renderCard]);

  const handleDownload = useCallback(async () => {
    setLoading(true);
    try {
      const blob = await renderCard();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'barz-pnl.png';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Failed to download PNL card:', err);
    } finally {
      setLoading(false);
      setShowMenu(false);
    }
  }, [renderCard]);

  const handleShareX = useCallback(async () => {
    setLoading(true);
    try {
      const blob = await renderCard();

      // Copy image to clipboard so user can paste when composing tweet
      try {
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': blob }),
        ]);
      } catch {
        // Clipboard API unavailable; image won't be pre-copied
      }

      const twitterUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(tweetText)}`;
      window.open(twitterUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      console.error('Failed to share PNL card:', err);
    } finally {
      setLoading(false);
      setShowMenu(false);
    }
  }, [renderCard, tweetText]);

  const buttonClass = variant === 'inline'
    ? 'text-xs font-semibold text-blue-400 bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded-full hover:bg-blue-500/20 transition-colors cursor-pointer'
    : 'flex items-center gap-1.5 text-sm font-semibold text-blue-400 bg-blue-500/10 border border-blue-500/20 px-3 py-1.5 rounded-lg hover:bg-blue-500/20 transition-colors cursor-pointer';

  // Suppress unused variable warning — yesPriceBps and valueLabel are props/computed
  void yesPriceBps;
  void valueLabel;

  return (
    <div className="relative inline-block">
      {/* Share button */}
      <button
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setShowMenu(!showMenu);
        }}
        className={buttonClass}
        disabled={loading}
      >
        {variant === 'button' && (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
          </svg>
        )}
        {loading ? 'Generating...' : copyFeedback ?? 'Share'}
      </button>

      {showMenu && (
        <>
          {/* Backdrop to close menu */}
          <div
            className="fixed inset-0 z-40"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setShowMenu(false);
            }}
          />
          <div className="absolute left-0 bottom-full mb-2 z-50 bg-[#111D35] border border-[#1E2D4A] rounded-lg shadow-xl overflow-hidden min-w-[180px]">
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleCopyToClipboard();
              }}
              className="w-full text-left px-4 py-2.5 text-sm text-white hover:bg-[#1E2D4A] transition-colors flex items-center gap-2.5"
              disabled={loading}
            >
              <svg className="w-4 h-4 text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3" />
              </svg>
              Copy to Clipboard
            </button>
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleShareX();
              }}
              className="w-full text-left px-4 py-2.5 text-sm text-white hover:bg-[#1E2D4A] transition-colors flex items-center gap-2.5 border-t border-[#1E2D4A]"
              disabled={loading}
            >
              <svg className="w-4 h-4 text-muted" viewBox="0 0 24 24" fill="currentColor">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
              </svg>
              Share on X
            </button>
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleDownload();
              }}
              className="w-full text-left px-4 py-2.5 text-sm text-white hover:bg-[#1E2D4A] transition-colors flex items-center gap-2.5 border-t border-[#1E2D4A]"
              disabled={loading}
            >
              <svg className="w-4 h-4 text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              Download Image
            </button>
          </div>
        </>
      )}
    </div>
  );
}
