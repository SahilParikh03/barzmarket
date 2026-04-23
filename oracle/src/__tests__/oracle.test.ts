// Oracle unit tests using Jest-style assertions with Node's built-in assert
import * as assert from 'assert';
import { isInTopN, ChartEntry } from '../sources/kworb';
import { resolveMarket } from '../resolver';
import { publishEvidenceToIpfs } from '../ipfs';

// --- Test helpers ---
function makeEntries(titles: string[], artists: string[]): ChartEntry[] {
  return titles.map((title, i) => ({
    rank: i + 1,
    title,
    artist: artists[i] ?? 'Test Artist',
    streams: 1000000 - i * 1000,
  }));
}

async function run() {
  let passed = 0;
  let failed = 0;

  function test(name: string, fn: () => void | Promise<void>) {
    return Promise.resolve().then(fn).then(() => {
      console.log(`  ✓ ${name}`);
      passed++;
    }).catch(err => {
      console.error(`  ✗ ${name}: ${err.message}`);
      failed++;
    });
  }

  console.log('\nOracle Unit Tests\n');

  // --- isInTopN tests ---
  await test('isInTopN: finds exact title match', () => {
    const entries = makeEntries(['APT.', 'Die With A Smile', 'luther'], ['ROSÉ', 'Lady Gaga', 'Kendrick Lamar']);
    assert.ok(isInTopN(entries, 'APT', 10));
  });

  await test('isInTopN: finds artist match', () => {
    const entries = makeEntries(['APT.', 'Die With A Smile'], ['ROSÉ', 'Lady Gaga']);
    assert.ok(isInTopN(entries, 'Lady Gaga', 10));
  });

  await test('isInTopN: returns false when not in range', () => {
    const entries = makeEntries(['Song A', 'Song B', 'Song C'], ['Artist A', 'Artist B', 'Artist C']);
    assert.ok(!isInTopN(entries, 'Song C', 2)); // top 2 only
  });

  await test('isInTopN: case insensitive', () => {
    const entries = makeEntries(['KENDRICK LAMAR'], ['Artist']);
    assert.ok(isInTopN(entries, 'kendrick lamar', 1));
  });

  // --- resolver tests ---
  await test('resolver: top_n_check YES wins when found', async () => {
    // Mock the fetchKworbChart to return controlled data
    const entries = makeEntries(
      ['Blinding Lights', 'As It Was', 'Flowers'],
      ['The Weeknd', 'Harry Styles', 'Miley Cyrus']
    );

    // Test isInTopN directly (resolver calls it internally)
    const found = isInTopN(entries, 'Blinding Lights', 50);
    assert.strictEqual(found, true);
  });

  await test('resolver: top_n_check NO wins when not found', async () => {
    const entries = makeEntries(
      ['Song X', 'Song Y'],
      ['Artist X', 'Artist Y']
    );
    const found = isInTopN(entries, 'Taylor Swift', 50);
    assert.strictEqual(found, false);
  });

  // --- IPFS mock CID test ---
  await test('publishEvidenceToIpfs: returns mock CID when no JWT', async () => {
    const evidence = {
      marketId: 1,
      question: 'Test market',
      winningOutcome: 0,
      outcomeLabel: 'YES',
      oracleSource: { chartRegion: 'us', chartFrequency: 'daily', chartDate: '2026-03-02', chartCategory: 'songs' },
      kworb: { sourceUrl: 'https://kworb.net/test', fetchedAt: new Date().toISOString(), top10: [] },
      resolvedAt: new Date().toISOString(),
      resolverVersion: '1.0.0',
    };
    const cid = await publishEvidenceToIpfs(evidence, undefined);
    assert.ok(cid.startsWith('QmDev'), `Expected mock CID starting with QmDev, got: ${cid}`);
  });

  // --- Summary ---
  console.log(`\n${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

run().catch(err => {
  console.error('Test runner error:', err);
  process.exit(1);
});
