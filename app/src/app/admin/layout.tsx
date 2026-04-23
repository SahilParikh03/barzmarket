'use client';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import { useWallet } from '@solana/wallet-adapter-react';
import Link from 'next/link';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { publicKey } = useWallet();
  const { data: isAdmin, isLoading } = useIsAdmin();

  if (!publicKey) {
    return (
      <div className="text-center py-20">
        <p className="text-zinc-400">Connect your wallet to access admin panel.</p>
      </div>
    );
  }

  if (isLoading) {
    return <div className="text-center py-20 text-zinc-500">Checking admin access...</div>;
  }

  if (!isAdmin) {
    return (
      <div className="text-center py-20">
        <p className="text-red-400">Access denied. This wallet is not the admin.</p>
        <Link href="/" className="text-violet-400 hover:text-violet-300 text-sm mt-2 inline-block">← Back to markets</Link>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center gap-4 mb-6">
        <Link href="/admin" className="text-zinc-500 hover:text-zinc-300 text-sm">Dashboard</Link>
        <Link href="/admin/create" className="text-zinc-500 hover:text-zinc-300 text-sm">Create Market</Link>
        <Link href="/admin/referrals" className="text-zinc-500 hover:text-zinc-300 text-sm">Referrals</Link>
      </div>
      {children}
    </div>
  );
}
