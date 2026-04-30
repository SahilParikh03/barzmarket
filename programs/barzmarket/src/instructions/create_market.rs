use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};
use crate::state::{GlobalState, Market, AmmPool, MarketPhase, OracleSource};
use crate::errors::BarzError;

#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct CreateMarket<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        seeds = [b"config"],
        bump = global_state.bump,
        has_one = admin @ BarzError::Unauthorized,
    )]
    pub global_state: Account<'info, GlobalState>,

    #[account(
        init,
        payer = admin,
        space = Market::LEN,
        seeds = [b"market", market_id.to_le_bytes().as_ref()],
        bump,
    )]
    pub market: Account<'info, Market>,

    #[account(
        init,
        payer = admin,
        space = AmmPool::LEN,
        seeds = [b"pool", market_id.to_le_bytes().as_ref()],
        bump,
    )]
    pub pool: Account<'info, AmmPool>,

    /// CHECK: PDA that will be the authority for the vault token account
    #[account(
        seeds = [b"vault_authority", market_id.to_le_bytes().as_ref()],
        bump,
    )]
    pub vault_authority: UncheckedAccount<'info>,

    #[account(
        init,
        payer = admin,
        token::mint = usdc_mint,
        token::authority = vault_authority,
        seeds = [b"vault", market_id.to_le_bytes().as_ref()],
        bump,
    )]
    pub vault: Account<'info, TokenAccount>,

    /// The USDC mint (passed in — program doesn't hardcode it for flexibility)
    pub usdc_mint: Account<'info, Mint>,

    /// YES outcome token mint
    #[account(
        init,
        payer = admin,
        mint::decimals = 6,
        mint::authority = vault_authority,
        seeds = [b"yes_mint", market_id.to_le_bytes().as_ref()],
        bump,
    )]
    pub yes_mint: Account<'info, Mint>,

    /// NO outcome token mint
    #[account(
        init,
        payer = admin,
        mint::decimals = 6,
        mint::authority = vault_authority,
        seeds = [b"no_mint", market_id.to_le_bytes().as_ref()],
        bump,
    )]
    pub no_mint: Account<'info, Mint>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

#[derive(AnchorSerialize, AnchorDeserialize)]
pub struct CreateMarketParams {
    pub question: String,
    pub outcomes: Vec<String>,      // exactly 2 items: ["YES", "NO"] or custom labels
    pub oracle_source: OracleSource,
    pub resolution_deadline: i64,
    pub trading_halt_offset: i64,   // seconds before deadline to halt (default: 3600)
    pub yes_price_bps: u16,         // opening price for YES in bps (e.g. 4500 = $0.45)
}

pub fn create_market(
    ctx: Context<CreateMarket>,
    market_id: u64,
    params: CreateMarketParams,
) -> Result<()> {
    // Validate global state
    require!(!ctx.accounts.global_state.paused, BarzError::ProgramPaused);

    // Validate outcomes: must have exactly 2 entries
    require!(params.outcomes.len() == 2, BarzError::InvalidOutcome);

    // Validate string lengths fit Market::LEN allocation. Bounds match the
    // per-field byte budgets documented in state/market.rs:
    //   question        4 + 200
    //   each outcome    4 + 50
    //   chart_region    4 + 4
    //   chart_frequency 4 + 8
    //   chart_date      4 + 12
    //   chart_category  4 + 8
    require!(params.question.len() <= 200, BarzError::StringTooLong);
    for outcome in params.outcomes.iter() {
        require!(outcome.len() <= 50, BarzError::StringTooLong);
    }
    require!(params.oracle_source.chart_region.len() <= 4, BarzError::StringTooLong);
    require!(params.oracle_source.chart_frequency.len() <= 8, BarzError::StringTooLong);
    require!(params.oracle_source.chart_date.len() <= 12, BarzError::StringTooLong);
    require!(params.oracle_source.chart_category.len() <= 8, BarzError::StringTooLong);

    // Validate yes_price_bps: must be strictly between 0 and 10000 (exclusive)
    require!(
        params.yes_price_bps > 0 && params.yes_price_bps < 10000,
        BarzError::InvalidOutcome
    );

    // Validate resolution deadline is in the future
    let clock = Clock::get()?;
    require!(
        params.resolution_deadline > clock.unix_timestamp,
        BarzError::InvalidPhaseTransition
    );

    // Capture the market's Pubkey before taking a mutable borrow of the account,
    // to avoid conflicting borrows later when initializing the pool.
    let market_key = ctx.accounts.market.key();

    // -----------------------------------------------------------------------
    // Initialize Market account
    // -----------------------------------------------------------------------
    let market = &mut ctx.accounts.market;
    market.authority = ctx.accounts.admin.key();
    market.market_id = market_id;
    market.question = params.question;
    market.outcomes = params.outcomes;
    market.outcome_mints = vec![
        ctx.accounts.yes_mint.key(),
        ctx.accounts.no_mint.key(),
    ];
    market.oracle_source = params.oracle_source;
    market.resolution_deadline = params.resolution_deadline;
    market.trading_halt_offset = params.trading_halt_offset;
    market.phase = MarketPhase::Active;
    market.winning_outcome = None;
    market.resolution_evidence_ipfs = None;
    market.total_volume = 0;
    market.created_at = clock.unix_timestamp;
    market.bump = ctx.bumps.market;
    market.pool_bump = ctx.bumps.pool;
    market.vault_bump = ctx.bumps.vault;

    // -----------------------------------------------------------------------
    // Initialize AmmPool account with opening odds via virtual offsets
    //
    // The CPMM price formula used here is:
    //   price_of_yes = no_offset / (yes_offset + no_offset)
    //
    // Solving for virtual offsets given a target YES price P (in bps / 10000):
    //   yes_offset = BASE * (10000 - yes_price_bps) / 10000
    //   no_offset  = BASE * yes_price_bps            / 10000
    //
    // Example: yes_price_bps = 4500 (45 cents)
    //   yes_offset = 1_000_000_000 * 5500 / 10000 = 550_000_000
    //   no_offset  = 1_000_000_000 * 4500 / 10000 = 450_000_000
    //   price_of_yes = 450_000_000 / (550_000_000 + 450_000_000) = 0.45  ✓
    // -----------------------------------------------------------------------
    let base: u64 = 1_000_000_000; // 1 billion base units

    let yes_offset = base
        .checked_mul((10000u64 - params.yes_price_bps as u64))
        .ok_or(BarzError::Overflow)?
        .checked_div(10000)
        .ok_or(BarzError::Overflow)?;

    let no_offset = base
        .checked_mul(params.yes_price_bps as u64)
        .ok_or(BarzError::Overflow)?
        .checked_div(10000)
        .ok_or(BarzError::Overflow)?;

    let pool = &mut ctx.accounts.pool;
    pool.market = market_key;
    pool.reserves = [0u64; 2];
    pool.virtual_offsets = [yes_offset, no_offset];
    pool.fee_bps = ctx.accounts.global_state.fee_bps;
    pool.total_fees_collected = 0;
    pool.total_fees_treasury = 0;
    pool.total_fees_resolution = 0;
    pool.bump = ctx.bumps.pool;

    Ok(())
}
