use anchor_lang::prelude::*;

// ---------- Limits ----------
pub const MAX_FEE_BPS: u16 = 200;
pub const MAX_TOTAL_FEE_BPS: u16 = 300;
pub const MAX_BOND: u64 = 50_000_000;
pub const MIN_SEED: u64 = 5_000_000;
pub const MIN_LP_LOCKED: u64 = 1_000;
pub const MIN_TRADE: u64 = 10_000;
pub const MAX_QUESTION: usize = 140;

pub const INITIALIZER: Pubkey = pubkey!("3e1oxZRpSktbzKi9o7PnpCyrUJHjruVxSDRcrpctUdqj");

// ---------- Market status ----------
pub const STATUS_OPEN: u8 = 0;
pub const STATUS_RESOLVED: u8 = 1;
pub const STATUS_VOIDED: u8 = 2;

// ---------- Outcomes ----------
pub const OUTCOME_NONE: u8 = 0;
pub const OUTCOME_YES: u8 = 1;
pub const OUTCOME_NO: u8 = 2;
pub const OUTCOME_INVALID: u8 = 3;

// ---------- Market kind ----------
pub const KIND_MANUAL: u8 = 0;
pub const KIND_PRICE: u8 = 1;

// ---------- Bond state ----------
pub const BOND_HELD: u8 = 0;
pub const BOND_CLAIMABLE: u8 = 1;
pub const BOND_PAID: u8 = 2;
pub const BOND_FORFEITED: u8 = 3;

// ---------- Price direction ----------
pub const DIR_ABOVE: u8 = 0;
pub const DIR_BELOW: u8 = 1;

// ---------- Accounts ----------
#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub pending_admin: Option<Pubkey>,
    pub pauser: Pubkey,
    pub fee_recipient: Pubkey,
    pub usdc_mint: Pubkey,
    pub creator_fee_bps: u16,
    pub protocol_fee_bps: u16,
    pub lp_fee_bps: u16,
    pub referral_share_bps: u16,
    pub bond_amount: u64,
    pub paused: bool,
    pub bump: u8,
    pub ref_vault_bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Market {
    pub creator: Pubkey,
    pub nonce: u64,
    pub tweet_id: u64,
    #[max_len(140)]
    pub question: String,
    pub criteria_hash: [u8; 32],
    pub close_ts: i64,
    pub resolve_deadline: i64,
    pub created_at: i64,
    pub resolved_at: i64,
    pub status: u8,
    pub outcome: u8,
    pub yes_reserve: u64,
    pub no_reserve: u64,
    pub sets_outstanding: u64,
    pub lp_supply: u64,
    pub creator_fee_bps: u16,
    pub protocol_fee_bps: u16,
    pub lp_fee_bps: u16,
    pub referral_share_bps: u16,
    pub creator_fees_accrued: u64,
    pub protocol_fees_accrued: u64,
    pub kind: u8,
    pub bond_held: u64,
    pub bond_state: u8,
    pub feed_id: [u8; 32],
    pub threshold: i64,
    pub expo: i32,
    pub direction: u8,
    pub oracle_window_secs: u16,
    pub max_conf_bps: u16,
    pub bump: u8,
    pub vault_bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Position {
    pub owner: Pubkey,
    pub market: Pubkey,
    pub yes: u64,
    pub no: u64,
    pub lp: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Referrer {
    pub wallet: Pubkey,
    pub accrued: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct CreatorStats {
    pub creator: Pubkey,
    pub created: u32,
    pub resolved: u32,
    pub invalid: u32,
    pub voided: u32,
    pub bump: u8,
}

// ---------- Errors ----------
#[error_code]
pub enum TweetMarketError {
    #[msg("Program is paused")]
    Paused,
    #[msg("Market is not open")]
    NotOpen,
    #[msg("Market is closed for trading")]
    MarketClosed,
    #[msg("Market has not closed yet")]
    NotClosedYet,
    #[msg("Resolve deadline has passed")]
    PastResolveDeadline,
    #[msg("Signer is not the market creator")]
    NotCreator,
    #[msg("Signer is not the admin")]
    NotAdmin,
    #[msg("Signer is not the pauser")]
    NotPauser,
    #[msg("Slippage limit exceeded")]
    Slippage,
    #[msg("Insufficient shares")]
    InsufficientShares,
    #[msg("Math overflow")]
    MathOverflow,
    #[msg("Wrong token mint")]
    BadMint,
    #[msg("Fee too high")]
    FeeTooHigh,
    #[msg("Seed liquidity too small")]
    SeedTooSmall,
    #[msg("Market already resolved")]
    AlreadyResolved,
    #[msg("Nothing to claim")]
    NothingToClaim,
    #[msg("Wrong market kind")]
    WrongKind,
    #[msg("Bad oracle parameters")]
    BadOracleParams,
    #[msg("Oracle price not verified")]
    OracleNotVerified,
    #[msg("Oracle feed does not match")]
    OracleWrongFeed,
    #[msg("Oracle exponent does not match")]
    OracleWrongExponent,
    #[msg("Oracle update is too early")]
    OracleTooEarly,
    #[msg("Oracle update is not the first after close")]
    OracleNotFirstUpdate,
    #[msg("Oracle update is too late")]
    OracleTooLate,
    #[msg("Oracle confidence is too wide")]
    OracleTooUncertain,
    #[msg("Self referral is not allowed")]
    SelfReferral,
    #[msg("Bond is not claimable")]
    BondNotClaimable,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Bad side")]
    BadSide,
    #[msg("Bad question")]
    BadQuestion,
    #[msg("Bad timing")]
    BadTiming,
    #[msg("Bad resolve window")]
    BadWindow,
    #[msg("Address must not be zero")]
    ZeroAddress,
    #[msg("Liquidity is locked")]
    LockedLiquidity,
    #[msg("Trade is below the minimum size")]
    BelowMinTrade,
}

// ---------- Events ----------
#[event]
pub struct MarketCreated {
    pub market: Pubkey,
    pub creator: Pubkey,
    pub tweet_id: u64,
    pub close_ts: i64,
    pub kind: u8,
}

#[event]
pub struct Trade {
    pub market: Pubkey,
    pub trader: Pubkey,
    pub side: u8,
    pub usdc: u64,
    pub shares: u64,
    pub yes_reserve: u64,
    pub no_reserve: u64,
}

#[event]
pub struct LiquidityChanged {
    pub market: Pubkey,
    pub provider: Pubkey,
    pub delta_lp: u64,
    pub usdc: u64,
}

#[event]
pub struct MarketResolved {
    pub market: Pubkey,
    pub outcome: u8,
}

#[event]
pub struct MarketVoided {
    pub market: Pubkey,
}

#[event]
pub struct Claimed {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub amount: u64,
}

#[event]
pub struct BondForfeited {
    pub market: Pubkey,
    pub amount: u64,
}

#[event]
pub struct BondPaid {
    pub market: Pubkey,
    pub to: Pubkey,
    pub amount: u64,
}

#[event]
pub struct FeesClaimed {
    pub market: Pubkey,
    pub to: Pubkey,
    pub amount: u64,
}

#[event]
pub struct Paused {
    pub by: Pubkey,
}

#[event]
pub struct Unpaused {
    pub by: Pubkey,
}

#[event]
pub struct ReferralClaimed {
    pub referrer: Pubkey,
    pub amount: u64,
}