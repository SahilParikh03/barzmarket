import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';

const getConfigPath = () => path.join(process.cwd(), 'src/config/featuredMarkets.json');
const getUploadDir = () => path.join(process.cwd(), 'public/market-images');

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_SIZE = 2 * 1024 * 1024; // 2MB

export async function GET() {
  try {
    const filePath = getConfigPath();
    const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return NextResponse.json(data);
  } catch {
    return NextResponse.json([], { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const marketId = formData.get('marketId') as string | null;
    const newsSnippet = formData.get('newsSnippet') as string | null;
    const featuredImage = formData.get('featuredImage') as File | null;

    if (!marketId || !newsSnippet || !featuredImage) {
      return NextResponse.json(
        { ok: false, error: 'marketId, newsSnippet, and featuredImage are all required' },
        { status: 400 }
      );
    }

    if (!ALLOWED_TYPES.includes(featuredImage.type)) {
      return NextResponse.json(
        { ok: false, error: 'Only JPEG, PNG, and WebP images are allowed' },
        { status: 400 }
      );
    }

    if (featuredImage.size > MAX_SIZE) {
      return NextResponse.json(
        { ok: false, error: 'Image must be under 2MB' },
        { status: 400 }
      );
    }

    // Save image
    const uploadDir = getUploadDir();
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    const filename = `featured-${marketId}-c.png`;
    const bytes = new Uint8Array(await featuredImage.arrayBuffer());
    fs.writeFileSync(path.join(uploadDir, filename), bytes);

    // Update featured config
    const configPath = getConfigPath();
    const raw = fs.existsSync(configPath) ? fs.readFileSync(configPath, 'utf-8') : '[]';
    const configs = JSON.parse(raw);

    // Remove existing entry for this marketId if any
    const numericId = parseInt(marketId);
    const filtered = configs.filter((c: { marketId: number }) => c.marketId !== numericId);
    filtered.push({
      marketId: numericId,
      artistImage: `/market-images/${filename}`,
      newsSnippet,
    });

    fs.writeFileSync(configPath, JSON.stringify(filtered, null, 2));

    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('Featured POST error:', e);
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}
