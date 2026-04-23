'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useNavStore, type MarketTab } from '@/hooks/useNavStore';

function XIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function TikTokIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1V9.01a6.27 6.27 0 00-.79-.05 6.34 6.34 0 00-6.34 6.34 6.34 6.34 0 006.34 6.34 6.34 6.34 0 006.34-6.34V8.75a8.18 8.18 0 004.76 1.52V6.84a4.84 4.84 0 01-1-.15z" />
    </svg>
  );
}

function TelegramIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M11.944 0A12 12 0 000 12a12 12 0 0012 12 12 12 0 0012-12A12 12 0 0012 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 01.171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
    </svg>
  );
}

const MARKET_LINKS: { label: string; tab: MarketTab }[] = [
  { label: 'Daily', tab: 'daily' },
  { label: 'Weekly', tab: 'weekly' },
  { label: 'Monthly', tab: 'monthly' },
];

const RESOURCE_LINKS = [
  { label: 'Docs', href: 'https://docs.barzmarket.io' },
  { label: 'How it Works', href: 'https://docs.barzmarket.io/how-it-works' },
  { label: 'News', href: 'https://docs.barzmarket.io/barz-news' },
];

const SOCIAL_LINKS = [
  { label: 'X (Twitter)', href: 'https://x.com/Barzmarket', icon: XIcon },
  { label: 'TikTok', href: 'https://tiktok.com/@barzmarket', icon: TikTokIcon },
  { label: 'Telegram', href: '#', icon: TelegramIcon },
];

const LEGAL_LINKS = [
  { label: 'Terms of Use', href: '/TermsOfUse' },
  { label: 'Privacy Policy', href: '/PrivacyPolicy' },
  { label: 'Market Integrity', href: '/MarketIntegrity' },
  { label: 'Help Center', href: '#' },
  { label: 'Contact Us', href: '#' },
];

export function Footer() {
  const { setActiveTab } = useNavStore();

  return (
    <footer className="border-t border-navy-600/50 bg-navy-950 mt-16">
      {/* Columns */}
      <div className="max-w-4xl mx-auto px-4 py-12 grid grid-cols-2 md:grid-cols-4 gap-8">
        {/* Markets */}
        <div>
          <h4 className="text-sm font-semibold text-white mb-4">Markets</h4>
          <ul className="space-y-2.5">
            {MARKET_LINKS.map(({ label, tab }) => (
              <li key={tab}>
                <Link
                  href="/"
                  onClick={() => setActiveTab(tab)}
                  className="text-sm text-muted hover:text-white transition-colors"
                >
                  {label}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/leaderboard" className="text-sm text-muted hover:text-white transition-colors">
                Leaderboard
              </Link>
            </li>
          </ul>
        </div>

        {/* Resources */}
        <div>
          <h4 className="text-sm font-semibold text-white mb-4">Resources</h4>
          <ul className="space-y-2.5">
            {RESOURCE_LINKS.map(({ label, href }) => (
              <li key={label}>
                <a
                  href={href}
                  className="text-sm text-muted hover:text-white transition-colors"
                  {...(href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </div>

        {/* Social */}
        <div>
          <h4 className="text-sm font-semibold text-white mb-4">Social</h4>
          <ul className="space-y-2.5">
            {SOCIAL_LINKS.map(({ label, href, icon: Icon }) => (
              <li key={label}>
                <a
                  href={href}
                  className="text-sm text-muted hover:text-white transition-colors inline-flex items-center gap-2"
                  {...(href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </div>

        {/* Legal */}
        <div>
          <h4 className="text-sm font-semibold text-white mb-4">Legal</h4>
          <ul className="space-y-2.5">
            {LEGAL_LINKS.map(({ label, href }) => (
              <li key={label}>
                <a href={href} className="text-sm text-muted hover:text-white transition-colors">
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Bottom bar */}
      <div className="border-t border-navy-600/50">
        <div className="max-w-4xl mx-auto px-4 py-5 flex flex-col sm:flex-row items-center justify-between gap-4">
          {/* Left — logo + social icons */}
          <div className="flex items-center gap-4">
            <Link href="/">
              <Image
                src="/logo.png"
                alt="barz"
                width={64}
                height={18}
                style={{ height: '18px', width: 'auto' }}
              />
            </Link>
            <div className="flex items-center gap-3">
              {SOCIAL_LINKS.map(({ label, href, icon: Icon }) => (
                <a
                  key={label}
                  href={href}
                  className="text-muted hover:text-white transition-colors"
                  {...(href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                  aria-label={label}
                >
                  <Icon className="w-4 h-4" />
                </a>
              ))}
            </div>
          </div>

          {/* Center — copyright + links */}
          <p className="text-xs text-muted text-center">
            Barz &copy; {new Date().getFullYear()}
            <span className="mx-1.5">&middot;</span>
            <a href="/TermsOfUse" className="hover:text-white transition-colors">Terms of Use</a>
            <span className="mx-1.5">&middot;</span>
            <a href="/PrivacyPolicy" className="hover:text-white transition-colors">Privacy</a>
            <span className="mx-1.5">&middot;</span>
            <a href="/MarketIntegrity" className="hover:text-white transition-colors">Market Integrity</a>
            <span className="mx-1.5">&middot;</span>
            <a href="https://docs.barzmarket.io" className="hover:text-white transition-colors">Docs</a>
          </p>
        </div>
      </div>
    </footer>
  );
}
