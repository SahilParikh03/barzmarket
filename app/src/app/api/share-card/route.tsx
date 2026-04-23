import { NextRequest, NextResponse } from 'next/server';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import { readFileSync } from 'fs';
import { join } from 'path';
import React from 'react';

export const runtime = 'nodejs';

const fontsDir = join(process.cwd(), 'public/fonts');
const interRegular = readFileSync(join(fontsDir, 'Inter-Regular.ttf'));
const interBold = readFileSync(join(fontsDir, 'Inter-Bold.ttf'));

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);

  const pnl = parseFloat(searchParams.get('pnl') ?? '0');
  const pnlPercent = parseFloat(searchParams.get('pnlPercent') ?? '0');
  const outcome = searchParams.get('outcome') ?? '';
  const entry = parseFloat(searchParams.get('entry') ?? '0');
  const value = parseFloat(searchParams.get('value') ?? '0');
  const shares = parseFloat(searchParams.get('shares') ?? '0');
  const wallet = searchParams.get('wallet') ?? '';
  const marketQuestion = searchParams.get('marketQuestion') ?? '';
  const won = searchParams.get('won') === 'true';
  const resolved = searchParams.get('resolved') === 'true';

  // Read background and logo from filesystem — base64 embedded to avoid any URL fetching in satori
  const publicDir = join(process.cwd(), 'public');
  const bgBase64 = `data:image/png;base64,${readFileSync(join(publicDir, 'pnlcard.png')).toString('base64')}`;
  const logoBase64 = `data:image/png;base64,${readFileSync(join(publicDir, 'logo.png')).toString('base64')}`;

  const isActive = !resolved;
  const isPositive = pnl >= 0;
  const pnlColor = isActive ? '#FFFFFF' : isPositive ? '#4ADE80' : '#EF4444';
  const badgeBg = won ? '#166534' : '#991B1B';

  const pnlSign = isPositive ? '+' : '-';
  const pnlAmountStr = isActive ? 'Active' : `${pnlSign}$${Math.abs(pnl).toFixed(2)}`;
  const pnlPercentStr = isActive ? 'Pending resolution' : `(${pnlSign}${Math.abs(pnlPercent).toFixed(0)}%)`;

  const truncatedQuestion = marketQuestion.length > 80 ? marketQuestion.slice(0, 77) + '...' : marketQuestion;
  const truncatedWallet = wallet.length > 20 ? `${wallet.slice(0, 6)}...${wallet.slice(-4)}` : wallet;


  const element = (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '1200px',
        height: '630px',
        position: 'relative',
        fontFamily: 'Inter',
        overflow: 'hidden',
        backgroundColor: '#0a0a0a',
      }}
    >
      {/* Background image — embedded as base64 */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={bgBase64}
        alt=""
        style={{
          position: 'absolute',
          top: '0px',
          left: '0px',
          width: '1200px',
          height: '630px',
          objectFit: 'cover',
        }}
      />

      {/* Main content area — stops 80px above the footer, owns everything except the footer */}
      <div
        style={{
          position: 'absolute',
          top: '0px',
          left: '0px',
          right: '0px',
          bottom: '80px',
          display: 'flex',
          flexDirection: 'column',
          padding: '48px 64px 0px 64px',
        }}
      >
        {/* Logo top-left */}
        <div style={{ display: 'flex', marginBottom: '20px' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logoBase64} alt="Barzmarket" style={{ height: '30px' }} />
        </div>

        {/* Market question */}
        <div
          style={{
            display: 'flex',
            color: '#FFFFFF',
            fontSize: '26px',
            fontWeight: 700,
            lineHeight: 1.3,
            marginBottom: '28px',
          }}
        >
          {truncatedQuestion}
        </div>

        {/* PNL amount */}
        <div
          style={{
            display: 'flex',
            fontSize: '56px',
            fontWeight: 700,
            color: pnlColor,
            lineHeight: 1.1,
          }}
        >
          {pnlAmountStr}
        </div>

        {/* PNL percentage */}
        <div
          style={{
            display: 'flex',
            fontSize: '26px',
            fontWeight: 400,
            color: pnlColor,
            opacity: 0.8,
            marginTop: '6px',
            marginBottom: '22px',
          }}
        >
          {pnlPercentStr}
        </div>

        {/* Outcome badge */}
        <div style={{ display: 'flex' }}>
          <div
            style={{
              display: 'flex',
              padding: '8px 22px',
              borderRadius: '999px',
              backgroundColor: badgeBg,
              color: '#FFFFFF',
              fontSize: '18px',
              fontWeight: 700,
            }}
          >
            {outcome}
          </div>
        </div>

        {/* Pushes stats row to the bottom of the content area */}
        <div style={{ flex: 1, display: 'flex' }} />

        {/* Stats row — pinned to the bottom of the content zone, above the footer */}
        <div style={{ display: 'flex', paddingBottom: '16px' }}>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', color: '#94A3B8', fontSize: '13px', fontWeight: 400, marginBottom: '4px' }}>
              Entry
            </div>
            <div style={{ display: 'flex', color: '#FFFFFF', fontSize: '22px', fontWeight: 700 }}>
              ${entry.toFixed(2)}
            </div>
          </div>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', color: '#94A3B8', fontSize: '13px', fontWeight: 400, marginBottom: '4px' }}>
              {resolved ? 'Payout' : 'Value'}
            </div>
            <div style={{ display: 'flex', color: '#FFFFFF', fontSize: '22px', fontWeight: 700 }}>
              {isActive ? 'Pending' : `$${value.toFixed(2)}`}
            </div>
          </div>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', color: '#94A3B8', fontSize: '13px', fontWeight: 400, marginBottom: '4px' }}>
              Shares
            </div>
            <div style={{ display: 'flex', color: '#FFFFFF', fontSize: '22px', fontWeight: 700 }}>
              {shares.toFixed(2)}
            </div>
          </div>
        </div>
      </div>

      {/* Footer — its own 80px zone, completely isolated from the content area above */}
      <div
        style={{
          position: 'absolute',
          bottom: '0px',
          left: '0px',
          right: '0px',
          height: '80px',
          padding: '0px 64px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <div style={{ display: 'flex', color: '#64748B', fontSize: '14px', fontWeight: 400 }}>
          {truncatedWallet}
        </div>
        <div style={{ display: 'flex', color: '#64748B', fontSize: '14px', fontWeight: 400 }}>
          barzmarket.io
        </div>
      </div>
    </div>
  );

  const svg = await satori(element, {
    width: 1200,
    height: 630,
    fonts: [
      { name: 'Inter', data: interBold, weight: 700, style: 'normal' },
      { name: 'Inter', data: interRegular, weight: 400, style: 'normal' },
    ],
  });

  const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } });
  const pngBuffer = resvg.render().asPng();
  const png = new Uint8Array(pngBuffer);

  return new NextResponse(png, {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=60, s-maxage=60',
    },
  });
}
