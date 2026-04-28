'use client';
import { FC, ReactNode } from 'react';
import { SolanaWalletProvider } from './WalletProvider';
import { AnchorClientProvider } from './AnchorProvider';
import { QueryProvider } from './QueryProvider';
import { ReferralWalletTracker } from '@/components/ReferralWalletTracker';
import { AnalyticsProvider } from '@/components/AnalyticsProvider';

export const Providers: FC<{ children: ReactNode }> = ({ children }) => (
  <QueryProvider>
    <SolanaWalletProvider>
      <AnchorClientProvider>
        <ReferralWalletTracker />
        <AnalyticsProvider>{children}</AnalyticsProvider>
      </AnchorClientProvider>
    </SolanaWalletProvider>
  </QueryProvider>
);
