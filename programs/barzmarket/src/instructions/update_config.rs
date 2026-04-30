use anchor_lang::prelude::*;
use crate::state::GlobalState;
use crate::errors::BarzError;

#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    pub admin: Signer<'info>,

    #[account(
        mut,
        seeds = [b"config"],
        bump = global_state.bump,
        has_one = admin @ BarzError::Unauthorized,
    )]
    pub global_state: Account<'info, GlobalState>,
}

#[derive(AnchorSerialize, AnchorDeserialize)]
pub struct UpdateConfigParams {
    pub new_fee_bps: Option<u16>,
    pub new_oracle_authority: Option<Pubkey>,
    pub new_platform_treasury: Option<Pubkey>,
    pub new_paused: Option<bool>,
}

pub fn update_config(ctx: Context<UpdateConfig>, params: UpdateConfigParams) -> Result<()> {
    // Reject the zero pubkey for any authority/treasury update — would brick fee/oracle paths.
    if let Some(new_oracle) = params.new_oracle_authority {
        require!(new_oracle != Pubkey::default(), BarzError::InvalidPubkey);
    }
    if let Some(new_treasury) = params.new_platform_treasury {
        require!(new_treasury != Pubkey::default(), BarzError::InvalidPubkey);
    }

    let gs = &mut ctx.accounts.global_state;

    if let Some(fee_bps) = params.new_fee_bps {
        require!(fee_bps <= 1000, BarzError::Overflow); // max 10% fee
        gs.fee_bps = fee_bps;
    }
    if let Some(oracle) = params.new_oracle_authority {
        gs.oracle_authority = oracle;
    }
    if let Some(treasury) = params.new_platform_treasury {
        gs.platform_treasury = treasury;
    }
    if let Some(paused) = params.new_paused {
        gs.paused = paused;
    }

    Ok(())
}
