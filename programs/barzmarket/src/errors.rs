use anchor_lang::prelude::*;

#[error_code]
pub enum BarzError {
    #[msg("Market is not in Active phase")]
    MarketNotActive,

    #[msg("Market is not in Halted phase")]
    MarketNotHalted,

    #[msg("Market is not in Resolved phase")]
    MarketNotResolved,

    #[msg("Bet amount exceeds $100 cap")]
    BetCapExceeded,

    #[msg("Insufficient shares to perform this operation")]
    InsufficientShares,

    #[msg("Invalid outcome index")]
    InvalidOutcome,

    #[msg("Caller is not the authorized oracle")]
    UnauthorizedOracle,

    #[msg("Oracle source parameters do not match market's stored source")]
    OracleSourceMismatch,

    #[msg("Market has already been resolved")]
    MarketAlreadyResolved,

    #[msg("No winning shares to claim")]
    NothingToClaim,

    #[msg("Position would exceed 30% of pool cap")]
    PositionCapExceeded,

    #[msg("Emergency refund requires 48h in Halted state without resolution")]
    EmergencyRefundTooEarly,

    #[msg("Invalid phase transition")]
    InvalidPhaseTransition,

    #[msg("Caller is not the admin")]
    Unauthorized,

    #[msg("Payout already claimed")]
    AlreadyClaimed,

    #[msg("Market is globally paused")]
    ProgramPaused,

    #[msg("Arithmetic overflow")]
    Overflow,

    #[msg("Slippage tolerance exceeded")]
    SlippageExceeded,

    #[msg("Market must be Active or Halted to void")]
    MarketNotVoidable,

    #[msg("Void reason exceeds 200 characters")]
    VoidReasonTooLong,

    #[msg("No fees available to withdraw")]
    NothingToWithdraw,

    #[msg("Vault balance insufficient to cover payout")]
    InsufficientVault,

    #[msg("Winning outcome has zero shares minted")]
    NoWinningShares,

    #[msg("Pubkey cannot be the default (zero) address")]
    InvalidPubkey,

    #[msg("String exceeds maximum allowed length")]
    StringTooLong,
}
