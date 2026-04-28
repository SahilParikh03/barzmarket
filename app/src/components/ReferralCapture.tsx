'use client';
import { useEffect } from 'react';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import { trackEvent } from '@/lib/analytics';

function getCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
  return match ? decodeURIComponent(match[2]) : null;
}

function setCookie(name: string, value: string, days: number) {
  const expires = new Date(Date.now() + days * 864e5).toUTCString();
  document.cookie = `${name}=${encodeURIComponent(value)}; expires=${expires}; path=/; SameSite=Lax`;
}

function getOrCreateVisitorId(): string {
  let id = getCookie('barz_visitor');
  if (!id) {
    id = crypto.randomUUID();
    setCookie('barz_visitor', id, 365);
  }
  return id;
}

export function ReferralCapture() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    const ref = searchParams.get('ref');
    if (!ref) return;

    trackEvent('referral_link_clicked', { ref_code: ref, landing_path: pathname });

    // First touch wins — don't overwrite existing ref cookie
    if (getCookie('barz_ref')) {
      // Still clean the URL
      const params = new URLSearchParams(searchParams.toString());
      params.delete('ref');
      const qs = params.toString();
      router.replace(pathname + (qs ? '?' + qs : ''), { scroll: false });
      return;
    }

    // Set 30-day ref cookie
    setCookie('barz_ref', ref, 30);
    const visitorId = getOrCreateVisitorId();

    // Record the visit server-side
    fetch('/api/referrals/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref_code: ref, visitor_id: visitorId }),
    }).catch(() => {});

    // Clean ref param from URL
    const params = new URLSearchParams(searchParams.toString());
    params.delete('ref');
    const qs = params.toString();
    router.replace(pathname + (qs ? '?' + qs : ''), { scroll: false });
  }, [searchParams, router, pathname]);

  return null;
}
