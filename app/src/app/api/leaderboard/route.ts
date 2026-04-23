import { NextResponse } from 'next/server';
import { Connection, PublicKey } from '@solana/web3.js';
import { BN, Program } from '@coral-xyz/anchor';
import { readFileSync, writeFileSync } from 'fs';
import idl from '@/lib/idl.json';
import type { Barzmarket } from '@/lib/types';

const CACHE_PATH = '/tmp/barz-leaderboard-cache.json';
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

const PROGRAM_ID = new PublicKey(idl.address);

// SPL Token layouts: token-account.amount is u64 LE at offset 64;
// mint.supply is u64 LE at offset 36.
const TOKEN_ACCOUNT_AMOUNT_OFFSET = 64;
const MINT_SUPPLY_OFFSET = 36;

function readU64LE(buf: Buffer, offset: number): bigint {
  return buf.readBigUInt64LE(offset);
}

async function getMultipleAccountsChunked(
  connection: Connection,
  keys: PublicKey[],
) {
  const out: (Awaited<ReturnType<typeof connection.getMultipleAccountsInfo>>[number])[] = [];
  for (let i = 0; i < keys.length; i += 100) {
    const chunk = keys.slice(i, i + 100);
    const res = await connection.getMultipleAccountsInfo(chunk, 'confirmed');
    out.push(...res);
  }
  return out;
}

export const dynamic = 'force-dynamic';

export async function GET() {
  // Try cache first
  try {
    const raw = readFileSync(CACHE_PATH, 'utf-8');
    const cache = JSON.parse(raw);
    if (Date.now() - cache.timestamp < CACHE_TTL_MS) {
      return NextResponse.json(cache.data);
    }
  } catch {
    // cache miss or parse error — proceed to fetch
  }

  try {
    const rpc =
      process.env.NEXT_PUBLIC_RPC_ENDPOINT ||
      'https://api.mainnet-beta.solana.com';
    const connection = new Connection(rpc, 'confirmed');
    const program = new Program(idl as any, { connection }) as Program<Barzmarket>;

    // Fetch all accounts in parallel
    const [positionAccounts, marketAccounts] = await Promise.all([
      program.account.userPosition.all(),
      program.account.market.all(),
    ]);

    // Build payout info for each Resolved market (skip Active/Halted/Refunded).
    type MarketPayoutInfo = {
      winningOutcome: number;
      vault: PublicKey;
      winningMint: PublicKey;
      vaultAmount: bigint;
      winningSupply: bigint;
    };
    const pendingMarkets: { key: string; info: Omit<MarketPayoutInfo, 'vaultAmount' | 'winningSupply'> }[] = [];

    for (const { publicKey, account } of marketAccounts) {
      const phase = account.phase as Record<string, unknown>;
      if (!phase || !('resolved' in phase)) continue;

      const winningOutcomeRaw = (account as any).winningOutcome;
      if (winningOutcomeRaw === null || winningOutcomeRaw === undefined) continue;
      const winningOutcome = Number(winningOutcomeRaw);
      if (Number.isNaN(winningOutcome)) continue;

      const outcomeMints = (account as any).outcomeMints as PublicKey[];
      const winningMint = outcomeMints?.[winningOutcome];
      if (!winningMint) continue;

      const marketId = (account as any).marketId as BN;
      const marketIdLe = Buffer.from(marketId.toArray('le', 8));
      const [vault] = PublicKey.findProgramAddressSync(
        [Buffer.from('vault'), marketIdLe],
        PROGRAM_ID,
      );

      pendingMarkets.push({
        key: publicKey.toString(),
        info: { winningOutcome, vault, winningMint },
      });
    }

    // Batch-fetch all vaults + winning mints to read live amount / supply.
    const accountsToFetch: PublicKey[] = [];
    for (const { info } of pendingMarkets) {
      accountsToFetch.push(info.vault, info.winningMint);
    }
    const fetched = await getMultipleAccountsChunked(connection, accountsToFetch);

    const marketPayoutInfo = new Map<string, MarketPayoutInfo>();
    for (let i = 0; i < pendingMarkets.length; i++) {
      const { key, info } = pendingMarkets[i];
      const vaultAcc = fetched[i * 2];
      const mintAcc = fetched[i * 2 + 1];
      if (!vaultAcc || !mintAcc) continue;
      const vaultAmount = readU64LE(
        vaultAcc.data as Buffer,
        TOKEN_ACCOUNT_AMOUNT_OFFSET,
      );
      const winningSupply = readU64LE(
        mintAcc.data as Buffer,
        MINT_SUPPLY_OFFSET,
      );
      marketPayoutInfo.set(key, { ...info, vaultAmount, winningSupply });
    }

    // Aggregate stats per wallet across all positions in resolved markets.
    type WalletStats = {
      total_pnl: number;
      markets_traded: number;
      wins: number;
      losses: number;
    };

    const walletStats = new Map<string, WalletStats>();

    for (const { account } of positionAccounts) {
      const marketKey = (account.market as PublicKey).toString();
      const info = marketPayoutInfo.get(marketKey);
      if (!info) continue; // unresolved/refunded → skip

      const costBasisRaw = BigInt(
        (account.costBasis as { toString(): string }).toString(),
      );
      if (costBasisRaw === 0n) continue;

      let payoutRaw: bigint;
      if (account.claimed) {
        payoutRaw = BigInt(
          (account as any).payoutReceived?.toString() ?? '0',
        );
      } else {
        const sharesArr = (account as any).shares as Array<{ toString(): string }>;
        const winShares = BigInt(sharesArr[info.winningOutcome].toString());
        payoutRaw =
          info.winningSupply > 0n
            ? (winShares * info.vaultAmount) / info.winningSupply
            : 0n;
      }

      const pnlUsdc = Number(payoutRaw - costBasisRaw) / 1_000_000;

      const wallet = (account.user as PublicKey).toString();
      const stats = walletStats.get(wallet) ?? {
        total_pnl: 0,
        markets_traded: 0,
        wins: 0,
        losses: 0,
      };
      stats.total_pnl += pnlUsdc;
      stats.markets_traded += 1;
      if (pnlUsdc > 0) {
        stats.wins += 1;
      } else {
        stats.losses += 1;
      }
      walletStats.set(wallet, stats);
    }

    // Build sorted leaderboard
    const leaderboard = Array.from(walletStats.entries())
      .map(([wallet, stats]) => ({
        wallet,
        total_pnl: Math.round(stats.total_pnl * 100) / 100,
        markets_traded: stats.markets_traded,
        wins: stats.wins,
        losses: stats.losses,
        win_rate:
          stats.markets_traded > 0
            ? Math.round((stats.wins / stats.markets_traded) * 10000) / 100
            : 0,
      }))
      .sort((a, b) => b.total_pnl - a.total_pnl);

    const responseData = {
      updated_at: new Date().toISOString(),
      leaderboard,
    };

    // Write cache
    try {
      writeFileSync(
        CACHE_PATH,
        JSON.stringify({ timestamp: Date.now(), data: responseData }),
      );
    } catch {
      // non-fatal
    }

    return NextResponse.json(responseData);
  } catch (e) {
    console.error('Leaderboard fetch error:', e);
    return NextResponse.json(
      { error: 'Failed to fetch leaderboard' },
      { status: 500 },
    );
  }
}
