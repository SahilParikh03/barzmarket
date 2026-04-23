# Barzmarket — Project Summary (Updated March 9, 2026)

## What Is Barzmarket

Music prediction market on Solana. Daily head-to-head matchups — two artists, one market, 24 hours, resolved from Kworb-verified Spotify chart data with IPFS evidence on-chain. Zero-capital bonding curve (pump.fun style) — all funds come from user deposits.

**Core product:** "Who charts higher on US Spotify Daily tomorrow? BRUNO MARS vs RIHANNA" — resolves in 24 hours with cryptographic proof.

**Not a Polymarket clone.** Barzmarket is a high-frequency data layer for culture markets. Polymarket runs slow weekly/monthly music markets. Barzmarket runs daily, producing verified data points that become leading indicators for Polymarket positions. The signal is the resolution, not the live price.

---

## Product Direction: Head-to-Head Daily Matchups

**Format:** Binary markets only. Two artists/songs, one question, 24-hour resolution cycle.

**Why this works:**
- Fits the existing binary program perfectly — no multi-outcome math needed
- Every resolution is a tweet (daily content engine)
- Head-to-head format triggers stan wars (engagement driver)
- Daily frequency produces 7x more data points than weekly Polymarket markets
- Simple UX: pick a side, bet, wait 24 hours, see the result

**Grouped multi-outcome markets (Polymarket style) were explored and scrapped.** The on-chain program only supports 2 outcomes. Grouping multiple binary markets under one UI card was built but removed — clunky workaround that didn't match the narrative or product strengths.

**Example markets:**
- "Drake vs Kendrick: Who charts higher on US Spotify Daily tomorrow?"
- "Taylor Swift vs Sabrina Carpenter: Who has more songs in the US Top 50?"
- "Bad Bunny vs Jay Z: Who charts higher on Global Daily?"

---

## Narrative & Marketing Strategy

### The Information Ladder

Polymarket traders are flying blind between weekly/monthly resolutions. Barzmarket's daily markets produce hard, Kworb-verified, on-chain, IPFS-evidenced data points that serve as leading indicators for Polymarket positions.

**Framing:** "You're trading blind on Polymarket without Barzmarket data." Not a competitor — an upstream data layer.

**Thread format:** Screenshot Polymarket's stale odds → show Barzmarket's daily resolution history proving momentum shifted → point out the mispricing. Quant Twitter screenshots the spread themselves — free distribution.

### Stan Engagement Engine

Daily matchups are designed to trigger stan communities into engagement:
- ARMY, Swifties, Barbs — largest, most reactive stanbases
- Market odds that challenge a fanbase's confidence = rage engagement
- Every stan quote-tweet, screenshot, or reply-thread amplifies Barzmarket to their network for free
- Stans can't ignore chart doubt tweets — it's identity-level provocation

**"Odds Room" persona:** Separate account from @barzmarket. Slightly unhinged analyst character posting daily chart breakdowns, deliberately picking fights with fandoms using real Kworb data.

Format: "Arirang day 3 streams down 12%. Barzmarket daily resolved NO on Top 5 again. ARMY said 3M first week was a lock. Charts say otherwise. Implied probability: 34%."

This simultaneously delivers quant data, challenges stans with receipts, and references Barzmarket resolutions organically.

**Tactical rules:**
- Always use real Kworb data — stans with 50K followers will fact-check you publicly
- Target multiple fandoms per post to create cross-fandom arguments in replies
- Time posts to Kworb chart update windows (when stans are already refreshing)
- Never engage defensively — "the market is open, prove us wrong"
- Additional ragebaiters and KOLs creating narratives around markets

**Target audiences:** Quants/degens (data signal value), scalpers (daily trading opportunities), stans (identity-driven engagement)

**Endgame:** "Barzmarket odds" becomes a reference point in stan discourse the way "Polymarket odds" entered political Twitter. Stans screenshot odds to motivate streaming parties, marketing the platform for free.

---

## Current State: Devnet — All Tests Passed

### What's Deployed & Working

| Component | Status | Details |
|-----------|--------|---------|
| Solana Program | ✅ Deployed to devnet | 9 instructions, all tested |
| Frontend | ✅ Running on VPS | Next.js + Tailwind, dark theme, head-to-head UI in progress |
| Oracle | ✅ Kworb scraper working | Manual resolution via CLI script |
| Claim Flow | ✅ Verified | Burns outcome tokens, transfers USDC correctly |
| Two-User Economic Loop | ✅ Passed | Conservation check: $20 in = $20 out |
| Marketing Video | ✅ Recorded | Shows working devnet product |

### Key Addresses (Devnet)

| Item | Address |
|------|---------|
| Program | `Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ` |
| GlobalState | `4Zdbsi6ZuiWQsmh3WHnJo6NAnSJAN44uPaLyzXr4L4CG` |
| Admin/Deployer Wallet | `CkhJ3j2TDWH5evhtfZRSNKrcmVaZ4vcf9a1WKNkZhvdo` |
| Oracle Authority (on-chain) | `7iTpEK7ne4fpJnYAjSUFWk61t424yot6yVWbwAXB45zd` |
| Oracle Keypair File | `oracle/oracle-keypair.json` |
| Test USDC Mint | `5cb8NWLToiQJKxG4xzbBUhDSksE9L8dLUt1eQyjc2Qmk` |
| Real USDC Mint (mainnet) | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` |
| Test User 2 Wallet | `BaWFzaFoMWBotpYvho3WGcygGtTkbKhiD8zHYJTjc4Zx` |

### VPS Info

- Host: Contabo VPS (vmi3109357)
- SSH port: 2222
- Project path: `~/barz/barzmarket/`
- Deployer keypair: `/root/.config/solana/id.json`
- Oracle env: `oracle/.env`
- Frontend: `cd ~/barz/barzmarket/app && npm run dev` (port 3000)
- SSH tunnel: `ssh -L 3000:localhost:3000 -p 2222 root@VPS_IP`
- Production mode (less RAM): `npm run build && npm run start`

---

## Tests Completed

### Test 1: Single-User Resolution + Claim ✅
- $1 bet → resolved → claimed $0.999999 USDC back

### Test 2: Two-User Opposing Bets (CLI) ✅
- User 1: $10 on OUTCOME A (winner) → received $19.999999
- User 2: $10 on OUTCOME B (loser) → received $0
- Fees: $0.40 (2% of $20) — $0.30 treasury, $0.10 resolution
- Conservation check: PASS ($20 in = $20 out)

### Test 3: UI End-to-End ✅
- Created market, traded from two wallets, resolved via CLI, claimed through UI

### Oracle Authority Verification ✅
- On-chain oracle authority matches oracle keypair file
- Admin, fees, paused state all confirmed correct

---

## Key Scripts

| Script | Purpose | Usage |
|--------|---------|-------|
| `scripts/force-resolve.ts` | Halt + resolve any market | `cd ~/barz/barzmarket && npx ts-node scripts/force-resolve.ts <MARKET_PUBKEY> <WINNING_OUTCOME>` |
| `scripts/init-devnet.ts` | Deploy + initialize + create test market | `npx ts-node scripts/init-devnet.ts` |
| `scripts/test-claim.ts` | Claim payout | `npx ts-node scripts/test-claim.ts <MARKET_PUBKEY>` |
| `scripts/test-two-users.ts` | Full two-user economic loop | `npx ts-node scripts/test-two-users.ts` |
| `scripts/e2e-resolve-test.ts` | Full lifecycle test | `npx ts-node scripts/e2e-resolve-test.ts` |
| `scripts/debug-swap.ts` | Diagnose account issues | `ANCHOR_PROVIDER_URL=https://api.devnet.solana.com npx ts-node -P tsconfig.json scripts/debug-swap.ts <MARKET_PUBKEY>` |
| `oracle/src/manual-resolve.ts` | Kworb-based resolution with IPFS | `cd oracle && npx ts-node src/manual-resolve.ts <MARKET_PUBKEY>` |
| `oracle/src/test-kworb.ts` | Validate Kworb scraper | `cd oracle && npx ts-node src/test-kworb.ts` |

---

## Bugs Fixed

1. **Program ID mismatch** — Oracle used default Anchor ID. Fixed in 6 files.
2. **Kworb scraper selectors** — Table selector and parsing fixed for live site.
3. **USDC mint hardcoded wrong** — Caused silent failures and ConstraintRaw errors.
4. **Position cap too strict** — 30% cap blocked small bets. Fixed with virtual offsets.
5. **Claim button not showing** — PhaseIndicator not wired to wallet. Fixed with useClaim hook.
6. **Portfolio "Active" for ended markets** — Phase display didn't check deadline.
7. **Stale .next cache** — Caused silent dev server crashes. Fix: `rm -rf .next`

---

## UI State (Current CC Session — In Progress)

CC is working on:
- Head-to-head matchup card design (VS format with artist names and prices)
- Grouped markets code removed (marketGroups.ts, GroupedMarketCard.tsx deleted)
- Hiding old broken/test markets from home page
- Admin create form labels renamed for head-to-head format
- Official logo in navbar and favicon (uploaded to app/public/logo.png)

---

## Known Remaining Issues

1. **Old broken markets visible** — Filter being added by current CC session.
2. **Hydration error** — Next.js SSR mismatch on wallet button. Cosmetic only.
3. **No auto-phase-transition** — Admin must manually halt markets. Fine for beta.

---

## Mainnet Checklist

- [ ] CC finishes UI polish (head-to-head cards, logo, filtering)
- [ ] Update `Anchor.toml` cluster to `mainnet-beta`
- [ ] Update `RPC_ENDPOINT` to mainnet Helius URL
- [ ] Update USDC mint to `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` everywhere
- [ ] Deploy program to mainnet: `anchor deploy --provider.cluster mainnet`
- [ ] Initialize GlobalState with production admin + oracle keys
- [ ] Fund oracle wallet with real SOL (~0.1 SOL for resolution txs)
- [ ] Create first 2-3 head-to-head matchups from current Kworb chart battles
- [ ] One small mainnet smoke test ($1 bet) before inviting testers
- [ ] Set up phase transition process for deadlines

---

## Architecture Quick Reference

**Program:** Anchor/Rust, 9 instructions. Binary markets only. CPMM bonding curve with 4-tier solvency premium. $25 max bet, 30% position cap.

**State Accounts (PDA-secured):**
- GlobalState `["config"]` — admin, fees, oracle authority
- Market `["market", market_id]` — question, outcomes, oracle source, phase
- AmmPool `["pool", market_id]` — bonding curve reserves, fees
- UserPosition `["position", user_pubkey, market_id]` — shares, cost basis

**Frontend:** Next.js 14, Tailwind, Wallet Adapter (Phantom/Solflare), React Query, Zustand

**Oracle:** Node.js/TypeScript, Kworb scraper (Cheerio), Pinata IPFS, manual CLI resolution

**Fee Structure:** 2% per swap — 1.5% treasury, 0.5% resolution fund

**Data Sources:** Kworb.net (primary), Spotontrack API (deferred post-beta)

**Beta Config:** 2-3 daily head-to-head markets, 24h duration, $25 max bet, manual resolution

---

## Fratelli Brand Context

Barzmarket built under Fratelli crypto consulting brand. Than is solo-operating with freelance GFX designer and software engineers. Streams Mon/Wed/Fri on Twitch. Content clips across TikTok, YouTube Shorts, Instagram Reels.

2026 targets (Mar-May): Ship Barz ($20-30K), trading cashflow, Fratelli 1K followers, 40-50 stream viewers.
