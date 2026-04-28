import * as anchor from '@coral-xyz/anchor';
import { Connection, PublicKey, Keypair } from '@solana/web3.js';
import * as fs from 'fs';
import * as path from 'path';

async function main() {
  const oracleRaw = JSON.parse(fs.readFileSync(
    path.resolve(__dirname, '../oracle/oracle-keypair.json'), 'utf-8'
  ));
  const oracleKp = Keypair.fromSecretKey(new Uint8Array(oracleRaw));
  console.log('Local oracle keypair pubkey:', oracleKp.publicKey.toBase58());
  console.log('Devnet oracleAuthority      : 7iTpEK7ne4fpJnYAjSUFWk61t424yot6yVWbwAXB45zd');
  console.log('Match:', oracleKp.publicKey.toBase58() === '7iTpEK7ne4fpJnYAjSUFWk61t424yot6yVWbwAXB45zd');
}
main().catch(e => { console.error(e); process.exit(1); });
