'use client';
import { useState, useEffect } from 'react';

const steps = [
  {
    number: '1',
    title: 'Pick a Matchup',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className="w-6 h-6">
        <path d="M9 18V5l12-2v13" />
        <circle cx="6" cy="18" r="3" />
        <circle cx="18" cy="16" r="3" />
      </svg>
    ),
    description: 'Choose a head-to-head battle. Which artist charts higher on Spotify tomorrow? Pick your side.',
  },
  {
    number: '2',
    title: 'Place Your Bet',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className="w-6 h-6">
        <circle cx="12" cy="12" r="10" />
        <path d="M12 6v2m0 8v2M9.5 9.5A2.5 2.5 0 0112 8a2.5 2.5 0 010 5 2.5 2.5 0 000 5 2.5 2.5 0 002.5-1.5" />
      </svg>
    ),
    description: 'Connect your Solana wallet and bet with USDC. Markets start at $1. Max bet $25.',
  },
  {
    number: '3',
    title: 'Collect Winnings',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className="w-6 h-6">
        <path d="M6 9H4.5a2.5 2.5 0 000 5H6" />
        <path d="M18 9h1.5a2.5 2.5 0 010 5H18" />
        <path d="M8 9h8" />
        <path d="M8 15h8" />
        <path d="M9 6l3-3 3 3" />
        <path d="M12 3v12" />
        <path d="M9 18l3 3 3-3" />
      </svg>
    ),
    description: "Markets resolve using real Spotify chart data. Winners get paid automatically. It's that simple.",
  },
];

export function HowItWorksButton() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 text-xs text-muted hover:text-emerald-400 transition-colors group"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5 shrink-0">
          <circle cx="12" cy="12" r="10" />
          <path d="M12 16v-4M12 8h.01" />
        </svg>
        <span className="group-hover:underline underline-offset-2">How it works</span>
      </button>

      {/* Backdrop */}
      <div
        onClick={() => setOpen(false)}
        className={`fixed inset-0 z-40 bg-black/60 backdrop-blur-sm transition-opacity duration-200 ${open ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}
      />

      {/* Modal */}
      <div
        className={`fixed inset-0 z-50 flex items-center justify-center p-4 transition-all duration-200 pointer-events-none ${open ? 'opacity-100 scale-100' : 'opacity-0 scale-95'}`}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="pointer-events-auto w-full max-w-2xl bg-[#0B1426] border border-[#1E2D4A] rounded-2xl p-6 relative"
        >
          {/* Close */}
          <button
            onClick={() => setOpen(false)}
            className="absolute top-4 right-4 text-muted hover:text-white transition-colors"
            aria-label="Close"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>

          <h2 className="text-sm font-semibold text-white mb-6">How It Works</h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {steps.map((step) => (
              <div
                key={step.number}
                className="bg-[#111D35] border border-[#1E2D4A] rounded-xl p-5 flex flex-col gap-3"
              >
                <div className="flex items-center gap-2.5">
                  <span className="flex items-center justify-center w-5 h-5 rounded-full bg-emerald-500/15 text-emerald-400 text-[10px] font-bold shrink-0">
                    {step.number}
                  </span>
                  <span className="text-emerald-400">{step.icon}</span>
                </div>
                <div>
                  <p className="text-white font-semibold text-sm mb-1">{step.title}</p>
                  <p className="text-muted text-[12px] leading-relaxed">{step.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
