import * as http from 'http';
import * as cron from 'node-cron';
import * as dotenv from 'dotenv';
import { fetchKworbChart } from './sources/kworb';
import { createSpotontrackClient } from './sources/spotontrack';
import { resolveMarket } from './resolver';
import { publishEvidenceToIpfs } from './ipfs';
import { buildResolveTransaction } from './transaction';

dotenv.config();

// Validate required env vars at startup
const REQUIRED_ENV = ['ORACLE_KEYPAIR_PATH', 'RPC_ENDPOINT', 'PINATA_JWT'] as const;
for (const key of REQUIRED_ENV) {
  if (!process.env[key]) {
    console.error(`ERROR: Required environment variable ${key} is not set. See oracle/.env.example`);
    process.exit(1);
  }
}

const PROGRAM_ID = process.env.PROGRAM_ID || 'Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ';
const RPC_ENDPOINT = process.env.RPC_ENDPOINT!;
const PINATA_JWT = process.env.PINATA_JWT!;
const SPOTONTRACK_API_KEY = process.env.SPOTONTRACK_API_KEY;
const ORACLE_KEYPAIR_PATH = process.env.ORACLE_KEYPAIR_PATH!;
// Default to 8080 — avoid port 8000 which may be used by other local services.
const PORT = parseInt(process.env.PORT || '8080', 10);

if (!SPOTONTRACK_API_KEY) {
  console.warn('Spotontrack API key not configured — running Kworb-only resolution');
}

const spotontrack = SPOTONTRACK_API_KEY ? createSpotontrackClient(SPOTONTRACK_API_KEY) : null;

console.log('Barzmarket Oracle Service starting...');
console.log(`   Program ID: ${PROGRAM_ID}`);
console.log(`   RPC: ${RPC_ENDPOINT}`);
console.log(`   Spotontrack: ${SPOTONTRACK_API_KEY ? 'configured' : 'not configured (Kworb-only)'}`);
console.log(`   Pinata: configured`);

// Example: manually resolve a market (for testing/devnet)
export async function resolveMarketManually(config: {
  marketId: number;
  question: string;
  outcomes: string[];
  oracleSource: { chartRegion: string; chartFrequency: string; chartDate: string; chartCategory: string };
  resolutionMode: 'compare_top' | 'top_n_check';
  topN?: number;
}) {
  console.log(`\n[Oracle] Resolving market ${config.marketId}: "${config.question}"`);

  // 1. Resolve
  const result = await resolveMarket(config, spotontrack);
  console.log(`[Oracle] Resolution: outcome=${result.winningOutcome}, confident=${result.confident}`);
  console.log(`[Oracle] Reasoning: ${result.reasoning}`);

  if (!result.confident) {
    console.warn('[Oracle] NOT CONFIDENT — manual review required before signing');
    return null;
  }

  // 2. Publish evidence to IPFS
  const evidence = {
    marketId: config.marketId,
    question: config.question,
    winningOutcome: result.winningOutcome,
    outcomeLabel: config.outcomes[result.winningOutcome],
    oracleSource: config.oracleSource,
    kworb: {
      sourceUrl: result.kworbData.sourceUrl,
      fetchedAt: result.kworbData.fetchedAt,
      top10: result.kworbData.entries.slice(0, 10),
    },
    spotontrack: result.spotontrackData
      ? { verified: result.spotontrackVerified, ...result.spotontrackData }
      : undefined,
    resolvedAt: new Date().toISOString(),
    resolverVersion: '1.0.0',
  };

  const cid = await publishEvidenceToIpfs(evidence, PINATA_JWT);
  console.log(`[Oracle] Evidence CID: ${cid}`);

  // 3. Build resolution transaction
  const txData = await buildResolveTransaction({
    programId: PROGRAM_ID,
    marketId: config.marketId,
    winningOutcome: result.winningOutcome,
    evidenceIpfsCid: cid,
    ...config.oracleSource,
    oracleKeypairPath: ORACLE_KEYPAIR_PATH,
    rpcEndpoint: RPC_ENDPOINT,
  });

  console.log(`[Oracle] Market PDA: ${txData.marketPda}`);
  console.log(`[Oracle] Transaction (for multisig signing):`);
  console.log(txData.serializedTx);

  return { result, cid, txData };
}

// Cron: check for markets to resolve every hour
cron.schedule('0 * * * *', async () => {
  console.log(`[Oracle] ${new Date().toISOString()} — checking for markets to resolve...`);
  // TODO: fetch active markets from on-chain and check deadlines
  // For now, this is a placeholder
});

// Health check HTTP server (default port 8080, set PORT env var to override).
const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ status: 'ok', service: 'barzmarket-oracle' }));
});
server.listen(PORT, () => {
  console.log(`Oracle health-check listening on port ${PORT}`);
});

console.log('Oracle service ready. Cron scheduled (hourly).');

// For running directly:
if (require.main === module) {
  // Example test run — scrape a real chart
  fetchKworbChart('us', 'daily', new Date().toISOString().split('T')[0], 'songs')
    .then(chart => {
      console.log(`\n[Test] Fetched US Daily chart. Top 5:`);
      chart.entries.slice(0, 5).forEach(e =>
        console.log(`  #${e.rank}: ${e.title} — ${e.artist}`)
      );
    })
    .catch(err => console.error('[Test] Chart fetch failed:', err));
}
