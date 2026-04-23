# Barzmarket

Barzmarket is a prediction market platform built on Solana where users bet on Spotify chart outcomes using USDC. Markets resolve when a charting service confirms which song or album topped the charts on a specified date.

## Architecture

| Layer | Technology | Location |
|---|---|---|
| Smart contract | Rust / Anchor 0.32.1 | `programs/barzmarket/` |
| Frontend | Next.js 14, Tailwind, Wallet Adapter | `app/` |
| Oracle service | Node.js / TypeScript | `oracle/` |
| Shared types | TypeScript | `shared/` |

### On-chain accounts

| Account | PDA seeds | Description |
|---|---|---|
| `GlobalState` | `["config"]` | Admin pubkey, fee BPS, oracle authority, platform treasury |
| `Market` | `["market", market_id_le64]` | Question, outcomes, oracle source, phase, winning outcome |
| `AmmPool` | `["pool", market_id_le64]` | CPMM reserves, virtual offsets, fee tracking |
| `UserPosition` | `["position", user_pubkey, market_id_le64]` | Per-user shares (YES/NO), cost basis, claimed flag |
| vault | `["vault", market_id_le64]` | USDC escrow SPL token account |
| vault_authority | `["vault_authority", market_id_le64]` | PDA that signs vault and mint CPIs |
| yes_mint / no_mint | `["yes_mint"/"no_mint", market_id_le64]` | Outcome SPL token mints (6 decimals) |

### Market lifecycle

```
Active ──→ Halted ──→ Resolved   (normal lifecycle)
                └──→ Refunded    (emergency, 48h timelock)
```

## Prerequisites

- Rust 1.93+ (`rustup install stable`)
- Solana CLI 3.0+ (`sh -c "$(curl -sSfL https://release.anza.xyz/v3.0.15/install)"`)
- AVM 0.32+ + Anchor CLI (`cargo install --git https://github.com/coral-xyz/anchor avm && avm install 0.32.1 && avm use 0.32.1`)
- Node.js 20+ and npm 10+

## Quick start

```bash
git clone <repo>
cd barzmarket

# Install dependencies
cd app && npm install && cd ..
cd oracle && npm install && cd ..

# Build the Solana program
anchor build

# Run unit tests + integration tests against localnet
anchor test
```

## Development

### Smart contract

```bash
# Build
anchor build

# Unit tests only (Rust)
cargo test -p barzmarket

# Integration tests (spins up local validator)
anchor test

# Run only the E2E lifecycle script against localnet
npx ts-node -P tsconfig.json tests/e2e.ts
```

### Frontend

```bash
cd app

# Development server
npm run dev

# Type check
npx tsc --noEmit

# Production build
npm run build
```

### Oracle service

```bash
cd oracle

# Run oracle (development mode with ts-node)
npm run dev

# Run oracle tests
npm test

# Compile TypeScript
npm run build
```

## Environment variables

### Frontend (`app/.env.local`)

```env
NEXT_PUBLIC_RPC_ENDPOINT=https://api.devnet.solana.com
NEXT_PUBLIC_PROGRAM_ID=<your_deployed_program_id>
NEXT_PUBLIC_USDC_MINT=4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU
```

### Oracle (`oracle/.env`)

```env
SOLANA_RPC_URL=https://api.devnet.solana.com
ORACLE_KEYPAIR_PATH=~/.config/solana/oracle-keypair.json
PINATA_JWT=<your_pinata_jwt>
SPOTONTRACK_API_KEY=<your_spotontrack_key>
```

## Deployment

See [docs/deployment.md](docs/deployment.md) for full devnet and mainnet deployment instructions.

## Program instructions

| Instruction | Who can call | Description |
|---|---|---|
| `initialize` | Admin (once) | Creates GlobalState PDA |
| `create_market` | Admin | Creates Market + AmmPool + vault + YES/NO mints |
| `update_market_phase` | Anyone (crank) | Transitions Active → Halted when deadline - halt_offset passes |
| `resolve_market` | Oracle authority | Sets winning outcome, transitions Halted → Resolved |
| `deposit_and_swap` | Any user | USDC → outcome tokens via CPMM bonding curve |
| `swap` | Any user | YES ↔ NO token swap |
| `claim_payout` | Position holder | Burns winning tokens → receives proportional USDC payout |
| `update_config` | Admin | Updates fee BPS, oracle authority, treasury (max 10% fee) |
| `emergency_refund` | Admin | Transitions Halted → Refunded after 48h timelock |
| `claim_refund` | Position holder | Proportional cost basis refund from vault |

## Economics

- **Bet cap:** $25 per deposit per market
- **Position cap:** 30% of pool reserves per side
- **Fee:** 2% of USDC deposited (1.5% platform treasury, 0.5% resolution fund)
- **Solvency premium zones:**
  - < 70% solvency ratio: 0 bps premium (green zone)
  - 70–85%: 200–1000 bps premium linearly interpolated (yellow)
  - 85–95%: 1000–3500 bps (orange)
  - > 95%: 6400 bps hard cap (red)

## License

MIT
