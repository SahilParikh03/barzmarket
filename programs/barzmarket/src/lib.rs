use anchor_lang::prelude::*;

pub mod errors;
pub mod instructions;
pub mod math;
pub mod state;

use instructions::*;
use state::GlobalState;

declare_id!("Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ");

#[program]
pub mod barzmarket {
    use super::*;

    /// Initialize the global program configuration. Call once after deployment.
    pub fn initialize(ctx: Context<Initialize>, fee_bps: u16, oracle_authority: Pubkey, platform_treasury: Pubkey) -> Result<()> {
        let gs = &mut ctx.accounts.global_state;
        gs.admin = ctx.accounts.admin.key();
        gs.fee_bps = fee_bps;
        gs.oracle_authority = oracle_authority;
        gs.platform_treasury = platform_treasury;
        gs.paused = false;
        gs.bump = ctx.bumps.global_state;
        Ok(())
    }

    pub fn create_market(ctx: Context<CreateMarket>, market_id: u64, params: CreateMarketParams) -> Result<()> {
        instructions::create_market::create_market(ctx, market_id, params)
    }

    pub fn update_market_phase(ctx: Context<UpdateMarketPhase>, market_id: u64) -> Result<()> {
        instructions::update_phase::update_market_phase(ctx, market_id)
    }

    pub fn resolve_market(ctx: Context<ResolveMarket>, market_id: u64, params: ResolveMarketParams) -> Result<()> {
        instructions::resolve_market::resolve_market(ctx, market_id, params)
    }

    pub fn deposit_and_swap(ctx: Context<DepositAndSwap>, market_id: u64, outcome: u8, usdc_amount: u64, min_shares_out: u64) -> Result<()> {
        instructions::deposit_and_swap::deposit_and_swap(ctx, market_id, outcome, usdc_amount, min_shares_out)
    }

    pub fn swap(ctx: Context<Swap>, market_id: u64, outcome_in: u8, amount_in: u64, min_out: u64) -> Result<()> {
        instructions::swap::swap(ctx, market_id, outcome_in, amount_in, min_out)
    }

    pub fn claim_payout(ctx: Context<ClaimPayout>, market_id: u64) -> Result<()> {
        instructions::claim_payout::claim_payout(ctx, market_id)
    }

    pub fn update_config(ctx: Context<UpdateConfig>, params: UpdateConfigParams) -> Result<()> {
        instructions::update_config::update_config(ctx, params)
    }

    pub fn emergency_refund(ctx: Context<EmergencyRefund>, market_id: u64) -> Result<()> {
        instructions::emergency_refund::emergency_refund(ctx, market_id)
    }

    pub fn claim_refund(ctx: Context<ClaimRefund>, market_id: u64) -> Result<()> {
        instructions::claim_refund::claim_refund(ctx, market_id)
    }

    pub fn admin_void_market(ctx: Context<AdminVoidMarket>, market_id: u64, reason: String) -> Result<()> {
        instructions::admin_void_market::admin_void_market(ctx, market_id, reason)
    }

    pub fn withdraw_fees(ctx: Context<WithdrawFees>, market_id: u64) -> Result<()> {
        instructions::withdraw_fees::withdraw_fees(ctx, market_id)
    }
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        init,
        payer = admin,
        space = GlobalState::LEN,
        seeds = [b"config"],
        bump,
    )]
    pub global_state: Account<'info, GlobalState>,

    pub system_program: Program<'info, System>,
}
