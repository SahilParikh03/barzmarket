import { NextRequest, NextResponse } from 'next/server';
import { refCodeExists, createRefCode } from '@/lib/referralDb';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const walletAddress = body.wallet_address;

    if (!walletAddress || typeof walletAddress !== 'string') {
      return NextResponse.json({ error: 'wallet_address is required' }, { status: 400 });
    }

    const code = walletAddress.slice(0, 6).toLowerCase();

    if (!refCodeExists(code)) {
      createRefCode(code, walletAddress);
    }

    return NextResponse.json({
      code,
      referral_url: `https://barzmarket.io/?ref=${code}`,
    });
  } catch {
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
