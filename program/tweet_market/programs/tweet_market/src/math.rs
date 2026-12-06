use anchor_lang::prelude::*;

use crate::state::TweetMarketError;

const BPS_DENOM: u128 = 10_000;

// ---------- Helpers ----------

/// Ceiling division: (a + b - 1) / b, all checked. Errors if b == 0.
pub fn ceil_div(a: u128, b: u128) -> Result<u128> {
    if b == 0 {
        return err!(TweetMarketError::MathOverflow);
    }
    let v = a
        .checked_add(b)
        .and_then(|x| x.checked_sub(1))
        .and_then(|x| x.checked_div(b))
        .ok_or(error!(TweetMarketError::MathOverflow))?;
    Ok(v)
}

/// Converts u128 back to u64, erroring with MathOverflow if it does not fit.
pub fn to_u64(v: u128) -> Result<u64> {
    u64::try_from(v).map_err(|_| error!(TweetMarketError::MathOverflow))
}

// ---------- Fee split ----------

#[derive(Clone, Copy, Debug)]
pub struct FeeSplit {
    pub fee_total: u128,
    pub lp_fee: u128,
    pub creator_fee: u128,
    pub protocol_fee: u128,
}

pub fn fee_split(
    fee_total: u128,
    creator_bps: u128,
    protocol_bps: u128,
    lp_bps: u128,
) -> Result<FeeSplit> {
    let total = creator_bps
        .checked_add(protocol_bps)
        .and_then(|x| x.checked_add(lp_bps))
        .ok_or(error!(TweetMarketError::MathOverflow))?;

    if total == 0 {
        return Ok(FeeSplit {
            fee_total,
            lp_fee: 0,
            creator_fee: 0,
            protocol_fee: 0,
        });
    }

    let lp_fee = fee_total
        .checked_mul(lp_bps)
        .and_then(|x| x.checked_div(total))
        .ok_or(error!(TweetMarketError::MathOverflow))?;
    let creator_fee = fee_total
        .checked_mul(creator_bps)
        .and_then(|x| x.checked_div(total))
        .ok_or(error!(TweetMarketError::MathOverflow))?;
    let protocol_fee = fee_total
        .checked_sub(lp_fee)
        .and_then(|x| x.checked_sub(creator_fee))
        .ok_or(error!(TweetMarketError::MathOverflow))?;

    Ok(FeeSplit {
        fee_total,
        lp_fee,
        creator_fee,
        protocol_fee,
    })
}

// ---------- Buy ----------

#[derive(Clone, Copy, Debug)]
pub struct BuyQuote {
    pub fee: FeeSplit,
    pub net: u128,
    pub shares_out: u128,
    pub new_yes: u128,
    pub new_no: u128,
}

pub fn quote_buy(
    yes: u128,
    no: u128,
    side: u8,
    usdc_in: u128,
    cbps: u128,
    pbps: u128,
    lbps: u128,
) -> Result<BuyQuote> {
    let total = cbps
        .checked_add(pbps)
        .and_then(|x| x.checked_add(lbps))
        .ok_or(error!(TweetMarketError::MathOverflow))?;

    let fee_total = ceil_div(
        usdc_in
            .checked_mul(total)
            .ok_or(error!(TweetMarketError::MathOverflow))?,
        BPS_DENOM,
    )?;
    let net = usdc_in
        .checked_sub(fee_total)
        .ok_or(error!(TweetMarketError::MathOverflow))?;
    let fee = fee_split(fee_total, cbps, pbps, lbps)?;

    let k = yes
        .checked_mul(no)
        .ok_or(error!(TweetMarketError::MathOverflow))?;

    let (y2, n2, shares_out) = match side {
        0 => {
            let n2 = no
                .checked_add(net)
                .ok_or(error!(TweetMarketError::MathOverflow))?;
            let y2 = ceil_div(k, n2)?;
            let shares_out = yes
                .checked_add(net)
                .and_then(|x| x.checked_sub(y2))
                .ok_or(error!(TweetMarketError::MathOverflow))?;
            (y2, n2, shares_out)
        }
        1 => {
            let y2 = yes
                .checked_add(net)
                .ok_or(error!(TweetMarketError::MathOverflow))?;
            let n2 = ceil_div(k, y2)?;
            let shares_out = no
                .checked_add(net)
                .and_then(|x| x.checked_sub(n2))
                .ok_or(error!(TweetMarketError::MathOverflow))?;
            (y2, n2, shares_out)
        }
        _ => return err!(TweetMarketError::BadSide),
    };

    if shares_out == 0 {
        return err!(TweetMarketError::ZeroAmount);
    }

    let new_yes = y2
        .checked_add(fee.lp_fee)
        .ok_or(error!(TweetMarketError::MathOverflow))?;
    let new_no = n2
        .checked_add(fee.lp_fee)
        .ok_or(error!(TweetMarketError::MathOverflow))?;

    Ok(BuyQuote {
        fee,
        net,
        shares_out,
        new_yes,
        new_no,
    })
}

// ---------- Sell ----------

#[derive(Clone, Copy, Debug)]
pub struct SellQuote {
    pub fee: FeeSplit,
    pub gross: u128,
    pub shares_in: u128,
    pub new_yes: u128,
    pub new_no: u128,
}

pub fn quote_sell(
    yes: u128,
    no: u128,
    side: u8,
    usdc_out: u128,
    cbps: u128,
    pbps: u128,
    lbps: u128,
) -> Result<SellQuote> {
    let total = cbps
        .checked_add(pbps)
        .and_then(|x| x.checked_add(lbps))
        .ok_or(error!(TweetMarketError::MathOverflow))?;
    if total >= BPS_DENOM {
        return err!(TweetMarketError::FeeTooHigh);
    }

    let denom = BPS_DENOM
        .checked_sub(total)
        .ok_or(error!(TweetMarketError::MathOverflow))?;
    let gross = ceil_div(
        usdc_out
            .checked_mul(BPS_DENOM)
            .ok_or(error!(TweetMarketError::MathOverflow))?,
        denom,
    )?;
    let fee_total = gross
        .checked_sub(usdc_out)
        .ok_or(error!(TweetMarketError::MathOverflow))?;
    let fee = fee_split(fee_total, cbps, pbps, lbps)?;

    let k = yes
        .checked_mul(no)
        .ok_or(error!(TweetMarketError::MathOverflow))?;

    let (y2, n2, shares_in) = match side {
        0 => {
            if no <= gross {
                return err!(TweetMarketError::InsufficientShares);
            }
            let n2 = no
                .checked_sub(gross)
                .ok_or(error!(TweetMarketError::MathOverflow))?;
            let y2 = ceil_div(k, n2)?;
            let shares_in = y2
                .checked_add(gross)
                .and_then(|x| x.checked_sub(yes))
                .ok_or(error!(TweetMarketError::MathOverflow))?;
            (y2, n2, shares_in)
        }
        1 => {
            if yes <= gross {
                return err!(TweetMarketError::InsufficientShares);
            }
            let y2 = yes
                .checked_sub(gross)
                .ok_or(error!(TweetMarketError::MathOverflow))?;
            let n2 = ceil_div(k, y2)?;
            let shares_in = n2
                .checked_add(gross)
                .and_then(|x| x.checked_sub(no))
                .ok_or(error!(TweetMarketError::MathOverflow))?;
            (y2, n2, shares_in)
        }
        _ => return err!(TweetMarketError::BadSide),
    };

    if shares_in == 0 {
        return err!(TweetMarketError::ZeroAmount);
    }

    let new_yes = y2
        .checked_add(fee.lp_fee)
        .ok_or(error!(TweetMarketError::MathOverflow))?;
    let new_no = n2
        .checked_add(fee.lp_fee)
        .ok_or(error!(TweetMarketError::MathOverflow))?;

    Ok(SellQuote {
        fee,
        gross,
        shares_in,
        new_yes,
        new_no,
    })
}

// ---------- Add liquidity ----------

#[derive(Clone, Copy, Debug)]
pub struct AddLiquidityQuote {
    pub lp_out: u128,
    pub pool_yes: u128,
    pub pool_no: u128,
    pub send_back_yes: u128,
    pub send_back_no: u128,
}

pub fn quote_add_liquidity(
    yes: u128,
    no: u128,
    lp_supply: u128,
    usdc_in: u128,
) -> Result<AddLiquidityQuote> {
    let max_r = yes.max(no);

    let lp_out = usdc_in
        .checked_mul(lp_supply)
        .ok_or(error!(TweetMarketError::MathOverflow))?
        .checked_div(max_r)
        .ok_or(error!(TweetMarketError::MathOverflow))?;
    if lp_out == 0 {
        return err!(TweetMarketError::ZeroAmount);
    }

    let pool_yes = ceil_div(
        usdc_in
            .checked_mul(yes)
            .ok_or(error!(TweetMarketError::MathOverflow))?,
        max_r,
    )?;
    let pool_no = ceil_div(
        usdc_in
            .checked_mul(no)
            .ok_or(error!(TweetMarketError::MathOverflow))?,
        max_r,
    )?;

    let send_back_yes = usdc_in
        .checked_sub(pool_yes)
        .ok_or(error!(TweetMarketError::MathOverflow))?;
    let send_back_no = usdc_in
        .checked_sub(pool_no)
        .ok_or(error!(TweetMarketError::MathOverflow))?;

    Ok(AddLiquidityQuote {
        lp_out,
        pool_yes,
        pool_no,
        send_back_yes,
        send_back_no,
    })
}

// ---------- Remove liquidity ----------

#[derive(Clone, Copy, Debug)]
pub struct RemoveLiquidityQuote {
    pub yes_out: u128,
    pub no_out: u128,
}

pub fn quote_remove_liquidity(
    yes: u128,
    no: u128,
    lp_supply: u128,
    lp_in: u128,
) -> Result<RemoveLiquidityQuote> {
    let yes_out = lp_in
        .checked_mul(yes)
        .ok_or(error!(TweetMarketError::MathOverflow))?
        .checked_div(lp_supply)
        .ok_or(error!(TweetMarketError::MathOverflow))?;
    let no_out = lp_in
        .checked_mul(no)
        .ok_or(error!(TweetMarketError::MathOverflow))?
        .checked_div(lp_supply)
        .ok_or(error!(TweetMarketError::MathOverflow))?;

    if yes <= yes_out || no <= no_out {
        return err!(TweetMarketError::LockedLiquidity);
    }

    Ok(RemoveLiquidityQuote { yes_out, no_out })
}

// ---------- Referral ----------

/// Referrer's cut of the protocol fee: protocol_fee * share_bps / 10000, rounded down.
/// Errors with FeeTooHigh if share_bps exceeds 10000.
pub fn referral_cut(protocol_fee: u128, share_bps: u128) -> Result<u128> {
    if share_bps > BPS_DENOM {
        return err!(TweetMarketError::FeeTooHigh);
    }
    let cut = protocol_fee
        .checked_mul(share_bps)
        .and_then(|x| x.checked_div(BPS_DENOM))
        .ok_or(error!(TweetMarketError::MathOverflow))?;
    Ok(cut)
}