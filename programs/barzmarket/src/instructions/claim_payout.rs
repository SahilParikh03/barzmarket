use anchor_lang::prelude::*;
use anchor_spl::token::{self, Burn, Mint, Token, TokenAccount, Transfer};
use crate::state::{GlobalState, Market, AmmPool, UserPosition, MarketPhase};
use crate::errors::BarzError;
use crate::math;

#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct ClaimPayout<'info> {
    #[account(mut)]
    pub user: Signer<'info>,

    #[account(seeds = [b"config"], bump = global_state.bump)]
    pub global_state: Account<'info, GlobalState>,

    #[account(
        seeds = [b"market", market_id.to_le_bytes().as_ref()],
        bump = market.bump,
    )]
    pub market: Account<'info, Market>,

    #[account(
        seeds = [b"pool", market_id.to_le_bytes().as_ref()],
        bump = pool.bump,
    )]
    pub pool: Account<'info, AmmPool>,

    /// CHECK: PDA authority for vault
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
        mut,
        seeds = [b"position", user.key().as_ref(), market_id.to_le_bytes().as_ref()],
        bump = user_position.bump,
        constraint = user_position.user == user.key() @ BarzError::Unauthorized,
    )]
    pub user_position: Account<'info, UserPosition>,

    /// User's USDC account (receives payout)
    #[account(
        mut,
        constraint = user_usdc.owner == user.key(),
        constraint = user_usdc.mint == vault.mint,
    )]
    pub user_usdc: Account<'info, TokenAccount>,

    /// The winning outcome token mint
    #[account(mut)]
    pub winning_mint: Account<'info, Mint>,

    /// User's winning outcome token account (tokens to burn)
    #[account(
        mut,
        constraint = user_winning_tokens.owner == user.key(),
    )]
    pub user_winning_tokens: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

pub fn claim_payout(ctx: Context<ClaimPayout>, market_id: u64) -> Result<()> {
    require!(ctx.accounts.market.phase == MarketPhase::Resolved, BarzError::MarketNotResolved);

    let position = &ctx.accounts.user_position;
    require!(!position.claimed, BarzError::AlreadyClaimed);

    let winning_outcome = ctx.accounts.market.winning_outcome
        .ok_or(BarzError::MarketNotResolved)?;

    // Verify the winning_mint matches the market's winning outcome mint
    require!(
        ctx.accounts.winning_mint.key() == ctx.accounts.market.outcome_mints[winning_outcome as usize],
        BarzError::InvalidOutcome
    );

    let winning_shares = position.shares[winning_outcome as usize];

    // Calculate payout.
    // Total supply of winning tokens = winning_mint.supply (all minted shares).
    let total_winning_supply = ctx.accounts.winning_mint.supply;
    require!(total_winning_supply > 0, BarzError::NothingToClaim);

    let vault_balance = ctx.accounts.vault.amount;
    let pool = &ctx.accounts.pool;
    let reserved_fees = pool.total_fees_treasury
        .checked_add(pool.total_fees_resolution)
        .ok_or(BarzError::Overflow)?;
    let distributable = vault_balance.checked_sub(reserved_fees).ok_or(BarzError::InsufficientVault)?;
    let payout = math::payout_per_share(distributable, total_winning_supply);

    // user_payout = winning_shares * payout_per_share / 1_000_000 (6-decimal precision)
    let user_payout = (winning_shares as u128)
        .checked_mul(payout as u128)
        .ok_or(BarzError::Overflow)?
        .checked_div(1_000_000)
        .ok_or(BarzError::Overflow)? as u64;

    // Burn winning tokens (only if the user holds any)
    if winning_shares > 0 {
        let burn_ctx = CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Burn {
                mint: ctx.accounts.winning_mint.to_account_info(),
                from: ctx.accounts.user_winning_tokens.to_account_info(),
                authority: ctx.accounts.user.to_account_info(),
            },
        );
        token::burn(burn_ctx, winning_shares)?;
    }

    // Transfer USDC payout from vault to user (only if they have winning shares)
    if user_payout > 0 {
        let market_id_bytes = market_id.to_le_bytes();
        let vault_authority_seeds: &[&[u8]] = &[
            b"vault_authority",
            market_id_bytes.as_ref(),
            &[ctx.bumps.vault_authority],
        ];
        let signer_seeds = &[vault_authority_seeds];

        let transfer_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.vault.to_account_info(),
                to: ctx.accounts.user_usdc.to_account_info(),
                authority: ctx.accounts.vault_authority.to_account_info(),
            },
            signer_seeds,
        );
        token::transfer(transfer_ctx, user_payout)?;
    }

    // Mark position as claimed and zero out shares
    let position = &mut ctx.accounts.user_position;
    position.payout_received = user_payout;
    position.claimed = true;
    position.shares = [0u64; 2];

    Ok(())
}
