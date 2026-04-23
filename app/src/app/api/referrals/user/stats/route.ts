import { NextRequest, NextResponse } from 'next/server';
import { refCodeExists, getRefCodeStats } from '@/lib/referralDb';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const code = searchParams.get('code');

    if (!code || typeof code !== 'string') {
      return NextResponse.json({ error: 'code query param is required' }, { status: 400 });
    }

    if (!refCodeExists(code)) {
      return NextResponse.json({ visitors: 0, wallets: 0, trades: 0 });
    }

    const stats = getRefCodeStats(code);
    return NextResponse.json(stats);
  } catch {
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
