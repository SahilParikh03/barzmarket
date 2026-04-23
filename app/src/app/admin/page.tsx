'use client';
import { useState } from 'react';
import { useMarkets } from '@/hooks/useMarkets';
import { usePool } from '@/hooks/usePool';
import { useProgram } from '@/hooks/useProgram';
import { useWallet } from '@solana/wallet-adapter-react';
import { PublicKey } from '@solana/web3.js';
import { useQueryClient } from '@tanstack/react-query';
import BN from 'bn.js';
import Link from 'next/link';
import { ResolveModal } from '@/components/admin/ResolveModal';
import { toast } from '@/hooks/useToastStore';

function SolvencyBadge({ ratio }: { ratio: number }) {
  if (ratio < 70) return <span className="text-xs px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400">Green</span>;
  if (ratio < 85) return <span className="text-xs px-1.5 py-0.5 rounded bg-yellow-500/20 text-yellow-400">Yellow</span>;
  if (ratio < 95) return <span className="text-xs px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-400">Orange</span>;
  return <span className="text-xs px-1.5 py-0.5 rounded bg-red-500/20 text-red-400">Red</span>;
}

function getEffectivePhase(market: { phase: string; resolutionDeadline: bigint }) {
  if (market.phase !== 'active') return market.phase;
  const nowSeconds = BigInt(Math.floor(Date.now() / 1000));
  return nowSeconds > market.resolutionDeadline ? 'ended' : 'active';
}

function PhaseBadge({ phase }: { phase: string }) {
  const styles: Record<string, string> = {
    active:   'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
    ended:    'bg-orange-500/20 text-orange-400 border-orange-500/30',
    halted:   'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',
    resolved: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
    refunded: 'bg-zinc-500/20 text-zinc-400 border-zinc-500/30',
  };
  return (
    <span className={`text-xs px-2 py-0.5 rounded-full border ${styles[phase] ?? styles['halted']}`}>
      {phase}
    </span>
  );
}

function MarketMonitorRow({ market }: { market: any }) {
  const { data: pool } = usePool(Number(market.marketId));
  const { program } = useProgram();
  const { publicKey } = useWallet();
  const queryClient = useQueryClient();
  const [resolveOpen, setResolveOpen] = useState(false);
  const [halting, setHalting] = useState(false);

  const volume = (Number(market.totalVolume) / 1_000_000).toFixed(2);
  const solvency = pool ? Math.round(pool.yesPriceBps / 100) : 50;
  const effectivePhase = getEffectivePhase(market);

  const canHalt = effectivePhase === 'ended';
  const canResolve = effectivePhase === 'halted' || effectivePhase === 'ended';

  const handleHalt = async () => {
    if (!program || !publicKey) {
      toast.error('Connect wallet first');
      return;
    }
    setHalting(true);
    try {
      const marketIdBN = new BN(market.marketId.toString());
      await program.methods
        .updateMarketPhase(marketIdBN)
        .accounts({ market: market.publicKey })
        .rpc();
      toast.success('Market halted successfully');
      queryClient.invalidateQueries({ queryKey: ['markets'] });
    } catch (err: any) {
      toast.error(err?.message?.slice(0, 120) ?? 'Failed to halt market');
    } finally {
      setHalting(false);
    }
  };

  return (
    <>
      <tr className="border-t border-zinc-800 hover:bg-zinc-900/50">
        <td className="py-3 px-4 text-zinc-100 text-sm max-w-xs truncate">{market.question}</td>
        <td className="py-3 px-4"><PhaseBadge phase={effectivePhase} /></td>
        <td className="py-3 px-4 text-zinc-300 text-sm">${volume}</td>
        <td className="py-3 px-4">{pool && <SolvencyBadge ratio={solvency} />}</td>
        <td className="py-3 px-4">
          <div className="flex items-center gap-2">
            <Link href={`/market/${market.marketId}`} className="text-violet-400 hover:text-violet-300 text-xs">View</Link>
            {canHalt && (
              <button
                onClick={handleHalt}
                disabled={halting}
                className="text-xs px-2 py-1 rounded bg-yellow-600/20 text-yellow-400 border border-yellow-600/30 hover:bg-yellow-600/30 disabled:opacity-50 transition-colors"
              >
                {halting ? 'Halting...' : 'Halt'}
              </button>
            )}
            {canResolve && (
              <button
                onClick={() => setResolveOpen(true)}
                className="text-xs px-2 py-1 rounded bg-blue-600/20 text-blue-400 border border-blue-600/30 hover:bg-blue-600/30 transition-colors"
              >
                Resolve
              </button>
            )}
          </div>
        </td>
      </tr>
      {resolveOpen && (
        <ResolveModal
          marketPubkey={market.publicKey.toString()}
          outcomes={market.outcomes}
          onClose={() => setResolveOpen(false)}
        />
      )}
    </>
  );
}

export default function AdminDashboard() {
  const { data: markets, isLoading } = useMarkets();

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-white">Admin Dashboard</h1>
        <Link
          href="/admin/create"
          className="bg-violet-600 hover:bg-violet-500 text-white text-sm px-4 py-2 rounded-lg transition-colors"
        >
          + Create Market
        </Link>
      </div>

      {isLoading ? (
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-8 text-center text-zinc-500 text-sm">Loading...</div>
      ) : (
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
          <table className="w-full">
            <thead className="bg-zinc-800/50">
              <tr>
                <th className="text-left py-3 px-4 text-zinc-400 text-xs uppercase tracking-wider">Market</th>
                <th className="text-left py-3 px-4 text-zinc-400 text-xs uppercase tracking-wider">Phase</th>
                <th className="text-left py-3 px-4 text-zinc-400 text-xs uppercase tracking-wider">Volume</th>
                <th className="text-left py-3 px-4 text-zinc-400 text-xs uppercase tracking-wider">Solvency</th>
                <th className="text-left py-3 px-4 text-zinc-400 text-xs uppercase tracking-wider">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(markets ?? []).map(market => (
                <MarketMonitorRow key={market.publicKey.toString()} market={market} />
              ))}
            </tbody>
          </table>
          {markets?.length === 0 && (
            <div className="py-8 text-center text-zinc-500 text-sm">No markets yet. Create one!</div>
          )}
        </div>
      )}
    </div>
  );
}
