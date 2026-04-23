use anchor_lang::prelude::*;

#[account]
pub struct AmmPool {
    pub market: Pubkey,
    // reserves[0] = YES reserve (USDC-equivalent virtual liquidity)
    // reserves[1] = NO reserve
    pub reserves: [u64; 2],
    // virtual_offsets are added at init to encode opening odds
    // price_of_yes ≈ reserves[1] / (reserves[0] + reserves[1])
    pub virtual_offsets: [u64; 2],
    pub fee_bps: u16,               // 200 = 2%
    pub total_fees_collected: u64,
    pub total_fees_treasury: u64,   // 1.5% portion
    pub total_fees_resolution: u64, // 0.5% portion
    pub bump: u8,
}

impl AmmPool {
    pub const LEN: usize = 8 + 32 + 16 + 16 + 2 + 8 + 8 + 8 + 1 + 32; // extra padding
}
