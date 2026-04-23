'use client';

import { useState, useEffect, useMemo } from 'react';
import { useWallet, useConnection } from '@solana/wallet-adapter-react';
import { useStaking } from '@/hooks/useStaking';
import { useStake, useUnstake, useClaimRewards } from '@/hooks/useStakingActions';
import { getAssociatedTokenAddress } from '@solana/spl-token';
import { useQuery } from '@tanstack/react-query';

// Flip to `true` (or set NEXT_PUBLIC_STAKING_LIVE=true) when the $BARZ launch
// goes live and the staking program is deployed to mainnet. While false, the
// /stake route renders a non-functional preview and fires zero Solana RPC calls.
const STAKING_LIVE = process.env.NEXT_PUBLIC_STAKING_LIVE === 'true';

const TIER_OPTIONS = [
  { tier: 0, label: '7 Days', multiplier: '1x', days: 7 },
  { tier: 1, label: '30 Days', multiplier: '1.5x', days: 30 },
  { tier: 2, label: '90 Days', multiplier: '2.5x', days: 90 },
] as const;

const TIER_MULTIPLIERS = [1, 1.5, 2.5];

function formatNumber(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function timeAgo(unixSeconds: number): string {
  const now = Math.floor(Date.now() / 1000);
  const diff = now - unixSeconds;
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function countdown(unixSeconds: number): string {
  const now = Math.floor(Date.now() / 1000);
  const diff = unixSeconds - now;
  if (diff <= 0) return '';
  const days = Math.floor(diff / 86400);
  const hours = Math.floor((diff % 86400) / 3600);
  const minutes = Math.floor((diff % 3600) / 60);
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  parts.push(`${minutes}m`);
  return parts.join(' ');
}

function EmptySoundwave() {
  const heights = [6, 10, 16, 22, 16, 10, 6];
  return (
    <div className="flex justify-center items-end gap-[3px] mb-4 opacity-25" style={{ height: '28px' }}>
      {heights.map((h, i) => (
        <span key={i} className="soundwave-bar" style={{ height: `${h}px` }} />
      ))}
    </div>
  );
}

function StatSkeleton() {
  return <div className="h-6 w-24 bg-navy-700 rounded animate-pulse" />;
}

export default function StakePage() {
  if (!STAKING_LIVE) return <StakePreview />;
  return <StakeLive />;
}

function PreviewBanner() {
  return (
    <div className="mb-6 bg-gradient-to-r from-blue-900/30 to-blue-800/15 border border-blue-500/30 rounded-lg px-4 py-3 flex items-center gap-3">
      <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest bg-blue-500/20 text-blue-300 rounded">
        Preview
      </span>
      <p className="text-blue-100 text-sm">
        Staking goes live with the <span className="font-semibold">$BARZ</span> launch.
      </p>
    </div>
  );
}

function StakePreview() {
  return (
    <div>
      <PreviewBanner />

      <div className="mb-8">
        <h1 className="text-[2rem] font-bold text-white mb-2 tracking-tight">Stake $BARZ</h1>
        <p className="text-muted text-sm">Lock your tokens. Earn SOL rewards.</p>
      </div>

      <div className="bg-navy-800 border border-navy-600/50 rounded-lg p-4 mb-6">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div>
            <p className="text-xs font-semibold text-muted uppercase tracking-widest mb-1">Total BARZ Staked</p>
            <p className="text-white font-semibold">—</p>
          </div>
          <div>
            <p className="text-xs font-semibold text-muted uppercase tracking-widest mb-1">Total Stakers</p>
            <p className="text-white font-semibold">—</p>
          </div>
          <div>
            <p className="text-xs font-semibold text-muted uppercase tracking-widest mb-1">Total SOL Distributed</p>
            <p className="text-white font-semibold">—</p>
          </div>
          <div>
            <p className="text-xs font-semibold text-muted uppercase tracking-widest mb-1">Current Reward Rate</p>
            <p className="text-white font-semibold">—</p>
          </div>
        </div>
      </div>

      <div className="bg-navy-800 border border-navy-600/50 rounded-lg p-6">
        <h2 className="text-lg font-bold text-white mb-4">Stake BARZ</h2>

        <div className="mb-4 opacity-60 pointer-events-none select-none" aria-disabled="true">
          <div className="flex justify-between items-center mb-2">
            <label className="text-xs font-semibold text-muted uppercase tracking-widest">Amount</label>
            <span className="text-muted text-xs">Balance: — BARZ</span>
          </div>
          <div className="relative">
            <input
              type="number"
              value=""
              readOnly
              disabled
              placeholder="Enter BARZ amount"
              className="w-full bg-[#0B1426] border border-[#1E2D4A] rounded-lg px-3 py-3 text-white text-sm placeholder:text-navy-400 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-brand-blue">
              MAX
            </span>
          </div>
        </div>

        <div className="mb-4 opacity-60 pointer-events-none select-none" aria-disabled="true">
          <label className="text-xs font-semibold text-muted uppercase tracking-widest mb-2 block">Lock Period</label>
          <div className="grid grid-cols-3 gap-3">
            {TIER_OPTIONS.map((t) => (
              <div
                key={t.tier}
                className="p-3 rounded-lg border border-navy-600/50 bg-[#0B1426] text-center"
              >
                <p className="text-white font-semibold text-sm">{t.label}</p>
                <p className="text-xs mt-1 text-muted">{t.multiplier}</p>
              </div>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled
          className="w-full py-3 rounded-lg font-semibold text-sm bg-[#1E2D4A] text-navy-400 cursor-not-allowed"
        >
          Launches with $BARZ
        </button>

        <p className="text-muted text-xs text-center mt-3">Minimum stake: 250,000 BARZ</p>
      </div>
    </div>
  );
}

function StakeLive() {
  const { publicKey } = useWallet();
  const { connection } = useConnection();
  const { data: stakingData, isLoading: stakingLoading, error: stakingError } = useStaking();
  const { stake, loading: stakeLoading } = useStake();
  const { unstake, loading: unstakeLoading } = useUnstake();
  const { claimRewards, loading: claimLoading } = useClaimRewards();

  const [amount, setAmount] = useState('');
  const [selectedTier, setSelectedTier] = useState<number | null>(null);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));

  // Tick every 60s for countdown
  useEffect(() => {
    const interval = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 60_000);
    return () => clearInterval(interval);
  }, []);

  // Fetch BARZ balance
  const { data: barzBalance } = useQuery({
    queryKey: ['barzBalance', publicKey?.toString(), stakingData?.global?.barzMint?.toString()],
    queryFn: async () => {
      if (!publicKey || !stakingData?.global?.barzMint) return 0;
      try {
        const ata = await getAssociatedTokenAddress(stakingData.global.barzMint, publicKey);
        const info = await connection.getTokenAccountBalance(ata);
        return Number(info.value.uiAmount ?? 0);
      } catch {
        return 0;
      }
    },
    enabled: !!publicKey && !!stakingData?.global?.barzMint,
    refetchInterval: 15_000,
  });

  const global = stakingData?.global;
  const stakeAccount = stakingData?.stakeAccount;
  const hasStake = !!stakeAccount && stakeAccount.amount > 0n;

  const pendingRewards = useMemo(() => {
    if (!global || !stakeAccount || stakeAccount.weightedShares === 0n) return 0;
    const reward = (global.rewardIndex - stakeAccount.rewardDebt) * stakeAccount.weightedShares / 1_000_000_000_000n;
    return Number(reward) / 1e9; // SOL has 9 decimals
  }, [global, stakeAccount]);

  const lockExpired = stakeAccount ? now >= Number(stakeAccount.lockEnd) : false;

  const projectedShares = useMemo(() => {
    const amt = parseFloat(amount);
    if (!amt || selectedTier === null) return 0;
    return amt * TIER_MULTIPLIERS[selectedTier];
  }, [amount, selectedTier]);

  const parsedAmount = parseFloat(amount) || 0;
  const canStake = parsedAmount >= 250_000 && selectedTier !== null && !stakeLoading;

  async function handleStake() {
    if (!canStake) return;
    await stake(parsedAmount, selectedTier!);
    setAmount('');
    setSelectedTier(null);
  }

  // --- Hero ---
  const hero = (
    <div className="mb-8">
      <h1 className="text-[2rem] font-bold text-white mb-2 tracking-tight">Stake $BARZ</h1>
      <p className="text-muted text-sm">Lock your tokens. Earn SOL rewards.</p>
    </div>
  );

  // --- Global Stats ---
  const statsBar = (
    <div className="bg-navy-800 border border-navy-600/50 rounded-lg p-4 mb-6">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div>
          <p className="text-xs font-semibold text-muted uppercase tracking-widest mb-1">Total BARZ Staked</p>
          {stakingLoading ? <StatSkeleton /> : (
            <p className="text-white font-semibold">
              {global ? formatNumber(Number(global.totalStaked) / 1e6) : '—'}
            </p>
          )}
        </div>
        <div>
          <p className="text-xs font-semibold text-muted uppercase tracking-widest mb-1">Total Stakers</p>
          {stakingLoading ? <StatSkeleton /> : (
            <p className="text-white font-semibold">
              {global ? global.totalStakers.toLocaleString() : '—'}
            </p>
          )}
        </div>
        <div>
          <p className="text-xs font-semibold text-muted uppercase tracking-widest mb-1">Total SOL Distributed</p>
          {stakingLoading ? <StatSkeleton /> : (
            <p className="text-white font-semibold">—</p>
          )}
        </div>
        <div>
          <p className="text-xs font-semibold text-muted uppercase tracking-widest mb-1">Current Reward Rate</p>
          {stakingLoading ? <StatSkeleton /> : (
            <p className="text-white font-semibold text-sm">
              {global && global.lastRewardDeposit > 0n
                ? `Last reward: ${timeAgo(Number(global.lastRewardDeposit))}`
                : '—'}
            </p>
          )}
        </div>
      </div>
    </div>
  );

  // --- Error state ---
  if (stakingError) {
    return (
      <div>
        {hero}
        {statsBar}
        <div className="bg-red-950/25 border border-red-800/40 rounded-lg p-4 text-red-400 text-sm">
          Failed to load staking data. Please try again later.
        </div>
      </div>
    );
  }

  // --- Not connected ---
  if (!publicKey) {
    return (
      <div>
        {hero}
        {statsBar}
        <div className="flex flex-col items-center justify-center py-24 text-center">
          <EmptySoundwave />
          <p className="text-white font-semibold mb-1">Connect your wallet</p>
          <p className="text-muted text-sm">Connect your Solana wallet to stake your BARZ</p>
        </div>
      </div>
    );
  }

  // --- Loading ---
  if (stakingLoading) {
    return (
      <div>
        {hero}
        {statsBar}
        <div className="bg-navy-800 border border-navy-600/50 rounded-lg p-6 animate-pulse">
          <div className="h-6 w-48 bg-navy-700 rounded mb-4" />
          <div className="h-10 w-full bg-navy-700 rounded mb-4" />
          <div className="flex gap-3 mb-4">
            <div className="h-16 flex-1 bg-navy-700 rounded" />
            <div className="h-16 flex-1 bg-navy-700 rounded" />
            <div className="h-16 flex-1 bg-navy-700 rounded" />
          </div>
          <div className="h-10 w-full bg-navy-700 rounded" />
        </div>
      </div>
    );
  }

  // --- Active Stake ---
  if (hasStake) {
    const tierInfo = TIER_OPTIONS[stakeAccount.lockTier] ?? TIER_OPTIONS[0];
    const lockStart = new Date(Number(stakeAccount.lockStart) * 1000);
    const lockEnd = new Date(Number(stakeAccount.lockEnd) * 1000);

    return (
      <div>
        {hero}
        {statsBar}
        <div className="bg-navy-800 border border-navy-600/50 rounded-lg p-6">
          <h2 className="text-lg font-bold text-white mb-4">Active Stake</h2>

          <div className="space-y-3 mb-6">
            <div className="flex justify-between">
              <span className="text-muted text-sm">Amount Staked</span>
              <span className="text-white font-semibold">{formatNumber(Number(stakeAccount.amount) / 1e6)} BARZ</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted text-sm">Lock Tier</span>
              <span className="text-white font-semibold">{tierInfo.label} ({tierInfo.multiplier})</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted text-sm">Weighted Shares</span>
              <span className="text-white font-semibold">{formatNumber(Number(stakeAccount.weightedShares) / 1e6)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted text-sm">Lock Start</span>
              <span className="text-white text-sm">{lockStart.toLocaleDateString()}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted text-sm">Unlock Date</span>
              <span className="text-white text-sm">{lockEnd.toLocaleDateString()}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-muted text-sm">Status</span>
              {lockExpired ? (
                <span className="text-emerald-400 font-semibold text-sm bg-emerald-950/50 border border-emerald-700/40 rounded px-2 py-0.5">
                  Unlocked
                </span>
              ) : (
                <span className="text-yellow-400 text-sm font-semibold">
                  {countdown(Number(stakeAccount.lockEnd))} remaining
                </span>
              )}
            </div>
            <div className="border-t border-navy-600/50 pt-3 flex justify-between items-center">
              <span className="text-muted text-sm">Pending SOL Rewards</span>
              <span className="text-emerald-400 font-bold">
                {pendingRewards > 0 ? `${formatNumber(pendingRewards)} SOL` : '0 SOL'}
              </span>
            </div>
          </div>

          <div className="flex gap-3">
            <button
              onClick={claimRewards}
              disabled={claimLoading || pendingRewards <= 0}
              className={`flex-1 py-3 rounded-lg font-semibold text-sm transition-all ${
                pendingRewards > 0 && !claimLoading
                  ? 'bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white'
                  : 'bg-[#1E2D4A] text-navy-400 cursor-not-allowed'
              }`}
            >
              {claimLoading ? 'Claiming...' : 'Claim Rewards'}
            </button>
            <button
              onClick={unstake}
              disabled={unstakeLoading || !lockExpired}
              className={`flex-1 py-3 rounded-lg font-semibold text-sm transition-all ${
                lockExpired && !unstakeLoading
                  ? 'bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-500 hover:to-blue-400 text-white'
                  : 'bg-[#1E2D4A] text-navy-400 cursor-not-allowed'
              }`}
            >
              {unstakeLoading ? 'Unstaking...' : !lockExpired ? `Unstake (${countdown(Number(stakeAccount.lockEnd))})` : 'Unstake'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- Stake Form ---
  return (
    <div>
      {hero}
      {statsBar}
      <div className="bg-navy-800 border border-navy-600/50 rounded-lg p-6">
        <h2 className="text-lg font-bold text-white mb-4">Stake BARZ</h2>

        {/* Amount input */}
        <div className="mb-4">
          <div className="flex justify-between items-center mb-2">
            <label className="text-xs font-semibold text-muted uppercase tracking-widest">Amount</label>
            <span className="text-muted text-xs">
              Balance: {barzBalance !== undefined ? formatNumber(barzBalance) : '—'} BARZ
            </span>
          </div>
          <div className="relative">
            <input
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Enter BARZ amount"
              className="w-full bg-[#0B1426] border border-[#1E2D4A] rounded-lg px-3 py-3 text-white text-sm placeholder:text-navy-400 focus:border-blue-500/50 focus:ring-1 focus:ring-blue-500/15 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            <button
              onClick={() => barzBalance && setAmount(String(Math.floor(barzBalance)))}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-brand-blue hover:text-brand-blue-light transition-colors"
            >
              MAX
            </button>
          </div>
        </div>

        {/* Tier selection */}
        <div className="mb-4">
          <label className="text-xs font-semibold text-muted uppercase tracking-widest mb-2 block">Lock Period</label>
          <div className="grid grid-cols-3 gap-3">
            {TIER_OPTIONS.map((t) => (
              <button
                key={t.tier}
                onClick={() => setSelectedTier(t.tier)}
                className={`p-3 rounded-lg border text-center transition-all ${
                  selectedTier === t.tier
                    ? 'border-brand-blue bg-brand-blue/10 shadow-[0_0_15px_rgba(59,130,246,0.2)]'
                    : 'border-navy-600/50 bg-[#0B1426] hover:border-navy-400'
                }`}
              >
                <p className="text-white font-semibold text-sm">{t.label}</p>
                <p className={`text-xs mt-1 ${selectedTier === t.tier ? 'text-brand-blue-light' : 'text-muted'}`}>
                  {t.multiplier}
                </p>
              </button>
            ))}
          </div>
        </div>

        {/* Projected shares */}
        {projectedShares > 0 && (
          <div className="bg-[#0B1426] border border-[#1E2D4A] rounded-lg px-3 py-2 mb-4 flex justify-between">
            <span className="text-muted text-sm">Projected Weighted Shares</span>
            <span className="text-white font-semibold text-sm">{formatNumber(projectedShares)}</span>
          </div>
        )}

        {/* Stake button */}
        <button
          onClick={handleStake}
          disabled={!canStake}
          className={`w-full py-3 rounded-lg font-semibold text-sm transition-all ${
            canStake
              ? 'bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-500 hover:to-blue-400 text-white'
              : 'bg-[#1E2D4A] text-navy-400 cursor-not-allowed'
          }`}
        >
          {stakeLoading ? 'Staking...' : 'Stake'}
        </button>

        <p className="text-muted text-xs text-center mt-3">Minimum stake: 250,000 BARZ</p>
      </div>
    </div>
  );
}
