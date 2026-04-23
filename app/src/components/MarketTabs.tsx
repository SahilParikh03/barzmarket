'use client';
import { useState } from 'react';
import { TopHoldersTab } from './TopHoldersTab';
import { ActivityTab } from './ActivityTab';

const TABS = [
  { key: 'holders', label: 'Top Holders' },
  { key: 'activity', label: 'Activity' },
] as const;

type TabKey = (typeof TABS)[number]['key'];

export function MarketTabs({ marketId }: { marketId: number }) {
  const [activeTab, setActiveTab] = useState<TabKey>('holders');

  return (
    <div className="bg-[#111D35] border border-[#1E2D4A] rounded-card overflow-hidden">
      {/* Tab headers */}
      <div className="flex border-b border-[#1E2D4A]">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`flex-1 px-4 py-3 text-sm font-semibold transition-colors ${
              activeTab === tab.key
                ? 'text-white border-b-2 border-blue-500 bg-[#0B1426]/50'
                : 'text-muted hover:text-white hover:bg-[#0B1426]/30'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className="p-4">
        {activeTab === 'holders' && <TopHoldersTab marketId={marketId} />}
        {activeTab === 'activity' && <ActivityTab marketId={marketId} />}
      </div>
    </div>
  );
}
