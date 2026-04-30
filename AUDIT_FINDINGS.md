# Barzmarket — Tier 1 Self-Audit Findings

**Audit date:** 2026-04-30
**Auditor:** Claude Code Tier 1 self-audit (read-only, no code changes)
**Program ID:** `Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ`
**Deployed binary hash (post-fee-reservation-fix):** `1b45b9752171dadffb9bf3330a1fb1e378e5bc6f2ea6e35d52131c80af28b52a`
**Framework:** Anchor (native AMM, 2% fee per trade)
**Days to launch:** 4

## Scope

**Instructions audited (11 entry points + Initialize):**
1. `initialize` (lib.rs)
2. `create_market`
3. `update_market_phase`
4. `resolve_market`
5. `deposit_and_swap`
6. `swap`
7. `claim_payout`
8. `claim_refund`
9. `update_config`
10. `emergency_refund`
11. `admin_void_market`
12. `withdraw_fees`

**Auxiliary modules:** `math.rs`, `errors.rs`, `state/{global,market,pool,position}.rs`

## Severity counts

| Severity  | Count |
|-----------|-------|
| Critical  | **0** |
| High      | **3** |
| Medium    | **4** |
| Low       | **14** |
| Info      | **23** |
| **Total** | **44** |

---

# Executive Summary

**Recommended action: do NOT ship the currently deployed binary as-is on launch day. Apply the three High-severity patches (F9, F17, F36) plus the pattern-hardening recommendations below in a single redeploy before public launch. The required patches are tightly scoped (≈45 minutes of dev work plus testing) and do not require state migration. The Medium findings are operational rather than code-level — they should be addressed via key-management policy and frontend mitigations rather than program changes pre-launch.**

## All Critical and High findings

No Critical findings.

| ID  | Title | File:line |
|-----|-------|-----------|
| F9  | `swap` `saturating_sub` on pool reserves silently corrupts AMM state when buy-side reserve is depleted | `programs/barzmarket/src/instructions/swap.rs:151-157` |
| F17 | `claim_refund` first-claimant-takes-all — late refunders can lose up to 100% of their refund | `programs/barzmarket/src/instructions/claim_refund.rs:62-69` |
| F36 | One-sided market resolved against the empty side leaves the vault permanently locked | `programs/barzmarket/src/instructions/resolve_market.rs:36-83` and `claim_payout.rs:91-92` |

## Overall security assessment

The barzmarket program is **structurally sound** — Anchor account validation, PDA derivation, phase-machine integrity, admin/oracle authority separation, and the core CPMM math all check out at a per-instruction level. The yesterday's claim_refund-fee-reservation patch closed the most obvious accounting hole, and Category 1 (account validation) and Category 5 (resolution flow) found no Critical issues. **However, three independent High-severity defects remain in the deployed binary**: the AMM's swap reserve update silently corrupts state when one side is empty (F9, exploitable for share-dilution), the refund instruction allows the first claimant to over-recover at the expense of the last (F17, can zero out the slowest user's refund), and the resolution path does not check for empty-supply outcomes, allowing an entire market's vault to become permanently locked if oracle resolves to a side with zero shares (F36). The program's *trust model* is also notably fragile: admin and oracle are single-key authorities with no on-chain rotation, no dispute mechanism, and no recovery from a wrong oracle resolution (F30/F25/F22 cluster — Medium). With the three High patches applied and operational hardening (multi-sig admin, multi-sig or HSM oracle, frontend warnings), the program is suitable for a controlled launch with bounded TVL exposure during the first weeks of operation.

---

# Findings

## Category 1: Account Validation

The program leans on a mix of Anchor declarative constraints (`seeds`, `has_one`, `constraint`) and runtime `require!` checks plus implicit SPL-token CPI validation (e.g., `token::mint_to` enforces that the destination account's mint matches the mint argument). All admin-gated entry points enforce `has_one = admin`. PDA-derived accounts (market, pool, vault, vault_authority, user_position, yes_mint, no_mint) are properly seed-constrained from the `market_id` instruction argument. No Critical / High account-validation issues were found, but several defensive-in-depth gaps and design observations are below.

## [INFO] Finding 1: `outcome_mint` / `mint_in` / `mint_out` / `winning_mint` lack declarative seed binding

**File:**
- `programs/barzmarket/src/instructions/deposit_and_swap.rs:69-71`
- `programs/barzmarket/src/instructions/swap.rs:58-64`
- `programs/barzmarket/src/instructions/claim_payout.rs:58-60`

**Category:** Account validation
**Severity:** Info

**Description:** The outcome mint accounts in trade and claim instructions are declared as plain `Account<'info, Mint>` with no `seeds = [...]` or `address = ...` constraint. They are validated only by a runtime `require!(...key() == market.outcome_mints[outcome])` check.

**Impact:** The runtime checks are correct and fully cover the attack surface today. However, an attacker who passed a wrong mint would not be caught until the runtime check, which is brittle if a future refactor moves or removes the check. SPL `token::mint_to` and `token::burn` independently enforce that the user's token account's `mint` matches the passed mint, providing a second line of defense.

**Reproduction:** Not exploitable — runtime checks block all known attack paths.

**Recommended fix:** Add declarative constraints, e.g.,
```rust
#[account(mut, seeds = [b"yes_mint", market_id.to_le_bytes().as_ref()], bump)]
pub yes_mint: Account<'info, Mint>,
```
or `address = market.outcome_mints[outcome]` if Anchor permits. Defense in depth.

**Fix complexity:** Simple

---

## [INFO] Finding 2: User token accounts (`user_outcome_tokens`, `user_tokens_in/out`, `user_winning_tokens`) lack `mint == ...` constraint

**File:**
- `programs/barzmarket/src/instructions/deposit_and_swap.rs:63-67`
- `programs/barzmarket/src/instructions/swap.rs:45-56`
- `programs/barzmarket/src/instructions/claim_payout.rs:62-67`

**Category:** Account validation
**Severity:** Info

**Description:** User-supplied SPL token accounts are constrained on `owner == user.key()` but not on `mint == <expected_mint>`. The match is enforced indirectly: `token::mint_to`, `token::burn`, and `token::transfer` all check that the token account's mint equals the `mint`/`from`-mint specified in the CPI accounts.

**Impact:** Currently safe — SPL token program reverts on mismatch. Like Finding 1, this is a defense-in-depth gap rather than an exploit.

**Recommended fix:** Add `constraint = user_outcome_tokens.mint == outcome_mint.key()` (and equivalents). Trivial.

**Fix complexity:** Trivial

---

## [INFO] Finding 3: `resolve_market` oracle account uses runtime check instead of `address` constraint

**File:** `programs/barzmarket/src/instructions/resolve_market.rs:8-22, 41-45`

**Category:** Account validation
**Severity:** Info

**Description:** The `oracle` signer is validated via `require!(ctx.accounts.oracle.key() == ctx.accounts.global_state.oracle_authority, BarzError::UnauthorizedOracle)` instead of a declarative `#[account(address = global_state.oracle_authority)]` or `has_one = oracle` style constraint. Note: `has_one` would require renaming the field on `GlobalState` to `oracle`, which the current schema (`oracle_authority`) prevents without a migration.

**Impact:** Correct today. Defense-in-depth gap.

**Recommended fix:**
```rust
#[account(address = global_state.oracle_authority @ BarzError::UnauthorizedOracle)]
pub oracle: Signer<'info>,
```

**Fix complexity:** Trivial

---

## [INFO] Finding 4: `pool.market` field is set at create_market but never validated against the passed `market` account

**File:**
- `programs/barzmarket/src/state/pool.rs:5`
- `programs/barzmarket/src/instructions/create_market.rs:176`
- (read sites: none)

**Category:** Account validation
**Severity:** Info

**Description:** `AmmPool::market` is written during initialization but is never compared against `ctx.accounts.market.key()` in any subsequent instruction. Cross-account consistency is implicitly guaranteed by deriving both `market` and `pool` PDAs from the same `market_id` instruction argument, so this is structurally safe.

**Impact:** None today. The field consumes 32 bytes per pool and could be repurposed or removed for clarity.

**Recommended fix:** Either (a) add `has_one = market` style constraints on every `pool` account site (defense in depth), or (b) document the field as informational and remove if unused.

**Fix complexity:** Trivial

---

## [INFO] Finding 5: `usdc_mint` accepted from admin without canonical-mint check

**File:** `programs/barzmarket/src/instructions/create_market.rs:54-55`

**Category:** Account validation
**Severity:** Info

**Description:** `create_market` takes `usdc_mint: Account<'info, Mint>` and uses it as the vault's mint. There is no constraint that this is the canonical Solana USDC mint (`EPjFW…`); the comment explicitly notes "program doesn't hardcode it for flexibility". The admin is therefore responsible for passing the right mint.

**Impact:** A misconfigured market would denominate trades in a non-USDC token. Trust is delegated to admin (who passes the mint), so no exploit by external users. If a wrong mint were chosen at market creation, all bettors on that market would interact with the wrong asset.

**Recommended fix:** Either store an authorized USDC mint on `GlobalState` and check `usdc_mint.key() == global_state.usdc_mint`, or accept the design as-is and rely on operational discipline.

**Fix complexity:** Simple

---

## [INFO] Finding 6: `withdraw_fees` requires the `market` account purely to read `vault_bump`

**File:** `programs/barzmarket/src/instructions/withdraw_fees.rs:18-22`

**Category:** Account validation
**Severity:** Info

**Description:** `WithdrawFees` includes a `market` account in `Accounts` but only reads `market.vault_bump` from it. The `market` account is otherwise unused. Anchor's `bump = market.vault_bump` constraint on `vault` requires loading `market`, so the dependency is mechanical, not semantic.

**Impact:** None — costs an extra account in every transaction. Removing the `market` and using `bump` (re-derive at runtime) would simplify the instruction.

**Recommended fix:** Use `#[account(mut, seeds = [b"vault", market_id.to_le_bytes().as_ref()], bump)]` (no stored bump), letting Anchor re-derive. Slightly higher CU cost but no extra account.

**Fix complexity:** Trivial

---

## [INFO] Finding 7: `Initialize` is a permissionless first-call ("first-mover-wins admin")

**File:** `programs/barzmarket/src/lib.rs:74-89` and `lib.rs:18-27`

**Category:** Account validation
**Severity:** Info

**Description:** `Initialize` has no signer constraint other than the implicit `payer = admin`. Whoever calls `initialize` first becomes admin, oracle authority context, and treasury context. The PDA seed `[b"config"]` is global and singular, so subsequent calls fail.

**Impact:** Already mitigated — the program has been deployed and `initialize` was already invoked at deploy time, so the admin is locked in. No remaining exploit. Documenting for completeness.

**Recommended fix:** N/A (post-init).

**Fix complexity:** N/A

---

## [INFO] Finding 8: `user_position.market` field set at first deposit but not validated thereafter

**File:**
- `programs/barzmarket/src/state/position.rs:6`
- `programs/barzmarket/src/instructions/deposit_and_swap.rs:188`

**Category:** Account validation
**Severity:** Info

**Description:** `UserPosition::market` is written when the position is initialized but is never compared against `market.key()` on subsequent deposits, swaps, claims, or refunds. PDA seeds (`[b"position", user, market_id]` + `[b"market", market_id]` derived from the same `market_id`) ensure cross-account consistency, so this is structurally safe.

**Impact:** None today. Field is informational.

**Recommended fix:** Optionally add `has_one = market`-style constraint, or remove the field.

**Fix complexity:** Trivial

---

## Category 2: Math Operations

This category dives into every arithmetic operation across `math.rs` and the instructions, with particular focus on saturating-vs-checked semantics, integer division precision loss, and edge-case behavior at u64 boundaries. **One High-severity issue was found** in `swap` reserve accounting; the rest are Low/Info.

## [HIGH] Finding 9: `swap` `saturating_sub` on pool reserves silently corrupts AMM state when buy-side reserve is depleted

**File:** `programs/barzmarket/src/instructions/swap.rs:151-157`

**Category:** Math operations
**Severity:** High

**Description:** After computing `shares_out_after_fee` via the CPMM, `swap` applies the trade to pool reserves with:

```rust
pool.reserves[outcome_in as usize] = pool.reserves[outcome_in as usize]
    .saturating_add(amount_in);
pool.reserves[outcome_out as usize] = pool.reserves[outcome_out as usize]
    .saturating_sub(shares_out_after_fee);
```

The `saturating_sub` on the buy-side reserve clamps to `0` whenever `shares_out_after_fee > pool.reserves[outcome_out]`. This silently discards the underflow and resets that side's effective reserve back toward its virtual offset, which **drifts the AMM curve** off the constant-product invariant.

The `calculate_swap_output` formula (math.rs:97-134) uses `eff = reserves + virtual_offsets`. After a saturated swap, the post-trade `reserves[outcome_out]` no longer reflects the depletion that the curve calculated, so subsequent trades use a curve that is "richer" than reality.

**Reproduction (concrete walk-through):**

Setup: Fresh market, `yes_price_bps = 5000`, virtual offsets = `[500_000_000, 500_000_000]`, reserves = `[0, 0]`.

1. **Alice deposits $100 to buy YES.** `amount_after_fee = 98_000_000`. `calculate_swap_output` uses `in_idx=1` (NO), `out_idx=0` (YES). She receives ~81.94M YES shares. `deposit_and_swap.rs:172-174` then increments `reserves[0] += 98M`, leaving reserves = `[98_000_000, 0]` (note: `reserves[1]` is NOT updated by `deposit_and_swap` — only the side being bought is incremented).

2. **Charlie (a YES-holder) swaps 50M YES → NO.** `calculate_swap_output(reserves=[98M, 0], offsets=[500M, 500M], 50M, outcome_out=1)`:
   - `eff_in = 98M + 500M = 598M`, `eff_out = 0 + 500M = 500M`, `k = 2.99e17`.
   - `new_in = 648M`, `new_out = ceil(2.99e17 / 648M) ≈ 461_419_753`.
   - `shares_out ≈ 38.58M`, after 2% fee → `shares_out_after_fee ≈ 37.81M`.
3. **Reserve update fires the bug.** The instruction does:
   - `reserves[0] += 50M` → `reserves[0] = 148M`. ✓
   - `reserves[1].saturating_sub(37.81M)` where `reserves[1] = 0` → result clamps to **0** instead of `-37.81M`.
4. **Post-swap state:** stored reserves = `[148_000_000, 0]`, but the AMM's "true" reserves should be `[148_000_000, -37_810_000]` (i.e., the curve thinks NO-side has been drained beyond zero by the offset).
   - Stored `eff_out (NO) = 0 + 500M = 500_000_000`.
   - Correct `eff_out (NO) = -37.81M + 500M = 462_190_000`.
   - The 37.81M of NO-side depletion is **forgotten**.
5. **Dave deposits $100 to buy YES** with the corrupted state. `calculate_swap_output(reserves=[148M, 0], offsets=[500M, 500M], 98M, outcome=0)`:
   - Broken: `eff_in = 500M`, `eff_out = 648M`, `k = 3.24e17` (~8.4% larger than correct 2.99e17). New_out = 541_806_020. `shares_out ≈ 106.19M YES`.
   - Correct: with `eff_in = 462.19M`, `k = 2.99e17`, new_out = 534_672_345. `shares_out ≈ 113.33M YES`.
   - **Dave receives ~7.14M FEWER YES shares than fair** (≈6.3% mispricing on a $98 trade).
6. **Ed deposits $100 to buy NO** with the corrupted state. By symmetry (`outcome=1`):
   - Broken: `eff_in = 648M`, `eff_out = 500M`, `k = 3.24e17`. New_out = 434_316_354. `shares_out ≈ 65.68M NO`.
   - Correct: `eff_in = 648M`, `eff_out = 462.19M`, `k = 2.99e17`. New_out = 400_804_290. `shares_out ≈ 60.61M NO`.
   - **Ed receives ~5.07M EXTRA NO shares** for the same dollars (≈8% extra inventory).

**Trigger frequency.** This bug fires on **any swap from outcome A to outcome B whenever `reserves[B] < shares_out_after_fee`** — which is the normal state of any market where one outcome has more buying activity than the other. In particular, on a fresh or skewed market where `reserves[B] = 0`, *every* swap into B saturates. This is not an exotic edge case; it is everyday behavior in a binary prediction market.

**Impact:** Two compounding effects:

1. **Pricing drift.** The AMM's `k` increases on every saturating swap (the "free" liquidity pours into the curve). Subsequent trades execute against a fictitiously deep pool. Buyers on the side that was being sold *into* in the swap (e.g., Ed buying NO above) get **more shares per dollar than the curve should allow**. Buyers on the opposite side (Dave above) get **fewer shares per dollar**.
2. **Resolution dilution.** The "extra" shares minted to lucky buyers (Ed) inflate `winning_mint.supply` without a matching increase in vault USDC. At resolution, `payout_per_share = distributable / total_supply` therefore **drops**, diluting honest holders pro-rata. This is real value extraction — the recipient of the extra shares gains at the expense of every other holder of the winning side.

**Exploitability.** Concrete attacker sequence: hold YES → swap large YES amount into NO when `reserves[NO]` is small (saturates) → buy more NO at the now-corrupted curve → wait for resolution. With $100 bet caps + 30% pool caps, the absolute per-attack dollar gain is bounded, but the redistribution from honest holders to attacker is real (the $98 example above redistributes ~$2 to the attacker's NO bag). The bug also fires during organic trading, so honest users will randomly gain or lose value depending on trade ordering — a significant fairness defect even without intentional exploitation.

**Recommended fix (pre-launch, conservative):**

Replace the `saturating_sub` with a `checked_sub` and revert the swap when it would underflow. This blocks the corruption entirely; it does mean some legitimate large swaps fail when the buy side is empty, but those trades would have created an unfair outcome anyway.

```rust
pool.reserves[outcome_out as usize] = pool.reserves[outcome_out as usize]
    .checked_sub(shares_out_after_fee)
    .ok_or(BarzError::InsufficientShares)?;  // or a new error variant
```

A user who wants to "swap" a large amount into a side with empty reserves can simply route the trade through `deposit_and_swap` after the counterparty deposits, or split the swap.

**Better long-term fix:** Bake the virtual offsets into the reserves at `create_market` (initialize `reserves = [yes_offset, no_offset]`, set `virtual_offsets = [0, 0]`). Then `reserves[i]` can never logically go below `0` because the virtual liquidity is part of the stored value. Requires migration of any already-deployed pools.

**Alternative correctness fix (no migration):** Track a separate `i64`/`u64` "deficit" field per pool side that absorbs the underflow accurately, and incorporate it into the `eff_out` calculation. More invasive.

**Fix complexity:** Trivial (checked_sub + new error variant) for the conservative pre-launch patch. Moderate-to-Complex for the full structural fix.

---

## [LOW] Finding 10: `payout_per_share` and `claim_payout` integer division rounds in favor of later claimants

**File:**
- `programs/barzmarket/src/math.rs:220-225`
- `programs/barzmarket/src/instructions/claim_payout.rs:100-107`

**Category:** Math operations
**Severity:** Low

**Description:** `payout_per_share` computes `vault_balance * 1_000_000 / winning_shares` (floored). `claim_payout` then computes `user_payout = winning_shares * payout / 1_000_000` (also floored). Each claim therefore rounds *down* the user's payout. The vault retains the rounded-down dust, and because every subsequent claim recomputes `payout_per_share` against the new (slightly larger than fair) `vault_balance / total_supply` ratio, the residual dust gets concentrated into the very last claimant's payout.

**Reproduction:** Vault = 10 micro-USDC, supply = 3, three claimants A/B/C with 1 share each.
- A claims first: `payout_per_share = 10 * 1e6 / 3 = 3_333_333`. A's payout = `1 * 3_333_333 / 1e6 = 3`. Vault → 7, supply → 2.
- B claims: `payout_per_share = 7 * 1e6 / 2 = 3_500_000`. B's payout = `3`. Vault → 4, supply → 1.
- C claims: `payout_per_share = 4 * 1e6 / 1 = 4_000_000`. C's payout = `4`.
- Totals: A=3, B=3, C=4. Fair share would have been 3.33 each.

**Impact:** Cosmetic at typical scale (sub-micro-USDC per share rounding). Creates a marginal MEV-like incentive to claim last. No funds are lost — the dust is fully distributed.

**Recommended fix:** Acceptable as-is for a launch-tier product. If desired, distribute remaining vault as the last claim by special-casing `total_supply == winning_shares`.

**Fix complexity:** Simple (and unnecessary)

---

## [LOW] Finding 11: `claim_refund` first-claimant-takes-all rounding (math context; severity reasoning deferred to Category 3)

**File:** `programs/barzmarket/src/instructions/claim_refund.rs:62-69`

**Category:** Math operations (math context)
**Severity:** Low (math view; full state-transition severity treated in Category 3 / Finding 17)

**Description (math-only):** `claim_refund` computes `refund_amount = position.cost_basis.min(distributable)`, where `distributable = vault.amount - reserved_fees`. Because `reserved_fees` only reserves the fees from the per-trade fee-tax — *not* the per-position fee that was implicitly deducted from each user's deposit — the first claimant can withdraw their full `cost_basis` (e.g., $100) even though only `cost_basis * (1 - fee_bps/10000) = $98` of their deposit reached `pool.reserves`. This depletes the vault in their favor and `min`-clamps later claimants. The full state-transition / fairness analysis is deferred to **Category 3 Finding 17**.

**Recommended fix:** Compute `refund_amount = position.cost_basis * (10_000 - fee_bps) / 10_000` (refund net of fees). Detail in Finding 17.

**Fix complexity:** Trivial

---

## [INFO] Finding 12: `math.rs:127` `eff_out.saturating_sub(new_out_reserve) as u64` masks a u128→u64 truncation at extreme values

**File:** `programs/barzmarket/src/math.rs:127`

**Category:** Math operations
**Severity:** Info

**Description:** `shares_out` is computed as `eff_out.saturating_sub(new_out_reserve) as u64`. `eff_out = reserves[out] + virtual_offsets[out]` is a `u128` sum of two `u64`s. If both addends approach `u64::MAX`, the sum can exceed `u64::MAX`, and the cast to `u64` would silently truncate the result.

`reserves[i]` is updated by `deposit_and_swap.rs:172-174` with `checked_add`, so it never wraps past `u64::MAX`. Combined with `virtual_offsets[i] ≤ 1e9 (≪ u64::MAX)`, hitting the cast truncation requires `reserves[i] > u64::MAX - 1e9 ≈ $1.8e13` (eighteen trillion micro-USDC). Practically unreachable, but the invariant is undocumented and brittle if invariants change (e.g., bet cap raised, decimals raised).

**Recommended fix:** Either (a) cast via `try_into::<u64>().unwrap()` or `?` to surface the truncation, or (b) document the bound explicitly.

**Fix complexity:** Trivial

---

## [INFO] Finding 13: `math.rs:184` dead-code branch — `premium_bps >= 10_000` unreachable

**File:** `programs/barzmarket/src/math.rs:184-186`

**Category:** Math operations
**Severity:** Info

**Description:** `solvency_premium_bps` returns at most `6_400` (the hard cap at `ratio_bps >= 9_500`), so the `if premium_bps >= 10_000` branch in `calculate_effective_price` is unreachable. Dead code — harmless.

**Recommended fix:** Remove the dead branch or assert the invariant.

**Fix complexity:** Trivial

---

## [INFO] Finding 14: Fee-split magic numbers `150 / 200` are tied to `fee_bps = 200`, but the global `fee_bps` is mutable via `update_config`

**File:** `programs/barzmarket/src/instructions/deposit_and_swap.rs:177-178`

**Category:** Math operations
**Severity:** Info

**Description:** The fee split is implemented as `treasury_fee = fee_amount * 150 / 200` and `resolution_fee = fee_amount - treasury_fee`. The 150/200 ratio (= 75%) preserves the "1.5% to treasury / 0.5% to resolution" intent only when total `fee_bps == 200`. If admin updates `fee_bps` via `update_config`, the comments become misleading: treasury still gets 75% of whatever the new fee is, resolution 25%. The actual behavior is consistent (fixed 75/25 split of total fees), but the "1.5% / 0.5%" framing in code comments rots.

**Recommended fix:** Replace `150/200` with named constants (e.g., `TREASURY_SHARE_BPS = 7500` of total) or `fee_amount * 3 / 4`, and update the comment.

**Fix complexity:** Trivial

---

## [INFO] Finding 15: `effective_price_bps` cast `u128 as u64` happens before `min(9_900)` — could mask overflow at small `shares_out`

**File:** `programs/barzmarket/src/math.rs:197-200`

**Category:** Math operations
**Severity:** Info

**Description:**
```rust
let price = ((amount_in as u128) * 10_000u128 / shares_out_after_premium as u128) as u64;
price.min(9_900)
```

If `shares_out_after_premium == 1` (the floor), `price = amount_in * 10_000`. For `amount_in > u64::MAX / 10_000 ≈ 1.8e15` (i.e., > $1.8 billion in micro-USDC), this exceeds `u64::MAX` and the `as u64` cast truncates to a possibly-small wrong value, then passes `.min(9_900)` and is reported as a small price.

This value is only a *quote*/display field — the actual user payout uses `shares_out_after_premium`, computed independently — so the truncation does not affect funds. Still, the cap should be applied in `u128`.

**Recommended fix:** `price.min(9_900_u128) as u64`.

**Fix complexity:** Trivial

---

## [INFO] Finding 16: Defensive `saturating_*` on accumulators / position.shares — silently caps at u64::MAX

**File:**
- `programs/barzmarket/src/instructions/deposit_and_swap.rs:179-181, 204`
- `programs/barzmarket/src/instructions/swap.rs:154, 161-164, 169`

**Category:** Math operations
**Severity:** Info

**Description:** `pool.total_fees_collected`, `total_fees_treasury`, `total_fees_resolution`, `market.total_volume`, and `position.shares[*]` updates use `saturating_add` / `saturating_sub`. At u64::MAX micro-USDC = $18 trillion, hitting the saturation is fundamentally unreachable in any realistic deployment. The `saturating_sub` on `position.shares[outcome_in]` (swap.rs:162) is even further protected by an explicit `require!(position.shares[outcome_in] >= amount_in, …)` on swap.rs:95-98, so the defensive saturation is double-belted.

These are not the same bug class as Finding 9 — these accumulators don't feed back into pricing math, so saturation here would just under-report stats, not corrupt program logic.

**Recommended fix:** Acceptable as-is. Optionally switch to `checked_*` for stricter invariant checks.

**Fix complexity:** Trivial

---

## Category 3: State Transitions

The `MarketPhase` state machine — `Active → Halted → {Resolved | Refunded}`, with `Active → Refunded` as a direct admin-void shortcut — is correctly implemented. Each terminal state (`Resolved`, `Refunded`) cannot be re-entered or overwritten. Re-resolution and re-void protections work via phase guards. No path was found that lets a refunded market accept new trades, lets a resolved market be voided, or lets `claim_payout` and `claim_refund` run in the wrong phase. The race-condition surface between the resolver and final trades is small because trading is gated on `Active`, and resolution is gated on `Halted` + `clock >= deadline`. **One High-severity finding** (the deferred F11 from Category 2) emerges from the interaction of `claim_refund` math with the multi-claimant ordering invariant.

### State-machine integrity: confirmed-correct properties

- **Active → Resolved (skipping Halted)**: blocked. `resolve_market` requires `phase == Halted` (resolve_market.rs:51).
- **Re-resolve a Resolved market**: blocked. Phase guard (line 51) plus a defensive `winning_outcome.is_none()` check (line 60).
- **Re-void**: blocked. `admin_void_market` requires `phase == Active || Halted`; `emergency_refund` requires `phase == Halted`.
- **Resolved → Refunded**: no path. `admin_void_market` and `emergency_refund` both reject `Resolved`.
- **Refunded → anything**: terminal. No instruction transitions out of `Refunded`.
- **`claim_payout` only on `Resolved`**: confirmed (claim_payout.rs:73).
- **`claim_refund` only on `Refunded`**: confirmed (claim_refund.rs:57).
- **`deposit_and_swap` and `swap` only on `Active`**: confirmed (deposit_and_swap.rs:86, swap.rs:77).
- **Per-user double-claim protection**: `position.claimed` flag covers both branches; setting it in either path blocks future claims (and the market can only be in one terminal state, so `claimed` is the right granularity).
- **Race: `update_market_phase` vs trade in same block**: trade either lands while `Active` (succeeds, then phase transitions) or after `Halted` (rejected). Solana per-account serialization prevents corruption.
- **Race: `resolve_market` vs trade in same block**: `resolve_market` requires `Halted`, which already blocks trades. No window where resolution lands during `Active`.
- **Race: `emergency_refund` vs `resolve_market`**: both require `Halted` and modify the `market` account, so Solana serializes them. Whichever lands first wins; the other fails phase guard.

## [HIGH] Finding 17: `claim_refund` first-claimant-takes-all — late refunders can lose up to 100% of their refund

**File:** `programs/barzmarket/src/instructions/claim_refund.rs:62-69`

**Category:** State transitions (claim ordering against shared vault); also incorrect refund math
**Severity:** High

**Description:** When a market enters the `Refunded` phase (via `admin_void_market` or `emergency_refund`), every position holder is eligible to claim. The refund amount is computed as:

```rust
let distributable = ctx.accounts.vault.amount.saturating_sub(reserved_fees);
let refund_amount = position.cost_basis.min(distributable);
```

`reserved_fees = pool.total_fees_treasury + pool.total_fees_resolution` covers only the *protocol* fee tax that was earmarked into pool counters. It does **not** account for the per-position fee that was implicitly deducted from each user's deposit when the deposit went into pool reserves. As a result:

- The vault holds **`sum(cost_basis_i)`** USDC (full deposits, gross of fees).
- `distributable` ≈ `sum(cost_basis_i) - sum(per_trade_fees)` ≈ **`sum(cost_basis_i × (1 - fee_bps/10000))`**.
- But each user's `position.cost_basis` is their **gross** deposit, not the net-of-fee amount.

Because `refund = min(gross_cost_basis, distributable)`, the **first claimants overdraw** (recover the full $100 deposit instead of the fair $98 net-of-fee), and the **last claimants get under-paid** (or zero) when the vault runs out.

**Reproduction (concrete walk-through, 50 users × $100 deposits, 2% fee):**

- Vault: $5,000. `reserved_fees`: $100 (2% × $5,000). `distributable_initial`: $4,900.
- Each user's `cost_basis = $100`. Fair refund (net-of-fee): $98 each. Total fair = $4,900. Vault would be left holding exactly `reserved_fees = $100` for `withdraw_fees`.
- **Actual sequence with the bug:**
  - User 1 claims: `refund = min($100, $4900) = $100`. Vault → $4,900.
  - Users 2–48 each claim $100. Vault drops $100 per claim.
  - User 49 claims: vault was $5000 − 48×$100 = $200; `distributable = $200 − $100 = $100`; `refund = min($100, $100) = $100`. Vault → $100.
  - **User 50 claims: vault is $100; `distributable = 0`; `refund = min($100, 0) = 0`. User 50 receives nothing.**
- **Result:** Users 1–49 each over-recovered by $2 (their fee). User 50 lost their entire $98 fair refund. Vault retained $100 = reserved_fees, consistent with `withdraw_fees` accounting — but the *distribution* is broken.

**Impact:**

- **Up to 100% loss for the slowest claimant** in markets with sufficient participants. The shortfall scales with the number of users and concentrates entirely on the last to claim.
- **MEV race**: priority-fee bidding wars are profitable. A bot can bundle a refund-claim with a high tip to land first; honest users without bots are systematically pushed toward the back.
- **Reputational risk**: a launch-week void event (admin or emergency) could leave the slowest users with $0 refunds and a public account of "barzmarket stole my money".
- The bug surfaces *only* in `Refunded` markets, but those exist precisely when something has already gone wrong (oracle dispute, admin void, market unresolvable). UX failure during incident response is the worst time for a fairness failure.

**Reproduction — who can trigger it?**

- `Refunded` is reached via `admin_void_market` (admin-only, no timelock) or `emergency_refund` (admin-only, 48h scheduled-halt-time timelock — see Finding 18).
- Once `Refunded` is set, *any* user with a position can call `claim_refund`. Concurrent claims race; Solana serializes them per-account in landing order.

**Recommended fix:** Refund the **net-of-fee** amount, removing the dependence on vault-balance order:

```rust
let pool = &ctx.accounts.pool;
let fee_bps = pool.fee_bps as u128;
let refund_amount: u64 = (position.cost_basis as u128)
    .checked_mul(10_000u128 - fee_bps)
    .ok_or(BarzError::Overflow)?
    .checked_div(10_000u128)
    .ok_or(BarzError::Overflow)?
    .try_into()
    .map_err(|_| BarzError::Overflow)?;
```

This computes each user's fair refund independently of vault balance and claim order. With this fix, `sum(refund_amount_i) = sum(cost_basis_i) × (10000 - fee_bps) / 10000`, which exactly equals the after-fee USDC that went into reserves. The remaining `reserved_fees` stays in the vault for `withdraw_fees`, matching the existing fee accounting. The `min(distributable)` guard can be retained as belt-and-braces, but it should never bite under the corrected math.

**Edge case to verify after fix:** Rounding. `cost_basis * (10000 - fee_bps) / 10000` floors. The sum of floored refunds may be a few microunits less than `total_deposits - reserved_fees`. Those microunits stay in the vault, harmless (similar to Finding 10's payout dust).

**Fix complexity:** Trivial

---

## [LOW] Finding 18: `emergency_refund` 48h timelock measures from *scheduled* halt time, not actual halt time

**File:** `programs/barzmarket/src/instructions/emergency_refund.rs:35-47`

**Category:** State transitions (timelock semantics)
**Severity:** Low

**Description:** The 48-hour cooldown for `emergency_refund` is computed as:

```rust
let halt_time = market.resolution_deadline.checked_sub(market.trading_halt_offset)?;
let required_time = halt_time.checked_add(EMERGENCY_TIMELOCK_SECONDS)?;
require!(clock.unix_timestamp >= required_time, BarzError::EmergencyRefundTooEarly);
```

`halt_time` is the *scheduled* halt — not necessarily when `update_market_phase` was actually invoked. If `update_market_phase` is cranked late (it's permissionless and may be cranked any time after the schedule), the market is in `Halted` for less than 48h, but the timelock has long since expired.

**Reproduction:** `resolution_deadline = T`, `trading_halt_offset = 1h`. Scheduled halt: `T - 1h`. Required time: `T - 1h + 48h = T + 47h`. If no one cranks `update_market_phase` until `T + 60h` (e.g., low-volume market), then the market enters `Halted` at `T + 60h`. Admin can immediately call `emergency_refund` because `clock = T + 60h ≥ T + 47h`. The market was in `Halted` for `0 seconds`, not 48h.

**Impact:** Admin can effectively skip the 48h cooldown when the halt crank fires late. However, `admin_void_market` already provides an immediate-void path with no timelock at all, so the timelock on `emergency_refund` is redundant for an admin who chooses to use `admin_void_market` instead. The "48h emergency-only" intent is therefore not actually enforced — admin discretion is the only real gate.

**Recommended fix:** Either (a) add a `halted_at: i64` field on `Market`, written by `update_market_phase`, and base the timelock on `halted_at + 48h`; or (b) document that `emergency_refund` is functionally equivalent to `admin_void_market` and consolidate. The former is correctness-preserving; the latter is simpler.

**Fix complexity:** Simple (option a) / Trivial (option b)

---

## [INFO] Finding 19: `withdraw_fees` has no phase guard

**File:** `programs/barzmarket/src/instructions/withdraw_fees.rs`

**Category:** State transitions
**Severity:** Info

**Description:** `withdraw_fees` accepts any market in any phase: Active, Halted, Resolved, or Refunded. The fee accounting (`pool.total_fees_treasury` + `pool.total_fees_resolution`) is consistent across all phases — `claim_payout` and `claim_refund` both compute `distributable = vault - reserved_fees` and treat `reserved_fees` as protected, so a mid-Active or mid-claim withdrawal does not break the per-user payout/refund math.

**Impact:** No exploit found — accounting balances. Non-issue, documented for completeness.

**Recommended fix:** None required. Optionally add `require!(market.phase != MarketPhase::Refunded || pool.fees_finalized, …)` if you want to constrain the order of fee-withdraw vs refunds-complete, but this would require a new flag.

**Fix complexity:** N/A

---

## [LOW] Finding 20: Resolved is permanently terminal — no recovery path for an oracle error

**File:**
- `programs/barzmarket/src/instructions/admin_void_market.rs:30-33`
- `programs/barzmarket/src/instructions/emergency_refund.rs:32`
- (state machine, not exploitable code)

**Category:** State transitions (also flagged in Category 5: Oracle paths)
**Severity:** Low (state-machine view) / Medium (operational view — see Category 5 Finding 22)

**Description:** Once `resolve_market` runs and `phase = Resolved`, no instruction can transition the market back. `admin_void_market` rejects `Resolved` (only allows Active/Halted), and `emergency_refund` requires `Halted`. There is no `dispute_resolution`, `re_resolve`, or `revert_to_refunded` path.

**Impact (state-machine only):** If the oracle reports the wrong winner — by mistake or compromise — and even one user has called `claim_payout` (vault drained against the wrong outcome), the program has no on-chain recovery path. The oracle authority key is effectively a single point of failure for resolution correctness. Full operational treatment is in Category 5.

**Recommended fix:** Out of scope for state-transitions Category. See Category 5 for proposed dispute / oracle-override pattern.

**Fix complexity:** Moderate (requires new state and instruction)

---

## [LOW] Finding 21: `admin_void_market` can void an `Active` market with no timelock or notice

**File:** `programs/barzmarket/src/instructions/admin_void_market.rs:30-33`

**Category:** State transitions
**Severity:** Low

**Description:** `admin_void_market` accepts `Active || Halted`. There is no timelock, notice period, or volume threshold — admin signs and an actively trading market becomes `Refunded` immediately. Users with in-flight trade transactions in the same block may have their trades rejected (post-void) or accepted (pre-void) depending on landing order; either way, no funds are lost (rejected → no debit; accepted → claim_refund eligible — modulo Finding 17's first-mover bug).

**Impact:** This is an *intended* admin power, not a bug, but it's worth flagging that the program assumes a high-trust admin operator. If admin is compromised or misbehaves, every active market can be voided in a single signature, putting all positions into the F17 refund-race state.

**Recommended fix:** Optional. A 1-block or 1-slot timelock between announcing intent-to-void and actually voiding would let users observe and self-exit via `swap`. Adds complexity for marginal benefit at this stage; defer to post-launch.

**Fix complexity:** Moderate

---

## Category 4: Admin Operations

The admin authorization model is consistent: every admin-gated instruction declares `admin: Signer<'info>` plus `global_state: has_one = admin @ BarzError::Unauthorized`. There is no path to escalate a non-admin pubkey to admin (no `new_admin` parameter exists in `update_config`). However, the same property — admin pubkey is **immutable post-initialize** — also means there is no recovery if the admin key is compromised. Oracle role is separated from admin via a distinct `oracle_authority` pubkey on `GlobalState`, but admin can rotate oracle freely, so admin compromise transitively compromises oracle. **No Critical or High findings**, but several Low/Medium findings around operational risk and key management.

### Admin authorization matrix (verified)

| Instruction | `Signer` | `has_one = admin` | Other authority gate | Phase guard |
|-------------|----------|--------------------|----------------------|-------------|
| `initialize` (lib.rs:18-27) | implicit (payer) | N/A (`init` on PDA — single-shot) | — | — |
| `create_market` | ✓ | ✓ | — | (checks `paused`) |
| `update_config` | ✓ | ✓ | — | — |
| `emergency_refund` | ✓ | ✓ | — | requires `Halted` (F18 caveat) |
| `admin_void_market` | ✓ | ✓ | — | requires `Active`/`Halted` (F21) |
| `withdraw_fees` | ✓ | ✓ | `treasury_usdc.owner == global_state.platform_treasury` | none (F19) |
| `resolve_market` (oracle, not admin) | ✓ (oracle) | — | runtime `oracle.key() == global_state.oracle_authority` | requires `Halted` |
| `update_market_phase` | none — permissionless crank | — | — | requires `Active` + clock gate |

All admin-gated instructions properly check the signer against `global_state.admin`. No path was found to bypass the `has_one` constraint or to set `global_state.admin` to a different value after `initialize`.

## [MEDIUM] Finding 22: No admin-rotation path — admin pubkey is immutable; lost or compromised key has no recovery

**File:**
- `programs/barzmarket/src/instructions/update_config.rs:18-44`
- `programs/barzmarket/src/lib.rs:18-27`

**Category:** Admin operations
**Severity:** Medium

**Description:** `UpdateConfigParams` exposes `new_fee_bps`, `new_oracle_authority`, `new_platform_treasury`, and `new_paused`. There is **no `new_admin` field**, and no other instruction writes to `global_state.admin` after `initialize`. The admin pubkey is therefore permanent for the lifetime of the deployed program.

This has two dimensions:
- **Defensive:** an attacker cannot escalate to admin by social-engineering an admin signature on a "transfer admin" call — that call doesn't exist. ✓
- **Operational:** if the admin key is lost (hardware failure, employee turnover) or compromised, there is no on-chain recovery. The only mitigation is a program upgrade that adds a rotation instruction, which itself depends on the upgrade authority key (separate from `admin`).

**Impact:** Catastrophic if admin key is lost — markets can still resolve via oracle, users can still claim, but no new markets can be created and no fees can be withdrawn forever. Catastrophic if admin key is compromised — attacker can void any market (F21), redirect all future fees (F24), brick the oracle (F23), and pause the program. Recovery requires a program upgrade.

**Recommended fix:** Add `new_admin: Option<Pubkey>` to `UpdateConfigParams` with a two-step rotation pattern (pending_admin field + accept_admin instruction signed by the new admin) to prevent fat-finger transfers to wrong keys. For pre-launch, document the operational policy (multi-sig admin? hardware wallet? recovery procedure?).

**Fix complexity:** Simple (add field + accept-admin instruction)

---

## [LOW] Finding 23: `update_config` allows `oracle_authority` to be set to any pubkey, including unsignable / burn keys

**File:** `programs/barzmarket/src/instructions/update_config.rs:33-35`

**Category:** Admin operations
**Severity:** Low

**Description:** `update_config` accepts `new_oracle_authority: Option<Pubkey>` with no validation. Admin can set it to:
- `Pubkey::default()` (`11111…`) — the System Program account, which cannot sign.
- A burn address with no known signer.
- A typo'd public key.

After such a misconfiguration, `resolve_market` cannot succeed for any market because the runtime check `oracle.key() == global_state.oracle_authority` would require a signature from a key that no one controls. All halted markets would be stuck pending `emergency_refund` (after the F18 scheduled-halt-time timelock) or `admin_void_market`.

**Impact:** Operational footgun. Admin can brick resolution for all unresolved markets in one signature. Recovery: admin signs another `update_config` setting a valid oracle. So this is recoverable — unless admin key is also lost (F22).

**Reproduction:** Admin calls `update_config` with `new_oracle_authority = Some(Pubkey::default())`. All future `resolve_market` calls fail until admin sets a real oracle.

**Recommended fix:** Reject `Pubkey::default()` and ideally validate that the pubkey is on-curve (Ed25519). Anchor doesn't ship a built-in for the latter; a simple `require!(oracle != Pubkey::default(), …)` is a cheap safeguard.

**Fix complexity:** Trivial

---

## [LOW] Finding 24: `update_config` allows `platform_treasury` to be set to any pubkey including admin's own — fee diversion is a single-signature operation

**File:** `programs/barzmarket/src/instructions/update_config.rs:36-38`

**Category:** Admin operations
**Severity:** Low

**Description:** `new_platform_treasury` accepts any pubkey unconditionally. After the change, `withdraw_fees` requires `treasury_usdc.owner == global_state.platform_treasury` and routes fees there. Admin can therefore:
1. Call `update_config` setting `platform_treasury = attacker_address`.
2. Call `withdraw_fees` for every market — fees flow to the attacker.

Setting `platform_treasury` to a burn address would also irreversibly burn future-withdrawable fees (the token account is owned by an unsignable address, so the USDC can never be moved out).

**Impact:** Trust dependency — admin compromise + a single `update_config` + per-market `withdraw_fees` calls drains all accrued fees. Bounded by current `pool.total_fees_treasury + total_fees_resolution` summed across markets. Not an exploit by external users; an admin-compromise amplification.

**Recommended fix:** Optional — require a timelock on `platform_treasury` changes (e.g., set a `pending_treasury` and require a separate `commit_treasury` after N slots so users can observe and exit). Alternatively, document the fee-withdrawal policy (multi-sig treasury account?) and accept the trust assumption.

**Fix complexity:** Moderate (timelock pattern) / N/A (accept as-is)

---

## [MEDIUM] Finding 25: Oracle key is a single-signature point of failure; oracle compromise drains a market via wrong-outcome resolution

**File:**
- `programs/barzmarket/src/instructions/resolve_market.rs:8-22, 41-45`
- (interaction with Finding 20 — Resolved is terminal)

**Category:** Admin operations / Oracle authority separation (full treatment in Cat 5)
**Severity:** Medium

**Description:** `resolve_market` accepts the oracle signer if its key equals `global_state.oracle_authority`. The oracle pubkey is a single Ed25519 key (no multi-sig, no quorum, no time-bounded resolution attestation). Once `resolve_market` writes `phase = Resolved` and `winning_outcome = Some(...)`, no instruction can overwrite the outcome (Finding 20):

- `admin_void_market` rejects `Resolved`.
- `emergency_refund` rejects `Resolved` (and `Refunded`).
- No `revert_resolution` or `dispute` path exists.

**Concrete attack flow given oracle compromise:**

1. Attacker controls or compromises the oracle key.
2. Attacker selects a Halted market where they hold significant `Outcome A` shares (or via confederate wallets).
3. Attacker calls `resolve_market` with `winning_outcome = A`. Phase → Resolved.
4. Attacker calls `claim_payout` from their wallets, draining a pro-rata share of the vault for `A`.
5. Honest users who bet on the *actual* winning outcome have valueless shares.

**Impact:** Per-market loss bounded by attacker's `Outcome A` share fraction × vault. For a market with mixed positions, the attacker can pre-stage by betting both sides up to the per-user cap, then resolving toward the side they hold more of. With a $100/user bet cap and a small market (say total volume $5,000 like the existing example), one compromised oracle key could redirect most of the vault. Across many markets, scales with TVL.

**Defenses present:**
- Phase guard (Halted required) — does not help if oracle waits until natural Halted state.
- Oracle source field echo (`OracleSourceMismatch` error) — only checks that the params *match what was stored at creation*, which the attacker can also pass.
- Time check (`clock >= deadline`) — does not help.

**Defenses absent:**
- No quorum / multi-sig oracle.
- No on-chain dispute window between resolution and claim eligibility.
- No admin override to revert a resolution.

**Recommended fix (out of scope for pre-launch 4-day timeline):**
- Add a *resolution dispute window* (e.g., `phase = ResolutionProposed` for 24h, then `phase = Resolved`) during which admin can call `revert_resolution` to send the market back to `Halted`.
- Move oracle authority to a multi-sig program (Squads, etc.) — no on-chain code change needed beyond setting `oracle_authority` to the multi-sig PDA.
- Require multiple oracle signatures (e.g., 2-of-3 keys) — requires Anchor accounts struct change.

**Pre-launch mitigation:** Enforce that the oracle key lives in a hardware wallet / HSM, not a hot key on the same machine that runs the resolution bot. Document the operational policy.

**Fix complexity:** Moderate (dispute window) to Complex (multi-sig oracle).

---

## [LOW] Finding 26: `update_config` `paused = true` blocks all new trades and market creation; recovery requires admin signature

**File:** `programs/barzmarket/src/instructions/update_config.rs:39-41`

**Category:** Admin operations
**Severity:** Low

**Description:** Setting `paused = true` blocks `create_market`, `deposit_and_swap`, and `swap` (the only sites that gate on `!global_state.paused`). It does **not** block resolution, claims, or admin operations — by design, so users can always exit. If the admin key is later lost or compromised after pausing, the program enters a permanent no-new-trades state (existing markets settle; no new markets ever).

Combined with Finding 22 (no admin rotation), a permanent pause is irrecoverable on-chain.

**Impact:** Operational DoS. Funds remain claimable from existing markets, so no fund loss. Severity is Low because (a) admin is the only one who can pause and (b) admin can also unpause (so this only bites in the F22 admin-loss compound case).

**Recommended fix:** Document the unpause policy. Optional: require a timelock on `paused = true` to prevent same-tx pause-and-grief patterns; not necessary.

**Fix complexity:** N/A

---

## [INFO] Finding 27: `update_config` and other admin operations do not emit Anchor events for off-chain audit trails

**File:**
- `programs/barzmarket/src/instructions/update_config.rs:26-44`
- `programs/barzmarket/src/instructions/admin_void_market.rs:25-40` (uses `msg!` only)
- `programs/barzmarket/src/instructions/withdraw_fees.rs:57-89`

**Category:** Admin operations
**Severity:** Info

**Description:** None of the admin instructions emit Anchor `#[event]` records. `admin_void_market` writes a `msg!` to logs with the void reason; the others have no logging. Indexing services (subgraphs, queries against transaction history) can reconstruct config changes from instruction inputs, but a structured event would simplify audit trails and dashboards.

**Impact:** None for security. Operational hygiene: harder to reconstruct "who changed what when" from on-chain state alone.

**Recommended fix:** Add `#[event] pub struct ConfigUpdated { … }` and `emit!(...)` in `update_config`. Same for `WithdrawalProcessed` in `withdraw_fees` and `MarketVoided` in `admin_void_market`.

**Fix complexity:** Simple

---

## [INFO] Finding 28: Pause does not affect `resolve_market`, `claim_payout`, `claim_refund`, `emergency_refund`, `admin_void_market`, `withdraw_fees`, or `update_market_phase` — by design, documented for completeness

**File:** All instructions listed above.

**Category:** Admin operations
**Severity:** Info

**Description:** Confirmed by re-reading every instruction. Only `create_market`, `deposit_and_swap`, and `swap` gate on `!global_state.paused`. This is the documented intent: pause prevents *new betting*, not *exit/resolution*.

**Impact:** None. Documented for cross-team awareness.

**Recommended fix:** Add inline comments at the pause-check sites explaining the design choice, so a future engineer doesn't "fix" the absence of a paused-check on, e.g., `claim_payout`.

**Fix complexity:** Trivial

---

## [INFO] Finding 29: `withdraw_fees` phase guard re-confirmation

**File:** `programs/barzmarket/src/instructions/withdraw_fees.rs`

**Category:** Admin operations
**Severity:** Info (re-confirms F19)

**Description:** Re-confirmed under Category 4 lens. Admin can withdraw fees on a market in any phase (Active, Halted, Resolved, Refunded). The fee accounting (`reserved_fees = pool.total_fees_treasury + pool.total_fees_resolution`) is treated as protected by all consumers (`claim_payout`, `claim_refund`, `withdraw_fees` itself), so withdrawing mid-Active or mid-claim does not break per-user payout/refund math. After withdrawal, `total_fees_treasury = 0` and `total_fees_resolution = 0`, and the vault decreases by exactly the withdrawn amount, preserving `vault.amount - reserved_fees = distributable` invariance.

The lack of phase guard is intentional and safe. Not a finding beyond the F19/F29 documentation.

**Recommended fix:** None.

**Fix complexity:** N/A

---

## Category 5: Oracle / Resolution Paths

`resolve_market` is the only on-chain path from `Halted → Resolved`. It is gated by (a) signature from the registered `oracle_authority`, (b) `phase == Halted`, (c) `clock >= resolution_deadline`, (d) `winning_outcome.is_none()`, (e) echoing of the market's `OracleSource` fields, and (f) `winning_outcome < market.outcomes.len()`. The protocol is **purely operator-driven** — there is no on-chain data feed (no Pyth / Switchboard / Chainlink integration), no quorum, no dispute window, and no admin override of a wrong resolution. Once `phase = Resolved`, the outcome is permanent. **One Medium finding** (the deferred F25/F33 oracle-trust treatment) plus several Low/Info findings around budget and validation hygiene.

### Resolution call-graph (verified)

```
              ┌────────────────────────────────────────────────┐
              │ Active                                         │
              │   - deposit_and_swap, swap allowed             │
              │   - clock < halt_time                          │
              └─────────────┬──────────────────────────────────┘
                            │ update_market_phase (permissionless)
                            │ when clock >= halt_time
                            ▼
              ┌────────────────────────────────────────────────┐
              │ Halted                                         │
              │   - no trades                                  │
              │   - clock in [halt_time, deadline)             │
              │   - resolve_market BLOCKED (clock < deadline)  │
              │   - emergency_refund BLOCKED (until halt+48h)  │
              │   - admin_void_market AVAILABLE (no timelock)  │
              └─────────────┬──────────────────────────────────┘
                            │ resolve_market (oracle, clock >= deadline)
                            │ — racing against —
                            │ emergency_refund (admin, clock >= halt_time + 48h)
                            │ — racing against —
                            │ admin_void_market (admin, immediate)
                            ▼
                     ┌──────────────┬───────────────┐
                     ▼              ▼               ▼
              ┌──────────┐    ┌───────────┐
              │ Resolved │    │ Refunded  │
              │ TERMINAL │    │ TERMINAL  │
              └──────────┘    └───────────┘
              claim_payout    claim_refund
              (F20)           (F17 first-mover)
```

**Halt → Resolve gap timing** (assuming `trading_halt_offset = 1h` per the default in `market.rs`):
- `deadline - 1h`: `update_market_phase` fires, market enters `Halted`. No further trades.
- `[deadline - 1h, deadline)`: 1-hour pre-deadline halt window. Oracle cannot resolve yet (clock < deadline). Admin can `admin_void_market` (no timelock). `emergency_refund` not yet eligible (timelock = halt_time + 48h, far in future).
- `deadline`: oracle becomes eligible to call `resolve_market`.
- `[deadline, halt_time + 48h)`: oracle race against `admin_void_market` (admin has unilateral void power). `emergency_refund` not yet eligible.
- `halt_time + 48h ≈ deadline + 47h`: `emergency_refund` becomes eligible. From this point, admin can refund the market via either of two paths.

**Resolution-vs-trade race surface (verified clean):**
- A trade requires `phase == Active`. `resolve_market` requires `phase == Halted`. The phases are mutually exclusive on the same market account, so the two cannot both succeed without an intervening `update_market_phase`.
- Same-block ordering analyzed in Category 3 (Race conditions section): no path lets a trade land while the market is mid-resolution.

## [MEDIUM] Finding 30: No on-chain dispute mechanism — oracle compromise or operator error is unrecoverable

**File:**
- `programs/barzmarket/src/instructions/resolve_market.rs:36-84`
- `programs/barzmarket/src/instructions/admin_void_market.rs:25-40` (rejects Resolved)
- `programs/barzmarket/src/instructions/emergency_refund.rs:27-52` (rejects non-Halted)
- (full treatment of operator risk — references F20, F25)

**Category:** Oracle / resolution paths
**Severity:** Medium

**Description:** The only authorization for `resolve_market` is a single Ed25519 signature from `global_state.oracle_authority`. The protocol does not consume any decentralized oracle feed (Pyth, Switchboard) and does not require a quorum or attestation. Once `resolve_market` writes `winning_outcome = Some(x)` and `phase = Resolved`:
- No instruction reverts to `Halted`.
- `admin_void_market` rejects `Resolved` (admin_void_market.rs:30-33).
- `emergency_refund` rejects anything other than `Halted`.
- No `dispute_resolution`, `revert_resolution`, or `set_winning_outcome` path exists.

The oracle's choice is therefore **final and binding from the perspective of the on-chain program**, regardless of:
- Whether the oracle key was compromised.
- Whether the oracle operator made a clerical error.
- Whether the chosen outcome is contradicted by the cited evidence.
- Whether claim_payout has even started (the first claim immediately drains a portion of the vault — once even one user has claimed, partial loss is locked in even if a hypothetical post-hoc revert path were added later).

**Concrete oracle-compromise attack (also captured in F25):**

1. Attacker compromises the oracle keypair.
2. Attacker pre-stages a position on the *minority* side of an existing market (the side they expect to lose) — bounded by the $100 per-user bet cap and 30% pool cap, but the attacker can use multiple wallets to scale.
3. Once the market is `Halted` and `clock >= deadline`, attacker calls `resolve_market` with `winning_outcome` = their pre-staged side. The required `oracle_source` echo is trivially passable since the values are public (stored in `market.oracle_source`).
4. Attacker calls `claim_payout` from each pre-staged wallet. Each receives `pro_rata × distributable`.
5. Honest users on the *actual* winning outcome cannot claim — their shares are now in the losing outcome, payout = 0.

**Loss model.** Per market, attacker capture is bounded by `(attacker_share_of_winning_supply) × distributable`. With binary outcomes and a thin minority side (e.g., 10% of TVL), an attacker who controls ~all of the minority side can capture ~all of `distributable` for a stake of ~10% of TVL. On a $10K market, $1K of pre-staged bets can extract up to ~$9.8K. Across N markets, the attack scales linearly.

**Defenses currently present:**
- ✅ Phase guard (oracle must wait for Halted).
- ✅ Time guard (oracle must wait for deadline).
- ✅ Source-echo guard (oracle must reproduce stored `OracleSource` fields — prevents cross-market confusion but not malice; the values are stored in the market account, fully readable on-chain).
- ❌ Quorum / multi-sig oracle.
- ❌ Dispute window between resolution proposal and finalization.
- ❌ Admin or community override of suspect resolution.
- ❌ Decentralized data-feed cross-check.

**Pre-launch realistic mitigations (4-day timeline):**

1. **Operational hardening** (no code change): keep the oracle key in a hardware wallet / HSM, not on the resolution bot's machine. Rotate the key after launch dry-runs. Use a separate key from `admin`.
2. **Multi-sig oracle** (no code change): set `oracle_authority` to a Squads multi-sig PDA. The program already accepts any pubkey; signing becomes a multi-sig flow. Recommended.
3. **Off-chain monitoring**: a watcher that flags any `resolve_market` invocation and emails/alerts the team within seconds. Combined with the `claim_payout` time-to-first-claim window (which depends on whether your frontend racing-bots claim aggressively), this gives some operational reaction time. Brittle — does not stop a determined attacker.

**Post-launch structural fix (out of scope for the 4-day window):** introduce a `phase = ResolutionProposed` intermediate state that auto-transitions to `Resolved` after a fixed dispute window (e.g., 24h). During the window, `admin` can call `revert_resolution` to return to `Halted`. `claim_payout` is gated to require `phase == Resolved` (not `ResolutionProposed`), so funds are not movable during the dispute window.

**Fix complexity:** Operational (Trivial). Multi-sig oracle (Trivial — just rotate `oracle_authority`). Dispute window (Moderate-to-Complex — requires new state, new instruction, and refactor of claim guards).

---

## [LOW] Finding 31: `Market::LEN = 580` is insufficient for max-size string content (sum-of-max-fields = 587), so resolve_market can fail for markets created with the largest documented string sizes

**File:**
- `programs/barzmarket/src/state/market.rs:62-83`
- `programs/barzmarket/src/instructions/resolve_market.rs:79-81` (writes `resolution_evidence_ipfs`)

**Category:** Oracle / resolution paths (interaction with resolution success)
**Severity:** Low

**Description:** `Market::LEN = 580` is allocated by `init` in `create_market`. The documented per-field maxima (in market.rs:64-82 comments) sum to:

```
8  discriminator
32 authority
8  market_id
204 question (4 + 200 max)
112 outcomes (4 + 2*(4+50) max)
68  outcome_mints (4 + 2*32)
48  oracle_source (per OracleSource::LEN)
8  resolution_deadline
8  trading_halt_offset
1  phase
2  winning_outcome (Option<u8>, when Some)
69 resolution_evidence_ipfs (Option<String> with 64-byte content)
8  total_volume
8  created_at
3  bumps
---
587 total maximum
```

The comment in `market.rs:81-82` claims this rounds to 580 — it does not. **The budget is short by 7 bytes.** A market created with question = 200 bytes, outcomes labels = 50 bytes each, and other fields at max can succeed at `create_market` (where `winning_outcome = None` (1 byte) and `evidence_ipfs = None` (1 byte) — 67 bytes lighter than the worst case). At `resolve_market` time, the writes flip `winning_outcome` to `Some(u8)` (+1 byte) and `evidence_ipfs` to `Some(String)` (+68 bytes for 64-byte content) — pushing serialized size to 587 > 580. Anchor's `try_serialize` then returns an error and the resolve transaction fails.

**Reproduction:** Admin creates a market with `question.len() = 200`, `outcomes = ["A_50_byte_string...", "B_50_byte_string..."]`, `oracle_source` at max length. Market is created successfully (init only writes the initial small state). Trades happen, market halts. Oracle calls `resolve_market` with `evidence_ipfs.len() = 64`. The transaction fails on `try_serialize`. Market is unresolvable until oracle retries with shorter evidence (≤ ~57 bytes), or admin calls `admin_void_market` to refund the market.

**Impact:** Stuck markets that can only be exited via admin void (not via oracle resolve). UX issue for the resolution path. No funds lost — admin can always void into Refunded.

**Recommended fix:** (a) Increase `Market::LEN` to ≥ 600 (or 640 for breathing room). (b) Add `require!(question.len() <= 200, …)`, `require!(outcomes[i].len() <= 50, …)` validations in `create_market` to enforce the documented bounds. (c) Add `require!(evidence_ipfs.len() <= 64, …)` in `resolve_market`. Note: existing deployed pools cannot be resized without a `realloc`, so option (a) only helps future markets. Options (b) and (c) prevent the over-budget combinations for both new and old markets.

**Fix complexity:** Trivial (length validations) / Trivial (LEN bump for new pools)

---

## [LOW] Finding 32: `resolve_market` does not validate `evidence_ipfs.len()`, and `create_market` does not validate `question.len()` / `outcomes[i].len()`

**File:**
- `programs/barzmarket/src/instructions/create_market.rs:94-145`
- `programs/barzmarket/src/instructions/resolve_market.rs:36-83`

**Category:** Oracle / resolution paths (input validation)
**Severity:** Low

**Description:** The string fields written into `Market` are bounded only by Anchor's account-space serialization check, not by any explicit `require!` in the instructions:

- `create_market`: `params.question`, `params.outcomes[i]`, `params.oracle_source.*` are stored without length checks.
- `resolve_market`: `params.evidence_ipfs` is stored without a length check.

The downstream effect is the implicit failure mode in F31: too-long inputs cause the TX to fail late (during account save), with the misleading error "AccountDidNotSerialize" rather than a clear "field too long" message. Operators who paste a CIDv1 (longer than CIDv0) into evidence may hit this.

**Recommended fix:** Add explicit length validations at the top of both instructions, with named errors:

```rust
// create_market
require!(params.question.len() <= 200, BarzError::QuestionTooLong);
require!(params.outcomes.iter().all(|o| o.len() <= 50), BarzError::OutcomeLabelTooLong);
require!(params.oracle_source.chart_region.len() <= 4, …);
// (similar for chart_frequency, chart_date, chart_category)

// resolve_market
require!(params.evidence_ipfs.len() <= 64, BarzError::EvidenceTooLong);
```

**Fix complexity:** Trivial

---

## [LOW] Finding 33: `OracleSource` echo verifies *which source* the oracle is reading, not *what the oracle says about that source*

**File:** `programs/barzmarket/src/instructions/resolve_market.rs:62-70`

**Category:** Oracle / resolution paths
**Severity:** Low

**Description:** The `oracle_source` echo (chart_region, chart_frequency, chart_date, chart_category) is required to match the values stored at `create_market`. This guards against:

- Oracle accidentally resolving market X using market Y's source data.
- Operator clerical errors that submit the wrong source identifier.

It does **not** validate:

- That the oracle actually consulted the source.
- That `winning_outcome` is consistent with what the source reports.
- That the `evidence_ipfs` CID points to anything matching the resolution.

All four values are stored in the `Market` account on-chain (readable by anyone). An attacker who has compromised the oracle key can trivially echo these values back, since they're public.

**Impact:** The source echo is a hygiene check, not a security control. Combined with F30, it does not raise the bar against oracle compromise. Documented for clarity.

**Recommended fix:** Add a comment in the source code reflecting the security boundary explicitly (and consider whether the echo is worth keeping vs. removing as dead-weight protocol surface).

**Fix complexity:** Trivial (comment only)

---

## [LOW] Finding 34: Race-window between `resolve_market` and `emergency_refund` / `admin_void_market` does not provide a meaningful defense against malicious oracle

**File:**
- `programs/barzmarket/src/instructions/emergency_refund.rs:32-47`
- `programs/barzmarket/src/instructions/admin_void_market.rs:30-33`

**Category:** Oracle / resolution paths
**Severity:** Low

**Description:** Conceptually, admin can race a malicious oracle by calling `emergency_refund` or `admin_void_market` to put the market into `Refunded` instead of `Resolved`. In practice:

- `admin_void_market` is unilaterally available to admin while the market is `Halted` — no timelock. Whichever transaction lands first (oracle's `resolve_market` or admin's `admin_void_market`) wins.
- `emergency_refund`'s 48h timelock measures from *scheduled* halt time (Finding 18), so it is not a meaningful additional gate; admin's `admin_void_market` already has no gate.

If the oracle is malicious AND the admin is honest, admin can preemptively void all halted markets to preempt malicious resolution — but this requires admin to be online, attentive, and faster than the attacker. With a hot oracle key, the attacker can submit `resolve_market` immediately after `clock >= deadline`, which admin will see only via the same on-chain event stream — admin's reaction time is bounded by network latency and operational tooling.

If the oracle and admin are the same party (or compromised by the same attacker), there is no defense.

**Impact:** Admin's ability to void is a real, but operational/reactive, defense. It is not equivalent to an on-chain dispute window. Documented to set expectations for incident response.

**Recommended fix:** Same as F30 — the structural fix is a `phase = ResolutionProposed` dispute window. Pre-launch operational fix is multi-sig admin + multi-sig oracle.

**Fix complexity:** Operational only (or Moderate for proper dispute window).

---

## [INFO] Finding 35: `resolve_market` accepts an empty `evidence_ipfs` string; no minimum length validation

**File:** `programs/barzmarket/src/instructions/resolve_market.rs:36-83`

**Category:** Oracle / resolution paths
**Severity:** Info

**Description:** `params.evidence_ipfs: String` has no minimum length check; passing `""` is accepted and stored as `Some("")`. This is permissible but degrades the audit trail — there is no way for a downstream observer to verify that the oracle attached evidence at all.

**Recommended fix:** `require!(!params.evidence_ipfs.is_empty(), …)` and ideally `require!(params.evidence_ipfs.len() >= MIN_CID_LEN, …)` (CIDv0 = 46 chars, CIDv1 ≥ 32 chars depending on encoding).

**Fix complexity:** Trivial

---

## Category 6: Edge Cases

This category exercises the corners of the protocol: empty markets, one-sided markets, post-claim state, dust amounts, max-value scenarios, and the freely-transferable nature of outcome tokens. **One High-severity finding** (one-sided markets that resolve to the empty side leave funds permanently locked) plus one Medium and several Low/Info findings.

## [HIGH] Finding 36: One-sided market resolved against the empty side leaves the vault permanently locked

**File:**
- `programs/barzmarket/src/instructions/resolve_market.rs:36-83`
- `programs/barzmarket/src/instructions/claim_payout.rs:91-92`
- (interaction with terminal-Resolved property — F20)

**Category:** Edge cases (one-sided markets)
**Severity:** High

**Description:** A market in which all trades go to one outcome (e.g., everyone buys YES, no one buys NO) ends up with `winning_mint(NO).supply = 0`. If the oracle resolves with `winning_outcome = NO`, the market reaches `phase = Resolved` with **zero claimable shares on the winning side**:

- `claim_payout` immediately rejects: `require!(total_winning_supply > 0, BarzError::NothingToClaim)` (claim_payout.rs:91-92).
- `claim_refund` requires `phase == Refunded` (claim_refund.rs:57). Resolved is not Refunded.
- `admin_void_market` requires `Active || Halted` (admin_void_market.rs:30-33). Resolved is excluded.
- `emergency_refund` requires `Halted` (emergency_refund.rs:32). Resolved is excluded.

The vault USDC — the entire pool of YES-side deposits — is permanently locked. There is no on-chain instruction that can move it: not by losers (no refund path), not by winners (none exist), not by admin (no void path on Resolved markets), not by oracle (single-shot resolution).

**Reproduction:**
1. Admin creates a market.
2. 10 users buy YES via `deposit_and_swap`. None buy NO. `pool.reserves = [98e6 × 10, 0]`. `vault.amount ≈ $1000`. `yes_mint.supply > 0`. `no_mint.supply = 0`.
3. Market reaches `halt_time`. `update_market_phase` cranks to `Halted`.
4. Oracle (correctly, per the off-chain truth) calls `resolve_market` with `winning_outcome = 1` (NO).
5. `phase = Resolved`. `winning_outcome = Some(1)`.
6. Any user attempting `claim_payout` for NO: `total_winning_supply = no_mint.supply = 0` → `NothingToClaim` error.
7. `claim_refund` rejected (not Refunded). `admin_void_market` rejected (not Active/Halted). `emergency_refund` rejected (not Halted).
8. **The full $1000 vault is permanently locked.**

**Impact:** Total fund loss for all participants in any market where the oracle resolves to a side with zero outstanding shares. Probability is non-trivial — fresh / niche / heavily one-sided markets near deadline are exactly the cases where this scenario occurs naturally. A malicious oracle could also intentionally resolve to a 0-supply side as a denial-of-service / griefing attack on funds (no profit to attacker, but locks user funds).

This is the most concrete fund-loss path in the audit besides F9 (AMM saturation dilution), and unlike F9 it is **not subtle**: a single resolution call can lock up an entire market's vault with no recourse.

**Recommended fix (pre-launch, code change required):**

Add the winning mint to `ResolveMarket` accounts and require non-zero supply:

```rust
#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct ResolveMarket<'info> {
    pub oracle: Signer<'info>,
    #[account(seeds = [b"config"], bump = global_state.bump)]
    pub global_state: Account<'info, GlobalState>,
    #[account(mut, seeds = [b"market", market_id.to_le_bytes().as_ref()], bump = market.bump)]
    pub market: Account<'info, Market>,
    /// Winning outcome's mint — supply must be > 0 to allow resolution.
    pub winning_mint: Account<'info, Mint>,
}

// in handler:
require!(
    ctx.accounts.winning_mint.key() == market.outcome_mints[params.winning_outcome as usize],
    BarzError::InvalidOutcome
);
require!(
    ctx.accounts.winning_mint.supply > 0,
    BarzError::NoWinningShares  // new error variant
);
```

If supply is 0, oracle's `resolve_market` reverts. Admin must then use `admin_void_market` (still in `Halted`) to refund all positions. This forces the operator to consciously handle the "no winners" case via the void path rather than accidentally locking the vault.

**Alternative fix:** auto-route to `Refunded` when winning supply = 0:

```rust
if ctx.accounts.winning_mint.supply == 0 {
    market.phase = MarketPhase::Refunded;
    // winning_outcome and evidence still recorded for audit
} else {
    market.phase = MarketPhase::Resolved;
}
```

The alternative fix is cleaner UX (no manual admin void) but couples resolution to the refund path semantically. The first option is more conservative.

**Fix complexity:** Simple

---

## [MEDIUM] Finding 37: Outcome tokens are freely transferable SPL tokens; out-of-band transfers strand value in the vault

**File:**
- `programs/barzmarket/src/instructions/create_market.rs:58-77` (mint creation — no NonTransferable extension)
- `programs/barzmarket/src/instructions/claim_payout.rs:75-148` (uses `position.shares` as source of truth)

**Category:** Edge cases (token model)
**Severity:** Medium

**Description:** YES and NO outcome tokens are vanilla SPL Token mints (`anchor_spl::token::Mint`). They are freely transferable via `spl-token transfer` — Anchor's claim path does not prevent this. However, `claim_payout` reads `position.shares[winning_outcome]` (not the user's actual SPL balance) to determine claim size:

```rust
let winning_shares = position.shares[winning_outcome as usize];  // claim_payout.rs:87
let user_payout = winning_shares × payout / 1_000_000;            // claim_payout.rs:103-107
token::burn(burn_ctx, winning_shares)?;                            // claim_payout.rs:119
```

The asymmetry between `position.shares` (program-tracked) and SPL balance (transferable) creates two failure modes:

**Mode A: Sender of a transfer cannot claim.** User A transfers their X YES tokens to user B via SPL. A's `position.shares[YES] = X` (unchanged — SPL transfers don't update `UserPosition`). A's wallet has 0 YES tokens. At claim time: `token::burn(X)` from A's `user_winning_tokens` requires balance ≥ X — A has 0 → burn fails → A cannot claim.

**Mode B: Recipient of a transfer cannot claim either.** B's `position.shares[YES] = 0` (unrelated to received tokens). At claim: `winning_shares = 0`, `user_payout = 0`. Burn skipped. `position.claimed = true`. B keeps the X tokens but they cannot be matched to a position. Even if B initializes a position by depositing in a *different* market, that does not help.

**Result:** The X tokens become orphaned. The USDC backing them sits in the vault forever. `winning_mint.supply` still includes those orphaned tokens, **so per-share payout for honest holders is depressed proportionally** (they all share `vault / total_supply`, where `total_supply` includes orphans).

**Reproduction:**
1. Alice deposits $100, receives ~98M YES shares. `position.shares[0] = 98M`.
2. Alice sends 98M YES to Bob via `spl-token transfer` (e.g., a friend, a custodian's hot wallet, a wrong address from a copy-paste).
3. Market resolves YES wins. Alice tries `claim_payout` — `token::burn(98M)` fails (her account is empty). Alice loses $100.
4. Bob tries `claim_payout` — `winning_shares = 0`, gets nothing, his 98M tokens are now orphaned.
5. Other YES holders' per-share payout: `vault / total_supply` where `total_supply` includes Alice's 98M. Their effective payout is ~50% of fair (assuming Alice's tokens were ~half of supply).

**Impact:** Real-world severity bounded by how often users transfer outcome tokens out of band. Likely scenarios:
- Users custodying via Phantom/Backpack who don't realize their `position` is per-program-state, not per-token-balance.
- DEX listings of outcome tokens (no DEX would natively support these without integration, but a curious user might try).
- Wrong-address sends.
- Custodial services that move tokens between hot/cold wallets.

The bug doesn't enable an attack for profit (transferring is self-harm), but it does redistribute value silently from honest holders to non-transferring honest holders, and creates support / refund headaches.

**Recommended fix:** Three options, in increasing complexity:

1. **Frontend warning.** Display a clear "Do not transfer your outcome tokens out of barzmarket — doing so will permanently forfeit your claim" on the user-position UI. Cheapest fix; relies on user attention.

2. **Use `min(position.shares, user_winning_tokens.amount)` at claim.** Compute `effective_shares = min(position.shares[winning_outcome], user_winning_tokens.amount)`. Burn and pay against that. This caps the user at their position (preserves bet caps) but allows users who lost tokens to still claim what they have left. Doesn't recover orphaned tokens, but doesn't strand them either — recipient could in theory deposit (in a different market) and accumulate position equal to received tokens... no, this still doesn't work because the transferred tokens are tied to *this* market.

3. **Make outcome mints non-transferable.** Use SPL Token-2022 with the `NonTransferable` mint extension. Tokens become soulbound. No transfers possible — strand problem eliminated. Requires switching from `anchor_spl::token` to `anchor_spl::token_2022`, redeploying mints, and verifying compatibility with the rest of the swap/burn flow.

For a 4-day pre-launch window, option (1) is realistic. Option (3) is the structural fix for v2.

**Fix complexity:** Trivial (option 1) / Moderate (option 3)

---

## [LOW] Finding 38: Trades < 50 micro-USDC pay zero protocol fee due to integer floor in `apply_fee`

**File:** `programs/barzmarket/src/math.rs:143-147`

**Category:** Edge cases (dust amounts)
**Severity:** Low

**Description:** `apply_fee` computes `fee_amount = (amount × fee_bps) / 10_000` (floored). For `fee_bps = 200` (2%), the smallest amount that produces a non-zero fee is 50 (`50 × 200 / 10_000 = 1`). Trades with `amount < 50` micro-USDC = $0.00005 pay zero fee.

**Reproduction:** Submit a `deposit_and_swap` with `usdc_amount = 49`. `fee_amount = 0`. `amount_after_fee = 49`. `pool.reserves[outcome] += 49`. `total_fees_collected` unchanged. The 49 micro-USDC of "free" liquidity is captured into the pool.

**Impact:** Dust-fee underflow is not exploitable for revenue — Solana transaction fees (~5000 lamports SOL ≈ $0.0005) far exceed the dust amount, so spamming dust trades is net-negative for the attacker. Possible aesthetic concerns for fee-revenue accounting (small under-reporting of `total_fees_collected`).

**Recommended fix:** None required for security. Optionally: round fee up (`(amount × fee_bps + 9_999) / 10_000`) so any non-zero amount pays at least 1 micro-USDC fee.

**Fix complexity:** Trivial

---

## [LOW] Finding 39: `payout_per_share` rounds to 0 when vault < winning_supply (per-share value below 1 micro-USDC)

**File:** `programs/barzmarket/src/math.rs:220-225`

**Category:** Edge cases (dust amounts at resolution)
**Severity:** Low

**Description:** `payout_per_share = vault × 1_000_000 / winning_supply` (floored). If `vault × 1_000_000 < winning_supply`, the result is 0 and every user's `user_payout = winning_shares × 0 / 1_000_000 = 0`. This requires the per-share value to be < 1 micro-USDC, which can happen on heavily diluted winning sides (e.g., extreme over-minting from F9 saturation, or a market where almost everyone bet on the winning side and the vault is very small relative to total supply).

**Reproduction:** `vault = 1`, `winning_supply = 2_000_000`. `payout_per_share = 1 × 1e6 / 2e6 = 0`. All claims return 0. The 1 micro-USDC sits in vault forever (until `withdraw_fees` if it counts as fees, otherwise stranded).

**Impact:** Dust-level loss to honest holders. Practical impact requires extremely small vault relative to supply, which itself implies a tiny market or post-F9-corruption situation. Unlikely to bite real markets; cosmetic.

**Recommended fix:** None required. If the team wants strict accounting, add a "sweep dust to last claimant" pattern; not necessary at launch.

**Fix complexity:** Simple

---

## [INFO] Finding 40: Empty markets (zero trades on either side) resolve cleanly; `claim_payout` blocks correctly via `total_winning_supply > 0` check

**File:**
- `programs/barzmarket/src/instructions/resolve_market.rs:36-83`
- `programs/barzmarket/src/instructions/claim_payout.rs:91-92`

**Category:** Edge cases (empty markets — verification, not a bug)
**Severity:** Info

**Description:** Verified that empty markets (zero deposits on both sides — vault = 0, supplies = 0) handle the resolution path correctly:
- `resolve_market` succeeds (no supply check today). `phase = Resolved`. ✓
- `claim_payout` for any user fails on `require!(total_winning_supply > 0)`. ✓
- No `UserPosition` accounts exist (no deposits ever happened), so attempting `claim_payout` would fail at account deserialization first.
- `payout_per_share(vault=0, supply=0)` returns 0 explicitly (math.rs:220-223 short-circuits). No divide-by-zero. ✓

If the empty market is voided via `admin_void_market` instead, `claim_refund` is the natural exit, but again no users have positions, so no claims fire. Vault stays at 0.

**Edge interaction with F36:** an empty market is the trivial case of a one-sided market where *both* sides have zero supply. F36's fix should also handle this case gracefully: if `winning_mint.supply == 0`, the resolution should be rejected or auto-routed to Refunded. Empty market just happens to produce supply=0 on both sides — no funds at risk.

**Recommended fix:** None for the empty-market case in isolation. F36's fix covers it.

**Fix complexity:** N/A

---

## [INFO] Finding 41: Fully claimed markets correctly block re-claims via `position.claimed` flag

**File:**
- `programs/barzmarket/src/instructions/claim_payout.rs:75-76, 145-148`
- `programs/barzmarket/src/instructions/claim_refund.rs:59-60, 92-95`

**Category:** Edge cases (post-claim state — verification, not a bug)
**Severity:** Info

**Description:** Verified that `position.claimed = true` (set at the end of either claim path) prevents repeat claims:
- `claim_payout` checks `require!(!position.claimed, BarzError::AlreadyClaimed)`. Sets `position.claimed = true` on success. Position shares are zeroed (`position.shares = [0u64; 2]`) defensively. ✓
- `claim_refund` checks the same flag. Sets `position.claimed = true`, zeros shares, and zeros `cost_basis`. ✓
- The flag is shared across both paths (a market can only be in one terminal state, so a user encounters either Resolved or Refunded, not both — sharing the flag is correct).
- Late-claimers (after most of the vault has been distributed) get pro-rata of the remaining vault, which is correct. The pool of "remaining USDC / remaining supply" is computed on each claim, so per-share payouts adjust as users claim. F10's rounding-favors-late-claimants property is the only artifact, and it's a Low-severity dust effect.

**Edge case to note:** if a user transfers tokens out of band (F37) and then attempts to claim, their first attempt fails on the burn (insufficient balance). `position.claimed` remains `false`. They could in principle retry forever — each retry fails at the burn — but no state corrupts. ✓

**Recommended fix:** None.

**Fix complexity:** N/A

---

## [INFO] Finding 42: Direct SPL `token::burn` of outcome tokens by user is harmless to the program (but wastes user's value)

**File:** N/A (out-of-program user behavior)

**Category:** Edge cases (token model)
**Severity:** Info

**Description:** A user can call SPL `token::burn` directly on their own `user_winning_tokens` account (they own it). This decrements `winning_mint.supply` without updating `position.shares`. At claim time, the burn from `claim_payout` requires `user_winning_tokens.amount ≥ position.shares[winning]`, which fails (account empty), so the user cannot claim. However, the *other* holders benefit: `payout_per_share = vault / (smaller_supply)` increases, and the value formerly backing the burned tokens is redistributed to honest holders.

**Reproduction:** User A holds 100 YES (`position.shares[0] = 100`). A calls `spl-token burn 100 <yes_mint>` directly. Now `user_winning_tokens.amount = 0`, `yes_mint.supply -= 100`. A cannot claim. Other YES holders share A's would-be payout.

**Impact:** Self-harm with no profit. Other holders silently benefit. Not stranded — value is redistributed (unlike F37 where transferred-out tokens *are* stranded).

**Recommended fix:** None. Frontend warning equivalent to F37 covers user education.

**Fix complexity:** N/A

---

## [INFO] Finding 43: Max-value scenarios (u64 boundaries) are unreachable in any realistic deployment

**File:** All instructions

**Category:** Edge cases (max values)
**Severity:** Info

**Description:** Surveyed every `u64` arithmetic site for boundary conditions:

- **Vault.amount**: bounded by total deposits = sum of `usdc_amount` per `deposit_and_swap`. With $100 bet cap and millions of users, vault is bounded by trillions of micro-USDC, far below `u64::MAX` (~$1.8 × 10¹³).
- **pool.reserves**: bounded by sum of `amount_after_fee` per deposit (deposit_and_swap.rs:172-174 uses `checked_add`, so overflow is rejected).
- **virtual_offsets**: constant 5e8 each, derived from `BASE = 1e9`. Tiny relative to `u64::MAX`.
- **position.shares**: bounded by AMM output, which is bounded by `eff_out` (reserves + offsets). Same realistic bounds. `checked_add` in deposit_and_swap.rs:197.
- **winning_mint.supply**: bounded by sum of mints, same as position.shares aggregate. `u64` per SPL token.
- **total_volume**: `saturating_add` (F16). Saturation requires $18T in volume — unreachable.
- **total_fees_collected**, **total_fees_treasury**, **total_fees_resolution**: 2% of total_volume. Saturating bounds same as above.
- **resolution_deadline (i64)**: Unix timestamp. Year 2262 problem (i64 max ≈ 9.2e18 seconds = far future). Unreachable.

**Impact:** None at realistic scale. Documented for completeness.

**Recommended fix:** None.

**Fix complexity:** N/A

---

## [INFO] Finding 44: Creator-only liquidity scenarios — no special path; equivalent to "empty market" because `create_market` does not deposit USDC

**File:** `programs/barzmarket/src/instructions/create_market.rs:122-184`

**Category:** Edge cases (creator-only liquidity)
**Severity:** Info

**Description:** Verified that `create_market` does **not** transfer any USDC into the vault. It initializes:
- `pool.reserves = [0, 0]`
- `pool.virtual_offsets = [yes_offset, no_offset]` (computed from `yes_price_bps` — pure math, no USDC moves)
- `vault` token account with `amount = 0`
- `yes_mint`, `no_mint` with `supply = 0`

There is no "creator seed liquidity" mechanism in the code. The virtual offsets are mathematical only — they do not require a corresponding USDC backing. If the creator wants to take a position in their own market, they call `deposit_and_swap` as a regular user (subject to the same $100 bet cap and 30% pool cap as everyone else).

**Implications for "creator-only" markets:** if no users (including the creator acting as user) ever trade, the market is empty (Finding 40). If only the creator trades, the market is one-sided (Finding 36 applies if oracle resolves against the creator's side). No "creator drains" pattern exists because the program has no privileged path for the creator to extract more than their per-user share.

**Recommended fix:** None. Documented to confirm no special path.

**Fix complexity:** N/A

---

# Recommendations

## Pre-launch patch bundle (must-fix code changes)

The following three patches are blocking for launch. They are independently small, do not interact with each other in their current form, and require no state migration.

### Patch 1: F9 — `swap` reserve underflow

**File:** `programs/barzmarket/src/instructions/swap.rs:151-157`

```rust
// Replace:
pool.reserves[outcome_out as usize] = pool.reserves[outcome_out as usize]
    .saturating_sub(shares_out_after_fee);

// With:
pool.reserves[outcome_out as usize] = pool.reserves[outcome_out as usize]
    .checked_sub(shares_out_after_fee)
    .ok_or(BarzError::InsufficientShares)?;
```

Also recommend changing the `saturating_add` on the in-side (line 154) to `checked_add` for symmetry — overflow there is unreachable in practice but `checked_*` is the safer convention.

**Side-effect:** Large swaps when the buy-side reserve is empty will fail rather than silently corrupt state. Users can route through `deposit_and_swap` or split the swap. This is a UX trade-off acceptable for launch; the structural fix (initialize `reserves = [yes_offset, no_offset]`, set `virtual_offsets = [0, 0]`) is for v2.

### Patch 2: F17 — `claim_refund` net-of-fee math

**File:** `programs/barzmarket/src/instructions/claim_refund.rs:62-69`

```rust
// Replace:
let pool = &ctx.accounts.pool;
let reserved_fees = pool.total_fees_treasury
    .checked_add(pool.total_fees_resolution)
    .ok_or(BarzError::Overflow)?;
let distributable = ctx.accounts.vault.amount.saturating_sub(reserved_fees);
let refund_amount = position.cost_basis.min(distributable);

// With:
let pool = &ctx.accounts.pool;
let fee_bps = pool.fee_bps as u128;
let refund_amount: u64 = (position.cost_basis as u128)
    .checked_mul(10_000u128 - fee_bps)
    .ok_or(BarzError::Overflow)?
    .checked_div(10_000u128)
    .ok_or(BarzError::Overflow)?
    .try_into()
    .map_err(|_| BarzError::Overflow)?;
```

Each user's refund is now computed independently of vault balance and claim order. Aggregate `sum(refund_i) = total_deposits × (1 - fee_bps/10000)`, which exactly equals the after-fee USDC that went into reserves; remaining `reserved_fees` stays in the vault for `withdraw_fees`. The `min(distributable)` cap can be retained as belt-and-braces for rounding safety — it should never bite under the corrected math.

### Patch 3: F36 — `resolve_market` reject empty winning supply

**File:** `programs/barzmarket/src/instructions/resolve_market.rs`

Add `winning_mint` to the `ResolveMarket` accounts struct:

```rust
#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct ResolveMarket<'info> {
    pub oracle: Signer<'info>,
    #[account(seeds = [b"config"], bump = global_state.bump)]
    pub global_state: Account<'info, GlobalState>,
    #[account(mut, seeds = [b"market", market_id.to_le_bytes().as_ref()], bump = market.bump)]
    pub market: Account<'info, Market>,
    /// The mint corresponding to the proposed winning outcome — must have non-zero supply.
    pub winning_mint: Account<'info, Mint>,  // NEW
}
```

In the handler, after validating `params.winning_outcome` is in range:

```rust
require!(
    ctx.accounts.winning_mint.key() == market.outcome_mints[params.winning_outcome as usize],
    BarzError::InvalidOutcome
);
require!(
    ctx.accounts.winning_mint.supply > 0,
    BarzError::NoWinningShares
);
```

Add the new error variant to `errors.rs`:

```rust
#[msg("Cannot resolve market: winning side has zero shares outstanding")]
NoWinningShares,
```

If oracle attempts to resolve to a 0-supply side, the TX reverts. Operator must use `admin_void_market` while the market is `Halted` to refund all positions. The frontend resolution UI should surface this case and recommend voiding instead.

## Pattern-hardening recommendations (low-risk, high-leverage)

These are not strictly blocking but should be bundled with the High patches for the same redeploy:

1. **Length validations on string params (F31, F32):**
   - `create_market`: `require!(params.question.len() <= 200)`, `require!(params.outcomes.iter().all(|o| o.len() <= 50))`, plus oracle_source field bounds.
   - `resolve_market`: `require!(!params.evidence_ipfs.is_empty() && params.evidence_ipfs.len() <= 64)`.
   - Bump `Market::LEN` from 580 to 640 (cheap insurance for fields-near-max combinations going forward).

2. **Reject burn-key configurations (F23):**
   - `update_config`: `require!(oracle != Pubkey::default())` and `require!(treasury != Pubkey::default())`.

3. **Switch defensive `saturating_*` on `pool.reserves` to `checked_*` (F9 follow-on hygiene):**
   - Already covered by Patch 1 for the sub direction; apply to the add direction too.

4. **Add `address = global_state.oracle_authority` constraint on `oracle: Signer` in `resolve_market` (F3):**
   - Replaces the runtime check with a declarative Anchor constraint. Defense-in-depth.

## Operational hardening (no code changes — required pre-launch)

The program's trust model places significant security reliance on key custody and operational discipline. The following are **not patchable in code in this audit's scope**, but they are non-negotiable for a safe launch:

### O1. Multi-sig the `admin` key (Squads or equivalent)

The admin pubkey on `GlobalState` cannot be rotated post-deploy (F22). Compromise or loss is catastrophic. **Set `admin` to a Squads multi-sig PDA** (≥2-of-3 minimum, recommend 3-of-5 for an exchange). The program already accepts any pubkey in `has_one = admin`, so no code change required — only a one-time `initialize` orchestrated through the multi-sig at deploy time. Since the program is already deployed with a specific admin, this requires either (a) a program upgrade adding `transfer_admin`, or (b) accepting the current admin and putting Squads custody around the existing keypair.

### O2. Move `oracle_authority` to multi-sig or HSM

F25 / F30: a single-key oracle is the single most dangerous primitive in this protocol. Compromise can drain a market via wrong-outcome resolution with no on-chain remediation. **Set `oracle_authority` to a multi-sig PDA**, or at minimum to a key whose private material lives in a hardware wallet / HSM, not on the resolution bot's host. This is a one-line `update_config` call by admin.

### O3. Off-chain monitor for `resolve_market` instructions

Subscribe to program logs and alert (Slack / PagerDuty) on every `resolve_market` invocation within 5 seconds of inclusion. Combined with O1/O2, this gives the operator team time to react if an unexpected resolution fires. The race window between a malicious resolution and `claim_payout` becoming callable is small — typically the same block — but human reaction is the last line of defense if all multi-sig keys are independently compromised.

### O4. Operational policy for emergency_refund / admin_void_market

F18, F21: both admin paths to refund have weak/no timelocks. Document an internal process: which on-call operator can sign? What evidence is required to invoke either path? Public communication template for users when a market is voided. The 48h-from-scheduled-halt timelock on `emergency_refund` is functionally a notice period in normal operation — preserve it as policy even where the code permits faster void.

### O5. Initial market sizing caps

For the first 2–4 weeks post-launch, cap `total_volume` per market to a level the team can absorb in a worst-case loss scenario. This reduces the dollar-impact of any unpatched issue (including F9's dilution and F36's lock if Patch 3 is somehow bypassed). Either enforce in the frontend (refuse new bets on markets approaching cap) or via a per-market admin pause if such a feature is added later.

## Frontend mitigations (must-have for launch)

The program assumes the frontend is the primary defense for the next two issues; pure on-chain fixes are deferred to v2.

### FE1. Disable / hide raw outcome-token transfer paths (F37)

Outcome tokens are SPL-transferable, and a user who transfers them out-of-band loses their claim entirely (sender can't burn, recipient has no position). The wallet UX is the only place this can be intercepted before launch:

- The barzmarket UI should never expose a "send tokens" action for outcome tokens.
- Add a banner on the position page: **"Outcome tokens cannot be transferred to other wallets. Transferring will permanently forfeit your claim."**
- If the team controls the wallet integration (Phantom widget, etc.), filter outcome mints out of the visible token list.

### FE2. MEV-aware refund UX during void events (F17 follow-on)

Even with Patch 2 applied, a void event still triggers many concurrent `claim_refund` transactions. The frontend should:

- Auto-submit `claim_refund` for users on the void notification (don't require user action).
- Use a reasonable priority fee tier for `claim_refund` (the patched math removes the unfair advantage of going first, but UX-wise users should not have to bid).
- Display a "your refund will be auto-processed within X minutes" message to suppress user panic.

### FE3. Surface the resolution evidence

`evidence_ipfs` is stored on-chain post-resolution but is just a string (F32, F35). The frontend should:

- Validate that the CID resolves to fetchable IPFS content before displaying "this market resolved YES" to users.
- If evidence is missing or unreachable, display "Resolution evidence not yet available" instead of asserting the outcome.
- Provide a public archive link to the evidence so users can audit the resolution decision.

### FE4. Position cap awareness during volatile markets

The 30%-of-pool cap is computed against `vault + amount_in + virtual_total`. On a fresh market, this caps positions at ~$300 (since virtual_total = $1000). The frontend should display the live cap to users so they understand why a $400 bet might be rejected. Not a security finding; a UX clarity item.

---

# Out of Scope / Future Work

The following classes of issues were noticed during the audit but are out of scope for a Tier 1 self-audit and should be queued for either a professional security audit or post-launch follow-up.

## Economic / market-design attacks

- **MEV beyond claim ordering.** Solana's leader schedule + priority-fee market enables sandwich attacks on `deposit_and_swap` (front-run a known-large bet to extract slippage value). The 2% fee partly compensates and the $100 bet cap limits per-trade MEV, but the curve is publicly readable and the AMM has no commit-reveal pattern.
- **Liquidity manipulation around resolution.** Even with F36 patched, a user near deadline could swap heavily into one outcome to skew the curve right before halt, hoping the other side resolves. Bounded by bet caps but not eliminated.
- **Pool manipulation strategies via the saturating math (F9).** Even after Patch 1, more sophisticated strategies (e.g., chaining many small swaps that don't trip `checked_sub` but still move the curve unfavorably) may exist. A full game-theoretic analysis of the AMM economics is out of scope.
- **Oracle griefing economic model.** A malicious oracle (F30) can choose between *attacking* (resolve wrong outcome → drain) and *griefing* (resolve to a no-supply side once F36 is patched, locking → no, F36 patch blocks this; or refusing to resolve, forcing emergency_refund). Off-chain incentive design (oracle bond, reputation) is out of scope for the program.

## Liquidity and AMM design

- **Virtual offsets vs real liquidity dynamics.** The fixed $1000-equivalent virtual liquidity in `BASE = 1_000_000_000` is a design choice that the audit assumed. Whether this is the right value (for capital efficiency vs price stability) is a market-design question, not a security one.
- **Two-sided liquidity provision.** The program does not allow LPs to deposit USDC purely as liquidity (no `add_liquidity` instruction). The CPMM is fully traded against the virtual offsets and accumulated reserves only. This is a feature decision; the security implications of adding LP support (impermanent loss, withdrawal mid-market) would need their own audit.
- **Multi-outcome markets.** `create_market` enforces `outcomes.len() == 2`. The state structures are sized for binary markets. Extending to 3+ outcomes would require space changes, payout-math changes (multi-way pro-rata is non-trivial), and a re-audit of the AMM's curve.

## Governance / upgrade

- **Program upgrade authority.** The audit did not inspect who holds the program upgrade authority (separate from `admin`). If upgrade authority is a single key, that is the highest-leverage SPOF for the entire protocol. Recommend setting upgrade authority to a multi-sig with longer timelock than admin operations.
- **Buybacks / token economics.** The 0.5% "resolution fee" portion is currently routed to the same `treasury_usdc` as the 1.5% treasury fee (F14). If this is meant to fund decentralized resolution operators or a dispute pool, the routing semantics need to be specified and implemented.

## Items observed but not fully analyzed

- **Realloc / rent dynamics.** All accounts are sized at init time. If the team ever needs to extend a Market account (to support longer evidence, more outcomes, dispute fields), Anchor's `realloc` flow has its own pitfalls that are not covered here.
- **Cross-program-invocation attack surface.** The program calls `anchor_spl::token::{transfer, mint_to, burn}`. These are the standard SPL Token program. If the team ever adds a CPI to a custom external program (e.g., a third-party oracle, a router), every call site would need re-evaluation.
- **Token-2022 vs SPL Token.** The program uses `anchor_spl::token` (legacy SPL Token). Migrating to Token-2022 (for `NonTransferable` per FE1's structural fix, or for transfer hooks) is a forward-looking item.
- **IDL / client-side replay protection.** The audit covered on-chain logic only. The relationship between the published Anchor IDL, the generated TypeScript client, and the user-visible transaction-construction flow was not exercised.
- **Subgraph / off-chain indexer integrity.** F27 (no Anchor events) means the off-chain indexer reconstructs state from instruction inputs. Any divergence between on-chain truth and the indexer's view is a UX concern beyond this audit's scope.
- **Solana fee-payer and transaction-size limits.** Especially relevant for the multi-sig admin paths in O1 — multi-sig transactions are larger and may bump up against Solana's transaction-size limits when combined with the program's existing accounts. Confirm during launch dry-runs.

---

_End of AUDIT_FINDINGS.md_


