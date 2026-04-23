'use client';
import { useState } from 'react';

interface ResolveModalProps {
  marketPubkey: string;
  outcomes: string[];
  onClose: () => void;
}

export function ResolveModal({ marketPubkey, outcomes, onClose }: ResolveModalProps) {
  const [selectedOutcome, setSelectedOutcome] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const command = selectedOutcome !== null
    ? `npx ts-node scripts/force-resolve.ts ${marketPubkey} ${selectedOutcome}`
    : '';

  const handleCopy = async () => {
    await navigator.clipboard.writeText(command);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div className="bg-zinc-900 border border-zinc-700 rounded-xl p-6 w-full max-w-md shadow-2xl" onClick={e => e.stopPropagation()}>
        <h2 className="text-lg font-bold text-white mb-4">Resolve Market</h2>

        <p className="text-zinc-400 text-sm mb-3">Select the winning outcome:</p>
        <div className="flex flex-col gap-2 mb-5">
          {outcomes.map((outcome, i) => (
            <button
              key={i}
              onClick={() => setSelectedOutcome(i)}
              className={`text-left px-4 py-2.5 rounded-lg border text-sm font-medium transition-colors ${
                selectedOutcome === i
                  ? 'bg-violet-600/20 border-violet-500 text-violet-300'
                  : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:border-zinc-600'
              }`}
            >
              {outcome}
            </button>
          ))}
        </div>

        {selectedOutcome !== null && (
          <>
            <p className="text-zinc-400 text-xs mb-2">Run this on the VPS to resolve. Requires oracle keypair.</p>
            <div className="bg-zinc-950 border border-zinc-800 rounded-lg p-3 mb-4">
              <code className="text-xs text-emerald-400 break-all">{command}</code>
            </div>
            <button
              onClick={handleCopy}
              className="w-full bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium py-2 rounded-lg transition-colors"
            >
              {copied ? 'Copied!' : 'Copy Command'}
            </button>
          </>
        )}

        <button
          onClick={onClose}
          className="w-full mt-3 text-zinc-500 hover:text-zinc-300 text-sm py-1.5 transition-colors"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
