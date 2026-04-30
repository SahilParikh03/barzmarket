use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, MintTo, Token, TokenAccount, Transfer};
use crate::state::{GlobalState, Market, AmmPool, UserPosition, MarketPhase};
use crate::errors::BarzError;
use crate::math;

#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct DepositAndSwap<'info> {
    #[account(mut)]
    pub user: Signer<'info>,

    #[account(seeds = [b"config"], bump = global_state.bump)]
    pub global_state: Account<'info, GlobalState>,

    #[account(
        mut,
        seeds = [b"market", market_id.to_le_bytes().as_ref()],
        bump = market.bump,
    )]
    pub market: Account<'info, Market>,

    #[account(
        mut,
        seeds = [b"pool", market_id.to_le_bytes().as_ref()],
        bump = pool.bump,
    )]
    pub pool: Account<'info, AmmPool>,

    /// CHECK: PDA authority for vault and mints
    #[account(
        seeds = [b"vault_authority", market_id.to_le_bytes().as_ref()],
        bump,
    )]
    pub vault_authority: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [b"vault", market_id.to_le_bytes().as_ref()],
        bump = market.vault_bump,
    )]
    pub vault: Account<'info, TokenAccount>,

    #[account(
        init_if_needed,
        payer = user,
        space = UserPosition::LEN,
        seeds = [b"position", user.key().as_ref(), market_id.to_le_bytes().as_ref()],
        bump,
    )]
    pub user_position: Account<'info, UserPosition>,

    /// User's USDC token account (source of funds)
    #[account(
        mut,
        constraint = user_usdc.owner == user.key(),
        constraint = user_usdc.mint == vault.mint,
    )]
    pub user_usdc: Account<'info, TokenAccount>,

    /// User's outcome token account (receives minted tokens)
    /// Must be for the correct outcome mint
    #[account(
        mut,
        constraint = user_outcome_tokens.owner == user.key(),
    )]
    pub user_outcome_tokens: Account<'info, TokenAccount>,

    /// The outcome mint (YES or NO) — must match market.outcome_mints[outcome]
    #[account(mut)]
    pub outcome_mint: Account<'info, Mint>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn deposit_and_swap(
    ctx: Context<DepositAndSwap>,
    market_id: u64,
    outcome: u8,
    usdc_amount: u64,   // in USDC micro-lamports (6 decimals), e.g. 10_000_000 = $10
    min_shares_out: u64, // slippage protection (0 = no slippage check)
) -> Result<()> {
    // --- Validations ---
    require!(!ctx.accounts.global_state.paused, BarzError::ProgramPaused);
    require!(ctx.accounts.market.phase == MarketPhase::Active, BarzError::MarketNotActive);

    // Validate outcome index
    let num_outcomes = ctx.accounts.market.outcomes.len();
    require!((outcome as usize) < num_outcomes, BarzError::InvalidOutcome);

    // Verify the outcome_mint matches market's stored mint for this outcome
    require!(
        ctx.accounts.outcome_mint.key() == ctx.accounts.market.outcome_mints[outcome as usize],
        BarzError::InvalidOutcome
    );

    // Bet cap: $100 per user per market (cost_basis + new amount <= 100_000_000)
    const MAX_BET: u64 = 100_000_000; // $100 with 6 decimal places
    let new_cost_basis = ctx.accounts.user_position.cost_basis
        .checked_add(usdc_amount)
        .ok_or(BarzError::Overflow)?;
    require!(new_cost_basis <= MAX_BET, BarzError::BetCapExceeded);

    // --- Fee calculation ---
    let fee_bps = ctx.accounts.pool.fee_bps;
    let (amount_after_fee, fee_amount) = math::apply_fee(usdc_amount, fee_bps);

    // --- Solvency premium and swap calculation ---
    let vault_balance = ctx.accounts.vault.amount;
    let pool = &ctx.accounts.pool;

    let quote = math::calculate_effective_price(
        pool.reserves,
        pool.virtual_offsets,
        vault_balance,
        fee_bps,
        usdc_amount,
        outcome,
    ).ok_or(BarzError::InsufficientShares)?;

    let shares_out = quote.shares_out;

    // Slippage check
    if min_shares_out > 0 {
        require!(shares_out >= min_shares_out, BarzError::SlippageExceeded);
    }

    // Position cap: user's total cost_basis cannot exceed 30% of effective pool value
    // Include virtual offsets so fresh markets (vault=0) allow initial bets
    let virtual_total = (pool.virtual_offsets[0] as u128)
        .saturating_add(pool.virtual_offsets[1] as u128);
    let total_pool_value = (vault_balance as u128)
        .saturating_add(usdc_amount as u128)
        .saturating_add(virtual_total);
    let max_position = (total_pool_value * 30 / 100) as u64;
    require!(new_cost_basis <= max_position, BarzError::PositionCapExceeded);

    // --- Transfer USDC from user to vault ---
    let transfer_ctx = CpiContext::new(
        ctx.accounts.token_program.to_account_info(),
        Transfer {
            from: ctx.accounts.user_usdc.to_account_info(),
            to: ctx.accounts.vault.to_account_info(),
            authority: ctx.accounts.user.to_account_info(),
        },
    );
    token::transfer(transfer_ctx, usdc_amount)?;

    // --- Mint outcome tokens to user ---
    let market_id_bytes = market_id.to_le_bytes();
    let vault_authority_seeds: &[&[u8]] = &[
        b"vault_authority",
        market_id_bytes.as_ref(),
        &[ctx.bumps.vault_authority],
    ];
    let signer_seeds = &[vault_authority_seeds];

    let mint_ctx = CpiContext::new_with_signer(
        ctx.accounts.token_program.to_account_info(),
        MintTo {
            mint: ctx.accounts.outcome_mint.to_account_info(),
            to: ctx.accounts.user_outcome_tokens.to_account_info(),
            authority: ctx.accounts.vault_authority.to_account_info(),
        },
        signer_seeds,
    );
    token::mint_to(mint_ctx, shares_out)?;

    // --- Update pool state ---
    let pool = &mut ctx.accounts.pool;
    pool.reserves[outcome as usize] = pool.reserves[outcome as usize]
        .checked_add(amount_after_fee)
        .ok_or(BarzError::Overflow)?;

    // Split fees: 75% to treasury (1.5% of total), 25% to resolution fund (0.5% of total)
    let treasury_fee = (fee_amount as u128 * 150 / 200) as u64; // 75% of fee = 1.5%
    let resolution_fee = fee_amount.checked_sub(treasury_fee).ok_or(BarzError::Overflow)?;  // 25% of fee = 0.5%
    pool.total_fees_collected = pool.total_fees_collected.saturating_add(fee_amount);
    pool.total_fees_treasury = pool.total_fees_treasury.saturating_add(treasury_fee);
    pool.total_fees_resolution = pool.total_fees_resolution.saturating_add(resolution_fee);

    // --- Update user position ---
    let position = &mut ctx.accounts.user_position;
    if position.user == Pubkey::default() {
        // First time — initialize position
        position.user = ctx.accounts.user.key();
        position.market = ctx.accounts.market.key();
        position.shares = [0u64; 2];
        position.cost_basis = 0;
        position.last_trade_slot = 0;
        position.claimed = false;
        position.bump = ctx.bumps.user_position;
    }

    position.shares[outcome as usize] = position.shares[outcome as usize]
        .checked_add(shares_out)
        .ok_or(BarzError::Overflow)?;
    position.cost_basis = new_cost_basis;
    position.last_trade_slot = Clock::get()?.slot;

    // --- Update market volume ---
    let market = &mut ctx.accounts.market;
    market.total_volume = market.total_volume.saturating_add(usdc_amount);

    Ok(())
}
