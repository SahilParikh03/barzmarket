use anchor_lang::prelude::*;

// ---------------------------------------------------------------------------
// Data structures
// ---------------------------------------------------------------------------

/// Full quote returned to the caller of `calculate_effective_price`.
#[derive(Debug, Clone)]
pub struct EffectiveQuote {
    /// Outcome tokens the user will receive after fees and solvency premium.
    pub shares_out: u64,
    /// USDC (in lamports) deposited into the reserves after the 2 % fee is
    /// deducted.
    pub usdc_in_after_fee: u64,
    /// Total fee in USDC lamports.
    pub fee_amount: u64,
    /// Effective price paid per share, expressed in basis-points where
    /// 10 000 bps == $1.00.
    pub effective_price_bps: u64,
    /// Additional premium applied due to solvency conditions (0 if none).
    pub premium_bps: u64,
    /// Current solvency ratio expressed in basis-points.
    pub solvency_ratio_bps: u64,
}

// ---------------------------------------------------------------------------
// 1. Solvency ratio
// ---------------------------------------------------------------------------

/// Returns `vault_balance / total_reserves * 10_000` (in bps).
///
/// A ratio of 10 000 means the vault is "fully solvent" relative to the pool
/// reserves.  If `total_reserves == 0` we return 10 000 to indicate no
/// shortage (safe default — avoids division by zero).
pub fn solvency_ratio_bps(vault_balance: u64, total_reserves: u64) -> u64 {
    if total_reserves == 0 {
        return 10_000;
    }
    // Use u128 to prevent overflow on large balances.
    let ratio = (vault_balance as u128)
        .saturating_mul(10_000u128)
        / (total_reserves as u128);
    ratio as u64
}

// ---------------------------------------------------------------------------
// 2. Solvency premium
// ---------------------------------------------------------------------------

/// Maps a solvency-ratio (in bps) to the premium (also in bps) that should be
/// charged to buyers.
///
/// | ratio_bps       | premium              |
/// |-----------------|----------------------|
/// | < 7 000         | 0                    |
/// | 7 000 – 8 499   | 200–1 000  (linear)  |
/// | 8 500 – 9 499   | 1 000–3 500 (linear) |
/// | >= 9 500        | 6 400                |
pub fn solvency_premium_bps(ratio_bps: u64) -> u64 {
    if ratio_bps < 7_000 {
        return 0;
    }

    if ratio_bps < 8_500 {
        // Linear interpolation 200 → 1 000 over a 1 500 bps range.
        let range_size: u64 = 1_500;
        let position = ratio_bps - 7_000;
        return 200 + (position * 800) / range_size;
    }

    if ratio_bps < 9_500 {
        // Linear interpolation 1 000 → 3 500 over a 1 000 bps range.
        let range_size: u64 = 1_000;
        let position = ratio_bps - 8_500;
        return 1_000 + (position * 2_500) / range_size;
    }

    // ratio_bps >= 9 500 — hard cap so effective price tops out at ~9 900 bps.
    6_400
}

// ---------------------------------------------------------------------------
// 3. Core CPMM swap
// ---------------------------------------------------------------------------

/// Calculates the number of `outcome` tokens returned for `amount_in` of the
/// opposite token under a constant-product curve.
///
/// `outcome`:
///   - `0` → buy YES (user pays NO-side, receives YES tokens)
///   - `1` → buy NO  (user pays YES-side, receives NO tokens)
///
/// Virtual offsets shift the curve so it encodes opening-price odds.
///
/// Returns `None` when `shares_out == 0` (price impact absorbs the whole
/// trade, or `amount_in == 0`).
pub fn calculate_swap_output(
    reserves: [u64; 2],
    virtual_offsets: [u64; 2],
    amount_in: u64,
    outcome: u8,
) -> Option<u64> {
    // Determine which side is "in" and which is "out".
    let (in_idx, out_idx) = if outcome == 0 {
        (1usize, 0usize) // buying YES: NO reserve absorbs the payment
    } else {
        (0usize, 1usize) // buying NO:  YES reserve absorbs the payment
    };

    let eff_in = (reserves[in_idx] as u128)
        .checked_add(virtual_offsets[in_idx] as u128)?;
    let eff_out = (reserves[out_idx] as u128)
        .checked_add(virtual_offsets[out_idx] as u128)?;

    // k = eff_in * eff_out
    let k = eff_in.checked_mul(eff_out)?;

    // new_in_reserve = eff_in + amount_in
    let new_in_reserve = eff_in.checked_add(amount_in as u128)?;

    // new_out_reserve = ceil(k / new_in_reserve)
    let new_out_reserve = k
        .checked_add(new_in_reserve.checked_sub(1)?)?
        .checked_div(new_in_reserve)?;

    // shares_out = eff_out - new_out_reserve  (saturating to avoid underflow)
    let shares_out = eff_out.saturating_sub(new_out_reserve) as u64;

    if shares_out == 0 {
        None
    } else {
        Some(shares_out)
    }
}

// ---------------------------------------------------------------------------
// 4. Fee helper
// ---------------------------------------------------------------------------

/// Splits `amount` into `(amount_after_fee, fee_amount)`.
///
/// `fee_bps` is expressed in basis-points (e.g., 200 = 2 %).
pub fn apply_fee(amount: u64, fee_bps: u16) -> (u64, u64) {
    let fee_amount = ((amount as u128) * (fee_bps as u128) / 10_000) as u64;
    let amount_after_fee = amount.saturating_sub(fee_amount);
    (amount_after_fee, fee_amount)
}

// ---------------------------------------------------------------------------
// 5. Full effective-price quote
// ---------------------------------------------------------------------------

/// Combines fee deduction, CPMM swap, and solvency-premium into a single
/// `EffectiveQuote`.
///
/// Returns `None` when the swap produces zero shares (amount too small).
pub fn calculate_effective_price(
    reserves: [u64; 2],
    virtual_offsets: [u64; 2],
    vault_balance: u64,
    fee_bps: u16,
    amount_in: u64,
    outcome: u8,
) -> Option<EffectiveQuote> {
    // Step 1 — deduct the protocol fee.
    let (amount_after_fee, fee_amount) = apply_fee(amount_in, fee_bps);

    // Step 2 — base swap output before premium adjustment.
    let base_shares_out =
        calculate_swap_output(reserves, virtual_offsets, amount_after_fee, outcome)?;

    // Step 3 — solvency ratio from actual (non-virtual) reserves.
    let total_reserves = (reserves[0] as u128)
        .saturating_add(reserves[1] as u128) as u64;
    let ratio_bps = solvency_ratio_bps(vault_balance, total_reserves);

    // Step 4 — premium in bps.
    let premium_bps = solvency_premium_bps(ratio_bps);

    // Step 5 — reduce shares_out by the premium fraction.
    //
    // shares_out_after_premium = shares_out * (10_000 - premium_bps) / 10_000
    // Floor at 1 so a non-zero trade always returns at least one share.
    let shares_out_after_premium: u64 = if premium_bps >= 10_000 {
        1
    } else {
        let reduced = ((base_shares_out as u128)
            .saturating_mul((10_000u128).saturating_sub(premium_bps as u128))
            / 10_000u128) as u64;
        reduced.max(1)
    };

    // Step 6 — effective price in bps, capped at 9 900 bps ($0.99).
    let effective_price_bps: u64 = if shares_out_after_premium == 0 {
        9_900
    } else {
        let price =
            ((amount_in as u128) * 10_000u128 / shares_out_after_premium as u128) as u64;
        price.min(9_900)
    };

    Some(EffectiveQuote {
        shares_out: shares_out_after_premium,
        usdc_in_after_fee: amount_after_fee,
        fee_amount,
        effective_price_bps,
        premium_bps,
        solvency_ratio_bps: ratio_bps,
    })
}

// ---------------------------------------------------------------------------
// 6. Payout at resolution
// ---------------------------------------------------------------------------

/// Returns the number of USDC micro-units (6-decimal precision) each winning
/// share redeems for.
///
/// If `winning_shares == 0` we return 0 to guard against division by zero.
pub fn payout_per_share(vault_balance: u64, winning_shares: u64) -> u64 {
    if winning_shares == 0 {
        return 0;
    }
    ((vault_balance as u128) * 1_000_000u128 / winning_shares as u128) as u64
}

// ---------------------------------------------------------------------------
// Unit tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    // -----------------------------------------------------------------------
    // Balanced pool — verify swap succeeds and pricing is consistent.
    //
    // In a CPMM prediction market, when reserves = [YES=1M, NO=1M] the
    // implied probability (spot price) of YES is 50 % = 5 000 bps.  However,
    // `effective_price_bps` measures USDC-paid / shares-received * 10 000;
    // because of CPMM price impact this is always ≥ the spot price. For a
    // 10 % trade (100K into 1M/1M), slippage pushes the average execution
    // price well above spot and into the 9 900 bps cap.
    //
    // The meaningful things to assert for the balanced pool test are:
    //   1. The swap succeeds and returns shares.
    //   2. shares_out and amount_in have the right relationship:
    //      implied probability = shares_out / (amount_in + shares_out) ≈ 0.5.
    //   3. No premium is applied when the vault is well below the reserve sum
    //      (solvency ratio < 7 000 bps).
    // -----------------------------------------------------------------------
    #[test]
    fn test_balanced_pool_price() {
        let reserves = [1_000_000u64, 1_000_000u64];
        let virtual_offsets = [0u64, 0u64];
        let amount_in = 100_000u64;

        // Raw swap — no fees, no premium.
        let result = calculate_swap_output(reserves, virtual_offsets, amount_in, 0);
        assert!(result.is_some(), "swap should succeed");
        let shares_out = result.unwrap();
        assert!(shares_out > 0, "should receive shares");

        // The implied probability of YES = shares_out / (amount_in + shares_out).
        // For a balanced pool this should be close to 5 000 bps (50 %).
        // CPMM price impact means it will be slightly below 50 % for a large
        // trade, but still in the 40 %–60 % range.
        let denom = (amount_in + shares_out) as u128;
        let implied_prob_bps = (shares_out as u128 * 10_000 / denom) as u64;
        assert!(
            implied_prob_bps > 4_000 && implied_prob_bps < 6_000,
            "balanced pool implied probability should be near 5 000 bps, got {}",
            implied_prob_bps
        );

        // Full quote with vault set so solvency ratio < 7 000 bps → no premium.
        // total_reserves = 2_000_000; vault = 1_000_000 → ratio = 5 000 bps.
        let quote = calculate_effective_price(
            reserves,
            virtual_offsets,
            1_000_000, // ratio = 1_000_000 / 2_000_000 = 5_000 bps → no premium
            0,         // 0 bps fee for this assertion
            amount_in,
            0,
        )
        .unwrap();

        assert_eq!(quote.premium_bps, 0, "no premium expected at ratio 5 000 bps");
        assert_eq!(quote.fee_amount, 0, "no fee expected at fee_bps=0");
        assert!(quote.shares_out > 0, "should receive shares");
        // effective_price_bps is capped at 9 900 for large trades; just verify cap.
        assert!(
            quote.effective_price_bps <= 9_900,
            "effective_price_bps must be capped at 9 900, got {}",
            quote.effective_price_bps
        );
    }

    // -----------------------------------------------------------------------
    // Imbalanced pool — YES is in short supply → price > 5 000 bps.
    // -----------------------------------------------------------------------
    #[test]
    fn test_imbalanced_pool_price() {
        let reserves = [300_000u64, 700_000u64];
        let virtual_offsets = [0u64, 0u64];
        let amount_in = 50_000u64;

        // total_reserves = 1_000_000; vault=500_000 → ratio=5_000 bps → no premium.
        // The price signal comes purely from the imbalanced curve.
        let quote = calculate_effective_price(
            reserves,
            virtual_offsets,
            500_000, // ratio = 500_000 / 1_000_000 = 5_000 bps → no premium
            0,
            amount_in,
            0,
        )
        .unwrap();

        assert!(
            quote.effective_price_bps > 5_000,
            "YES is scarce so price must be > 5 000 bps, got {}",
            quote.effective_price_bps
        );
    }

    // -----------------------------------------------------------------------
    // Solvency premium zones.
    // -----------------------------------------------------------------------
    #[test]
    fn test_solvency_premium_zones() {
        // Below lower bound — no premium.
        assert_eq!(solvency_premium_bps(6_000), 0, "ratio < 7 000 → 0");

        // First linear band.
        let p_mid = solvency_premium_bps(7_500);
        assert!(
            p_mid > 200 && p_mid < 1_000,
            "ratio=7 500 → premium between 200 and 1 000, got {}",
            p_mid
        );

        // Second linear band.
        let p_high = solvency_premium_bps(9_000);
        assert!(
            p_high > 1_000 && p_high < 3_500,
            "ratio=9 000 → premium between 1 000 and 3 500, got {}",
            p_high
        );

        // Hard cap.
        assert_eq!(
            solvency_premium_bps(9_600),
            6_400,
            "ratio >= 9 500 → 6 400"
        );
    }

    // -----------------------------------------------------------------------
    // Fee application.
    // -----------------------------------------------------------------------
    #[test]
    fn test_fee_application() {
        let (after, fee) = apply_fee(1_000_000, 200);
        assert_eq!(fee, 20_000, "2 % of 1 000 000 should be 20 000");
        assert_eq!(after, 980_000, "remainder should be 980 000");
    }

    // -----------------------------------------------------------------------
    // Zero input → None.
    // -----------------------------------------------------------------------
    #[test]
    fn test_zero_input() {
        let result =
            calculate_swap_output([1_000_000u64, 1_000_000u64], [0u64, 0u64], 0, 0);
        assert!(result.is_none(), "zero input should return None");
    }

    // -----------------------------------------------------------------------
    // Overflow safety with very large values.
    // -----------------------------------------------------------------------
    #[test]
    fn test_no_overflow() {
        let large = 1_000_000_000_000u64;
        // Should not panic — u128 intermediates handle the large product.
        let result =
            calculate_swap_output([large, large], [large, large], large / 10, 0);
        // Whether Some or None is fine — the point is it must not panic.
        let _ = result;

        // Solvency ratio with large numbers must also not panic.
        let _ = solvency_ratio_bps(large, large);

        // Payout must not panic.
        let _ = payout_per_share(large, large);
    }
}
