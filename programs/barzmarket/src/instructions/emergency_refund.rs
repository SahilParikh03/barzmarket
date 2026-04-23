use anchor_lang::prelude::*;
use crate::state::{GlobalState, Market, MarketPhase};
use crate::errors::BarzError;

const EMERGENCY_TIMELOCK_SECONDS: i64 = 48 * 3600; // 48 hours

#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct EmergencyRefund<'info> {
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

pub fn emergency_refund(ctx: Context<EmergencyRefund>, _market_id: u64) -> Result<()> {
    let market = &mut ctx.accounts.market;
    let clock = Clock::get()?;

    // Can only be called on Halted markets
    require!(market.phase == MarketPhase::Halted, BarzError::MarketNotHalted);

    // Timelock: market must have been halted for at least 48h
    // We use resolution_deadline as the reference point: halt happens at deadline - halt_offset
    // So halt time ≈ resolution_deadline - trading_halt_offset
    let halt_time = market.resolution_deadline
        .checked_sub(market.trading_halt_offset)
        .ok_or(BarzError::Overflow)?;
    let required_time = halt_time
        .checked_add(EMERGENCY_TIMELOCK_SECONDS)
        .ok_or(BarzError::Overflow)?;

    require!(
        clock.unix_timestamp >= required_time,
        BarzError::EmergencyRefundTooEarly
    );

    market.phase = MarketPhase::Refunded;

    Ok(())
}
