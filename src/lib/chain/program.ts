import {
  Connection,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  clusterApiUrl,
} from '@solana/web3.js'
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction } from '@solana/spl-token'
import { accountDiscriminator, decodeAccount, decodeEvent, encodeInstruction, idl, instructionDef, usesNextIdl } from './codec'

export const PROGRAM_ID = new PublicKey(idl.address)
/** Circle's devnet USDC (https://developers.circle.com/stablecoins/usdc-contract-addresses). */
export const USDC_MINT = new PublicKey('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU')
/** The only wallet the program lets call initialize_config (hard-coded in the program). */
export const INITIALIZER = new PublicKey('3e1oxZRpSktbzKi9o7PnpCyrUJHjruVxSDRcrpctUdqj')
export const PAUSER = new PublicKey('sStWj9YxERhz2C38KEECSjaeydsLBsgTHX8oiof4uBW')

const PUBLIC_RPC = clusterApiUrl('devnet')
const RPC = (import.meta.env.VITE_SOLANA_RPC as string | undefined) || PUBLIC_RPC
const usingCustomRpc = RPC !== PUBLIC_RPC
// Rate-limit retries are handled by our own timeouts and fallback, so the client's built-in backoff is off.
export const connection = new Connection(RPC, { commitment: 'confirmed', disableRetryOnRateLimit: true })
const publicConnection = new Connection(PUBLIC_RPC, { commitment: 'confirmed', disableRetryOnRateLimit: true })

/** Host of the configured endpoint, never the path or key. */
export const rpcHost = (): string => {
  try {
    return new URL(RPC).host
  } catch {
    return 'unknown'
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = setTimeout(() => reject(new Error(`${label} did not answer within ${ms / 1000}s`)), ms)
    p.then(
      (v) => {
        clearTimeout(id)
        resolve(v)
      },
      (e: unknown) => {
        clearTimeout(id)
        reject(e instanceof Error ? e : new Error(String(e)))
      },
    )
  })
}

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, ' ').slice(0, 260)

export interface RpcCheck {
  name: string
  ok: boolean
  ms: number
  detail: string
}

/** Runs the calls the app depends on against the configured endpoint and the public devnet endpoint. */
export async function diagnoseRpc(): Promise<RpcCheck[]> {
  const disc = accountDiscriminator('Market')
  const gpa = (c: Connection) =>
    c.getProgramAccounts(PROGRAM_ID, { filters: [{ memcmp: { offset: 0, bytes: bs58encode(disc) } }] }).then((a) => `${a.length} markets`)
  const targets: { label: string; c: Connection }[] = [{ label: usingCustomRpc ? `Your RPC (${rpcHost()})` : 'Public devnet', c: connection }]
  if (usingCustomRpc) targets.push({ label: 'Public devnet', c: publicConnection })
  const out: RpcCheck[] = []
  for (const t of targets) {
    const calls: [string, () => Promise<string>][] = [
      ['getVersion', () => t.c.getVersion().then((v) => v['solana-core'])],
      ['getSlot', () => t.c.getSlot().then(String)],
      ['getProgramAccounts', () => gpa(t.c)],
    ]
    for (const [name, fn] of calls) {
      const t0 = performance.now()
      try {
        const detail = await withTimeout(fn(), 10_000, name)
        out.push({ name: `${t.label}: ${name}`, ok: true, ms: Math.round(performance.now() - t0), detail })
      } catch (e) {
        out.push({ name: `${t.label}: ${name}`, ok: false, ms: Math.round(performance.now() - t0), detail: errText(e) })
      }
    }
  }
  return out
}

export const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`
export const explorerAddr = (a: string) => `https://explorer.solana.com/address/${a}?cluster=devnet`

// ---------- PDAs ----------

const enc = new TextEncoder()
const u64le = (n: bigint) => {
  const b = new Uint8Array(8)
  new DataView(b.buffer).setBigUint64(0, n, true)
  return b
}
const pda = (seeds: Uint8Array[]) => PublicKey.findProgramAddressSync(seeds, PROGRAM_ID)[0]

export const configPda = () => pda([enc.encode('config')])
export const refVaultPda = () => pda([enc.encode('ref_vault')])
export const referrerPda = (w: PublicKey) => pda([enc.encode('referrer'), w.toBytes()])
export const creatorStatsPda = (w: PublicKey) => pda([enc.encode('creator'), w.toBytes()])
export const marketPda = (creator: PublicKey, nonce: bigint) => pda([enc.encode('market'), creator.toBytes(), u64le(nonce)])
export const vaultPda = (market: PublicKey) => pda([enc.encode('vault'), market.toBytes()])
export const positionPda = (market: PublicKey, owner: PublicKey) => pda([enc.encode('position'), market.toBytes(), owner.toBytes()])
export const usdcAta = (owner: PublicKey) => getAssociatedTokenAddressSync(USDC_MINT, owner)

// ---------- Instruction builder (account order and flags come from the IDL) ----------

export function buildIx(name: string, accounts: Record<string, PublicKey>, args: Record<string, unknown> = {}): TransactionInstruction {
  const def = instructionDef(name)
  const fixed: Record<string, PublicKey> = {
    token_program: TOKEN_PROGRAM_ID,
    system_program: SystemProgram.programId,
  }
  const keys = def.accounts.map((a) => {
    const given = accounts[a.name]
    // An omitted optional account is replaced by the program id, as Anchor expects.
    if (!given && a.optional) return { pubkey: PROGRAM_ID, isSigner: false, isWritable: false }
    const pubkey = given ?? fixed[a.name]
    if (!pubkey) throw new Error(`Missing account ${a.name} for ${name}`)
    return { pubkey, isSigner: !!a.signer, isWritable: !!a.writable }
  })
  return new TransactionInstruction({ programId: PROGRAM_ID, keys, data: Buffer.from(encodeInstruction(name, args)) })
}

export const createUsdcAtaIx = (payer: PublicKey, owner: PublicKey) =>
  createAssociatedTokenAccountIdempotentInstruction(payer, usdcAta(owner), owner, USDC_MINT)

// ---------- Typed accounts ----------

export interface ConfigAccount {
  admin: PublicKey
  pending_admin: PublicKey | null
  pauser: PublicKey
  fee_recipient: PublicKey
  usdc_mint: PublicKey
  creator_fee_bps: number
  protocol_fee_bps: number
  lp_fee_bps: number
  referral_share_bps: number
  bond_amount: bigint
  paused: boolean
}

export interface MarketAccount {
  creator: PublicKey
  nonce: bigint
  tweet_id: bigint
  question: string
  criteria_hash: number[]
  close_ts: bigint
  resolve_deadline: bigint
  created_at: bigint
  resolved_at: bigint
  status: number
  outcome: number
  yes_reserve: bigint
  no_reserve: bigint
  sets_outstanding: bigint
  lp_supply: bigint
  creator_fee_bps: number
  protocol_fee_bps: number
  lp_fee_bps: number
  referral_share_bps: number
  creator_fees_accrued: bigint
  protocol_fees_accrued: bigint
  kind: number
  bond_held: bigint
  bond_state: number
}

export interface PositionAccount {
  owner: PublicKey
  market: PublicKey
  yes: bigint
  no: bigint
  lp: bigint
}

export interface CreatorStatsAccount {
  creator: PublicKey
  created: number
  resolved: number
  invalid: number
  voided: number
}

export interface MarketRow {
  address: PublicKey
  m: MarketAccount
}

async function fetchDecoded<T>(name: string, addr: PublicKey): Promise<T | null> {
  const info = await connection.getAccountInfo(addr)
  if (!info || !info.owner.equals(PROGRAM_ID)) return null
  return decodeAccount<T>(name, info.data)
}

export const fetchConfig = () => fetchDecoded<ConfigAccount>('Config', configPda())
export const fetchPosition = (market: PublicKey, owner: PublicKey) => fetchDecoded<PositionAccount>('Position', positionPda(market, owner))
export interface ReferrerAccount {
  wallet: PublicKey
  accrued: bigint
}
/** Only exists in the upgraded program. Returns null when the wallet is not registered (or the program has no referrals yet). */
export const fetchReferrer = (w: PublicKey) => (usesNextIdl ? fetchDecoded<ReferrerAccount>('Referrer', referrerPda(w)) : Promise.resolve(null))
export const fetchCreatorStats = (w: PublicKey) => fetchDecoded<CreatorStatsAccount>('CreatorStats', creatorStatsPda(w))

export async function fetchMarkets(): Promise<MarketRow[]> {
  const disc = accountDiscriminator('Market')
  const gpa = (c: Connection) =>
    c.getProgramAccounts(PROGRAM_ID, { filters: [{ memcmp: { offset: 0, bytes: bs58encode(disc) } }] })
  let accounts: Awaited<ReturnType<typeof gpa>>
  try {
    accounts = await withTimeout(gpa(connection), 5_000, rpcHost())
  } catch (primaryErr) {
    // A custom endpoint may reject or stall on getProgramAccounts: retry that one call on public devnet.
    if (!usingCustomRpc) throw new Error(`Could not load markets: ${errText(primaryErr)}`)
    try {
      accounts = await withTimeout(gpa(publicConnection), 6_000, 'Public devnet')
    } catch (fallbackErr) {
      throw new Error(`Could not load markets. ${rpcHost()}: ${errText(primaryErr)} | Public devnet: ${errText(fallbackErr)}`)
    }
  }
  const rows: MarketRow[] = []
  for (const a of accounts) {
    try {
      rows.push({ address: a.pubkey, m: decodeAccount<MarketAccount>('Market', a.account.data) })
    } catch {
      /* skip accounts we cannot decode */
    }
  }
  return rows.sort((x, y) => Number(y.m.created_at - x.m.created_at))
}

export async function fetchMarket(address: PublicKey): Promise<MarketAccount | null> {
  return fetchDecoded<MarketAccount>('Market', address)
}

export async function fetchUsdcBalance(owner: PublicKey): Promise<bigint> {
  try {
    const r = await connection.getTokenAccountBalance(usdcAta(owner))
    return BigInt(r.value.amount)
  } catch {
    return 0n
  }
}

export const fetchSolBalance = async (owner: PublicKey) => BigInt(await connection.getBalance(owner))

// ---------- base58 (for the memcmp filter) ----------

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
function bs58encode(bytes: Uint8Array): string {
  let x = 0n
  for (const b of bytes) x = (x << 8n) | BigInt(b)
  let out = ''
  while (x > 0n) {
    out = ALPHABET[Number(x % 58n)] + out
    x /= 58n
  }
  for (const b of bytes) {
    if (b !== 0) break
    out = '1' + out
  }
  return out
}

// ---------- Sending ----------

export interface WalletSigner {
  publicKey: PublicKey
  signTransaction: (tx: Transaction) => Promise<Transaction>
}

/** Send instructions as one transaction. Surfaces program errors with readable names. */
export async function sendInstructions(wallet: WalletSigner, ixs: TransactionInstruction[]): Promise<string> {
  const tx = new Transaction().add(...ixs)
  tx.feePayer = wallet.publicKey
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed')
  tx.recentBlockhash = blockhash
  const signed = await wallet.signTransaction(tx)
  const sig = await connection.sendRawTransaction(signed.serialize(), { skipPreflight: false })
  await settleSignature(sig, blockhash, lastValidBlockHeight)
  return sig
}

/** Thrown when a signature could not be confirmed after every check. Carries the signature so the UI can link to it. */
export class UnconfirmedTxError extends Error {
  signature: string
  constructor(signature: string) {
    super('The network has not confirmed this transaction yet. Check the explorer link before trying again.')
    this.signature = signature
  }
}

class OnchainFailure extends Error {
  err: unknown
  constructor(err: unknown) {
    super('Transaction failed onchain')
    this.err = err
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Wait for a signature to confirm. When the confirmation wait itself fails (block height exceeded,
 * timeout, dropped RPC connection) the transaction may still have landed, so look the signature up
 * by status, including transaction history, before reporting anything. A real onchain failure is
 * reported as such, and an error is only raised when the signature is still not found.
 */
async function settleSignature(sig: string, blockhash: string, lastValidBlockHeight: number): Promise<void> {
  try {
    const res = await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed')
    if (res.value.err) throw new OnchainFailure(res.value.err)
    return
  } catch (e) {
    if (e instanceof OnchainFailure) throw new Error(`Transaction failed: ${JSON.stringify(e.err)}`)
    // Confirmation could not be established. Fall through to the status check.
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    const status = await connection
      .getSignatureStatuses([sig], { searchTransactionHistory: true })
      .then((r) => r.value[0])
      .catch(() => null)
    if (status) {
      if (status.err) throw new Error(`Transaction failed: ${JSON.stringify(status.err)}`)
      if (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized') return
    }
    await sleep(1_500)
  }
  throw new UnconfirmedTxError(sig)
}



const ERR_BY_CODE: Record<number, string> = {}
for (const e of (idl as unknown as { errors?: { code: number; name: string; msg?: string }[] }).errors ?? []) {
  ERR_BY_CODE[e.code] = e.msg ?? e.name
}

/** Turn a wallet or RPC error into a short message a user can act on. */
export function explainError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  if (/User rejected|rejected the request|Transaction cancelled/i.test(msg)) return 'You cancelled the request in your wallet.'
  const m = /custom program error: 0x([0-9a-f]+)/i.exec(msg) ?? /"Custom":\s*(\d+)/.exec(msg)
  if (m) {
    const code = /0x/i.test(m[0]) ? parseInt(m[1], 16) : Number(m[1])
    if (ERR_BY_CODE[code]) return ERR_BY_CODE[code]
  }
  if (/insufficient funds|0x1\b/i.test(msg)) return 'Not enough USDC or SOL for this transaction.'
  return msg.length > 160 ? `${msg.slice(0, 160)}...` : msg
}

// ---------- History and rule text (read from transaction logs and the creation memo) ----------


export const MEMO_PROGRAM = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')

export interface TradePoint {
  sig: string
  t: number
  kind: 'buy' | 'sell'
  trader: string
  side: number
  usdc: bigint
  shares: bigint
  yes: bigint
  no: bigint
}

interface TradeEventData {
  trader: PublicKey
  side: number
  usdc: bigint
  shares: bigint
  yes_reserve: bigint
  no_reserve: bigint
}

async function withRetry<T>(fn: () => Promise<T>, tries = 5): Promise<T> {
  let last: unknown
  for (let i = 0; i < tries; i++) {
    try {
      return await fn()
    } catch (e) {
      last = e
      await new Promise((r) => setTimeout(r, 800 * (i + 1)))
    }
  }
  throw last
}

/**
 * Trade history for a market, read from transaction logs. Every request is retried, and the call
 * throws when any trade cannot be loaded, so callers never mistake a failed load for "no trades".
 */
export async function fetchTrades(market: PublicKey, limit = 40): Promise<TradePoint[]> {
  const sigs = (await withRetry(() => connection.getSignaturesForAddress(market, { limit }, 'confirmed'))).filter((s) => !s.err)
  const out: TradePoint[] = []
  const chunk = 3
  for (let i = 0; i < sigs.length; i += chunk) {
    const batch = sigs.slice(i, i + chunk)
    const txs = await Promise.all(
      batch.map((s) =>
        withRetry(async () => {
          const tx = await connection.getTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' })
          if (!tx) throw new Error('Transaction not available yet')
          return tx
        }),
      ),
    )
    txs.forEach((tx, j) => {
      if (tx.meta?.err) return
      let kind: 'buy' | 'sell' = 'buy'
      for (const line of tx.meta?.logMessages ?? []) {
        const ixMatch = /^Program log: Instruction: (Buy|Sell)$/.exec(line)
        if (ixMatch) kind = ixMatch[1] === 'Sell' ? 'sell' : 'buy'
        if (!line.startsWith('Program data: ')) continue
        const ev = decodeEvent<TradeEventData>(line.slice('Program data: '.length))
        if (ev?.name === 'Trade') {
          out.push({
            sig: batch[j].signature,
            t: tx.blockTime ?? batch[j].blockTime ?? 0,
            kind,
            trader: ev.data.trader.toBase58(),
            side: ev.data.side,
            usdc: ev.data.usdc,
            shares: ev.data.shares,
            yes: ev.data.yes_reserve,
            no: ev.data.no_reserve,
          })
        }
      }
    })
  }
  return out.sort((a, b) => a.t - b.t)
}

/** Reads the resolution rule the creator attached as a memo in the market creation transaction. */
export async function fetchRuleText(market: PublicKey): Promise<string | null> {
  let before: string | undefined
  let oldest: string | null = null
  for (let page = 0; page < 5; page++) {
    const sigs = await connection.getSignaturesForAddress(market, { limit: 1000, before }, 'confirmed')
    if (sigs.length === 0) break
    oldest = sigs[sigs.length - 1].signature
    if (sigs.length < 1000) break
    before = oldest
  }
  if (!oldest) return null
  const tx = await connection.getTransaction(oldest, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' })
  if (!tx) return null
  const msg = tx.transaction.message
  const keys = msg.staticAccountKeys
  for (const ix of msg.compiledInstructions) {
    if (keys[ix.programIdIndex].equals(MEMO_PROGRAM)) {
      const text = new TextDecoder().decode(ix.data)
      if (text.startsWith('tm1|')) return text.slice(4)
    }
  }
  return null
}

export async function sha256Bytes(text: string): Promise<number[]> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(d))
}

/** Current chain time, so close times are measured against the same clock the program uses. */
export async function chainNow(): Promise<number> {
  try {
    const slot = await connection.getSlot('confirmed')
    const t = await connection.getBlockTime(slot)
    if (t) return t
  } catch {
    /* fall back to the local clock */
  }
  return Math.floor(Date.now() / 1000)
}
