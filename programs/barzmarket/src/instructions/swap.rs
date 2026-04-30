use anchor_lang::prelude::*;
use anchor_spl::token::{self, Burn, Mint, MintTo, Token, TokenAccount};
use crate::state::{GlobalState, Market, AmmPool, UserPosition, MarketPhase};
use crate::errors::BarzError;
use crate::math;

#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct Swap<'info> {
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
        seeds = [b"position", user.key().as_ref(), market_id.to_le_bytes().as_ref()],
        bump = user_position.bump,
    )]
    pub user_position: Account<'info, UserPosition>,

    /// User's source outcome token account (tokens to burn)
    #[account(
        mut,
        constraint = user_tokens_in.owner == user.key(),
    )]
    pub user_tokens_in: Account<'info, TokenAccount>,

    /// User's destination outcome token account (tokens to receive)
    #[account(
        mut,
        constraint = user_tokens_out.owner == user.key(),
    )]
    pub user_tokens_out: Account<'info, TokenAccount>,

    /// The outcome mint to burn from (source side)
    #[account(mut)]
    pub mint_in: Account<'info, Mint>,

    /// The outcome mint to mint into (destination side)
    #[account(mut)]
    pub mint_out: Account<'info, Mint>,

    pub token_program: Program<'info, Token>,
}

pub fn swap(
    ctx: Context<Swap>,
    market_id: u64,
    outcome_in: u8,   // 0=YES selling, 1=NO selling
    amount_in: u64,   // shares to sell
    min_out: u64,     // minimum shares to receive (slippage protection)
) -> Result<()> {
    require!(!ctx.accounts.global_state.paused, BarzError::ProgramPaused);
    require!(ctx.accounts.market.phase == MarketPhase::Active, BarzError::MarketNotActive);

    let num_outcomes = ctx.accounts.market.outcomes.len();
    require!((outcome_in as usize) < num_outcomes, BarzError::InvalidOutcome);

    let outcome_out = 1 - outcome_in; // binary market: 0 <-> 1

    // Verify mints match market's stored mints
    require!(
        ctx.accounts.mint_in.key() == ctx.accounts.market.outcome_mints[outcome_in as usize],
        BarzError::InvalidOutcome
    );
    require!(
        ctx.accounts.mint_out.key() == ctx.accounts.market.outcome_mints[outcome_out as usize],
        BarzError::InvalidOutcome
    );

    // User must have enough shares to sell
    require!(
        ctx.accounts.user_position.shares[outcome_in as usize] >= amount_in,
        BarzError::InsufficientShares
    );

    // Calculate how many output tokens the user gets.
    // Selling outcome_in: we treat amount_in as the "payment" going into the
    // pool on the outcome_in side, so we buy outcome_out via the CPMM.
    let pool = &ctx.accounts.pool;
    let shares_out = math::calculate_swap_output(
        pool.reserves,
        pool.virtual_offsets,
        amount_in,
        outcome_out, // buying the other side
    )
    .ok_or(BarzError::InsufficientShares)?;

    // Apply fee on the output
    let (shares_out_after_fee, _fee) = math::apply_fee(shares_out, pool.fee_bps);

    if min_out > 0 {
        require!(shares_out_after_fee >= min_out, BarzError::SlippageExceeded);
    }

    // --- Burn input tokens (user burns their own tokens) ---
    let burn_ctx = CpiContext::new(
        ctx.accounts.token_program.to_account_info(),
        Burn {
            mint: ctx.accounts.mint_in.to_account_info(),
            from: ctx.accounts.user_tokens_in.to_account_info(),
            authority: ctx.accounts.user.to_account_info(),
        },
    );
    token::burn(burn_ctx, amount_in)?;

    // --- Mint output tokens to user ---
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
            mint: ctx.accounts.mint_out.to_account_info(),
            to: ctx.accounts.user_tokens_out.to_account_info(),
            authority: ctx.accounts.vault_authority.to_account_info(),
        },
        signer_seeds,
    );
    token::mint_to(mint_ctx, shares_out_after_fee)?;

    // --- Update pool reserves ---
    let pool = &mut ctx.accounts.pool;
    // Selling outcome_in: increase that reserve (tokens coming back to pool)
    pool.reserves[outcome_in as usize] = pool.reserves[outcome_in as usize]
        .saturating_add(amount_in);
    // Buying outcome_out: decrease that reserve (tokens leaving pool)
    pool.reserves[outcome_out as usize] = pool.reserves[outcome_out as usize]
        .checked_sub(shares_out_after_fee)
        .ok_or(BarzError::InsufficientShares)?;

    // --- Update user position ---
    let position = &mut ctx.accounts.user_position;
    position.shares[outcome_in as usize] = position.shares[outcome_in as usize]
        .checked_sub(amount_in)
        .ok_or(BarzError::InsufficientShares)?;
    position.shares[outcome_out as usize] = position.shares[outcome_out as usize]
        .saturating_add(shares_out_after_fee);
    position.last_trade_slot = Clock::get()?.slot;

    // Update market volume
    let market = &mut ctx.accounts.market;
    market.total_volume = market.total_volume.saturating_add(amount_in);

    Ok(())
}
