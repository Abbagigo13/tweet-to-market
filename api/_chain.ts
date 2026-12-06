import { Connection, PublicKey, SystemProgram, Transaction, TransactionInstruction } from '@solana/web3.js'
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from '@solana/spl-token'

/**
 * Server-side helpers for the Blink (Solana Actions) endpoints. Standalone on purpose: it reads
 * the deployed program directly and builds an unsigned buy transaction for the visitor's wallet.
 */

export const PROGRAM_ID = new PublicKey('GCxUJ6X36rsCzS3XuUEFkBrzKQuZ5asr77PhU8uqZa9Y')
export const USDC_MINT = new PublicKey('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU')
export const DEVNET_BLOCKCHAIN_ID = 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1'

const PUBLIC_RPC = 'https://api.devnet.solana.com'
const RPC = process.env.SOLANA_RPC_URL || process.env.VITE_SOLANA_RPC || PUBLIC_RPC
const primary = new Connection(RPC, { commitment: 'confirmed', disableRetryOnRateLimit: true })
const fallback = new Connection(PUBLIC_RPC, { commitment: 'confirmed', disableRetryOnRateLimit: true })

/** Run an RPC call on the configured endpoint, then once on the public devnet endpoint. */
export async function rpc<T>(fn: (c: Connection) => Promise<T>): Promise<T> {
  try {
    return await fn(primary)
  } catch (e) {
    if (RPC === PUBLIC_RPC) throw e
    return fn(fallback)
  }
}

const enc = new TextEncoder()
const pda = (seeds: (Uint8Array | Buffer)[]) => PublicKey.findProgramAddressSync(seeds, PROGRAM_ID)[0]
export const configPda = () => pda([enc.encode('config')])
export const refVaultPda = () => pda([enc.encode('ref_vault')])
export const vaultPda = (market: PublicKey) => pda([enc.encode('vault'), market.toBytes()])
export const positionPda = (market: PublicKey, owner: PublicKey) => pda([enc.encode('position'), market.toBytes(), owner.toBytes()])
export const referrerPda = (w: PublicKey) => pda([enc.encode('referrer'), w.toBytes()])
export const usdcAta = (owner: PublicKey) => getAssociatedTokenAddressSync(USDC_MINT, owner)

const MARKET_DISC = Buffer.from([219, 190, 213, 55, 0, 227, 198, 154])

export interface MarketView {
  creator: string
  question: string
  closeTs: number
  resolveDeadline: number
  status: number
  outcome: number
  yes: bigint
  no: bigint
  sets: bigint
  fees: { creatorBps: bigint; protocolBps: bigint; lpBps: bigint }
}

/** Decode a Market account. Field order follows the program's IDL. */
export function decodeMarket(data: Buffer): MarketView | null {
  if (data.length < 8 || !data.subarray(0, 8).equals(MARKET_DISC)) return null
  let o = 8
  const creator = new PublicKey(data.subarray(o, o + 32)).toBase58()
  o += 32 + 8 + 8 // creator, nonce, tweet_id
  const qLen = data.readUInt32LE(o)
  o += 4
  const question = data.subarray(o, o + qLen).toString('utf8')
  o += qLen + 32 // question, criteria_hash
  const closeTs = Number(data.readBigInt64LE(o))
  o += 8
  const resolveDeadline = Number(data.readBigInt64LE(o))
  o += 8 + 8 + 8 // created_at, resolved_at skipped
  const status = data[o++]
  const outcome = data[o++]
  const yes = data.readBigUInt64LE(o)
  o += 8
  const no = data.readBigUInt64LE(o)
  o += 8
  const sets = data.readBigUInt64LE(o)
  o += 8 + 8 // sets, lp_supply
  const creatorBps = BigInt(data.readUInt16LE(o))
  const protocolBps = BigInt(data.readUInt16LE(o + 2))
  const lpBps = BigInt(data.readUInt16LE(o + 4))
  return { creator, question, closeTs, resolveDeadline, status, outcome, yes, no, sets, fees: { creatorBps, protocolBps, lpBps } }
}

export async function fetchMarketView(address: PublicKey): Promise<MarketView | null> {
  const info = await rpc((c) => c.getAccountInfo(address))
  if (!info || !info.owner.equals(PROGRAM_ID)) return null
  return decodeMarket(Buffer.from(info.data))
}

const IX_BUY = Buffer.from([102, 6, 61, 18, 1, 218, 235, 234])
const IX_OPEN_POSITION = Buffer.from([135, 128, 47, 77, 15, 152, 240, 49])

/** Unsigned transaction: make sure the trader has USDC and a position, then buy. */
export async function buildBuyTransaction(opts: {
  market: PublicKey
  trader: PublicKey
  side: 0 | 1
  usdcIn: bigint
  minSharesOut: bigint
  referrer: PublicKey | null
}): Promise<string> {
  const { market, trader, side, usdcIn, minSharesOut, referrer } = opts
  const position = positionPda(market, trader)
  const [positionInfo, referrerInfo] = await Promise.all([
    rpc((c) => c.getAccountInfo(position)),
    referrer ? rpc((c) => c.getAccountInfo(referrerPda(referrer))) : Promise.resolve(null),
  ])

  const ixs: TransactionInstruction[] = [createAssociatedTokenAccountIdempotentInstruction(trader, usdcAta(trader), trader, USDC_MINT)]
  if (!positionInfo) {
    ixs.push(
      new TransactionInstruction({
        programId: PROGRAM_ID,
        keys: [
          { pubkey: trader, isSigner: true, isWritable: true },
          { pubkey: market, isSigner: false, isWritable: false },
          { pubkey: position, isSigner: false, isWritable: true },
          { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        ],
        data: IX_OPEN_POSITION,
      }),
    )
  }

  // A referrer is only counted when its account exists onchain and it is not the buyer.
  const useRef = !!referrer && !!referrerInfo && !referrer.equals(trader)
  const data = Buffer.alloc(8 + 1 + 8 + 8)
  IX_BUY.copy(data, 0)
  data.writeUInt8(side, 8)
  data.writeBigUInt64LE(usdcIn, 9)
  data.writeBigUInt64LE(minSharesOut, 17)
  ixs.push(
    new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: trader, isSigner: true, isWritable: true },
        { pubkey: configPda(), isSigner: false, isWritable: false },
        { pubkey: market, isSigner: false, isWritable: true },
        { pubkey: vaultPda(market), isSigner: false, isWritable: true },
        { pubkey: usdcAta(trader), isSigner: false, isWritable: true },
        { pubkey: position, isSigner: false, isWritable: true },
        // Optional accounts: the program id stands in for an omitted one.
        useRef ? { pubkey: referrerPda(referrer), isSigner: false, isWritable: true } : { pubkey: PROGRAM_ID, isSigner: false, isWritable: false },
        useRef ? { pubkey: refVaultPda(), isSigner: false, isWritable: true } : { pubkey: PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      ],
      data,
    }),
  )

  const { blockhash, lastValidBlockHeight } = await rpc((c) => c.getLatestBlockhash('confirmed'))
  const tx = new Transaction({ feePayer: trader, blockhash, lastValidBlockHeight })
  tx.add(...ixs)
  return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString('base64')
}

export async function usdcBalance(owner: PublicKey): Promise<bigint> {
  try {
    const r = await rpc((c) => c.getTokenAccountBalance(usdcAta(owner)))
    return BigInt(r.value.amount)
  } catch {
    return 0n
  }
}
