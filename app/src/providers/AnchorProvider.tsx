'use client';
import { FC, ReactNode, createContext, useContext, useMemo } from 'react';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { AnchorProvider, Program, setProvider } from '@coral-xyz/anchor';
import { PROGRAM_ID } from '@/lib/programId';
import idl from '@/lib/idl.json';
import type { Barzmarket } from '@/lib/types';
import stakingIdl from '@/lib/staking-idl.json';
import type { BarzStaking } from '@/lib/staking-types';

interface AnchorContextType {
  /** Read-only program instance — always available, even without a wallet. */
  program: Program<Barzmarket> | null;
  /** Full signing provider — only available when a wallet is connected. */
  provider: AnchorProvider | null;
  /** Signing-capable program — only available when a wallet is connected. */
  signerProgram: Program<Barzmarket> | null;
  /** Read-only staking program — always available. */
  stakingProgram: Program<BarzStaking> | null;
  /** Signing-capable staking program — only when wallet is connected. */
  signerStakingProgram: Program<BarzStaking> | null;
}

const AnchorContext = createContext<AnchorContextType>({
  program: null, provider: null, signerProgram: null,
  stakingProgram: null, signerStakingProgram: null,
});

export const useAnchor = () => useContext(AnchorContext);

export const AnchorClientProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const { connection } = useConnection();
  const wallet = useWallet();

  // Read-only programs — always available for fetching data without a wallet.
  const readOnlyProgram = useMemo(() => {
    return new Program(idl as any, { connection }) as Program<Barzmarket>;
  }, [connection]);

  const readOnlyStakingProgram = useMemo(() => {
    return new Program(stakingIdl as any, { connection }) as Program<BarzStaking>;
  }, [connection]);

  // Signing provider + programs — only when wallet is connected.
  const { provider, signerProgram, signerStakingProgram } = useMemo(() => {
    if (!wallet.publicKey || !wallet.signTransaction) {
      return { provider: null, signerProgram: null, signerStakingProgram: null };
    }
    const anchorWallet = {
      publicKey: wallet.publicKey,
      signTransaction: wallet.signTransaction,
      signAllTransactions: wallet.signAllTransactions!,
    };
    const anchorProvider = new AnchorProvider(connection, anchorWallet, { commitment: 'confirmed' });
    setProvider(anchorProvider);
    const prog = new Program(idl as any, anchorProvider) as Program<Barzmarket>;
    const stakingProg = new Program(stakingIdl as any, anchorProvider) as Program<BarzStaking>;
    return { provider: anchorProvider, signerProgram: prog, signerStakingProgram: stakingProg };
  }, [connection, wallet.publicKey, wallet.signTransaction, wallet.signAllTransactions]);

  // Prefer the signer programs when available (they can do everything the read-only can + sign).
  const program = signerProgram ?? readOnlyProgram;
  const stakingProgram = signerStakingProgram ?? readOnlyStakingProgram;

  return (
    <AnchorContext.Provider value={{ program, provider, signerProgram, stakingProgram, signerStakingProgram }}>
      {children}
    </AnchorContext.Provider>
  );
};
