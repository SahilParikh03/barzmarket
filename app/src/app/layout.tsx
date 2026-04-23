import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import Script from 'next/script';
import './globals.css';
import { Providers } from '@/providers';
import { Navbar } from '@/components/Navbar';
import { NewsTicker } from '@/components/NewsTicker';
import { ToastContainer } from '@/components/ToastContainer';
import { FirstVisitNotification } from '@/components/FirstVisitNotification';
import { ReferralCapture } from '@/components/ReferralCapture';
import { Footer } from '@/components/Footer';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Barzmarket — Music Prediction Markets',
  description: 'Bet on Spotify chart outcomes with USDC on Solana',
  icons: {
    icon: '/favicon.png',
  },
  openGraph: {
    title: 'Barz — Bet on the Charts',
    description: 'Music prediction markets on Solana.',
    images: ['https://barzmarket.io/market-images/default-og.png'],
    siteName: 'Barz',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Barz — Bet on the Charts',
    description: 'Music prediction markets on Solana.',
    images: ['https://barzmarket.io/market-images/default-og.png'],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className={`${plusJakartaSans.variable} ${jetbrainsMono.variable} font-sans bg-navy-900 text-white min-h-screen`}>
        {/* 2px accent line pinned to top of viewport */}
        <div className="fixed top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-blue-700 via-blue-400 to-blue-700 z-[100]" />
        <Providers>
          <NewsTicker />
          <Navbar />
          <main className="max-w-4xl mx-auto px-4 pt-8 pb-16">
            {children}
          </main>
          <Footer />
          <Suspense fallback={null}><ReferralCapture /></Suspense>
          <ToastContainer />
          <FirstVisitNotification />
        </Providers>
        <Script src="https://www.googletagmanager.com/gtag/js?id=G-JGCKFL0NLG" strategy="afterInteractive" />
        <Script id="google-analytics" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', 'G-JGCKFL0NLG');
          `}
        </Script>
      </body>
    </html>
  );
}
