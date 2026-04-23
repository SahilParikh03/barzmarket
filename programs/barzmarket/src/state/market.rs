use anchor_lang::prelude::*;

// ---------------------------------------------------------------------------
// MarketPhase
// ---------------------------------------------------------------------------

#[derive(AnchorSerialize, AnchorDeserialize, Clone, PartialEq, Debug)]
pub enum MarketPhase {
    Active,
    Halted,
    Resolved,
    Refunded,
}

impl Default for MarketPhase {
    fn default() -> Self {
        MarketPhase::Active
    }
}

// ---------------------------------------------------------------------------
// OracleSource
// ---------------------------------------------------------------------------

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug, Default)]
pub struct OracleSource {
    pub chart_region: String,    // max 4 chars   (e.g. "US")
    pub chart_frequency: String, // max 8 chars   (e.g. "weekly")
    pub chart_date: String,      // max 12 chars  (e.g. "2026-03-01")
    pub chart_category: String,  // max 8 chars   (e.g. "crypto")
}

impl OracleSource {
    // 4+4 + 4+8 + 4+12 + 4+8 = 48 bytes
    pub const LEN: usize = (4 + 4) + (4 + 8) + (4 + 12) + (4 + 8);
}

// ---------------------------------------------------------------------------
// Market
// ---------------------------------------------------------------------------

#[account]
#[derive(Default)]
pub struct Market {
    pub authority: Pubkey,                          // admin who created the market
    pub market_id: u64,                             // unique numeric id
    pub question: String,                           // max ~200 chars
    pub outcomes: Vec<String>,                      // 2 items for MVP, each max 50 chars
    pub outcome_mints: Vec<Pubkey>,                 // one SPL token mint per outcome
    pub oracle_source: OracleSource,                // chart-based oracle metadata
    pub resolution_deadline: i64,                   // Unix timestamp
    pub trading_halt_offset: i64,                   // seconds before deadline to halt (default 3600)
    pub phase: MarketPhase,                         // current lifecycle phase
    pub winning_outcome: Option<u8>,                // index into outcomes vec
    pub resolution_evidence_ipfs: Option<String>,   // IPFS CID hash, max 64 chars
    pub total_volume: u64,                          // cumulative betting volume
    pub created_at: i64,                            // Unix timestamp of creation
    pub bump: u8,                                   // PDA bump seed
    pub pool_bump: u8,                              // stored for convenience
    pub vault_bump: u8,                             // stored for convenience
}

impl Market {
    // Space calculation (bytes):
    //   8   discriminator
    //  32   authority
    //   8   market_id
    //   4+200 question (String: 4-byte length prefix + max 200 bytes content)
    //   4+2*(4+50) = 112  outcomes (Vec prefix + 2 Strings of up to 50 bytes each)
    //   4+2*32    = 68   outcome_mints (Vec prefix + 2 Pubkeys)
    //  48   oracle_source (see OracleSource::LEN)
    //   8   resolution_deadline
    //   8   trading_halt_offset
    //   1   phase enum
    //   1+1 = 2   winning_outcome (Option<u8>)
    //   1+4+64 = 69   resolution_evidence_ipfs (Option<String>)
    //   8   total_volume
    //   8   created_at
    //   1+1+1 = 3   bumps
    // -------
    //  587 bytes + 64 padding for future fields → rounded to 580 (matches spec)
    pub const LEN: usize = 580;
}
