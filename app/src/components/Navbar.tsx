'use client';
import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui';
import { useNavStore, type MarketTab } from '@/hooks/useNavStore';

const TABS: { id: MarketTab; label: string }[] = [
  { id: 'daily',   label: 'Daily'   },
  { id: 'weekly',  label: 'Weekly'  },
  { id: 'monthly', label: 'Monthly' },
];

function SearchIcon() {
  return (
    <svg className="w-3.5 h-3.5 text-muted flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
    </svg>
  );
}

export function Navbar() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { activeTab, searchQuery, setActiveTab, setSearchQuery } = useNavStore();

  const isHome = pathname === '/';

  function handleTabClick(tab: MarketTab) {
    setActiveTab(tab);
    setMobileOpen(false);
  }

  return (
    <nav className="sticky top-[2px] z-50 bg-[#0B1426]/90 backdrop-blur-md border-b border-[#1E2D4A]">
      {/* Desktop + tablet row */}
      <div className="max-w-4xl mx-auto px-4 h-14 flex items-center gap-3">

        {/* Logo */}
        <Link href="/" className="flex items-center gap-2 flex-shrink-0 mr-1">
          <Image
            src="/logo.png"
            alt="barz"
            width={80}
            height={22}
            priority
            className="hidden sm:block"
            style={{ height: '22px', width: 'auto' }}
          />
          <div className="flex items-baseline gap-1.5 sm:hidden">
            <span className="text-[20px] font-bold text-white tracking-tight leading-none">barz</span>
            <span className="text-[10px] font-semibold text-muted uppercase tracking-[0.18em] leading-none">market</span>
          </div>
        </Link>

        {/* Tabs (desktop) */}
        <div className="hidden md:flex items-center gap-0.5">
          {TABS.map(tab => {
            const isActive = isHome && activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => handleTabClick(tab.id)}
                className={`relative px-3 py-1.5 text-sm font-medium rounded-md transition-all duration-150 ${
                  isActive
                    ? 'text-white bg-navy-800'
                    : 'text-muted hover:text-white hover:bg-navy-800/60'
                }`}
              >
                {tab.label}
                {isActive && (
                  <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-5 h-[2px] bg-blue-500 rounded-full" />
                )}
              </button>
            );
          })}
        </div>

        {/* Search bar (desktop) */}
        <div className="hidden md:flex flex-1 justify-center px-2">
          <div className="relative w-full max-w-[260px]">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
              <SearchIcon />
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search markets or artists..."
              className="w-full bg-navy-800 border border-navy-600 rounded-lg pl-9 pr-3 py-1.5 text-sm text-white placeholder-muted focus:outline-none focus:border-blue-500/50 transition-colors"
            />
          </div>
        </div>

        {/* Right actions (desktop) */}
        <div className="hidden md:flex items-center gap-5 ml-auto">
          <Link
            href="/leaderboard"
            className={`text-sm font-medium transition-colors ${
              pathname === '/leaderboard' ? 'text-white' : 'text-muted hover:text-white'
            }`}
          >
            Leaderboard
          </Link>
          <Link
            href="/portfolio"
            className={`text-sm font-medium transition-colors ${
              pathname === '/portfolio' ? 'text-white' : 'text-muted hover:text-white'
            }`}
          >
            Portfolio
          </Link>
          <Link
            href="/stake"
            className={`text-sm font-medium transition-colors ${
              pathname === '/stake' ? 'text-white' : 'text-muted hover:text-white'
            }`}
          >
            Staking
          </Link>
          <WalletMultiButton />
        </div>

        {/* Mobile right */}
        <div className="flex md:hidden items-center gap-2 ml-auto">
          <WalletMultiButton />
          <button
            onClick={() => setMobileOpen(v => !v)}
            className="p-2 text-muted hover:text-white transition-colors"
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
          >
            {mobileOpen ? (
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            ) : (
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* Mobile dropdown */}
      <div
        className="md:hidden overflow-hidden transition-all duration-300 ease-in-out"
        style={{ maxHeight: mobileOpen ? '320px' : '0px', opacity: mobileOpen ? 1 : 0 }}
      >
        <div className="px-4 pb-4 pt-2 border-t border-navy-700 space-y-1">
          {/* Search */}
          <div className="relative mb-2">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
              <SearchIcon />
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search markets or artists..."
              className="w-full bg-navy-800 border border-navy-600 rounded-lg pl-9 pr-3 py-2 text-sm text-white placeholder-muted focus:outline-none focus:border-blue-500/50 transition-colors"
            />
          </div>

          {/* Tab links */}
          {TABS.map(tab => {
            const isActive = isHome && activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => handleTabClick(tab.id)}
                className={`w-full text-left px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                  isActive
                    ? 'text-white bg-navy-700'
                    : 'text-muted hover:text-white hover:bg-navy-800'
                }`}
              >
                {tab.label}
              </button>
            );
          })}

          {/* Leaderboard */}
          <Link
            href="/leaderboard"
            onClick={() => setMobileOpen(false)}
            className={`block px-3 py-2 rounded-md text-sm font-medium transition-colors ${
              pathname === '/leaderboard'
                ? 'text-white bg-navy-700'
                : 'text-muted hover:text-white hover:bg-navy-800'
            }`}
          >
            Leaderboard
          </Link>

          {/* Portfolio */}
          <Link
            href="/portfolio"
            onClick={() => setMobileOpen(false)}
            className={`block px-3 py-2 rounded-md text-sm font-medium transition-colors ${
              pathname === '/portfolio'
                ? 'text-white bg-navy-700'
                : 'text-muted hover:text-white hover:bg-navy-800'
            }`}
          >
            Portfolio
          </Link>

          {/* Staking */}
          <Link
            href="/stake"
            onClick={() => setMobileOpen(false)}
            className={`block px-3 py-2 rounded-md text-sm font-medium transition-colors ${
              pathname === '/stake'
                ? 'text-white bg-navy-700'
                : 'text-muted hover:text-white hover:bg-navy-800'
            }`}
          >
            Staking
          </Link>
        </div>
      </div>
    </nav>
  );
}
