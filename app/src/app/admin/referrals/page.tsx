'use client';
import { useState, useEffect, useMemo, useCallback } from 'react';

interface RefStats {
  ref_code: string;
  total_visitors: number;
  wallet_connections: number;
  total_trades: number;
  latest_visit: string | null;
}

type SortKey = keyof RefStats;

interface Toast {
  id: number;
  message: string;
  type: 'success' | 'error';
}

function ToastContainer({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2">
      {toasts.map(t => (
        <div
          key={t.id}
          className={`px-4 py-3 rounded-lg text-sm text-white shadow-lg transition-all animate-in slide-in-from-right ${
            t.type === 'success' ? 'bg-green-600/90' : 'bg-red-600/90'
          }`}
        >
          <div className="flex items-center gap-2">
            <span>{t.message}</span>
            <button onClick={() => onDismiss(t.id)} className="text-white/60 hover:text-white ml-2">✕</button>
          </div>
        </div>
      ))}
    </div>
  );
}

function ConfirmModal({ message, onConfirm, onCancel }: { message: string; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="bg-navy-800 border border-navy-600 rounded-xl p-6 max-w-md w-full mx-4 shadow-2xl">
        <p className="text-white text-sm mb-6">{message}</p>
        <div className="flex justify-end gap-3">
          <button
            onClick={onCancel}
            className="text-muted hover:text-white text-sm px-4 py-2 rounded-lg border border-navy-600 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className="bg-red-600 hover:bg-red-700 text-white text-sm px-4 py-2 rounded-lg transition-colors"
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AdminReferrals() {
  const [stats, setStats] = useState<RefStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('total_visitors');
  const [sortAsc, setSortAsc] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [creating, setCreating] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  let toastId = 0;

  const addToast = useCallback((message: string, type: 'success' | 'error') => {
    const id = Date.now() + Math.random();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 3000);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const fetchStats = async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (startDate) params.set('start', startDate);
    if (endDate) params.set('end', endDate);
    try {
      const res = await fetch('/api/referrals/admin?' + params.toString());
      const data = await res.json();
      setStats(data.stats ?? []);
    } catch {
      setStats([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchStats(); }, []);

  const sorted = useMemo(() => {
    return [...stats].sort((a, b) => {
      const av = a[sortKey] ?? '';
      const bv = b[sortKey] ?? '';
      if (av < bv) return sortAsc ? -1 : 1;
      if (av > bv) return sortAsc ? 1 : -1;
      return 0;
    });
  }, [stats, sortKey, sortAsc]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(false);
    }
  };

  const totals = useMemo(() => ({
    codes: stats.length,
    visitors: stats.reduce((s, r) => s + r.total_visitors, 0),
    wallets: stats.reduce((s, r) => s + r.wallet_connections, 0),
    trades: stats.reduce((s, r) => s + r.total_trades, 0),
  }), [stats]);

  const handleCreate = async () => {
    if (!newCode.trim()) return;
    setCreating(true);
    try {
      const res = await fetch('/api/referrals/admin/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: newCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        addToast(data.error || 'Failed to create code', 'error');
      } else {
        const link = `barzmarket.io/?ref=${data.record.code}`;
        addToast(`Created! Link: ${link}`, 'success');
        setNewCode('');
        fetchStats();
      }
    } catch {
      addToast('Failed to create code', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch('/api/referrals/admin/delete', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: deleteTarget }),
      });
      const data = await res.json();
      if (!res.ok) {
        addToast(data.error || 'Failed to delete code', 'error');
      } else {
        addToast(`Deleted "${deleteTarget}"`, 'success');
        fetchStats();
      }
    } catch {
      addToast('Failed to delete code', 'error');
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const handleCopy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(`barzmarket.io/?ref=${code}`);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 1500);
    } catch {
      addToast('Failed to copy', 'error');
    }
  };

  const columns: { key: SortKey; label: string }[] = [
    { key: 'ref_code', label: 'Ref Code' },
    { key: 'total_visitors', label: 'Visitors' },
    { key: 'wallet_connections', label: 'Wallets' },
    { key: 'total_trades', label: 'Trades' },
    { key: 'latest_visit', label: 'Latest Visit' },
  ];

  return (
    <div>
      <h1 className="text-2xl font-bold text-white mb-6">Referral Tracking</h1>

      {/* Add Referral Code */}
      <div className="bg-navy-800 border border-navy-600 rounded-xl p-4 mb-6">
        <p className="text-muted text-xs uppercase tracking-wider mb-3">Add Referral Code</p>
        <div className="flex gap-3">
          <input
            type="text"
            value={newCode}
            onChange={e => setNewCode(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleCreate()}
            placeholder="Enter ref code (e.g. newkol)"
            className="flex-1 bg-navy-900 border border-navy-600 rounded-lg px-3 py-2 text-sm text-white placeholder-muted focus:outline-none focus:border-brand-blue"
            maxLength={20}
          />
          <button
            onClick={handleCreate}
            disabled={creating || !newCode.trim()}
            className="bg-brand-blue hover:bg-brand-blue-dark disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm px-5 py-2 rounded-lg transition-colors"
          >
            {creating ? 'Creating...' : 'Create'}
          </button>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
        <div className="bg-navy-800 border border-navy-600 rounded-xl p-4">
          <p className="text-muted text-xs uppercase tracking-wider mb-1">Referral Codes</p>
          <p className="text-2xl font-bold text-white">{totals.codes}</p>
        </div>
        <div className="bg-navy-800 border border-navy-600 rounded-xl p-4">
          <p className="text-muted text-xs uppercase tracking-wider mb-1">Total Visitors</p>
          <p className="text-2xl font-bold text-white">{totals.visitors}</p>
        </div>
        <div className="bg-navy-800 border border-navy-600 rounded-xl p-4">
          <p className="text-muted text-xs uppercase tracking-wider mb-1">Wallet Connections</p>
          <p className="text-2xl font-bold text-white">{totals.wallets}</p>
        </div>
        <div className="bg-navy-800 border border-navy-600 rounded-xl p-4">
          <p className="text-muted text-xs uppercase tracking-wider mb-1">Total Trades</p>
          <p className="text-2xl font-bold text-white">{totals.trades}</p>
        </div>
      </div>

      {/* Date range filter */}
      <div className="flex items-end gap-3 mb-6">
        <div>
          <label className="block text-muted text-xs mb-1">Start Date</label>
          <input
            type="date"
            value={startDate}
            onChange={e => setStartDate(e.target.value)}
            className="bg-navy-800 border border-navy-600 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-brand-blue"
          />
        </div>
        <div>
          <label className="block text-muted text-xs mb-1">End Date</label>
          <input
            type="date"
            value={endDate}
            onChange={e => setEndDate(e.target.value)}
            className="bg-navy-800 border border-navy-600 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-brand-blue"
          />
        </div>
        <button
          onClick={fetchStats}
          className="bg-brand-blue hover:bg-brand-blue-dark text-white text-sm px-4 py-2 rounded-lg transition-colors"
        >
          Filter
        </button>
        {(startDate || endDate) && (
          <button
            onClick={() => { setStartDate(''); setEndDate(''); setTimeout(fetchStats, 0); }}
            className="text-muted hover:text-white text-sm px-3 py-2 transition-colors"
          >
            Clear
          </button>
        )}
      </div>

      {/* Table */}
      {loading ? (
        <div className="bg-navy-800 border border-navy-600 rounded-xl p-8 text-center text-muted text-sm">
          Loading...
        </div>
      ) : (
        <div className="bg-navy-800 border border-navy-600 rounded-xl overflow-hidden">
          <table className="w-full">
            <thead className="bg-navy-700/50">
              <tr>
                {columns.map(col => (
                  <th
                    key={col.key}
                    onClick={() => handleSort(col.key)}
                    className="text-left py-3 px-4 text-muted text-xs uppercase tracking-wider cursor-pointer hover:text-white transition-colors select-none"
                  >
                    {col.label}
                    {sortKey === col.key && (
                      <span className="ml-1">{sortAsc ? '↑' : '↓'}</span>
                    )}
                  </th>
                ))}
                <th className="py-3 px-4 text-muted text-xs uppercase tracking-wider text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map(row => (
                <tr key={row.ref_code} className="border-t border-navy-600 hover:bg-navy-700/30 transition-colors">
                  <td className="py-3 px-4 text-white text-sm font-medium">{row.ref_code}</td>
                  <td className="py-3 px-4 text-white text-sm font-mono">{row.total_visitors}</td>
                  <td className="py-3 px-4 text-white text-sm font-mono">{row.wallet_connections}</td>
                  <td className="py-3 px-4 text-white text-sm font-mono">{row.total_trades}</td>
                  <td className="py-3 px-4 text-muted text-sm">
                    {row.latest_visit ? new Date(row.latest_visit + 'Z').toLocaleDateString() : '—'}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => handleCopy(row.ref_code)}
                        className="relative text-muted hover:text-white p-1.5 rounded-md hover:bg-navy-600 transition-colors"
                        title="Copy referral link"
                      >
                        {copiedCode === row.ref_code ? (
                          <span className="text-green-400 text-xs font-medium">Copied!</span>
                        ) : (
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <rect x="9" y="9" width="13" height="13" rx="2" ry="2" strokeWidth="2" />
                            <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" strokeWidth="2" />
                          </svg>
                        )}
                      </button>
                      <button
                        onClick={() => setDeleteTarget(row.ref_code)}
                        className="text-muted hover:text-red-400 p-1.5 rounded-md hover:bg-navy-600 transition-colors"
                        title="Delete referral code"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {sorted.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-muted text-sm">
                    No referral data yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Delete confirmation modal */}
      {deleteTarget && (
        <ConfirmModal
          message={`Delete ref code "${deleteTarget}"? This will remove all associated tracking data. This cannot be undone.`}
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      {/* Toasts */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
