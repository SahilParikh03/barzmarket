use anchor_lang::prelude::*;

#[account]
#[derive(Default)]
pub struct GlobalState {
    pub admin: Pubkey,
    pub fee_bps: u16,              // 200 = 2%
    pub oracle_authority: Pubkey,  // signer that can resolve markets
    pub platform_treasury: Pubkey, // receives 1.5% of fees
    pub paused: bool,              // emergency global pause
    pub bump: u8,
}

impl GlobalState {
    // 8 discriminator + fields
    pub const LEN: usize = 8 + 32 + 2 + 32 + 32 + 1 + 1;
}
