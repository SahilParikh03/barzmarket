import { NextRequest, NextResponse } from 'next/server';
import { recordTrade } from '@/lib/referralDb';

export async function POST(req: NextRequest) {
  try {
    const { wallet_address } = await req.json();
    if (!wallet_address) {
      return NextResponse.json({ error: 'Missing wallet_address' }, { status: 400 });
    }
    recordTrade(wallet_address);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
