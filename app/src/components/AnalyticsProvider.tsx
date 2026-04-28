'use client';
import { useEffect, useRef } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { captureUtmsFromUrl, trackEvent, truncateWalletAddress } from '@/lib/analytics';

const ENGAGED_THRESHOLD_MS = 30_000;
const DEEP_THRESHOLD_MS = 120_000;
const TICK_MS = 1_000;
const IDLE_TIMEOUT_MS = 30_000;

export function AnalyticsProvider({ children }: { children: React.ReactNode }) {
  const { connected, publicKey } = useWallet();
  const prevConnected = useRef(connected);

  useEffect(() => {
    captureUtmsFromUrl();
  }, []);

  useEffect(() => {
    let activeMs = 0;
    let lastInteraction = Date.now();
    let hasScrolled = false;
    let hasClicked = false;
    let engagedFired = false;
    let deepFired = false;
    let visible = !document.hidden;

    const onScroll = () => {
      hasScrolled = true;
      lastInteraction = Date.now();
    };
    const onClick = () => {
      hasClicked = true;
      lastInteraction = Date.now();
    };
    const onKey = () => {
      lastInteraction = Date.now();
    };
    const onMove = () => {
      lastInteraction = Date.now();
    };
    const onVisibility = () => {
      visible = !document.hidden;
      if (visible) lastInteraction = Date.now();
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('click', onClick, { passive: true });
    window.addEventListener('keydown', onKey, { passive: true });
    window.addEventListener('mousemove', onMove, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    const interval = window.setInterval(() => {
      const idle = Date.now() - lastInteraction > IDLE_TIMEOUT_MS;
      if (!visible || idle) return;
      activeMs += TICK_MS;

      if (!engagedFired && activeMs >= ENGAGED_THRESHOLD_MS && (hasScrolled || hasClicked)) {
        engagedFired = true;
        trackEvent('engaged_session', { active_ms: activeMs });
      }
      if (!deepFired && activeMs >= DEEP_THRESHOLD_MS) {
        deepFired = true;
        trackEvent('deep_engagement', { active_ms: activeMs });
      }
    }, TICK_MS);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('click', onClick);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousemove', onMove);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const btn = target.closest('.wallet-adapter-button');
      if (!btn) return;
      if (btn.classList.contains('wallet-adapter-button-trigger') || !btn.getAttribute('data-tracked-connected')) {
        trackEvent('wallet_connect_initiated');
      }
    };
    document.addEventListener('click', onClick, { capture: true });
    return () => document.removeEventListener('click', onClick, { capture: true });
  }, []);

  useEffect(() => {
    if (connected && !prevConnected.current && publicKey) {
      trackEvent('wallet_connect_completed', {
        wallet_address: truncateWalletAddress(publicKey.toBase58()),
      });
    }
    prevConnected.current = connected;
  }, [connected, publicKey]);

  return <>{children}</>;
}
