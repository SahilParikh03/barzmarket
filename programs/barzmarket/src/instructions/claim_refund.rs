use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};
use crate::state::{Market, AmmPool, UserPosition, MarketPhase};
use crate::errors::BarzError;

#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct ClaimRefund<'info> {
    #[account(mut)]
    pub user: Signer<'info>,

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

    #[account(
        mut,
        constraint = user_usdc.owner == user.key(),
        constraint = user_usdc.mint == vault.mint,
    )]
    pub user_usdc: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

pub fn claim_refund(ctx: Context<ClaimRefund>, market_id: u64) -> Result<()> {
    require!(ctx.accounts.market.phase == MarketPhase::Refunded, BarzError::InvalidPhaseTransition);

    let position = &ctx.accounts.user_position;
    require!(!position.claimed, BarzError::AlreadyClaimed);

    // Refund = user's cost_basis net of pool fee, independent of vault state and claim order.
    let pool = &ctx.accounts.pool;
    let fee_bps = pool.fee_bps as u128;
    let refund_amount: u64 = (position.cost_basis as u128)
        .checked_mul(10_000u128 - fee_bps).ok_or(BarzError::Overflow)?
        .checked_div(10_000u128).ok_or(BarzError::Overflow)?
        .try_into().map_err(|_| BarzError::Overflow)?;

    if refund_amount > 0 {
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
        token::transfer(transfer_ctx, refund_amount)?;
    }

    let position = &mut ctx.accounts.user_position;
    position.claimed = true;
    position.cost_basis = 0;
    position.shares = [0u64; 2];

    Ok(())
}
