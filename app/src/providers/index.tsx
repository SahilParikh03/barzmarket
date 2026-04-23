'use client';
import { FC, ReactNode } from 'react';
import { SolanaWalletProvider } from './WalletProvider';
import { AnchorClientProvider } from './AnchorProvider';
import { QueryProvider } from './QueryProvider';
import { ReferralWalletTracker } from '@/components/ReferralWalletTracker';

export const Providers: FC<{ children: ReactNode }> = ({ children }) => (
  <QueryProvider>
    <SolanaWalletProvider>
      <AnchorClientProvider>
        <ReferralWalletTracker />
        {children}
      </AnchorClientProvider>
    </SolanaWalletProvider>
  </QueryProvider>
);
