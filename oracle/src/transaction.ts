import { Connection, PublicKey, Transaction } from '@solana/web3.js';
import { AnchorProvider, Program, Wallet } from '@coral-xyz/anchor';
import * as fs from 'fs';
import * as path from 'path';

export interface ResolveTransactionParams {
  programId: string;
  marketId: number;
  winningOutcome: number;
  evidenceIpfsCid: string;
  chartRegion: string;
  chartFrequency: string;
  chartDate: string;
  chartCategory: string;
  oracleKeypairPath?: string;
  rpcEndpoint?: string;
}

function marketIdToBytes(id: number): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(id));
  return buf;
}

export async function buildResolveTransaction(params: ResolveTransactionParams): Promise<{
  serializedTx: string;
  marketPda: string;
  globalStatePda: string;
}> {
  const {
    programId,
    marketId,
    winningOutcome,
    evidenceIpfsCid,
    chartRegion,
    chartFrequency,
    chartDate,
    chartCategory,
    rpcEndpoint = 'https://api.devnet.solana.com',
  } = params;

  const programPubkey = new PublicKey(programId);
  const marketIdBuf = marketIdToBytes(marketId);

  const [marketPda] = PublicKey.findProgramAddressSync(
    [Buffer.from('market'), marketIdBuf],
    programPubkey
  );

  const [globalStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from('config')],
    programPubkey
  );

  // Load IDL
  const idlPath = path.resolve(__dirname, '../../target/idl/barzmarket.json');
  let idl: any;
  try {
    idl = JSON.parse(fs.readFileSync(idlPath, 'utf-8'));
  } catch {
    idl = null;
  }

  if (!idl) {
    // Return a placeholder transaction description when IDL not available
    return {
      serializedTx: JSON.stringify({
        instruction: 'resolve_market',
        marketId,
        winningOutcome,
        evidenceIpfsCid,
        marketPda: marketPda.toString(),
        globalStatePda: globalStatePda.toString(),
        oracleSource: { chartRegion, chartFrequency, chartDate, chartCategory },
        note: 'Build with `anchor build` and provide oracle keypair to generate real tx',
      }),
      marketPda: marketPda.toString(),
      globalStatePda: globalStatePda.toString(),
    };
  }

  // If we have the oracle keypair, we can build a real transaction
  if (params.oracleKeypairPath) {
    const { Keypair } = await import('@solana/web3.js');
    const keypairData = JSON.parse(fs.readFileSync(params.oracleKeypairPath, 'utf-8'));
    const oracleKeypair = Keypair.fromSecretKey(new Uint8Array(keypairData));

    const connection = new Connection(rpcEndpoint, 'confirmed');
    const wallet = {
      publicKey: oracleKeypair.publicKey,
      signTransaction: async (tx: Transaction) => { tx.sign(oracleKeypair); return tx; },
      signAllTransactions: async (txs: Transaction[]) => { txs.forEach(tx => tx.sign(oracleKeypair)); return txs; },
    } as Wallet;

    const provider = new AnchorProvider(connection, wallet, { commitment: 'confirmed' });
    const program = new Program(idl, provider);

    const market: any = await (program.account as any).market.fetch(marketPda);
    const winningMint = market.outcomeMints[winningOutcome];

    const tx = await (program.methods as any)
      .resolveMarket(
        { toNumber: () => marketId } as any,
        {
          marketId: { toNumber: () => marketId },
          winningOutcome,
          evidenceIpfs: evidenceIpfsCid,
          chartRegion,
          chartFrequency,
          chartDate,
          chartCategory,
        }
      )
      .accounts({
        oracle: oracleKeypair.publicKey,
        globalState: globalStatePda,
        market: marketPda,
        winningMint,
      })
      .transaction();

    const { blockhash } = await connection.getLatestBlockhash();
    tx.recentBlockhash = blockhash;
    tx.feePayer = oracleKeypair.publicKey;

    const serialized = tx.serialize({ requireAllSignatures: false }).toString('base64');
    return {
      serializedTx: serialized,
      marketPda: marketPda.toString(),
      globalStatePda: globalStatePda.toString(),
    };
  }

  // No keypair — return the transaction parameters for manual signing
  return {
    serializedTx: JSON.stringify({
      instruction: 'resolve_market',
      accounts: {
        oracle: '<oracle-pubkey>',
        globalState: globalStatePda.toString(),
        market: marketPda.toString(),
      },
      args: {
        marketId,
        params: {
          marketId,
          winningOutcome,
          evidenceIpfs: evidenceIpfsCid,
          chartRegion,
          chartFrequency,
          chartDate,
          chartCategory,
        },
      },
    }),
    marketPda: marketPda.toString(),
    globalStatePda: globalStatePda.toString(),
  };
}
