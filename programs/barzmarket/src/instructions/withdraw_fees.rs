use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};
use crate::state::{GlobalState, Market, AmmPool};
use crate::errors::BarzError;

#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct WithdrawFees<'info> {
    pub admin: Signer<'info>,

    #[account(
        seeds = [b"config"],
        bump = global_state.bump,
        has_one = admin @ BarzError::Unauthorized,
    )]
    pub global_state: Account<'info, GlobalState>,

    #[account(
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

    /// Destination USDC token account. Must be owned by the configured
    /// platform_treasury and use the same mint as the vault.
    #[account(
        mut,
        constraint = treasury_usdc.owner == global_state.platform_treasury @ BarzError::Unauthorized,
        constraint = treasury_usdc.mint == vault.mint @ BarzError::Unauthorized,
    )]
    pub treasury_usdc: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

pub fn withdraw_fees(ctx: Context<WithdrawFees>, market_id: u64) -> Result<()> {
    let pool = &ctx.accounts.pool;
    let withdrawable = pool.total_fees_treasury
        .checked_add(pool.total_fees_resolution)
        .ok_or(BarzError::Overflow)?;

    require!(withdrawable > 0, BarzError::NothingToWithdraw);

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
            to: ctx.accounts.treasury_usdc.to_account_info(),
            authority: ctx.accounts.vault_authority.to_account_info(),
        },
        signer_seeds,
    );
    token::transfer(transfer_ctx, withdrawable)?;

    let pool = &mut ctx.accounts.pool;
    pool.total_fees_treasury = 0;
    pool.total_fees_resolution = 0;

    Ok(())
}
