import { NextRequest, NextResponse } from 'next/server';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join } from 'path';

const getFilePath = () => join(process.cwd(), 'src/config/relatedMarkets.json');

export async function GET(req: NextRequest) {
  try {
    const marketId = req.nextUrl.searchParams.get('marketId');
    if (!marketId) return NextResponse.json(null);
    const filePath = getFilePath();
    if (!existsSync(filePath)) return NextResponse.json(null);
    const data = JSON.parse(readFileSync(filePath, 'utf-8'));
    return NextResponse.json(data[marketId] ?? null);
  } catch (e) {
    console.error('Related markets GET error:', e);
    return NextResponse.json(null);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { marketId, title, url } = await req.json();
    const filePath = getFilePath();
    const raw = existsSync(filePath) ? readFileSync(filePath, 'utf-8') : '{}';
    const data = JSON.parse(raw);
    data[String(marketId)] = { title, url, platform: 'Polymarket' };
    writeFileSync(filePath, JSON.stringify(data, null, 2));
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('Related markets POST error:', e);
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}
