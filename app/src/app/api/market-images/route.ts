import { NextRequest, NextResponse } from 'next/server';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join, extname } from 'path';

const getConfigPath = () => join(process.cwd(), 'src/config/marketImages.json');
const getUploadDir = () => join(process.cwd(), 'public/market-images');

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_SIZE = 2 * 1024 * 1024; // 2MB

export async function GET(req: NextRequest) {
  try {
    const marketId = req.nextUrl.searchParams.get('marketId');
    const filePath = getConfigPath();
    if (!existsSync(filePath)) {
      return NextResponse.json(marketId ? null : {});
    }
    const data = JSON.parse(readFileSync(filePath, 'utf-8'));
    if (marketId) {
      return NextResponse.json(data[marketId] ?? null);
    }
    return NextResponse.json(data);
  } catch (e) {
    console.error('Market images GET error:', e);
    return NextResponse.json(null);
  }
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const marketId = formData.get('marketId') as string | null;
    if (!marketId) {
      return NextResponse.json({ ok: false, error: 'marketId is required' }, { status: 400 });
    }

    const coverImage = formData.get('coverImage') as File | null;
    const imageA = formData.get('imageA') as File | null;
    const imageB = formData.get('imageB') as File | null;

    if (!coverImage && !imageA && !imageB) {
      return NextResponse.json({ ok: false, error: 'At least one image is required' }, { status: 400 });
    }

    // Validate files
    for (const [label, file] of [['coverImage', coverImage], ['imageA', imageA], ['imageB', imageB]] as const) {
      if (!file) continue;
      if (!ALLOWED_TYPES.includes(file.type)) {
        return NextResponse.json(
          { ok: false, error: `${label}: only jpeg, png, and webp are allowed` },
          { status: 400 }
        );
      }
      if (file.size > MAX_SIZE) {
        return NextResponse.json(
          { ok: false, error: `${label}: file exceeds 2MB limit` },
          { status: 400 }
        );
      }
    }

    const uploadDir = getUploadDir();
    if (!existsSync(uploadDir)) {
      mkdirSync(uploadDir, { recursive: true });
    }

    const configPath = getConfigPath();
    const raw = existsSync(configPath) ? readFileSync(configPath, 'utf-8') : '{}';
    const data = JSON.parse(raw);
    const existing = data[marketId] || { coverImage: null, outcomeA: null, outcomeB: null };

    // Save each file
    for (const [suffix, file, key] of [
      ['cover', coverImage, 'coverImage'],
      ['a', imageA, 'outcomeA'],
      ['b', imageB, 'outcomeB'],
    ] as const) {
      if (!file) continue;
      const ext = extname(file.name) || `.${file.type.split('/')[1]}`;
      const filename = `${marketId}-${suffix}${ext}`;
      const bytes = new Uint8Array(await file.arrayBuffer());
      writeFileSync(join(uploadDir, filename), bytes);
      existing[key] = `/market-images/${filename}`;
    }

    data[marketId] = existing;
    writeFileSync(configPath, JSON.stringify(data, null, 2));

    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('Market images POST error:', e);
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}
