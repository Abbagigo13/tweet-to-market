use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::state::*;

// ---------- Admin / config ----------

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(
        mut,
        constraint = signer.key() == INITIALIZER @ TweetMarketError::NotAdmin
    )]
    pub signer: Signer<'info>,

    #[account(
        init,
        payer = signer,
        space = 8 + Config::INIT_SPACE,
        seeds = [b"config"],
        bump
    )]
    pub config: Account<'info, Config>,

    pub usdc_mint: Account<'info, Mint>,

    #[account(
        init,
        payer = signer,
        seeds = [b"ref_vault"],
        bump,
        token::mint = usdc_mint,
        token::authority = config
    )]
    pub ref_vault: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AdminConfig<'info> {
    pub signer: Signer<'info>,

    #[account(
        mut,
        constraint = config.admin == signer.key() @ TweetMarketError::NotAdmin
    )]
    pub config: Account<'info, Config>,
}

#[derive(Accounts)]
pub struct PendingAdmin<'info> {
    pub signer: Signer<'info>,

    #[account(
        mut,
        constraint = config.pending_admin == Some(signer.key()) @ TweetMarketError::NotAdmin
    )]
    pub config: Account<'info, Config>,
}

#[derive(Accounts)]
pub struct Pausable<'info> {
    pub signer: Signer<'info>,

    #[account(
        mut,
        constraint = config.pauser == signer.key() @ TweetMarketError::NotPauser
    )]
    pub config: Account<'info, Config>,
}

// ---------- Creator stats / positions ----------

#[derive(Accounts)]
pub struct InitCreatorStats<'info> {
    #[account(mut)]
    pub signer: Signer<'info>,

    #[account(
        init,
        payer = signer,
        space = 8 + CreatorStats::INIT_SPACE,
        seeds = [b"creator", signer.key().as_ref()],
        bump
    )]
    pub creator_stats: Account<'info, CreatorStats>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct CreateMarket<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,

    #[account(
        seeds = [b"config"],
        bump = config.bump
    )]
    pub config: Account<'info, Config>,

    #[account(
        init,
        payer = creator,
        space = 8 + Market::INIT_SPACE,
        seeds = [b"market", creator.key().as_ref(), &nonce.to_le_bytes()],
        bump
    )]
    pub market: Account<'info, Market>,

    #[account(
        constraint = usdc_mint.key() == config.usdc_mint @ TweetMarketError::BadMint
    )]
    pub usdc_mint: Account<'info, Mint>,

    #[account(
        init,
        payer = creator,
        seeds = [b"vault", market.key().as_ref()],
        bump,
        token::mint = usdc_mint,
        token::authority = market
    )]
    pub vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = usdc_mint,
        token::authority = creator
    )]
    pub creator_usdc: Account<'info, TokenAccount>,

    #[account(
        init,
        payer = creator,
        space = 8 + Position::INIT_SPACE,
        seeds = [b"position", market.key().as_ref(), creator.key().as_ref()],
        bump
    )]
    pub position: Account<'info, Position>,

    #[account(
        mut,
        seeds = [b"creator", creator.key().as_ref()],
        bump = creator_stats.bump
    )]
    pub creator_stats: Account<'info, CreatorStats>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct OpenPosition<'info> {
    #[account(mut)]
    pub signer: Signer<'info>,

    pub market: Account<'info, Market>,

    #[account(
        init,
        payer = signer,
        space = 8 + Position::INIT_SPACE,
        seeds = [b"position", market.key().as_ref(), signer.key().as_ref()],
        bump
    )]
    pub position: Account<'info, Position>,

    pub system_program: Program<'info, System>,
}

// ---------- Referrals ----------

#[derive(Accounts)]
pub struct RegisterReferrer<'info> {
    #[account(mut)]
    pub signer: Signer<'info>,

    #[account(
        init,
        payer = signer,
        space = 8 + Referrer::INIT_SPACE,
        seeds = [b"referrer", signer.key().as_ref()],
        bump
    )]
    pub referrer: Account<'info, Referrer>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ClaimReferral<'info> {
    pub signer: Signer<'info>,

    #[account(
        seeds = [b"config"],
        bump = config.bump
    )]
    pub config: Account<'info, Config>,

    #[account(
        mut,
        seeds = [b"ref_vault"],
        bump = config.ref_vault_bump,
        token::mint = config.usdc_mint,
        token::authority = config
    )]
    pub ref_vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [b"referrer", signer.key().as_ref()],
        bump = referrer.bump
    )]
    pub referrer: Account<'info, Referrer>,

    #[account(
        mut,
        token::mint = config.usdc_mint,
        token::authority = signer
    )]
    pub wallet_usdc: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

// ---------- Trading ----------

#[derive(Accounts)]
pub struct Buy<'info> {
    #[account(mut)]
    pub trader: Signer<'info>,

    #[account(
        seeds = [b"config"],
        bump = config.bump
    )]
    pub config: Account<'info, Config>,

    #[account(mut)]
    pub market: Account<'info, Market>,

    #[account(
        mut,
        seeds = [b"vault", market.key().as_ref()],
        bump = market.vault_bump,
        token::mint = config.usdc_mint,
        token::authority = market
    )]
    pub vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = config.usdc_mint,
        token::authority = trader
    )]
    pub trader_usdc: Account<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [b"position", market.key().as_ref(), trader.key().as_ref()],
        bump = position.bump
    )]
    pub position: Account<'info, Position>,

    #[account(
        mut,
        seeds = [b"referrer", referrer.wallet.as_ref()],
        bump = referrer.bump
    )]
    pub referrer: Option<Account<'info, Referrer>>,

    #[account(
        mut,
        seeds = [b"ref_vault"],
        bump = config.ref_vault_bump,
        token::mint = config.usdc_mint,
        token::authority = config
    )]
    pub ref_vault: Option<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Sell<'info> {
    #[account(mut)]
    pub trader: Signer<'info>,

    #[account(
        seeds = [b"config"],
        bump = config.bump
    )]
    pub config: Account<'info, Config>,

    #[account(mut)]
    pub market: Account<'info, Market>,

    #[account(
        mut,
        seeds = [b"vault", market.key().as_ref()],
        bump = market.vault_bump,
        token::mint = config.usdc_mint,
        token::authority = market
    )]
    pub vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = config.usdc_mint,
        token::authority = trader
    )]
    pub trader_usdc: Account<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [b"position", market.key().as_ref(), trader.key().as_ref()],
        bump = position.bump
    )]
    pub position: Account<'info, Position>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct AddLiquidity<'info> {
    #[account(mut)]
    pub trader: Signer<'info>,

    #[account(
        seeds = [b"config"],
        bump = config.bump
    )]
    pub config: Account<'info, Config>,

    #[account(mut)]
    pub market: Account<'info, Market>,

    #[account(
        mut,
        seeds = [b"vault", market.key().as_ref()],
        bump = market.vault_bump,
        token::mint = config.usdc_mint,
        token::authority = market
    )]
    pub vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = config.usdc_mint,
        token::authority = trader
    )]
    pub trader_usdc: Account<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [b"position", market.key().as_ref(), trader.key().as_ref()],
        bump = position.bump
    )]
    pub position: Account<'info, Position>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct RemoveLiquidity<'info> {
    pub trader: Signer<'info>,

    #[account(mut)]
    pub market: Account<'info, Market>,

    #[account(
        mut,
        seeds = [b"position", market.key().as_ref(), trader.key().as_ref()],
        bump = position.bump
    )]
    pub position: Account<'info, Position>,
}

#[derive(Accounts)]
pub struct RedeemSets<'info> {
    pub trader: Signer<'info>,

    #[account(mut)]
    pub market: Account<'info, Market>,

    #[account(
        mut,
        seeds = [b"vault", market.key().as_ref()],
        bump = market.vault_bump,
        token::authority = market
    )]
    pub vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = vault.mint,
        token::authority = trader
    )]
    pub trader_usdc: Account<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [b"position", market.key().as_ref(), trader.key().as_ref()],
        bump = position.bump
    )]
    pub position: Account<'info, Position>,

    pub token_program: Program<'info, Token>,
}

// ---------- Resolution ----------

#[derive(Accounts)]
pub struct Resolve<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,

    #[account(
        mut,
        constraint = market.creator == creator.key() @ TweetMarketError::NotCreator
    )]
    pub market: Account<'info, Market>,

    #[account(
        mut,
        seeds = [b"creator", creator.key().as_ref()],
        bump = creator_stats.bump
    )]
    pub creator_stats: Account<'info, CreatorStats>,
}

#[derive(Accounts)]
pub struct VoidExpired<'info> {
    pub caller: Signer<'info>,

    #[account(mut)]
    pub market: Account<'info, Market>,

    #[account(
        mut,
        seeds = [b"creator", market.creator.as_ref()],
        bump = creator_stats.bump
    )]
    pub creator_stats: Account<'info, CreatorStats>,
}

// ---------- Claims ----------

#[derive(Accounts)]
pub struct Claim<'info> {
    pub owner: Signer<'info>,

    #[account(mut)]
    pub market: Account<'info, Market>,

    #[account(
        mut,
        seeds = [b"vault", market.key().as_ref()],
        bump = market.vault_bump,
        token::authority = market
    )]
    pub vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = vault.mint,
        token::authority = owner
    )]
    pub owner_usdc: Account<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [b"position", market.key().as_ref(), owner.key().as_ref()],
        bump = position.bump
    )]
    pub position: Account<'info, Position>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct ClaimCreatorFees<'info> {
    pub creator: Signer<'info>,

    #[account(
        mut,
        constraint = market.creator == creator.key() @ TweetMarketError::NotCreator
    )]
    pub market: Account<'info, Market>,

    #[account(
        mut,
        seeds = [b"vault", market.key().as_ref()],
        bump = market.vault_bump,
        token::authority = market
    )]
    pub vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = vault.mint,
        token::authority = creator
    )]
    pub creator_usdc: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct ClaimBond<'info> {
    pub creator: Signer<'info>,

    #[account(
        mut,
        constraint = market.creator == creator.key() @ TweetMarketError::NotCreator
    )]
    pub market: Account<'info, Market>,

    #[account(
        mut,
        seeds = [b"vault", market.key().as_ref()],
        bump = market.vault_bump,
        token::authority = market
    )]
    pub vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = vault.mint,
        token::authority = creator
    )]
    pub creator_usdc: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct ClaimProtocolFees<'info> {
    pub signer: Signer<'info>,

    #[account(
        seeds = [b"config"],
        bump = config.bump
    )]
    pub config: Account<'info, Config>,

    #[account(mut)]
    pub market: Account<'info, Market>,

    #[account(
        mut,
        seeds = [b"vault", market.key().as_ref()],
        bump = market.vault_bump,
        token::mint = config.usdc_mint,
        token::authority = market
    )]
    pub vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = config.usdc_mint,
        token::authority = config.fee_recipient
    )]
    pub recipient_usdc: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}