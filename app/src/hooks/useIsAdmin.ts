'use client';
import { useWallet } from '@solana/wallet-adapter-react';
import { useProgram } from './useProgram';
import { useQuery } from '@tanstack/react-query';
import { PublicKey } from '@solana/web3.js';

export function useIsAdmin() {
  const { publicKey } = useWallet();
  const { program } = useProgram();

  return useQuery({
    queryKey: ['isAdmin', publicKey?.toString()],
    queryFn: async () => {
      if (!program || !publicKey) return false;
      try {
        const [globalStatePda] = PublicKey.findProgramAddressSync(
          [Buffer.from('config')],
          program.programId
        );
        const gs = await program.account.globalState.fetch(globalStatePda);
        return gs.admin.equals(publicKey);
      } catch {
        return false;
      }
    },
    enabled: !!program && !!publicKey,
  });
}
