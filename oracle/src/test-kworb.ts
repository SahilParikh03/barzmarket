import { fetchKworbChart, ChartEntry } from './sources/kworb';

function validate(entries: ChartEntry[], label: string): boolean {
  console.log(`\n=== ${label} ===`);
  if (entries.length === 0) {
    console.log('  FAIL: No entries returned');
    return false;
  }

  let pass = true;
  const top10 = entries.slice(0, 10);
  for (const e of top10) {
    const issues: string[] = [];
    if (typeof e.rank !== 'number' || isNaN(e.rank)) issues.push('bad rank');
    if (!e.title || typeof e.title !== 'string') issues.push('missing title');
    if (!e.artist || typeof e.artist !== 'string') issues.push('missing artist');

    const status = issues.length === 0 ? 'OK' : `FAIL (${issues.join(', ')})`;
    console.log(`  #${e.rank}: "${e.title}" — ${e.artist} [${status}]`);
    if (issues.length > 0) pass = false;
  }
  console.log(`  Total entries: ${entries.length} | Top 10 valid: ${pass ? 'PASS' : 'FAIL'}`);
  return pass;
}

async function main() {
  const today = new Date().toISOString().split('T')[0];
  let allPass = true;

  try {
    const usDaily = await fetchKworbChart('us', 'daily', today, 'songs');
    console.log(`  Source URL: ${usDaily.sourceUrl}`);
    if (!validate(usDaily.entries, 'US Daily Songs')) allPass = false;
  } catch (err: any) {
    console.log(`\n=== US Daily Songs ===\n  ERROR: ${err.message}`);
    allPass = false;
  }

  try {
    const globalDaily = await fetchKworbChart('global', 'daily', today, 'songs');
    console.log(`  Source URL: ${globalDaily.sourceUrl}`);
    if (!validate(globalDaily.entries, 'Global Daily Songs')) allPass = false;
  } catch (err: any) {
    console.log(`\n=== Global Daily Songs ===\n  ERROR: ${err.message}`);
    allPass = false;
  }

  try {
    const usWeekly = await fetchKworbChart('us', 'weekly', today, 'songs');
    console.log(`  Source URL: ${usWeekly.sourceUrl}`);
    if (!validate(usWeekly.entries, 'US Weekly Songs')) allPass = false;
  } catch (err: any) {
    console.log(`\n=== US Weekly Songs ===\n  ERROR: ${err.message}`);
    allPass = false;
  }

  console.log(`\n${'='.repeat(40)}`);
  console.log(allPass ? 'ALL TESTS PASSED' : 'SOME TESTS FAILED');
  process.exit(allPass ? 0 : 1);
}

main();
