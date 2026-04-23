import { NextRequest, NextResponse } from 'next/server';
import { refCodeExists, createRefCode } from '@/lib/referralDb';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    let code = body.code;

    if (!code || typeof code !== 'string') {
      return NextResponse.json({ error: 'Referral code is required' }, { status: 400 });
    }

    code = code.trim().toLowerCase();

    if (code.length < 2) {
      return NextResponse.json({ error: 'Code must be at least 2 characters' }, { status: 400 });
    }

    if (code.length > 20) {
      return NextResponse.json({ error: 'Code must be 20 characters or less' }, { status: 400 });
    }

    if (!/^[a-z0-9_]+$/.test(code)) {
      return NextResponse.json({ error: 'Code can only contain lowercase letters, numbers, and underscores' }, { status: 400 });
    }

    if (refCodeExists(code)) {
      return NextResponse.json({ error: `Code "${code}" already exists` }, { status: 409 });
    }

    const record = createRefCode(code);
    return NextResponse.json({ success: true, record });
  } catch {
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
