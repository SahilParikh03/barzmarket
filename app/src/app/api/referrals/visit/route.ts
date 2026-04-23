import { NextRequest, NextResponse } from 'next/server';
import { recordVisit } from '@/lib/referralDb';

export async function POST(req: NextRequest) {
  try {
    const { ref_code, visitor_id } = await req.json();
    if (!ref_code || !visitor_id) {
      return NextResponse.json({ error: 'Missing fields' }, { status: 400 });
    }
    const ok = recordVisit(ref_code.toLowerCase(), visitor_id);
    return NextResponse.json({ ok });
  } catch {
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
