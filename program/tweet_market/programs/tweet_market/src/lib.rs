use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

pub mod state;
pub mod math;
pub mod contexts;

pub use state::*;
pub use contexts::*;

use crate::math::{
    quote_add_liquidity, quote_buy, quote_remove_liquidity, quote_sell, referral_cut, to_u64,
};

declare_id!("GCxUJ6X36rsCzS3XuUEFkBrzKQuZ5asr77PhU8uqZa9Y");

// ---------- Private helpers ----------

fn transfer_in<'info>(
    user_ata: &Account<'info, TokenAccount>,
    vault: &Account<'info, TokenAccount>,
    signer: &Signer<'info>,
    token_program: &Program<'info, Token>,
    amount: u64,
) -> Result<()> {
    let accounts = Transfer {
        from: user_ata.to_account_info(),
        to: vault.to_account_info(),
        authority: signer.to_account_info(),
    };
    let cpi = CpiContext::new(token_program.key(), accounts);
    token::transfer(cpi, amount)
}

fn transfer_out<'info>(
    vault: &Account<'info, TokenAccount>,
    user_ata: &Account<'info, TokenAccount>,
    market: &Account<'info, Market>,
    token_program: &Program<'info, Token>,
    amount: u64,
) -> Result<()> {
    let creator = market.creator;
    let nonce_le = market.nonce.to_le_bytes();
    let bump = [market.bump];
    let seeds: &[&[u8]] = &[b"market", creator.as_ref(), &nonce_le, &bump];
    let signer_seeds: &[&[&[u8]]] = &[seeds];
    let accounts = Transfer {
        from: vault.to_account_info(),
        to: user_ata.to_account_info(),
        authority: market.to_account_info(),
    };
    let cpi = CpiContext::new_with_signer(token_program.key(), accounts, signer_seeds);
    token::transfer(cpi, amount)
}

fn transfer_out_config<'info>(
    vault: &Account<'info, TokenAccount>,
    user_ata: &Account<'info, TokenAccount>,
    config: &Account<'info, Config>,
    token_program: &Program<'info, Token>,
    amount: u64,
) -> Result<()> {
    let bump = [config.bump];
    let seeds: &[&[u8]] = &[b"config", &bump];
    let signer_seeds: &[&[&[u8]]] = &[seeds];
    let accounts = Transfer {
        from: vault.to_account_info(),
        to: user_ata.to_account_info(),
        authority: config.to_account_info(),
    };
    let cpi = CpiContext::new_with_signer(token_program.key(), accounts, signer_seeds);
    token::transfer(cpi, amount)
}

fn forfeit_bond(market: &mut Market, market_key: Pubkey) -> Result<()> {
    if market.kind == KIND_MANUAL && market.bond_state == BOND_HELD && market.bond_held > 0 {
        let amount = market.bond_held;
        market.yes_reserve = market
            .yes_reserve
            .checked_add(amount)
            .ok_or(TweetMarketError::MathOverflow)?;
        market.no_reserve = market
            .no_reserve
            .checked_add(amount)
            .ok_or(TweetMarketError::MathOverflow)?;
        market.sets_outstanding = market
            .sets_outstanding
            .checked_add(amount)
            .ok_or(TweetMarketError::MathOverflow)?;
        market.bond_held = 0;
        market.bond_state = BOND_FORFEITED;
        emit!(BondForfeited {
            market: market_key,
            amount,
        });
    }
    Ok(())
}

// ---------- Program ----------

#[program]
pub mod tweet_market {
    use super::*;

    // ----- Admin -----

    pub fn initialize_config(
        ctx: Context<InitializeConfig>,
        pauser: Pubkey,
        fee_recipient: Pubkey,
        creator_fee_bps: u16,
        protocol_fee_bps: u16,
        lp_fee_bps: u16,
        referral_share_bps: u16,
        bond_amount: u64,
    ) -> Result<()> {
        require!(
            creator_fee_bps <= MAX_FEE_BPS
                && protocol_fee_bps <= MAX_FEE_BPS
                && lp_fee_bps <= MAX_FEE_BPS,
            TweetMarketError::FeeTooHigh
        );
        let total = u32::from(creator_fee_bps)
            .checked_add(u32::from(protocol_fee_bps))
            .and_then(|x| x.checked_add(u32::from(lp_fee_bps)))
            .ok_or(TweetMarketError::MathOverflow)?;
        require!(
            total <= u32::from(MAX_TOTAL_FEE_BPS),
            TweetMarketError::FeeTooHigh
        );
        require!(referral_share_bps <= 10_000, TweetMarketError::FeeTooHigh);
        require!(bond_amount <= MAX_BOND, TweetMarketError::FeeTooHigh);

        let signer_key = ctx.accounts.signer.key();
        require!(pauser != signer_key, TweetMarketError::NotPauser);
        require!(
            pauser != Pubkey::default() && fee_recipient != Pubkey::default(),
            TweetMarketError::ZeroAddress
        );

        let usdc_mint = ctx.accounts.usdc_mint.key();
        let config_bump = ctx.bumps.config;
        let ref_vault_bump = ctx.bumps.ref_vault;

        let config = &mut ctx.accounts.config;
        config.admin = signer_key;
        config.pending_admin = None;
        config.pauser = pauser;
        config.fee_recipient = fee_recipient;
        config.usdc_mint = usdc_mint;
        config.creator_fee_bps = creator_fee_bps;
        config.protocol_fee_bps = protocol_fee_bps;
        config.lp_fee_bps = lp_fee_bps;
        config.referral_share_bps = referral_share_bps;
        config.bond_amount = bond_amount;
        config.paused = false;
        config.bump = config_bump;
        config.ref_vault_bump = ref_vault_bump;
        Ok(())
    }

    pub fn propose_admin(ctx: Context<AdminConfig>, new_admin: Pubkey) -> Result<()> {
        ctx.accounts.config.pending_admin = Some(new_admin);
        Ok(())
    }

    pub fn accept_admin(ctx: Context<PendingAdmin>) -> Result<()> {
        let signer_key = ctx.accounts.signer.key();
        let config = &mut ctx.accounts.config;
        config.admin = signer_key;
        config.pending_admin = None;
        Ok(())
    }

    pub fn set_pauser(ctx: Context<AdminConfig>, new_pauser: Pubkey) -> Result<()> {
        ctx.accounts.config.pauser = new_pauser;
        Ok(())
    }

    pub fn set_fee_recipient(ctx: Context<AdminConfig>, new_recipient: Pubkey) -> Result<()> {
        require!(
            new_recipient != Pubkey::default(),
            TweetMarketError::ZeroAddress
        );
        ctx.accounts.config.fee_recipient = new_recipient;
        Ok(())
    }

    pub fn set_fees(
        ctx: Context<AdminConfig>,
        creator_fee_bps: u16,
        protocol_fee_bps: u16,
        lp_fee_bps: u16,
        referral_share_bps: u16,
    ) -> Result<()> {
        require!(
            creator_fee_bps <= MAX_FEE_BPS
                && protocol_fee_bps <= MAX_FEE_BPS
                && lp_fee_bps <= MAX_FEE_BPS,
            TweetMarketError::FeeTooHigh
        );
        let total = u32::from(creator_fee_bps)
            .checked_add(u32::from(protocol_fee_bps))
            .and_then(|x| x.checked_add(u32::from(lp_fee_bps)))
            .ok_or(TweetMarketError::MathOverflow)?;
        require!(
            total <= u32::from(MAX_TOTAL_FEE_BPS),
            TweetMarketError::FeeTooHigh
        );
        require!(referral_share_bps <= 10_000, TweetMarketError::FeeTooHigh);

        let config = &mut ctx.accounts.config;
        config.creator_fee_bps = creator_fee_bps;
        config.protocol_fee_bps = protocol_fee_bps;
        config.lp_fee_bps = lp_fee_bps;
        config.referral_share_bps = referral_share_bps;
        Ok(())
    }

    pub fn set_bond(ctx: Context<AdminConfig>, amount: u64) -> Result<()> {
        require!(amount <= MAX_BOND, TweetMarketError::FeeTooHigh);
        ctx.accounts.config.bond_amount = amount;
        Ok(())
    }

    pub fn pause(ctx: Context<Pausable>) -> Result<()> {
        ctx.accounts.config.paused = true;
        emit!(Paused {
            by: ctx.accounts.signer.key(),
        });
        Ok(())
    }

    pub fn unpause(ctx: Context<Pausable>) -> Result<()> {
        ctx.accounts.config.paused = false;
        emit!(Unpaused {
            by: ctx.accounts.signer.key(),
        });
        Ok(())
    }

    // ----- Setup -----

    pub fn init_creator_stats(ctx: Context<InitCreatorStats>) -> Result<()> {
        let signer_key = ctx.accounts.signer.key();
        let bump = ctx.bumps.creator_stats;
        ctx.accounts.creator_stats.set_inner(CreatorStats {
            creator: signer_key,
            created: 0,
            resolved: 0,
            invalid: 0,
            voided: 0,
            bump,
        });
        Ok(())
    }

    pub fn open_position(ctx: Context<OpenPosition>) -> Result<()> {
        let owner = ctx.accounts.signer.key();
        let market = ctx.accounts.market.key();
        let bump = ctx.bumps.position;
        ctx.accounts.position.set_inner(Position {
            owner,
            market,
            yes: 0,
            no: 0,
            lp: 0,
            bump,
        });
        Ok(())
    }

    pub fn register_referrer(ctx: Context<RegisterReferrer>) -> Result<()> {
        let wallet = ctx.accounts.signer.key();
        let bump = ctx.bumps.referrer;
        ctx.accounts.referrer.set_inner(Referrer {
            wallet,
            accrued: 0,
            bump,
        });
        Ok(())
    }

    // ----- Markets -----

    pub fn create_market(
        ctx: Context<CreateMarket>,
        nonce: u64,
        tweet_id: u64,
        question: String,
        criteria_hash: [u8; 32],
        close_ts: i64,
        resolve_window_secs: i64,
        seed: u64,
    ) -> Result<()> {
        require!(!ctx.accounts.config.paused, TweetMarketError::Paused);
        require!(seed >= MIN_SEED, TweetMarketError::SeedTooSmall);
        require!(
            !question.is_empty() && question.len() <= MAX_QUESTION,
            TweetMarketError::BadQuestion
        );

        let now = Clock::get()?.unix_timestamp;
        let max_close = now
            .checked_add(90 * 86_400)
            .ok_or(TweetMarketError::MathOverflow)?;
        require!(
            close_ts > now && close_ts <= max_close,
            TweetMarketError::BadTiming
        );
        require!(
            (86_400..=1_209_600).contains(&resolve_window_secs),
            TweetMarketError::BadWindow
        );
        let resolve_deadline = close_ts
            .checked_add(resolve_window_secs)
            .ok_or(TweetMarketError::MathOverflow)?;

        let lp = seed
            .checked_sub(MIN_LP_LOCKED)
            .ok_or(TweetMarketError::MathOverflow)?;
        let bond = ctx.accounts.config.bond_amount;
        let total_in = seed
            .checked_add(bond)
            .ok_or(TweetMarketError::MathOverflow)?;

        let creator_fee_bps = ctx.accounts.config.creator_fee_bps;
        let protocol_fee_bps = ctx.accounts.config.protocol_fee_bps;
        let lp_fee_bps = ctx.accounts.config.lp_fee_bps;
        let referral_share_bps = ctx.accounts.config.referral_share_bps;

        let creator_key = ctx.accounts.creator.key();
        let market_key = ctx.accounts.market.key();
        let market_bump = ctx.bumps.market;
        let vault_bump = ctx.bumps.vault;
        let position_bump = ctx.bumps.position;

        ctx.accounts.market.set_inner(Market {
            creator: creator_key,
            nonce,
            tweet_id,
            question,
            criteria_hash,
            close_ts,
            resolve_deadline,
            created_at: now,
            resolved_at: 0,
            status: STATUS_OPEN,
            outcome: OUTCOME_NONE,
            yes_reserve: seed,
            no_reserve: seed,
            sets_outstanding: seed,
            lp_supply: seed,
            creator_fee_bps,
            protocol_fee_bps,
            lp_fee_bps,
            referral_share_bps,
            creator_fees_accrued: 0,
            protocol_fees_accrued: 0,
            kind: KIND_MANUAL,
            bond_held: bond,
            bond_state: BOND_HELD,
            feed_id: [0u8; 32],
            threshold: 0,
            expo: 0,
            direction: 0,
            oracle_window_secs: 0,
            max_conf_bps: 0,
            bump: market_bump,
            vault_bump,
        });

        ctx.accounts.position.set_inner(Position {
            owner: creator_key,
            market: market_key,
            yes: 0,
            no: 0,
            lp,
            bump: position_bump,
        });

        let stats = &mut ctx.accounts.creator_stats;
        stats.created = stats
            .created
            .checked_add(1)
            .ok_or(TweetMarketError::MathOverflow)?;

        transfer_in(
            &ctx.accounts.creator_usdc,
            &ctx.accounts.vault,
            &ctx.accounts.creator,
            &ctx.accounts.token_program,
            total_in,
        )?;

        emit!(MarketCreated {
            market: market_key,
            creator: creator_key,
            tweet_id,
            close_ts,
            kind: KIND_MANUAL,
        });
        Ok(())
    }

    // ----- Trading -----

    pub fn buy(ctx: Context<Buy>, side: u8, usdc_in: u64, min_shares_out: u64) -> Result<()> {
        require!(!ctx.accounts.config.paused, TweetMarketError::Paused);
        require!(side <= 1, TweetMarketError::BadSide);
        let now = Clock::get()?.unix_timestamp;
        require!(
            ctx.accounts.market.status == STATUS_OPEN,
            TweetMarketError::NotOpen
        );
        require!(
            now < ctx.accounts.market.close_ts,
            TweetMarketError::MarketClosed
        );
        require!(usdc_in >= MIN_TRADE, TweetMarketError::BelowMinTrade);

        let q = quote_buy(
            u128::from(ctx.accounts.market.yes_reserve),
            u128::from(ctx.accounts.market.no_reserve),
            side,
            u128::from(usdc_in),
            u128::from(ctx.accounts.market.creator_fee_bps),
            u128::from(ctx.accounts.market.protocol_fee_bps),
            u128::from(ctx.accounts.market.lp_fee_bps),
        )?;
        let shares_out = to_u64(q.shares_out)?;
        require!(shares_out >= min_shares_out, TweetMarketError::Slippage);

        let new_yes = to_u64(q.new_yes)?;
        let new_no = to_u64(q.new_no)?;
        let set_delta = to_u64(
            q.net
                .checked_add(q.fee.lp_fee)
                .ok_or(TweetMarketError::MathOverflow)?,
        )?;
        let creator_fee = to_u64(q.fee.creator_fee)?;
        let protocol_fee = to_u64(q.fee.protocol_fee)?;

        let market_key = ctx.accounts.market.key();
        let trader_key = ctx.accounts.trader.key();

        // Referral: applies only when both optional accounts are passed.
        let mut referral: u64 = 0;
        if ctx.accounts.referrer.is_some() && ctx.accounts.ref_vault.is_some() {
            if let Some(r) = ctx.accounts.referrer.as_ref() {
                require!(r.wallet != trader_key, TweetMarketError::SelfReferral);
            }
            referral = to_u64(referral_cut(
                u128::from(protocol_fee),
                u128::from(ctx.accounts.market.referral_share_bps),
            )?)?;
        }
        let protocol_kept = protocol_fee
            .checked_sub(referral)
            .ok_or(TweetMarketError::MathOverflow)?;
        let to_market_vault = usdc_in
            .checked_sub(referral)
            .ok_or(TweetMarketError::MathOverflow)?;

        let market = &mut ctx.accounts.market;
        market.yes_reserve = new_yes;
        market.no_reserve = new_no;
        market.sets_outstanding = market
            .sets_outstanding
            .checked_add(set_delta)
            .ok_or(TweetMarketError::MathOverflow)?;
        market.creator_fees_accrued = market
            .creator_fees_accrued
            .checked_add(creator_fee)
            .ok_or(TweetMarketError::MathOverflow)?;
        market.protocol_fees_accrued = market
            .protocol_fees_accrued
            .checked_add(protocol_kept)
            .ok_or(TweetMarketError::MathOverflow)?;

        let position = &mut ctx.accounts.position;
        if side == 0 {
            position.yes = position
                .yes
                .checked_add(shares_out)
                .ok_or(TweetMarketError::MathOverflow)?;
        } else {
            position.no = position
                .no
                .checked_add(shares_out)
                .ok_or(TweetMarketError::MathOverflow)?;
        }

        if referral > 0 {
            if let Some(r) = ctx.accounts.referrer.as_mut() {
                r.accrued = r
                    .accrued
                    .checked_add(referral)
                    .ok_or(TweetMarketError::MathOverflow)?;
            }
        }

        transfer_in(
            &ctx.accounts.trader_usdc,
            &ctx.accounts.vault,
            &ctx.accounts.trader,
            &ctx.accounts.token_program,
            to_market_vault,
        )?;

        if referral > 0 {
            if let Some(rv) = ctx.accounts.ref_vault.as_ref() {
                transfer_in(
                    &ctx.accounts.trader_usdc,
                    rv,
                    &ctx.accounts.trader,
                    &ctx.accounts.token_program,
                    referral,
                )?;
            }
        }

        emit!(Trade {
            market: market_key,
            trader: trader_key,
            side,
            usdc: usdc_in,
            shares: shares_out,
            yes_reserve: new_yes,
            no_reserve: new_no,
        });
        Ok(())
    }

    pub fn sell(ctx: Context<Sell>, side: u8, usdc_out: u64, max_shares_in: u64) -> Result<()> {
        require!(!ctx.accounts.config.paused, TweetMarketError::Paused);
        require!(side <= 1, TweetMarketError::BadSide);
        let now = Clock::get()?.unix_timestamp;
        require!(
            ctx.accounts.market.status == STATUS_OPEN,
            TweetMarketError::NotOpen
        );
        require!(
            now < ctx.accounts.market.close_ts,
            TweetMarketError::MarketClosed
        );
        require!(usdc_out > 0, TweetMarketError::ZeroAmount);

        let q = quote_sell(
            u128::from(ctx.accounts.market.yes_reserve),
            u128::from(ctx.accounts.market.no_reserve),
            side,
            u128::from(usdc_out),
            u128::from(ctx.accounts.market.creator_fee_bps),
            u128::from(ctx.accounts.market.protocol_fee_bps),
            u128::from(ctx.accounts.market.lp_fee_bps),
        )?;
        let shares_in = to_u64(q.shares_in)?;
        require!(shares_in <= max_shares_in, TweetMarketError::Slippage);

        let held = if side == 0 {
            ctx.accounts.position.yes
        } else {
            ctx.accounts.position.no
        };
        require!(held >= shares_in, TweetMarketError::InsufficientShares);

        let new_yes = to_u64(q.new_yes)?;
        let new_no = to_u64(q.new_no)?;
        let gross = to_u64(q.gross)?;
        let lp_fee = to_u64(q.fee.lp_fee)?;
        let creator_fee = to_u64(q.fee.creator_fee)?;
        let protocol_fee = to_u64(q.fee.protocol_fee)?;

        let market_key = ctx.accounts.market.key();
        let trader_key = ctx.accounts.trader.key();

        let market = &mut ctx.accounts.market;
        market.yes_reserve = new_yes;
        market.no_reserve = new_no;
        market.sets_outstanding = market
            .sets_outstanding
            .checked_sub(gross)
            .and_then(|x| x.checked_add(lp_fee))
            .ok_or(TweetMarketError::MathOverflow)?;
        market.creator_fees_accrued = market
            .creator_fees_accrued
            .checked_add(creator_fee)
            .ok_or(TweetMarketError::MathOverflow)?;
        market.protocol_fees_accrued = market
            .protocol_fees_accrued
            .checked_add(protocol_fee)
            .ok_or(TweetMarketError::MathOverflow)?;

        let position = &mut ctx.accounts.position;
        if side == 0 {
            position.yes = position
                .yes
                .checked_sub(shares_in)
                .ok_or(TweetMarketError::MathOverflow)?;
        } else {
            position.no = position
                .no
                .checked_sub(shares_in)
                .ok_or(TweetMarketError::MathOverflow)?;
        }

        transfer_out(
            &ctx.accounts.vault,
            &ctx.accounts.trader_usdc,
            &ctx.accounts.market,
            &ctx.accounts.token_program,
            usdc_out,
        )?;

        emit!(Trade {
            market: market_key,
            trader: trader_key,
            side,
            usdc: usdc_out,
            shares: shares_in,
            yes_reserve: new_yes,
            no_reserve: new_no,
        });
        Ok(())
    }

    // ----- Liquidity -----

    pub fn add_liquidity(ctx: Context<AddLiquidity>, usdc_in: u64, min_lp_out: u64) -> Result<()> {
        require!(!ctx.accounts.config.paused, TweetMarketError::Paused);
        let now = Clock::get()?.unix_timestamp;
        require!(
            ctx.accounts.market.status == STATUS_OPEN,
            TweetMarketError::NotOpen
        );
        require!(
            now < ctx.accounts.market.close_ts,
            TweetMarketError::MarketClosed
        );
        require!(usdc_in > 0, TweetMarketError::ZeroAmount);

        let q = quote_add_liquidity(
            u128::from(ctx.accounts.market.yes_reserve),
            u128::from(ctx.accounts.market.no_reserve),
            u128::from(ctx.accounts.market.lp_supply),
            u128::from(usdc_in),
        )?;
        let lp_out = to_u64(q.lp_out)?;
        require!(lp_out >= min_lp_out, TweetMarketError::Slippage);

        let pool_yes = to_u64(q.pool_yes)?;
        let pool_no = to_u64(q.pool_no)?;
        let send_back_yes = to_u64(q.send_back_yes)?;
        let send_back_no = to_u64(q.send_back_no)?;

        let market_key = ctx.accounts.market.key();
        let trader_key = ctx.accounts.trader.key();

        let market = &mut ctx.accounts.market;
        market.yes_reserve = market
            .yes_reserve
            .checked_add(pool_yes)
            .ok_or(TweetMarketError::MathOverflow)?;
        market.no_reserve = market
            .no_reserve
            .checked_add(pool_no)
            .ok_or(TweetMarketError::MathOverflow)?;
        market.sets_outstanding = market
            .sets_outstanding
            .checked_add(usdc_in)
            .ok_or(TweetMarketError::MathOverflow)?;
        market.lp_supply = market
            .lp_supply
            .checked_add(lp_out)
            .ok_or(TweetMarketError::MathOverflow)?;

        let position = &mut ctx.accounts.position;
        position.lp = position
            .lp
            .checked_add(lp_out)
            .ok_or(TweetMarketError::MathOverflow)?;
        position.yes = position
            .yes
            .checked_add(send_back_yes)
            .ok_or(TweetMarketError::MathOverflow)?;
        position.no = position
            .no
            .checked_add(send_back_no)
            .ok_or(TweetMarketError::MathOverflow)?;

        transfer_in(
            &ctx.accounts.trader_usdc,
            &ctx.accounts.vault,
            &ctx.accounts.trader,
            &ctx.accounts.token_program,
            usdc_in,
        )?;

        emit!(LiquidityChanged {
            market: market_key,
            provider: trader_key,
            delta_lp: lp_out,
            usdc: usdc_in,
        });
        Ok(())
    }

    pub fn remove_liquidity(ctx: Context<RemoveLiquidity>, lp_in: u64) -> Result<()> {
        require!(lp_in > 0, TweetMarketError::ZeroAmount);
        require!(
            ctx.accounts.position.lp >= lp_in,
            TweetMarketError::InsufficientShares
        );
        let remaining = ctx
            .accounts
            .market
            .lp_supply
            .checked_sub(lp_in)
            .ok_or(TweetMarketError::MathOverflow)?;
        require!(remaining >= MIN_LP_LOCKED, TweetMarketError::LockedLiquidity);

        let q = quote_remove_liquidity(
            u128::from(ctx.accounts.market.yes_reserve),
            u128::from(ctx.accounts.market.no_reserve),
            u128::from(ctx.accounts.market.lp_supply),
            u128::from(lp_in),
        )?;
        let yes_out = to_u64(q.yes_out)?;
        let no_out = to_u64(q.no_out)?;

        let market = &mut ctx.accounts.market;
        market.yes_reserve = market
            .yes_reserve
            .checked_sub(yes_out)
            .ok_or(TweetMarketError::MathOverflow)?;
        market.no_reserve = market
            .no_reserve
            .checked_sub(no_out)
            .ok_or(TweetMarketError::MathOverflow)?;
        market.lp_supply = remaining;

        let position = &mut ctx.accounts.position;
        position.lp = position
            .lp
            .checked_sub(lp_in)
            .ok_or(TweetMarketError::MathOverflow)?;
        position.yes = position
            .yes
            .checked_add(yes_out)
            .ok_or(TweetMarketError::MathOverflow)?;
        position.no = position
            .no
            .checked_add(no_out)
            .ok_or(TweetMarketError::MathOverflow)?;
        Ok(())
    }

    pub fn redeem_sets(ctx: Context<RedeemSets>, amount: u64) -> Result<()> {
        require!(amount > 0, TweetMarketError::ZeroAmount);
        require!(
            ctx.accounts.position.yes >= amount && ctx.accounts.position.no >= amount,
            TweetMarketError::InsufficientShares
        );

        let position = &mut ctx.accounts.position;
        position.yes = position
            .yes
            .checked_sub(amount)
            .ok_or(TweetMarketError::MathOverflow)?;
        position.no = position
            .no
            .checked_sub(amount)
            .ok_or(TweetMarketError::MathOverflow)?;

        let market = &mut ctx.accounts.market;
        market.sets_outstanding = market
            .sets_outstanding
            .checked_sub(amount)
            .ok_or(TweetMarketError::MathOverflow)?;

        transfer_out(
            &ctx.accounts.vault,
            &ctx.accounts.trader_usdc,
            &ctx.accounts.market,
            &ctx.accounts.token_program,
            amount,
        )?;
        Ok(())
    }

    // ----- Resolution -----

    pub fn resolve(ctx: Context<Resolve>, outcome: u8) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(
            ctx.accounts.market.kind == KIND_MANUAL,
            TweetMarketError::WrongKind
        );
        require!(
            ctx.accounts.market.status == STATUS_OPEN,
            TweetMarketError::AlreadyResolved
        );
        require!(
            now >= ctx.accounts.market.close_ts,
            TweetMarketError::NotClosedYet
        );
        require!(
            now <= ctx.accounts.market.resolve_deadline,
            TweetMarketError::PastResolveDeadline
        );
        require!(
            (OUTCOME_YES..=OUTCOME_INVALID).contains(&outcome),
            TweetMarketError::WrongKind
        );

        let market_key = ctx.accounts.market.key();
        let market = &mut ctx.accounts.market;
        market.status = STATUS_RESOLVED;
        market.outcome = outcome;
        market.resolved_at = now;

        let stats = &mut ctx.accounts.creator_stats;
        if outcome == OUTCOME_INVALID {
            forfeit_bond(market, market_key)?;
            stats.invalid = stats
                .invalid
                .checked_add(1)
                .ok_or(TweetMarketError::MathOverflow)?;
        } else {
            market.bond_state = BOND_CLAIMABLE;
            stats.resolved = stats
                .resolved
                .checked_add(1)
                .ok_or(TweetMarketError::MathOverflow)?;
        }

        emit!(MarketResolved {
            market: market_key,
            outcome,
        });
        Ok(())
    }

    pub fn void_expired(ctx: Context<VoidExpired>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(
            ctx.accounts.market.status == STATUS_OPEN,
            TweetMarketError::AlreadyResolved
        );
        require!(
            now > ctx.accounts.market.resolve_deadline,
            TweetMarketError::NotClosedYet
        );

        let market_key = ctx.accounts.market.key();
        let market = &mut ctx.accounts.market;
        market.status = STATUS_VOIDED;
        market.outcome = OUTCOME_INVALID;
        market.resolved_at = now;
        forfeit_bond(market, market_key)?;

        let stats = &mut ctx.accounts.creator_stats;
        stats.voided = stats
            .voided
            .checked_add(1)
            .ok_or(TweetMarketError::MathOverflow)?;

        emit!(MarketVoided { market: market_key });
        Ok(())
    }

    // ----- Claims -----

    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        require!(
            ctx.accounts.market.status != STATUS_OPEN,
            TweetMarketError::NotOpen
        );

        let yes = ctx.accounts.position.yes;
        let no = ctx.accounts.position.no;
        let payout = match ctx.accounts.market.outcome {
            OUTCOME_YES => yes,
            OUTCOME_NO => no,
            OUTCOME_INVALID => yes
                .checked_add(no)
                .ok_or(TweetMarketError::MathOverflow)?
                / 2,
            _ => 0,
        };
        require!(payout > 0, TweetMarketError::NothingToClaim);

        let market_key = ctx.accounts.market.key();
        let owner_key = ctx.accounts.owner.key();

        let position = &mut ctx.accounts.position;
        position.yes = 0;
        position.no = 0;

        let market = &mut ctx.accounts.market;
        market.sets_outstanding = market
            .sets_outstanding
            .checked_sub(payout)
            .ok_or(TweetMarketError::MathOverflow)?;

        transfer_out(
            &ctx.accounts.vault,
            &ctx.accounts.owner_usdc,
            &ctx.accounts.market,
            &ctx.accounts.token_program,
            payout,
        )?;

        emit!(Claimed {
            market: market_key,
            owner: owner_key,
            amount: payout,
        });
        Ok(())
    }

    pub fn claim_creator_fees(ctx: Context<ClaimCreatorFees>) -> Result<()> {
        let amount = ctx.accounts.market.creator_fees_accrued;
        require!(amount > 0, TweetMarketError::NothingToClaim);

        let market_key = ctx.accounts.market.key();
        let creator_key = ctx.accounts.creator.key();

        ctx.accounts.market.creator_fees_accrued = 0;

        transfer_out(
            &ctx.accounts.vault,
            &ctx.accounts.creator_usdc,
            &ctx.accounts.market,
            &ctx.accounts.token_program,
            amount,
        )?;

        emit!(FeesClaimed {
            market: market_key,
            to: creator_key,
            amount,
        });
        Ok(())
    }

    pub fn claim_protocol_fees(ctx: Context<ClaimProtocolFees>) -> Result<()> {
        require!(
            ctx.accounts.signer.key() == ctx.accounts.config.fee_recipient,
            TweetMarketError::NotAdmin
        );
        let amount = ctx.accounts.market.protocol_fees_accrued;
        require!(amount > 0, TweetMarketError::NothingToClaim);

        let market_key = ctx.accounts.market.key();
        let to = ctx.accounts.config.fee_recipient;

        ctx.accounts.market.protocol_fees_accrued = 0;

        transfer_out(
            &ctx.accounts.vault,
            &ctx.accounts.recipient_usdc,
            &ctx.accounts.market,
            &ctx.accounts.token_program,
            amount,
        )?;

        emit!(FeesClaimed {
            market: market_key,
            to,
            amount,
        });
        Ok(())
    }

    pub fn claim_bond(ctx: Context<ClaimBond>) -> Result<()> {
        require!(
            ctx.accounts.market.bond_state == BOND_CLAIMABLE,
            TweetMarketError::BondNotClaimable
        );
        let amount = ctx.accounts.market.bond_held;

        let market_key = ctx.accounts.market.key();
        let creator_key = ctx.accounts.creator.key();

        let market = &mut ctx.accounts.market;
        market.bond_held = 0;
        market.bond_state = BOND_PAID;

        transfer_out(
            &ctx.accounts.vault,
            &ctx.accounts.creator_usdc,
            &ctx.accounts.market,
            &ctx.accounts.token_program,
            amount,
        )?;

        emit!(BondPaid {
            market: market_key,
            to: creator_key,
            amount,
        });
        Ok(())
    }

    pub fn claim_referral(ctx: Context<ClaimReferral>) -> Result<()> {
        let amount = ctx.accounts.referrer.accrued;
        require!(amount > 0, TweetMarketError::NothingToClaim);

        let referrer_key = ctx.accounts.signer.key();

        ctx.accounts.referrer.accrued = 0;

        transfer_out_config(
            &ctx.accounts.ref_vault,
            &ctx.accounts.wallet_usdc,
            &ctx.accounts.config,
            &ctx.accounts.token_program,
            amount,
        )?;

        emit!(ReferralClaimed {
            referrer: referrer_key,
            amount,
        });
        Ok(())
    }
}