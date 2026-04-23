import { NextRequest, NextResponse } from 'next/server';
import { refCodeExists, deleteRefCode } from '@/lib/referralDb';

export async function DELETE(req: NextRequest) {
  try {
    const body = await req.json();
    const code = body.code;

    if (!code || typeof code !== 'string') {
      return NextResponse.json({ error: 'Referral code is required' }, { status: 400 });
    }

    if (!refCodeExists(code)) {
      return NextResponse.json({ error: `Code "${code}" not found` }, { status: 404 });
    }

    deleteRefCode(code);
    return NextResponse.json({ success: true, deleted: code });
  } catch {
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
