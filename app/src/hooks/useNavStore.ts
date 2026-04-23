import { create } from 'zustand';

export type MarketTab = 'live' | 'daily' | 'weekly' | 'monthly';

interface NavStore {
  activeTab: MarketTab;
  searchQuery: string;
  setActiveTab: (tab: MarketTab) => void;
  setSearchQuery: (query: string) => void;
}

export const useNavStore = create<NavStore>((set) => ({
  activeTab: 'live',
  searchQuery: '',
  setActiveTab: (tab) => set({ activeTab: tab }),
  setSearchQuery: (query) => set({ searchQuery: query }),
}));
