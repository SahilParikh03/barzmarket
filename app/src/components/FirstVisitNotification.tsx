'use client';
import { useEffect, useState } from 'react';
import { useConnection } from '@solana/wallet-adapter-react';
import { useProgram } from '@/hooks/useProgram';
import { PROGRAM_ID } from '@/lib/programId';
import { PublicKey } from '@solana/web3.js';
import bs58 from 'bs58';

const DEPOSIT_AND_SWAP_DISC = [138, 139, 7, 220, 35, 165, 233, 122];

function truncateAddress(addr: string): string {
  return addr.slice(0, 4) + '...' + addr.slice(-4);
}

interface NotificationData {
  wallet: string;
  outcome: string;
  marketName: string;
  amount: string;
}

export function FirstVisitNotification() {
  const { connection } = useConnection();
  const { program } = useProgram();
  const [notification, setNotification] = useState<NotificationData | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!program) return;

    // Session-only flag — resets when tab closes
    const key = 'barz_first_visit_shown';
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');

    let cancelled = false;

    (async () => {
      try {
        const sigs = await connection.getSignaturesForAddress(PROGRAM_ID, { limit: 15 });

        for (const sig of sigs) {
          if (cancelled) return;

          const tx = await connection.getParsedTransaction(sig.signature, {
            maxSupportedTransactionVersion: 0,
          });
          if (!tx || tx.meta?.err) continue;

          for (const ix of tx.transaction.message.instructions) {
            if (!('programId' in ix) || !ix.programId.equals(PROGRAM_ID) || !('data' in ix))
              continue;

            try {
              const data = Buffer.from(bs58.decode(ix.data as string));
              const isDeposit = DEPOSIT_AND_SWAP_DISC.every((v, j) => data[j] === v);

              if (isDeposit && data.length >= 25) {
                const marketId = Number(data.readBigUInt64LE(8));
                const outcome = data[16];
                const usdcAmount = Number(data.readBigUInt64LE(17)) / 1e6;
                const signer =
                  tx.transaction.message.accountKeys.find((k) => k.signer)?.pubkey.toString() ||
                  '';

                // Fetch market question
                const marketIdBuf = Buffer.alloc(8);
                marketIdBuf.writeBigUInt64LE(BigInt(marketId));
                const [marketPda] = PublicKey.findProgramAddressSync(
                  [Buffer.from('market'), marketIdBuf],
                  program.programId,
                );

                const market = await program.account.market.fetch(marketPda);

                if (cancelled) return;

                setNotification({
                  wallet: truncateAddress(signer),
                  outcome: outcome === 0 ? 'YES' : 'NO',
                  marketName: market.question,
                  amount: `$${usdcAmount.toFixed(0)}`,
                });
                setVisible(true);

                setTimeout(() => setVisible(false), 5500);
                return;
              }
            } catch {
              // Skip unparseable
            }
          }
        }
      } catch {
        // Silently fail — non-critical feature
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [connection, program]);

  if (!visible || !notification) return null;

  return (
    <div className="fixed top-5 right-4 z-50 max-w-sm w-full pointer-events-auto">
      <div
        className="bg-[#111D35]/95 border border-[#1E2D4A] rounded-xl px-4 py-3 shadow-2xl backdrop-blur-sm"
        style={{
          animation: 'slideInRight 0.3s ease-out',
        }}
      >
        <div className="flex items-start gap-3">
          <div className="flex-1 text-sm text-gray-300 leading-snug">
            <span className="font-mono text-white">{notification.wallet}</span>{' '}
            purchased{' '}
            <span
              className={`font-semibold ${
                notification.outcome === 'YES' ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {notification.outcome}
            </span>{' '}
            on{' '}
            <span className="text-white font-medium">{notification.marketName}</span>{' '}
            for{' '}
            <span className="text-white font-semibold font-price">{notification.amount}</span>
          </div>
          <button
            onClick={() => setVisible(false)}
            className="shrink-0 text-gray-600 hover:text-gray-400 leading-none mt-0.5 text-lg"
            aria-label="Dismiss"
          >
            &times;
          </button>
        </div>
      </div>
    </div>
  );
}
