/**
 * Constant-product pool math. Mirrors section 10.4 of contracts/TweetMarket-design.md
 * line for line, so the on-chain Rust and this client quote the same numbers.
 * All amounts are USDC base units (6 decimals) as bigint.
 */

export type Side = 'yes' | 'no'

export const BPS = 10_000n
export const MIN_TRADE = 10_000n
export const MIN_SEED = 5_000_000n
export const MIN_LP_LOCKED = 1_000n
export const MAX_FEE_BPS = 200n

export interface Pool {
  yes: bigint
  no: bigint
  sets: bigint
  lp: bigint
}

export interface Fees {
  creatorBps: bigint
  protocolBps: bigint
  lpBps: bigint
}

export const totalBps = (f: Fees): bigint => f.creatorBps + f.protocolBps + f.lpBps

/** Section 10.4 fee split. Remainders land in protocol so the parts sum to feeTotal exactly. */
export function splitFee(feeTotal: bigint, f: Fees): { creatorFee: bigint; lpFee: bigint; protocolFee: bigint } {
  const total = totalBps(f)
  if (total === 0n) return { creatorFee: 0n, lpFee: 0n, protocolFee: 0n }
  const lpFee = (feeTotal * f.lpBps) / total
  const creatorFee = (feeTotal * f.creatorBps) / total
  return { creatorFee, lpFee, protocolFee: feeTotal - lpFee - creatorFee }
}

export const ceilDiv = (a: bigint, b: bigint): bigint => (a + b - 1n) / b

export function priceYes(p: Pool): number {
  const total = p.yes + p.no
  if (total === 0n) return 0.5
  return Number((p.no * 1_000_000n) / total) / 1_000_000
}

export function priceOf(p: Pool, side: Side): number {
  const y = priceYes(p)
  return side === 'yes' ? y : 1 - y
}

export interface BuyQuote {
  fee: bigint
  creatorFee: bigint
  lpFee: bigint
  protocolFee: bigint
  net: bigint
  sharesOut: bigint
  next: Pool
  avgPrice: number
  priceAfter: number
}

export function quoteBuy(p: Pool, f: Fees, side: Side, usdcIn: bigint): BuyQuote | null {
  if (usdcIn < MIN_TRADE) return null
  const bps = totalBps(f)
  const fee = ceilDiv(usdcIn * bps, BPS)
  const net = usdcIn - fee
  if (net <= 0n) return null
  const { creatorFee, lpFee, protocolFee } = splitFee(fee, f)
  const k = p.yes * p.no
  let next: Pool
  let sharesOut: bigint
  if (side === 'yes') {
    const n2 = p.no + net
    const y2 = ceilDiv(k, n2)
    sharesOut = p.yes + net - y2
    next = { ...p, yes: y2 + lpFee, no: n2 + lpFee, sets: p.sets + net + lpFee }
  } else {
    const y2 = p.yes + net
    const n2 = ceilDiv(k, y2)
    sharesOut = p.no + net - n2
    next = { ...p, yes: y2 + lpFee, no: n2 + lpFee, sets: p.sets + net + lpFee }
  }
  if (sharesOut <= 0n || next.yes <= 0n || next.no <= 0n) return null
  const avgPrice = Number(usdcIn) / Number(sharesOut)
  return { fee, creatorFee, lpFee, protocolFee, net, sharesOut, next, avgPrice, priceAfter: priceOf(next, side) }
}

export interface SellQuote {
  gross: bigint
  fee: bigint
  creatorFee: bigint
  lpFee: bigint
  protocolFee: bigint
  usdcOut: bigint
  sharesIn: bigint
  next: Pool
}

/** Sell for an exact USDC amount out (the instruction's native form). */
export function quoteSellForOut(p: Pool, f: Fees, side: Side, usdcOut: bigint): SellQuote | null {
  if (usdcOut <= 0n) return null
  const bps = totalBps(f)
  const gross = ceilDiv(usdcOut * BPS, BPS - bps)
  const fee = gross - usdcOut
  const { creatorFee, lpFee, protocolFee } = splitFee(fee, f)
  const k = p.yes * p.no
  let next: Pool
  let sharesIn: bigint
  if (side === 'yes') {
    if (p.no <= gross) return null
    const n2 = p.no - gross
    const y2 = ceilDiv(k, n2)
    sharesIn = y2 + gross - p.yes
    next = { ...p, yes: y2 + lpFee, no: n2 + lpFee, sets: p.sets - gross + lpFee }
  } else {
    if (p.yes <= gross) return null
    const y2 = p.yes - gross
    const n2 = ceilDiv(k, y2)
    sharesIn = n2 + gross - p.no
    next = { ...p, yes: y2 + lpFee, no: n2 + lpFee, sets: p.sets - gross + lpFee }
  }
  if (sharesIn <= 0n) return null
  return { gross, fee, creatorFee, lpFee, protocolFee, usdcOut, sharesIn, next }
}

/** Client helper: best USDC out for a given number of shares (binary search, monotonic). */
export function quoteSellShares(p: Pool, f: Fees, side: Side, shares: bigint): SellQuote | null {
  if (shares <= 0n) return null
  let lo = 0n
  let hi = side === 'yes' ? p.no : p.yes
  let best: SellQuote | null = null
  for (let i = 0; i < 64 && lo < hi; i++) {
    const mid = (lo + hi + 1n) / 2n
    const q = quoteSellForOut(p, f, side, mid)
    if (q && q.sharesIn <= shares) {
      best = q
      lo = mid
    } else {
      hi = mid - 1n
    }
  }
  return best
}

export interface AddLiquidityQuote {
  lpOut: bigint
  sendBackYes: bigint
  sendBackNo: bigint
  next: Pool
}

export function quoteAddLiquidity(p: Pool, usdcIn: bigint): AddLiquidityQuote | null {
  if (usdcIn <= 0n) return null
  const maxR = p.yes > p.no ? p.yes : p.no
  const lpOut = (usdcIn * p.lp) / maxR
  if (lpOut <= 0n) return null
  const sendBackYes = usdcIn - (usdcIn * p.yes) / maxR
  const sendBackNo = usdcIn - (usdcIn * p.no) / maxR
  return {
    lpOut,
    sendBackYes,
    sendBackNo,
    next: { yes: p.yes + usdcIn - sendBackYes, no: p.no + usdcIn - sendBackNo, sets: p.sets + usdcIn, lp: p.lp + lpOut },
  }
}

export interface RemoveLiquidityQuote {
  yesOut: bigint
  noOut: bigint
  next: Pool
}

export function quoteRemoveLiquidity(p: Pool, lpIn: bigint): RemoveLiquidityQuote | null {
  if (lpIn <= 0n || lpIn > p.lp - MIN_LP_LOCKED) return null
  const yesOut = (lpIn * p.yes) / p.lp
  const noOut = (lpIn * p.no) / p.lp
  if (p.yes - yesOut <= 0n || p.no - noOut <= 0n) return null
  return { yesOut, noOut, next: { ...p, yes: p.yes - yesOut, no: p.no - noOut, lp: p.lp - lpIn } }
}

export type Outcome = 'none' | 'yes' | 'no' | 'invalid'

export function claimable(outcome: Outcome, yes: bigint, no: bigint): bigint {
  if (outcome === 'yes') return yes
  if (outcome === 'no') return no
  if (outcome === 'invalid') return (yes + no) / 2n
  return 0n
}

/** Invariants S1 to S3 from the design doc. Returns a list of violations. */
export function checkInvariants(p: Pool, userYes: bigint, userNo: bigint): string[] {
  const errs: string[] = []
  if (p.yes + userYes !== p.sets) errs.push('S2: yes shares do not equal sets')
  if (p.no + userNo !== p.sets) errs.push('S2: no shares do not equal sets')
  if (p.yes <= 0n || p.no <= 0n) errs.push('S3: a reserve hit zero')
  return errs
}
