# Deployment Guide

## Table of contents

1. [Devnet deployment](#devnet-deployment)
2. [Mainnet deployment](#mainnet-deployment)
3. [Admin setup](#admin-setup)
4. [Oracle configuration](#oracle-configuration)
5. [Frontend deployment](#frontend-deployment)
6. [Environment variables reference](#environment-variables-reference)

---

## Devnet deployment

### 1. Generate keypairs

```bash
# Admin keypair (signs create_market, update_config, emergency_refund)
solana-keygen new -o ~/.config/solana/admin.json

# Oracle keypair (signs resolve_market)
solana-keygen new -o ~/.config/solana/oracle.json

# Set devnet as default
solana config set --url devnet

# Fund admin with devnet SOL (~2 SOL needed for deployment + account creation)
solana airdrop 2 ~/.config/solana/admin.json
```

### 2. Configure Anchor

Edit `Anchor.toml` to point at devnet:

```toml
[provider]
cluster = "devnet"
wallet = "~/.config/solana/admin.json"

[programs.devnet]
barzmarket = "<your_program_id_after_build>"
```

### 3. Build and deploy

```bash
# Build the program (generates target/deploy/barzmarket.so and target/idl/)
anchor build

# Get the program address from build output
solana address -k target/deploy/barzmarket-keypair.json

# Deploy to devnet
anchor deploy --provider.cluster devnet

# Save the deployed program ID
PROGRAM_ID=$(solana address -k target/deploy/barzmarket-keypair.json)
echo "Program ID: $PROGRAM_ID"
```

### 4. Initialize GlobalState

Run the initialization script (or use the Anchor test framework):

```bash
# Using the existing integration test suite
anchor test --skip-local-validator --provider.cluster devnet
```

Or manually via a custom script:

```typescript
// scripts/initialize.ts
import * as anchor from "@coral-xyz/anchor";
// ... (see tests/e2e.ts for full example)

await program.methods
  .initialize(
    200,                           // 2% fee in BPS
    oracleKeypair.publicKey,       // oracle authority
    platformTreasuryPubkey,        // treasury receives fees
  )
  .accounts({
    admin: adminWallet.publicKey,
    globalState: globalStatePda,
    systemProgram: SystemProgram.programId,
  })
  .rpc();
```

### 5. Verify deployment

```bash
# Check GlobalState account exists
solana account $(solana address -k target/deploy/barzmarket-keypair.json)

# Run E2E lifecycle test on devnet
ANCHOR_PROVIDER_URL=https://api.devnet.solana.com \
ANCHOR_WALLET=~/.config/solana/admin.json \
npx ts-node -P tsconfig.json tests/e2e.ts
```

---

## Mainnet deployment

> **Warning:** Mainnet deployment involves real money. Double-check all keypairs, configuration, and program verification before deploying.

### 1. Prepare mainnet keypairs

Use hardware wallets (Ledger) or multi-signature wallets (Squads) for mainnet admin keys.

```bash
# Generate a mainnet program keypair (keep this secure — cannot be changed)
solana-keygen new -o ~/.config/solana/barzmarket-mainnet-program.json

# Use Squads multisig for admin — get the multisig pubkey from your Squads vault
ADMIN_PUBKEY="<squads_vault_pubkey>"
ORACLE_PUBKEY="<oracle_keypair_pubkey>"
TREASURY_PUBKEY="<treasury_pubkey>"
```

### 2. Build with mainnet program ID

```bash
# Get the program address
PROGRAM_ID=$(solana address -k ~/.config/solana/barzmarket-mainnet-program.json)

# Update declare_id! in lib.rs
sed -i "s/Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS/${PROGRAM_ID}/" \
  programs/barzmarket/src/lib.rs

# Update Anchor.toml
# [programs.mainnet]
# barzmarket = "<PROGRAM_ID>"

anchor build
```

### 3. Verify the build

```bash
# Verify the build is deterministic (important for mainnet trust)
anchor verify <program_id> --provider.cluster mainnet

# Optional: submit to Anchor verified build registry
anchor publish barzmarket
```

### 4. Deploy to mainnet

```bash
solana config set --url mainnet-beta
anchor deploy \
  --keypair ~/.config/solana/barzmarket-mainnet-program.json \
  --provider.cluster mainnet
```

### 5. Initialize with Squads multisig

The `initialize` instruction must be signed by the admin key. For Squads:

1. Build the unsigned transaction using `tests/e2e.ts` logic
2. Submit to Squads for multisig signing
3. Execute once threshold is met

---

## Admin setup

### Creating a market

Via the admin dashboard at `/admin/create`, or programmatically:

```typescript
// Required fields
const params = {
  question: "Will 'Song Name' be #1 on US Daily Charts on March 20?",
  outcomes: ["YES", "NO"],
  oracleSource: {
    chartRegion: "us",        // us | global | gb | au | ca
    chartFrequency: "daily",  // daily | weekly
    chartDate: "2026-03-20",  // ISO date
    chartCategory: "songs",   // songs | albums
  },
  resolutionDeadline: new BN(unixTimestamp),
  tradingHaltOffset: new BN(3600),  // halt 1 hour before deadline
  yesPriceBps: 4500,                // 45¢ opening YES price
};
```

### Setting fees

```typescript
await program.methods
  .updateConfig({
    feeBps: 200,             // 2% (max 1000 = 10%)
    oracleAuthority: null,   // null = keep current
    platformTreasury: null,  // null = keep current
  })
  .accounts({ admin, globalState })
  .rpc();
```

### Emergency refund

Used when a market cannot be resolved (e.g., chart data unavailable):

```typescript
// Initiates 48-hour timelock
await program.methods
  .emergencyRefund(new BN(marketId))
  .accounts({ admin, globalState, market })
  .rpc();

// After 48h, users can call claim_refund to receive their cost_basis back
```

---

## Oracle configuration

The oracle service (`oracle/`) runs as a cron job.

### .env setup

```env
SOLANA_RPC_URL=https://api.devnet.solana.com
ORACLE_KEYPAIR_PATH=/home/ubuntu/.config/solana/oracle.json
PINATA_JWT=eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9...
SPOTONTRACK_API_KEY=sk_live_xxxx
PROGRAM_ID=<deployed_program_id>
```

### Running the oracle

```bash
# Development (polls every 5 minutes)
cd oracle && npm run dev

# Production (compile first)
npm run build
node dist/index.js

# Or using PM2
pm2 start dist/index.js --name barzmarket-oracle
pm2 save
pm2 startup
```

### How the oracle works

1. Every 5 minutes, the oracle queries: "Are there any markets with `resolution_deadline` in the past and phase = `Halted`?"
2. For each qualifying market:
   - Scrapes the target Kworb.net page (`oracle_source.chart_region + chart_frequency + chart_category + chart_date`)
   - (Optionally) cross-verifies with Spotontrack API
   - If confident: uploads evidence JSON to IPFS via Pinata, gets CID
   - Builds a `resolve_market` transaction with the winning outcome and IPFS CID
   - Submits the transaction (oracle keypair signs directly on devnet; for mainnet, outputs base64 for Squads)
3. Results and evidence CIDs are logged for audit

### Manual resolution

If automated resolution fails, use the transaction builder manually:

```bash
cd oracle
ts-node -e "
  const { buildResolutionTx } = require('./src/transaction');
  buildResolutionTx({
    programId: process.env.PROGRAM_ID,
    marketId: 42,
    winningOutcome: 0,
    evidenceCid: 'QmXxx...',
    oracleSourceEcho: { chartRegion:'us', chartFrequency:'daily', chartDate:'2026-03-20', chartCategory:'songs' }
  }).then(tx => console.log('BASE64:', tx));
"
```

---

## Frontend deployment

### Vercel (recommended)

```bash
cd app

# Install Vercel CLI
npm i -g vercel

# Deploy (first time sets up project)
vercel

# Set environment variables in Vercel dashboard:
#   NEXT_PUBLIC_RPC_ENDPOINT
#   NEXT_PUBLIC_PROGRAM_ID
#   NEXT_PUBLIC_USDC_MINT
```

### Self-hosted

```bash
cd app
npm run build
npm start  # Runs on port 3000
```

Use Nginx or Caddy as a reverse proxy for production.

---

## Environment variables reference

| Variable | Required | Description |
|---|---|---|
| `NEXT_PUBLIC_RPC_ENDPOINT` | Yes | Solana RPC URL (use a paid RPC for production) |
| `NEXT_PUBLIC_PROGRAM_ID` | Yes | Deployed Barzmarket program ID |
| `NEXT_PUBLIC_USDC_MINT` | Yes | USDC mint address for the target network |
| `SOLANA_RPC_URL` | Oracle | RPC for oracle service |
| `ORACLE_KEYPAIR_PATH` | Oracle | Path to oracle signing keypair JSON |
| `PINATA_JWT` | Oracle | JWT for Pinata IPFS pinning service |
| `SPOTONTRACK_API_KEY` | Oracle (optional) | API key for cross-verification |
| `PROGRAM_ID` | Oracle | Same as `NEXT_PUBLIC_PROGRAM_ID` |

### Network-specific USDC mints

| Network | USDC mint |
|---|---|
| Devnet | `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` |
| Mainnet | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` |
