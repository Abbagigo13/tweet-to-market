import { formatUnitsFixed, parseUsdc } from '@/onchain-money'

export const usd = (raw: bigint, digits = 2): string => formatUnitsFixed(raw, 6, digits)

export const usdSigned = (raw: bigint): string => `$${usd(raw)}`

/** Parse a user-typed USDC amount. Returns null for empty or invalid input. */
export function parseInput(value: string): bigint | null {
  if (!value.trim()) return null
  try {
    const v = parseUsdc(value.trim())
    return v > 0n ? v : null
  } catch {
    return null
  }
}

export const cents = (p: number): string => `${Math.round(p * 100)}`

export const pct = (p: number): string => `${(p * 100).toFixed(1)}%`

export function timeLeft(targetSec: number, nowSec: number): string {
  const d = targetSec - nowSec
  if (d <= 0) return 'Closed'
  const days = Math.floor(d / 86400)
  const hrs = Math.floor((d % 86400) / 3600)
  const mins = Math.floor((d % 3600) / 60)
  const secs = d % 60
  if (days > 0) return `${days}d ${hrs}h`
  if (hrs > 0) return `${hrs}h ${mins}m`
  if (mins > 0) return `${mins}m ${secs}s`
  return `${secs}s`
}

export function tweetIdFromUrl(url: string): string | null {
  const m = /(?:twitter|x)\.com\/[^/\s]+\/status\/(\d+)/i.exec(url.trim())
  return m ? m[1] : null
}

export const shortId = (s: string): string => (s.length > 14 ? `${s.slice(0, 6)}...${s.slice(-4)}` : s)
