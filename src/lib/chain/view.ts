import type { PublicKey } from '@solana/web3.js'
import type { Fees, Outcome, Pool } from '@/lib/pool'
import type { MarketAccount, MarketRow } from './program'

export type Status = 'open' | 'resolved' | 'voided'
export type BondState = 'held' | 'claimable' | 'paid' | 'forfeited'

/** UI-friendly view of an onchain Market account. */
export interface Market {
  id: string
  address: PublicKey
  creator: string
  nonce: bigint
  tweetId: string
  tweetUrl: string
  question: string
  criteriaHash: string
  createdAt: number
  closeTs: number
  resolveDeadline: number
  status: Status
  outcome: Outcome
  pool: Pool
  fees: Fees
  creatorFees: bigint
  protocolFees: bigint
  bond: bigint
  bondState: BondState
  kind: 'manual' | 'price'
  /** Share of the protocol fee paid to a referrer, in basis points of that fee. */
  referralShareBps: number
}

const OUTCOMES: Outcome[] = ['none', 'yes', 'no', 'invalid']
const STATUSES: Status[] = ['open', 'resolved', 'voided']
const BOND_STATES: BondState[] = ['held', 'claimable', 'paid', 'forfeited']

const hex = (a: number[]) => a.map((b) => b.toString(16).padStart(2, '0')).join('')

export function toMarket(row: MarketRow): Market {
  const a: MarketAccount = row.m
  return {
    id: row.address.toBase58(),
    address: row.address,
    creator: a.creator.toBase58(),
    nonce: a.nonce,
    tweetId: a.tweet_id.toString(),
    tweetUrl: `https://x.com/i/status/${a.tweet_id.toString()}`,
    question: a.question,
    criteriaHash: hex(a.criteria_hash),
    createdAt: Number(a.created_at),
    closeTs: Number(a.close_ts),
    resolveDeadline: Number(a.resolve_deadline),
    status: STATUSES[a.status] ?? 'open',
    outcome: OUTCOMES[a.outcome] ?? 'none',
    pool: { yes: a.yes_reserve, no: a.no_reserve, sets: a.sets_outstanding, lp: a.lp_supply },
    fees: {
      creatorBps: BigInt(a.creator_fee_bps),
      protocolBps: BigInt(a.protocol_fee_bps),
      lpBps: BigInt(a.lp_fee_bps),
    },
    creatorFees: a.creator_fees_accrued,
    protocolFees: a.protocol_fees_accrued,
    bond: a.bond_held,
    bondState: BOND_STATES[a.bond_state] ?? 'held',
    kind: a.kind === 1 ? 'price' : 'manual',
    referralShareBps: a.referral_share_bps,
  }
}

export interface Position {
  yes: bigint
  no: bigint
  lp: bigint
}

export const EMPTY_POSITION: Position = { yes: 0n, no: 0n, lp: 0n }
