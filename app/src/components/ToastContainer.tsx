'use client';
import { useToastStore } from '@/hooks/useToastStore';

export function ToastContainer() {
  const { toasts, removeToast } = useToastStore();

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-2xl pointer-events-auto transition-all ${
            t.type === 'success'
              ? 'bg-emerald-950/95 border-emerald-700/60 text-emerald-300'
              : t.type === 'error'
              ? 'bg-red-950/95 border-red-700/60 text-red-300'
              : 'bg-zinc-900/95 border-zinc-700/60 text-zinc-300'
          }`}
        >
          {/* Icon */}
          <span className="shrink-0 mt-0.5 text-base leading-none">
            {t.type === 'success' ? '✓' : t.type === 'error' ? '✕' : 'ℹ'}
          </span>
          <span className="flex-1 leading-snug">{t.message}</span>
          <button
            onClick={() => removeToast(t.id)}
            className="shrink-0 text-zinc-600 hover:text-zinc-400 ml-1 leading-none"
            aria-label="Dismiss"
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
