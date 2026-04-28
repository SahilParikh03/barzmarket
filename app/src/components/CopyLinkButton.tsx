'use client';
import { useState, useCallback } from 'react';
import { trackEvent } from '@/lib/analytics';

export function CopyLinkButton({ marketId }: { marketId: number }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(async () => {
    const url = `https://barzmarket.io/market/${marketId}`;
    trackEvent('market_share_clicked', { market_id: marketId, share_method: 'copy_link' });
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Fallback for older browsers
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }, [marketId]);

  return (
    <div className="relative">
      <button
        onClick={handleCopy}
        className="p-1.5 rounded-lg text-muted hover:text-white hover:bg-navy-700 transition-colors"
        aria-label="Copy link to market"
      >
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M13.19 8.688a4.5 4.5 0 011.242 7.244l-4.5 4.5a4.5 4.5 0 01-6.364-6.364l1.757-1.757m9.553-4.07a4.5 4.5 0 00-6.364 0l-4.5 4.5a4.5 4.5 0 001.242 7.244" />
        </svg>
      </button>
      {copied && (
        <div className="absolute -top-8 left-1/2 -translate-x-1/2 px-2 py-1 rounded bg-navy-700 text-xs text-white whitespace-nowrap pointer-events-none animate-fade-in-up">
          Copied!
        </div>
      )}
    </div>
  );
}
