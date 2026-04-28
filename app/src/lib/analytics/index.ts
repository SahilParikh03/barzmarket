declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
  }
}

type GtagParams = Record<string, unknown>;

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'] as const;
type UtmKey = (typeof UTM_KEYS)[number];

const STORAGE_KEY = 'barz_attribution_v1';
const STORAGE_REFERRER_KEY = 'barz_referrer_v1';

export type UtmAttributionMethod = 'explicit' | 'referrer' | 'none';

export type AttributionData = Partial<Record<UtmKey, string>> & {
  referrer?: string;
  landing_page?: string;
  utm_attribution_method?: UtmAttributionMethod;
};

const REFERRER_MAP: ReadonlyArray<{ hosts: readonly string[]; source: string; medium: string }> = [
  { hosts: ['pump.fun'], source: 'pumpfun', medium: 'referrer' },
  { hosts: ['dexscreener.com'], source: 'dexscreener', medium: 'referrer' },
  { hosts: ['axiom.trade'], source: 'axiom', medium: 'referrer' },
  { hosts: ['photon-sol.tinyastro.io'], source: 'photon', medium: 'referrer' },
  { hosts: ['bullx.io'], source: 'bullx', medium: 'referrer' },
  { hosts: ['gmgn.ai'], source: 'gmgn', medium: 'referrer' },
  { hosts: ['birdeye.so'], source: 'birdeye', medium: 'referrer' },
  { hosts: ['t.me'], source: 'telegram', medium: 'referrer' },
  { hosts: ['x.com', 'twitter.com'], source: 'twitter', medium: 'organic' },
];

function hostMatches(hostname: string, target: string): boolean {
  return hostname === target || hostname.endsWith('.' + target);
}

function mapReferrerToUtm(referrer: string): { utm_source: string; utm_medium: string } | null {
  let host: string;
  try {
    host = new URL(referrer).hostname.toLowerCase();
  } catch {
    return null;
  }
  for (const entry of REFERRER_MAP) {
    if (entry.hosts.some((h) => hostMatches(host, h))) {
      return { utm_source: entry.source, utm_medium: entry.medium };
    }
  }
  return null;
}

function safeSession(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function captureUtmsFromUrl(): void {
  const ss = safeSession();
  if (!ss) return;

  if (ss.getItem(STORAGE_KEY)) return;

  const url = new URL(window.location.href);
  const captured: AttributionData = {};
  let hasExplicitUtm = false;
  for (const key of UTM_KEYS) {
    const v = url.searchParams.get(key);
    if (v) {
      captured[key] = v;
      hasExplicitUtm = true;
    }
  }

  const referrer = document.referrer || '';
  const sameOrigin = (() => {
    try {
      return referrer && new URL(referrer).host === window.location.host;
    } catch {
      return false;
    }
  })();

  if (hasExplicitUtm) {
    captured.utm_attribution_method = 'explicit';
  } else if (referrer && !sameOrigin) {
    const mapped = mapReferrerToUtm(referrer);
    if (mapped) {
      captured.utm_source = mapped.utm_source;
      captured.utm_medium = mapped.utm_medium;
      captured.utm_attribution_method = 'referrer';
    } else {
      captured.utm_attribution_method = 'none';
    }
  } else {
    captured.utm_attribution_method = 'none';
  }

  if (referrer && !sameOrigin) captured.referrer = referrer;
  captured.landing_page = url.pathname + url.search;

  ss.setItem(STORAGE_KEY, JSON.stringify(captured));
  if (referrer && !sameOrigin) ss.setItem(STORAGE_REFERRER_KEY, referrer);
}

export function getAttributionData(): AttributionData {
  const ss = safeSession();
  if (!ss) return {};
  const raw = ss.getItem(STORAGE_KEY);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as AttributionData;
  } catch {
    return {};
  }
}

export function trackEvent(eventName: string, params: GtagParams = {}): void {
  if (typeof window === 'undefined') return;
  Promise.resolve().then(() => {
    if (typeof window.gtag !== 'function') return;
    const attribution = getAttributionData();
    window.gtag('event', eventName, { ...attribution, ...params });
  });
}

export function truncateWalletAddress(address: string | undefined | null): string | undefined {
  if (!address) return undefined;
  if (address.length <= 8) return address;
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}
