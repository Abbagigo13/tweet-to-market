import { PublicKey, TransactionInstruction } from '@solana/web3.js'
import {
  MEMO_PROGRAM,
  buildIx,
  chainNow,
  configPda,
  createUsdcAtaIx,
  creatorStatsPda,
  fetchCreatorStats,
  fetchPosition,
  marketPda,
  positionPda,
  sendInstructions,
  sha256Bytes,
  USDC_MINT,
  usdcAta,
  vaultPda,
  type WalletSigner,
} from './program'
import type { Market, Position } from './view'

const RULE_MAX_BYTES = 400

const memoIx = (text: string) =>
  new TransactionInstruction({ programId: MEMO_PROGRAM, keys: [], data: Buffer.from(new TextEncoder().encode(text)) })

/** Accounts shared by every instruction that moves USDC for a market. */
function tradeAccounts(w: WalletSigner, m: Market) {
  return {
    trader: w.publicKey,
    config: configPda(),
    market: m.address,
    vault: vaultPda(m.address),
    trader_usdc: usdcAta(w.publicKey),
    position: positionPda(m.address, w.publicKey),
  }
}

async function openPositionIfNeeded(w: WalletSigner, m: Market): Promise<TransactionInstruction[]> {
  const pos = await fetchPosition(m.address, w.publicKey)
  if (pos) return []
  return [buildIx('open_position', { signer: w.publicKey, market: m.address, position: positionPda(m.address, w.publicKey) })]
}

export interface CreateParams {
  tweetId: bigint
  question: string
  criteria: string
  closeInSec: number
  resolveWindowDays: number
  seed: bigint
}

export async function createMarket(w: WalletSigner, p: CreateParams): Promise<{ sig: string; market: PublicKey }> {
  if (new TextEncoder().encode(p.criteria).length > RULE_MAX_BYTES) throw new Error('The resolution rule is too long (400 bytes max).')
  const nonce = BigInt(Date.now())
  const market = marketPda(w.publicKey, nonce)
  const now = await chainNow()
  const ixs: TransactionInstruction[] = []
  if (!(await fetchCreatorStats(w.publicKey))) {
    ixs.push(buildIx('init_creator_stats', { signer: w.publicKey, creator_stats: creatorStatsPda(w.publicKey) }))
  }
  ixs.push(
    buildIx(
      'create_market',
      {
        creator: w.publicKey,
        config: configPda(),
        market,
        usdc_mint: USDC_MINT,
        vault: vaultPda(market),
        creator_usdc: usdcAta(w.publicKey),
        position: positionPda(market, w.publicKey),
        creator_stats: creatorStatsPda(w.publicKey),
      },
      {
        nonce,
        tweet_id: p.tweetId,
        question: p.question,
        criteria_hash: await sha256Bytes(p.criteria),
        close_ts: BigInt(now + p.closeInSec),
        resolve_window_secs: BigInt(p.resolveWindowDays * 86_400),
        seed: p.seed,
      },
    ),
    memoIx(`tm1|${p.criteria}`),
  )
  return { sig: await sendInstructions(w, ixs), market }
}

export async function buy(w: WalletSigner, m: Market, side: 0 | 1, usdcIn: bigint, minSharesOut: bigint): Promise<string> {
  const ixs = [createUsdcAtaIx(w.publicKey, w.publicKey), ...(await openPositionIfNeeded(w, m))]
  ixs.push(buildIx('buy', tradeAccounts(w, m), { side, usdc_in: usdcIn, min_shares_out: minSharesOut }))
  return sendInstructions(w, ixs)
}

export async function sell(w: WalletSigner, m: Market, side: 0 | 1, usdcOut: bigint, maxSharesIn: bigint): Promise<string> {
  return sendInstructions(w, [buildIx('sell', tradeAccounts(w, m), { side, usdc_out: usdcOut, max_shares_in: maxSharesIn })])
}

export async function addLiquidity(w: WalletSigner, m: Market, usdcIn: bigint, minLpOut: bigint): Promise<string> {
  const ixs = [createUsdcAtaIx(w.publicKey, w.publicKey), ...(await openPositionIfNeeded(w, m))]
  ixs.push(buildIx('add_liquidity', tradeAccounts(w, m), { usdc_in: usdcIn, min_lp_out: minLpOut }))
  return sendInstructions(w, ixs)
}

const removeIx = (w: WalletSigner, m: Market, lpIn: bigint) =>
  buildIx('remove_liquidity', { trader: w.publicKey, market: m.address, position: positionPda(m.address, w.publicKey) }, { lp_in: lpIn })

export const removeLiquidity = (w: WalletSigner, m: Market, lpIn: bigint) => sendInstructions(w, [removeIx(w, m, lpIn)])

export async function redeemSets(w: WalletSigner, m: Market, amount: bigint): Promise<string> {
  const { trader, market, vault, trader_usdc, position } = tradeAccounts(w, m)
  return sendInstructions(w, [buildIx('redeem_sets', { trader, market, vault, trader_usdc, position }, { amount })])
}

export async function resolveMarket(w: WalletSigner, m: Market, outcome: 1 | 2 | 3): Promise<string> {
  return sendInstructions(w, [
    buildIx('resolve', { creator: w.publicKey, market: m.address, creator_stats: creatorStatsPda(w.publicKey) }, { outcome }),
  ])
}

export async function voidExpired(w: WalletSigner, m: Market): Promise<string> {
  return sendInstructions(w, [
    buildIx('void_expired', { caller: w.publicKey, market: m.address, creator_stats: creatorStatsPda(new PublicKey(m.creator)) }),
  ])
}

/** Claim winnings. If the wallet still holds liquidity shares they are withdrawn first, in the same transaction. */
export async function claim(w: WalletSigner, m: Market, pos: Position): Promise<string> {
  const ixs: TransactionInstruction[] = [createUsdcAtaIx(w.publicKey, w.publicKey)]
  if (pos.lp > 0n) ixs.push(removeIx(w, m, pos.lp))
  ixs.push(
    buildIx('claim', {
      owner: w.publicKey,
      market: m.address,
      vault: vaultPda(m.address),
      owner_usdc: usdcAta(w.publicKey),
      position: positionPda(m.address, w.publicKey),
    }),
  )
  return sendInstructions(w, ixs)
}

export async function claimCreatorFees(w: WalletSigner, m: Market): Promise<string> {
  return sendInstructions(w, [
    buildIx('claim_creator_fees', { creator: w.publicKey, market: m.address, vault: vaultPda(m.address), creator_usdc: usdcAta(w.publicKey) }),
  ])
}

export async function claimBond(w: WalletSigner, m: Market): Promise<string> {
  return sendInstructions(w, [
    buildIx('claim_bond', { creator: w.publicKey, market: m.address, vault: vaultPda(m.address), creator_usdc: usdcAta(w.publicKey) }),
  ])
}

export async function claimProtocolFees(w: WalletSigner, m: Market): Promise<string> {
  return sendInstructions(w, [
    createUsdcAtaIx(w.publicKey, w.publicKey),
    buildIx('claim_protocol_fees', {
      signer: w.publicKey,
      config: configPda(),
      market: m.address,
      vault: vaultPda(m.address),
      recipient_usdc: usdcAta(w.publicKey),
    }),
  ])
}
