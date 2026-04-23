use anchor_lang::prelude::*;
use crate::state::{GlobalState, Market, MarketPhase};
use crate::errors::BarzError;

#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct AdminVoidMarket<'info> {
    pub admin: Signer<'info>,

    #[account(
        seeds = [b"config"],
        bump = global_state.bump,
        has_one = admin @ BarzError::Unauthorized,
    )]
    pub global_state: Account<'info, GlobalState>,

    #[account(
        mut,
        seeds = [b"market", market_id.to_le_bytes().as_ref()],
        bump = market.bump,
    )]
    pub market: Account<'info, Market>,
}

pub fn admin_void_market(ctx: Context<AdminVoidMarket>, _market_id: u64, reason: String) -> Result<()> {
    require!(reason.len() <= 200, BarzError::VoidReasonTooLong);

    let market = &mut ctx.accounts.market;

    require!(
        market.phase == MarketPhase::Active || market.phase == MarketPhase::Halted,
        BarzError::MarketNotVoidable
    );

    market.phase = MarketPhase::Refunded;

    msg!("Market voided by admin. Reason: {}", reason);

    Ok(())
}
