'use client';
import { useEffect, useRef } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { linkWalletToReferral } from '@/hooks/useReferral';

export function ReferralWalletTracker() {
  const { publicKey } = useWallet();
  const lastLinked = useRef<string | null>(null);

  useEffect(() => {
    if (!publicKey) return;
    const addr = publicKey.toBase58();
    if (lastLinked.current === addr) return;
    lastLinked.current = addr;
    linkWalletToReferral(addr);
  }, [publicKey]);

  return null;
}
