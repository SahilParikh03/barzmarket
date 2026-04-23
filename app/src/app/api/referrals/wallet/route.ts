import { NextRequest, NextResponse } from 'next/server';
import { linkWallet } from '@/lib/referralDb';

export async function POST(req: NextRequest) {
  try {
    const { visitor_id, wallet_address } = await req.json();
    if (!visitor_id || !wallet_address) {
      return NextResponse.json({ error: 'Missing fields' }, { status: 400 });
    }
    linkWallet(visitor_id, wallet_address);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
