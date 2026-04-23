import { Connection, PublicKey } from '@solana/web3.js';
import { Program } from '@coral-xyz/anchor';
import * as fs from 'fs';
import * as path from 'path';

const PROGRAM_ID = new PublicKey('Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ');

async function main() {
  const connection = new Connection(
    'https://mainnet.helius-rpc.com/?api-key=9fc0ac85-b309-48c5-8a9f-6c7adfb2c219',
    'confirmed'
  );
  const idl = JSON.parse(fs.readFileSync(
    path.resolve(__dirname, '../target/idl/barzmarket.json'), 'utf-8'
  ));

  const program = new Program(idl, { connection });
  const accounts = await (program.account as any).market.all();

  console.log(`Found ${accounts.length} markets:\n`);
  for (const { publicKey, account } of accounts) {
    const phase = Object.keys(account.phase)[0];
    console.log(`Market ID: ${account.marketId.toNumber()}`);
    console.log(`  PDA: ${publicKey.toBase58()}`);
    console.log(`  Question: ${account.question}`);
    console.log(`  Outcomes: ${account.outcomes.join(' vs ')}`);
    console.log(`  Phase: ${phase}`);
    console.log('');
  }
}

main().catch(err => { console.error(err); process.exit(1); });
