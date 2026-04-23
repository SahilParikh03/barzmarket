import PinataClient from '@pinata/sdk';

export interface EvidencePayload {
  marketId: number;
  question: string;
  winningOutcome: number;
  outcomeLabel: string;
  oracleSource: {
    chartRegion: string;
    chartFrequency: string;
    chartDate: string;
    chartCategory: string;
  };
  kworb: {
    sourceUrl: string;
    fetchedAt: string;
    top10: Array<{ rank: number; title: string; artist: string; streams?: number }>;
  };
  spotontrack?: {
    verified: boolean;
    chartPosition?: number;
    streams?: number;
  };
  resolvedAt: string;
  resolverVersion: string;
}

export async function publishEvidenceToIpfs(
  evidence: EvidencePayload,
  pinataJwt?: string
): Promise<string> {
  if (!pinataJwt) {
    // If no Pinata JWT, return a mock CID for development
    const mockCid = `QmDev${Buffer.from(JSON.stringify(evidence)).toString('base64').slice(0, 40)}`;
    console.log('[IPFS] No Pinata JWT — using mock CID:', mockCid);
    return mockCid;
  }

  try {
    const pinata = new PinataClient({ pinataJWTKey: pinataJwt });

    const filename = `barzmarket-evidence-market${evidence.marketId}-${Date.now()}.json`;
    const result = await pinata.pinJSONToIPFS(evidence, { pinataMetadata: { name: filename } });
    console.log('[IPFS] Evidence published:', result.IpfsHash);
    return result.IpfsHash;
  } catch (err) {
    console.error('[IPFS] Failed to publish evidence:', err);
    throw err;
  }
}
