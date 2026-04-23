use anchor_lang::prelude::*;

#[account]
pub struct UserPosition {
    pub user: Pubkey,
    pub market: Pubkey,
    // shares[0] = YES tokens, shares[1] = NO tokens
    pub shares: [u64; 2],
    pub cost_basis: u64,     // total USDC deposited for this position
    pub last_trade_slot: u64,
    pub claimed: bool,       // true after payout or refund claimed
    pub bump: u8,
    pub payout_received: u64,  // USDC received on claim (0 if unclaimed)
}

impl UserPosition {
    pub const LEN: usize = 8 + 32 + 32 + 16 + 8 + 8 + 1 + 1 + 16 + 8; // extra padding
}
