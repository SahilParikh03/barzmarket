use anchor_lang::prelude::*;
use crate::state::{Market, MarketPhase};
use crate::errors::BarzError;

#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct UpdateMarketPhase<'info> {
    #[account(
        mut,
        seeds = [b"market", market_id.to_le_bytes().as_ref()],
        bump = market.bump,
    )]
    pub market: Account<'info, Market>,
    // No signer required — permissionless crank
}

pub fn update_market_phase(ctx: Context<UpdateMarketPhase>, market_id: u64) -> Result<()> {
    let market = &mut ctx.accounts.market;
    let clock = Clock::get()?;

    match market.phase {
        MarketPhase::Active => {
            // Transition to Halted when within trading_halt_offset of deadline
            let halt_time = market.resolution_deadline
                .checked_sub(market.trading_halt_offset)
                .ok_or(BarzError::Overflow)?;
            require!(
                clock.unix_timestamp >= halt_time,
                BarzError::InvalidPhaseTransition
            );
            market.phase = MarketPhase::Halted;
            Ok(())
        }
        _ => {
            // Cannot crank-transition from Halted, Resolved, or Refunded
            err!(BarzError::InvalidPhaseTransition)
        }
    }
}
