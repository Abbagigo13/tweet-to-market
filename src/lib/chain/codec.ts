import { PublicKey } from '@solana/web3.js'
import currentIdl from './idl.json'
import nextIdl from './idl.next.json'

/**
 * The deployed program now includes referrals, so the app reads the upgraded IDL by default.
 * Set `VITE_IDL=current` to build against the previous IDL instead.
 */
export const usesNextIdl = import.meta.env.VITE_IDL !== 'current'
const rawIdl = usesNextIdl ? nextIdl : currentIdl

/** Minimal Borsh codec driven by the Anchor IDL, so layouts always match the deployed program. */

export type IdlType = string | { option: IdlType } | { array: [IdlType, number] } | { vec: IdlType }

interface IdlField {
  name: string
  type: IdlType
}
interface IdlAccountMeta {
  name: string
  writable?: boolean
  signer?: boolean
  optional?: boolean
  address?: string
}
interface IdlInstruction {
  name: string
  discriminator: number[]
  accounts: IdlAccountMeta[]
  args: IdlField[]
}
interface IdlTypeDef {
  name: string
  type: { kind: string; fields: IdlField[] }
}
export interface Idl {
  address: string
  instructions: IdlInstruction[]
  accounts: { name: string; discriminator: number[] }[]
  types: IdlTypeDef[]
}

export const idl = rawIdl as unknown as Idl

class Writer {
  private bytes: number[] = []
  u8(v: number) {
    this.bytes.push(v & 0xff)
  }
  uint(v: bigint, size: number) {
    let x = BigInt.asUintN(size * 8, v)
    for (let i = 0; i < size; i++) {
      this.bytes.push(Number(x & 0xffn))
      x >>= 8n
    }
  }
  raw(b: Uint8Array) {
    for (const x of b) this.bytes.push(x)
  }
  done(): Uint8Array {
    return Uint8Array.from(this.bytes)
  }
}

class Reader {
  private off = 0
  constructor(private data: Uint8Array) {}
  uint(size: number): bigint {
    let x = 0n
    for (let i = size - 1; i >= 0; i--) x = (x << 8n) | BigInt(this.data[this.off + i])
    this.off += size
    return x
  }
  take(n: number): Uint8Array {
    const out = this.data.slice(this.off, this.off + n)
    this.off += n
    return out
  }
}

const SIZES: Record<string, number> = { u8: 1, i8: 1, u16: 2, i16: 2, u32: 4, i32: 4, u64: 8, i64: 8 }

function encodeType(t: IdlType, v: unknown, w: Writer): void {
  if (typeof t === 'string') {
    if (t === 'bool') return w.u8(v ? 1 : 0)
    if (t === 'pubkey') return w.raw((v as PublicKey).toBytes())
    if (t === 'string') {
      const b = new TextEncoder().encode(v as string)
      w.uint(BigInt(b.length), 4)
      return w.raw(b)
    }
    const size = SIZES[t]
    if (!size) throw new Error(`Unsupported type ${t}`)
    return w.uint(BigInt(v as bigint | number), size)
  }
  if ('array' in t) {
    const [inner, len] = t.array
    const arr = v as ArrayLike<number>
    if (arr.length !== len) throw new Error(`Expected array of ${len}`)
    for (let i = 0; i < len; i++) encodeType(inner, arr[i], w)
    return
  }
  if ('option' in t) {
    if (v === null || v === undefined) return w.u8(0)
    w.u8(1)
    return encodeType(t.option, v, w)
  }
  throw new Error('Unsupported IDL type')
}

function decodeType(t: IdlType, r: Reader): unknown {
  if (typeof t === 'string') {
    if (t === 'bool') return r.uint(1) === 1n
    if (t === 'pubkey') return new PublicKey(r.take(32))
    if (t === 'string') {
      const len = Number(r.uint(4))
      return new TextDecoder().decode(r.take(len))
    }
    const size = SIZES[t]
    if (!size) throw new Error(`Unsupported type ${t}`)
    const raw = r.uint(size)
    if (t.startsWith('i')) return BigInt.asIntN(size * 8, raw)
    return size <= 4 ? Number(raw) : raw
  }
  if ('array' in t) {
    const [inner, len] = t.array
    const out: unknown[] = []
    for (let i = 0; i < len; i++) out.push(decodeType(inner, r))
    return out
  }
  if ('option' in t) {
    return r.uint(1) === 1n ? decodeType(t.option, r) : null
  }
  throw new Error('Unsupported IDL type')
}

// i32 fields decode to number: handle sign for size <= 4 signed types.
function fixSigned(t: IdlType, v: unknown): unknown {
  if (typeof t === 'string' && (t === 'i32' || t === 'i16' || t === 'i8') && typeof v === 'number') {
    const bits = SIZES[t] * 8
    return Number(BigInt.asIntN(bits, BigInt(v)))
  }
  return v
}

export function instructionDef(name: string): IdlInstruction {
  const ix = idl.instructions.find((i) => i.name === name)
  if (!ix) throw new Error(`Unknown instruction ${name}`)
  return ix
}

export function encodeInstruction(name: string, args: Record<string, unknown> = {}): Uint8Array {
  const ix = instructionDef(name)
  const w = new Writer()
  w.raw(Uint8Array.from(ix.discriminator))
  for (const a of ix.args) {
    if (!(a.name in args)) throw new Error(`Missing arg ${a.name} for ${name}`)
    encodeType(a.type, args[a.name], w)
  }
  return w.done()
}

export function accountDiscriminator(name: string): Uint8Array {
  const a = idl.accounts.find((x) => x.name === name)
  if (!a) throw new Error(`Unknown account ${name}`)
  return Uint8Array.from(a.discriminator)
}

export function decodeAccount<T>(name: string, data: Uint8Array): T {
  const disc = accountDiscriminator(name)
  for (let i = 0; i < 8; i++) if (data[i] !== disc[i]) throw new Error(`Not a ${name} account`)
  const def = idl.types.find((t) => t.name === name)
  if (!def) throw new Error(`No type ${name}`)
  const r = new Reader(data.subarray(8))
  const out: Record<string, unknown> = {}
  for (const f of def.type.fields) out[f.name] = fixSigned(f.type, decodeType(f.type, r))
  return out as T
}

/** Decode an Anchor event from a "Program data: <base64>" log line. Returns null when it is not a known event. */
export function decodeEvent<T>(b64: string): { name: string; data: T } | null {
  let bytes: Uint8Array
  try {
    bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  } catch {
    return null
  }
  const events = (idl as unknown as { events?: { name: string; discriminator: number[] }[] }).events ?? []
  for (const ev of events) {
    if (ev.discriminator.every((d, i) => bytes[i] === d)) {
      const def = idl.types.find((t) => t.name === ev.name)
      if (!def) return null
      const r = new Reader(bytes.subarray(8))
      const out: Record<string, unknown> = {}
      for (const f of def.type.fields) out[f.name] = fixSigned(f.type, decodeType(f.type, r))
      return { name: ev.name, data: out as T }
    }
  }
  return null
}
