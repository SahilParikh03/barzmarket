'use client';

function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
  return match ? decodeURIComponent(match[2]) : null;
}

export function getRefCookie(): string | null {
  return getCookie('barz_ref');
}

export function getVisitorId(): string | null {
  return getCookie('barz_visitor');
}

export function linkWalletToReferral(walletAddress: string) {
  const visitorId = getVisitorId();
  if (!visitorId || !getRefCookie()) return;

  fetch('/api/referrals/wallet', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ visitor_id: visitorId, wallet_address: walletAddress }),
  }).catch(() => {});
}

export function recordReferralTrade(walletAddress: string) {
  fetch('/api/referrals/trade', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ wallet_address: walletAddress }),
  }).catch(() => {});
}
