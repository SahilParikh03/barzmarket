import type { Metadata } from 'next';
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { fetchMarketServer } from '@/lib/fetchMarketServer';
import MarketDetailClient from './MarketDetailClient';

const BASE_URL = 'https://barzmarket.io';
const DEFAULT_OG_IMAGE = `${BASE_URL}/market-images/default-og.png`;

interface MarketImages {
  coverImage?: string | null;
  outcomeA?: string | null;
  outcomeB?: string | null;
}

function getMarketImages(marketId: string): MarketImages | null {
  try {
    const configPath = join(process.cwd(), 'src/config/marketImages.json');
    if (!existsSync(configPath)) return null;
    const data = JSON.parse(readFileSync(configPath, 'utf-8'));
    return data[marketId] ?? null;
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const marketId = parseInt(id);
  if (isNaN(marketId)) return {};

  const [market, images] = await Promise.all([
    fetchMarketServer(marketId),
    Promise.resolve(getMarketImages(id)),
  ]);

  const title = market?.question ?? 'Market';
  const description = `Place your bets on ${title}. Live prediction market on Barz.`;
  const ogImage = images?.coverImage
    ? `${BASE_URL}${images.coverImage}`
    : DEFAULT_OG_IMAGE;

  return {
    title: `${title} | Barz`,
    description,
    openGraph: {
      title,
      description,
      images: [ogImage],
      type: 'website',
      siteName: 'Barz',
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImage],
    },
  };
}

export default function MarketDetailPage() {
  return <MarketDetailClient />;
}
