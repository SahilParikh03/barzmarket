use anchor_lang::prelude::*;
use anchor_spl::token::Mint;
use crate::state::{GlobalState, Market, MarketPhase};
use crate::errors::BarzError;

#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct ResolveMarket<'info> {
    pub oracle: Signer<'info>,

    #[account(
        seeds = [b"config"],
        bump = global_state.bump,
    )]
    pub global_state: Account<'info, GlobalState>,

    #[account(
        mut,
        seeds = [b"market", market_id.to_le_bytes().as_ref()],
        bump = market.bump,
    )]
    pub market: Account<'info, Market>,

    /// The winning outcome token mint. Verified at runtime against
    /// market.outcome_mints[winning_outcome] in the handler.
    pub winning_mint: Account<'info, Mint>,
}

#[derive(AnchorSerialize, AnchorDeserialize)]
pub struct ResolveMarketParams {
    pub market_id: u64,
    pub winning_outcome: u8,       // 0 = YES wins, 1 = NO wins
    pub evidence_ipfs: String,     // IPFS CID of evidence JSON
    // Echo of oracle source — must match market's stored source
    pub chart_region: String,
    pub chart_frequency: String,
    pub chart_date: String,
    pub chart_category: String,
}

pub fn resolve_market(
    ctx: Context<ResolveMarket>,
    _market_id: u64,
    params: ResolveMarketParams,
) -> Result<()> {
    // Verify the signer is the registered oracle authority
    require!(
        ctx.accounts.oracle.key() == ctx.accounts.global_state.oracle_authority,
        BarzError::UnauthorizedOracle
    );

    let market = &mut ctx.accounts.market;
    let clock = Clock::get()?;

    // Market must be in Halted phase before resolution
    require!(market.phase == MarketPhase::Halted, BarzError::MarketNotHalted);

    // Resolution deadline must have passed
    require!(
        clock.unix_timestamp >= market.resolution_deadline,
        BarzError::InvalidPhaseTransition
    );

    // Guard against resolving an already-resolved market
    require!(market.winning_outcome.is_none(), BarzError::MarketAlreadyResolved);

    // All four oracle source fields must exactly match what was stored at market creation
    let source = &market.oracle_source;
    require!(
        params.chart_region == source.chart_region
            && params.chart_frequency == source.chart_frequency
            && params.chart_date == source.chart_date
            && params.chart_category == source.chart_category,
        BarzError::OracleSourceMismatch
    );

    // Winning outcome index must be a valid index into the outcomes vec
    require!(
        (params.winning_outcome as usize) < market.outcomes.len(),
        BarzError::InvalidOutcome
    );

    // The supplied winning_mint must match the market's recorded mint for that outcome
    require!(
        ctx.accounts.winning_mint.key() == market.outcome_mints[params.winning_outcome as usize],
        BarzError::InvalidOutcome
    );

    // Reject resolving against a side with zero shares minted — would permanently lock the vault
    require!(
        ctx.accounts.winning_mint.supply > 0,
        BarzError::NoWinningShares
    );

    // Transition the market to Resolved
    market.winning_outcome = Some(params.winning_outcome);
    market.resolution_evidence_ipfs = Some(params.evidence_ipfs);
    market.phase = MarketPhase::Resolved;

    Ok(())
}
