import { NextRequest, NextResponse } from 'next/server';
import { getAdminStats } from '@/lib/referralDb';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const startDate = searchParams.get('start') || undefined;
    const endDate = searchParams.get('end') || undefined;
    const stats = getAdminStats(startDate, endDate);
    return NextResponse.json({ stats });
  } catch {
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
