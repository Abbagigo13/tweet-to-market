import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  MIN_LP_LOCKED,
  MIN_SEED,
  claimable,
  priceYes,
  quoteAddLiquidity,
  quoteBuy,
  quoteRemoveLiquidity,
  quoteSellForOut,
  type Fees,
  type Outcome,
  type Pool,
  type Side,
} from './pool'

/**
 * Sandbox market engine. It runs the exact pool math from the program spec in the
 * browser and keeps state in localStorage, so the whole flow (create, trade, resolve,
 * claim) works before the Solana program is deployed. `MarketsAdapter` is the seam:
 * the devnet adapter replaces these actions with program instructions.
 */

export type Status = 'open' | 'resolved' | 'voided'
export type BondState = 'held' | 'claimable' | 'paid' | 'forfeited'

export interface HistoryPoint {
  t: number
  p: number
}

export interface Market {
  id: string
  sample: boolean
  mine: boolean
  tweetUrl: string
  question: string
  criteria: string
  createdAt: number
  closeTs: number
  resolveDeadline: number
  status: Status
  outcome: Outcome
  pool: Pool
  fees: Fees
  creatorFees: bigint
  protocolFees: bigint
  volume: bigint
  tradeCount: number
  history: HistoryPoint[]
  bond: bigint
  bondState: BondState
}

export interface Position {
  yes: bigint
  no: bigint
  lp: bigint
}

export interface Activity {
  id: string
  marketId: string
  t: number
  kind: string
  detail: string
}

export interface State {
  v: 2
  balance: bigint
  markets: Market[]
  positions: Record<string, Position>
  activity: Activity[]
}

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string }

const KEY = 'tweetmarket.sandbox.v2'
const USDC = 1_000_000n
const START_BALANCE = 100n * USDC
const DEFAULT_FEES: Fees = { creatorBps: 50n, protocolBps: 50n, lpBps: 100n }
export const BOND = 5n * USDC
const DAY = 86_400
const nowSec = () => Math.floor(Date.now() / 1000)

const replacer = (_: string, v: unknown) => (typeof v === 'bigint' ? { $b: v.toString() } : v)
const reviver = (_: string, v: unknown) =>
  v && typeof v === 'object' && '$b' in (v) ? BigInt((v as { $b: string }).$b) : v

function samples(): Market[] {
  const t = nowSec()
  const mk = (id: string, question: string, criteria: string, days: number): Market => ({
    id,
    sample: true,
    mine: false,
    tweetUrl: '',
    question,
    criteria,
    createdAt: t,
    closeTs: t + days * DAY,
    resolveDeadline: t + (days + 7) * DAY,
    status: 'open',
    outcome: 'none',
    pool: { yes: 50n * USDC, no: 50n * USDC, sets: 50n * USDC, lp: 50n * USDC },
    fees: DEFAULT_FEES,
    creatorFees: 0n,
    protocolFees: 0n,
    volume: 0n,
    tradeCount: 0,
    history: [{ t, p: 0.5 }],
    bond: BOND,
    bondState: 'held',
  })
  return [
    mk('sample_sol300', 'Will SOL close above $300 on the last day of the year?', 'Resolves YES if the CoinGecko daily close for SOL/USD is above 300.', 30),
    mk('sample_ship', 'Will this team ship the v2 launch before the next hackathon deadline?', 'Resolves YES if a public release tag for v2 exists by the close time.', 12),
    mk('sample_thread', 'Will this thread pass 10,000 likes within 48 hours?', 'Resolves YES if the like count shown on the tweet is at least 10,000 at close.', 2),
    mk('sample_stream', 'Will the livestream start on time?', 'Resolves YES if the stream goes live within 5 minutes of the announced start.', 1),
  ]
}

function initial(): State {
  return { v: 2, balance: START_BALANCE, markets: samples(), positions: {}, activity: [] }
}

function load(): State {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const s = JSON.parse(raw, reviver) as State
      if (s.v === 2) return s
    }
  } catch {
    /* fall through to a fresh state */
  }
  return initial()
}

let state: State = load()
const listeners = new Set<() => void>()

function commit(next: State) {
  state = next
  try {
    localStorage.setItem(KEY, JSON.stringify(state, replacer))
  } catch {
    /* storage full or blocked: keep working in memory */
  }
  for (const l of listeners) l()
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export const useSandbox = (): State => useSyncExternalStore(subscribe, () => state)

export function useNow(intervalMs = 1000): number {
  const [n, setN] = useState(nowSec())
  useEffect(() => {
    const id = setInterval(() => setN(nowSec()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return n
}

export const emptyPosition = (): Position => ({ yes: 0n, no: 0n, lp: 0n })
export const getPosition = (s: State, id: string): Position => s.positions[id] ?? emptyPosition()

function patchMarket(s: State, id: string, fn: (m: Market) => Market): Market[] {
  return s.markets.map((m) => (m.id === id ? fn(m) : m))
}

function log(s: State, marketId: string, kind: string, detail: string): Activity[] {
  const a: Activity = { id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, marketId, t: nowSec(), kind, detail }
  return [a, ...s.activity].slice(0, 80)
}

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error })
const fmt = (n: bigint) => (Number(n) / 1e6).toFixed(2)

/** Bond forfeit (section 10.4): the bond becomes extra sets in both reserves, so LPs receive it pro rata. */
function forfeit(m: Market): Market {
  if (m.bondState !== 'held') return m
  return {
    ...m,
    bondState: 'forfeited',
    pool: { ...m.pool, yes: m.pool.yes + m.bond, no: m.pool.no + m.bond, sets: m.pool.sets + m.bond },
  }
}

function isTradable(m: Market, paused = false): string | null {
  if (paused) return 'Trading is paused'
  if (m.status !== 'open') return 'This market is no longer open'
  if (nowSec() >= m.closeTs) return 'This market has closed'
  return null
}

export interface CreateInput {
  tweetUrl: string
  question: string
  criteria: string
  closeInSec: number
  resolveWindowDays: number
  seed: bigint
}

export function createMarket(i: CreateInput): Result<{ id: string }> {
  const q = i.question.trim()
  if (!q) return fail('Add a question')
  if (new TextEncoder().encode(q).length > 140) return fail('Question is over 140 bytes')
  if (i.seed < MIN_SEED) return fail('Seed liquidity must be at least 5.00 USDC')
  if (i.seed + BOND > state.balance) return fail('Not enough sandbox USDC (seed plus 5.00 USDC bond)')
  if (i.closeInSec < 30 || i.closeInSec > 90 * DAY) return fail('Close time must be within 90 days')
  if (i.resolveWindowDays < 1 || i.resolveWindowDays > 14) return fail('Resolve window is 1 to 14 days')
  const t = nowSec()
  const id = `m_${Date.now().toString(36)}`
  const m: Market = {
    id,
    sample: false,
    mine: true,
    tweetUrl: i.tweetUrl.trim(),
    question: q,
    criteria: i.criteria.trim(),
    createdAt: t,
    closeTs: t + i.closeInSec,
    resolveDeadline: t + i.closeInSec + i.resolveWindowDays * DAY,
    status: 'open',
    outcome: 'none',
    pool: { yes: i.seed, no: i.seed, sets: i.seed, lp: i.seed },
    fees: DEFAULT_FEES,
    creatorFees: 0n,
    protocolFees: 0n,
    volume: 0n,
    tradeCount: 0,
    history: [{ t, p: 0.5 }],
    bond: BOND,
    bondState: 'held',
  }
  const pos: Position = { yes: 0n, no: 0n, lp: i.seed - MIN_LP_LOCKED }
  commit({
    ...state,
    balance: state.balance - i.seed - BOND,
    markets: [m, ...state.markets],
    positions: { ...state.positions, [id]: pos },
    activity: log(state, id, 'create', `Seeded ${fmt(i.seed)} USDC, bond ${fmt(BOND)} USDC locked`),
  })
  return { ok: true, id }
}

export function buy(id: string, side: Side, usdcIn: bigint, minSharesOut: bigint): Result<{ shares: bigint }> {
  const m = state.markets.find((x) => x.id === id)
  if (!m) return fail('Market not found')
  const err = isTradable(m)
  if (err) return fail(err)
  if (usdcIn > state.balance) return fail('Not enough sandbox USDC')
  const q = quoteBuy(m.pool, m.fees, side, usdcIn)
  if (!q) return fail('Amount too small')
  if (q.sharesOut < minSharesOut) return fail('Price moved past your slippage limit')
  const pos = getPosition(state, id)
  const nextPos: Position = { ...pos, [side]: pos[side] + q.sharesOut }
  commit({
    ...state,
    balance: state.balance - usdcIn,
    markets: patchMarket(state, id, (x) => ({
      ...x,
      pool: q.next,
      creatorFees: x.creatorFees + q.creatorFee,
      protocolFees: x.protocolFees + q.protocolFee,
      volume: x.volume + usdcIn,
      tradeCount: x.tradeCount + 1,
      history: [...x.history, { t: nowSec(), p: priceYes(q.next) }].slice(-200),
    })),
    positions: { ...state.positions, [id]: nextPos },
    activity: log(state, id, 'buy', `Bought ${side.toUpperCase()} for ${fmt(usdcIn)} USDC`),
  })
  return { ok: true, shares: q.sharesOut }
}

export function sell(id: string, side: Side, usdcOut: bigint, maxSharesIn: bigint): Result<{ out: bigint }> {
  const m = state.markets.find((x) => x.id === id)
  if (!m) return fail('Market not found')
  const err = isTradable(m)
  if (err) return fail(err)
  const q = quoteSellForOut(m.pool, m.fees, side, usdcOut)
  if (!q) return fail('Pool cannot fill that amount')
  if (q.sharesIn > maxSharesIn) return fail('Price moved past your slippage limit')
  const pos = getPosition(state, id)
  if (pos[side] < q.sharesIn) return fail('Not enough shares')
  commit({
    ...state,
    balance: state.balance + usdcOut,
    markets: patchMarket(state, id, (x) => ({
      ...x,
      pool: q.next,
      creatorFees: x.creatorFees + q.creatorFee,
      protocolFees: x.protocolFees + q.protocolFee,
      volume: x.volume + usdcOut,
      tradeCount: x.tradeCount + 1,
      history: [...x.history, { t: nowSec(), p: priceYes(q.next) }].slice(-200),
    })),
    positions: { ...state.positions, [id]: { ...pos, [side]: pos[side] - q.sharesIn } },
    activity: log(state, id, 'sell', `Sold ${side.toUpperCase()} for ${fmt(usdcOut)} USDC`),
  })
  return { ok: true, out: usdcOut }
}

export function addLiquidity(id: string, usdcIn: bigint): Result {
  const m = state.markets.find((x) => x.id === id)
  if (!m) return fail('Market not found')
  const err = isTradable(m)
  if (err) return fail(err)
  if (usdcIn > state.balance) return fail('Not enough sandbox USDC')
  const q = quoteAddLiquidity(m.pool, usdcIn)
  if (!q) return fail('Amount too small')
  const pos = getPosition(state, id)
  commit({
    ...state,
    balance: state.balance - usdcIn,
    markets: patchMarket(state, id, (x) => ({ ...x, pool: q.next })),
    positions: {
      ...state.positions,
      [id]: { yes: pos.yes + q.sendBackYes, no: pos.no + q.sendBackNo, lp: pos.lp + q.lpOut },
    },
    activity: log(state, id, 'liquidity', `Added ${fmt(usdcIn)} USDC of liquidity`),
  })
  return { ok: true }
}

export function removeLiquidity(id: string, lpIn: bigint): Result {
  const m = state.markets.find((x) => x.id === id)
  if (!m) return fail('Market not found')
  const pos = getPosition(state, id)
  if (lpIn > pos.lp) return fail('Not enough liquidity shares')
  const q = quoteRemoveLiquidity(m.pool, lpIn)
  if (!q) return fail('That amount would drain the pool')
  commit({
    ...state,
    markets: patchMarket(state, id, (x) => ({ ...x, pool: q.next })),
    positions: {
      ...state.positions,
      [id]: { yes: pos.yes + q.yesOut, no: pos.no + q.noOut, lp: pos.lp - lpIn },
    },
    activity: log(state, id, 'liquidity', 'Removed liquidity, shares credited to your position'),
  })
  return { ok: true }
}

export function redeemSets(id: string): Result<{ amount: bigint }> {
  const m = state.markets.find((x) => x.id === id)
  if (!m) return fail('Market not found')
  const pos = getPosition(state, id)
  const amount = pos.yes < pos.no ? pos.yes : pos.no
  if (amount <= 0n) return fail('You need both YES and NO to redeem')
  commit({
    ...state,
    balance: state.balance + amount,
    markets: patchMarket(state, id, (x) => ({ ...x, pool: { ...x.pool, sets: x.pool.sets - amount } })),
    positions: { ...state.positions, [id]: { ...pos, yes: pos.yes - amount, no: pos.no - amount } },
    activity: log(state, id, 'redeem', `Redeemed ${fmt(amount)} complete sets`),
  })
  return { ok: true, amount }
}

export function resolve(id: string, outcome: 'yes' | 'no' | 'invalid'): Result {
  const m = state.markets.find((x) => x.id === id)
  if (!m) return fail('Market not found')
  if (!m.mine) return fail('Only the creator can resolve')
  if (m.status !== 'open') return fail('Already resolved')
  const t = nowSec()
  if (t < m.closeTs) return fail('The market has not closed yet')
  if (t > m.resolveDeadline) return fail('The resolve window has passed')
  commit({
    ...state,
    markets: patchMarket(state, id, (x) =>
      outcome === 'invalid' ? forfeit({ ...x, status: 'resolved', outcome }) : { ...x, status: 'resolved', outcome, bondState: 'claimable' },
    ),
    activity: log(state, id, 'resolve', outcome === 'invalid' ? 'Resolved INVALID, bond forfeited to the pool' : `Resolved ${outcome.toUpperCase()}`),
  })
  return { ok: true }
}

export function voidExpired(id: string): Result {
  const m = state.markets.find((x) => x.id === id)
  if (!m) return fail('Market not found')
  if (m.status !== 'open') return fail('Already settled')
  if (nowSec() <= m.resolveDeadline) return fail('The resolve window is still open')
  commit({
    ...state,
    markets: patchMarket(state, id, (x) => forfeit({ ...x, status: 'voided', outcome: 'invalid' })),
    activity: log(state, id, 'void', 'Market voided, shares pay 0.50 USDC each, bond forfeited to the pool'),
  })
  return { ok: true }
}

export function claim(id: string): Result<{ amount: bigint }> {
  const m = state.markets.find((x) => x.id === id)
  if (!m) return fail('Market not found')
  if (m.status === 'open') return fail('Market is still open')
  const pos = getPosition(state, id)
  const amount = claimable(m.outcome, pos.yes, pos.no)
  if (amount <= 0n) return fail('Nothing to claim')
  commit({
    ...state,
    balance: state.balance + amount,
    markets: patchMarket(state, id, (x) => ({ ...x, pool: { ...x.pool, sets: x.pool.sets - amount } })),
    positions: { ...state.positions, [id]: { ...pos, yes: 0n, no: 0n } },
    activity: log(state, id, 'claim', `Claimed ${fmt(amount)} USDC`),
  })
  return { ok: true, amount }
}

export function claimCreatorFees(id: string): Result<{ amount: bigint }> {
  const m = state.markets.find((x) => x.id === id)
  if (!m || !m.mine) return fail('Only the creator can claim creator fees')
  if (m.creatorFees <= 0n) return fail('No fees to claim')
  const amount = m.creatorFees
  commit({
    ...state,
    balance: state.balance + amount,
    markets: patchMarket(state, id, (x) => ({ ...x, creatorFees: 0n })),
    activity: log(state, id, 'fees', `Claimed ${fmt(amount)} USDC in creator fees`),
  })
  return { ok: true, amount }
}

export function claimBond(id: string): Result<{ amount: bigint }> {
  const m = state.markets.find((x) => x.id === id)
  if (!m || !m.mine) return fail('Only the creator can claim the bond')
  if (m.bondState !== 'claimable') return fail('The bond is not claimable')
  commit({
    ...state,
    balance: state.balance + m.bond,
    markets: patchMarket(state, id, (x) => ({ ...x, bondState: 'paid' })),
    activity: log(state, id, 'bond', `Bond of ${fmt(m.bond)} USDC returned`),
  })
  return { ok: true, amount: m.bond }
}

export interface CreatorStats {
  created: number
  resolved: number
  invalid: number
  voided: number
}

/** Mirrors the onchain CreatorStats account, computed from the markets you created in this sandbox. */
export function creatorStats(s: State): CreatorStats {
  const mine = s.markets.filter((m) => m.mine)
  return {
    created: mine.length,
    resolved: mine.filter((m) => m.status === 'resolved' && m.outcome !== 'invalid').length,
    invalid: mine.filter((m) => m.status === 'resolved' && m.outcome === 'invalid').length,
    voided: mine.filter((m) => m.status === 'voided').length,
  }
}

export function topUp(): void {
  commit({ ...state, balance: state.balance + 100n * USDC })
}

export function resetSandbox(): void {
  commit(initial())
}
