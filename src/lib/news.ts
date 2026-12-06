import { useQuery } from '@tanstack/react-query'

export interface NewsItem {
  id: string
  title: string
  link: string
  source: string
  publishedAt: number
  summary: string
  image: string | null
}

export interface NewsPayload {
  items: NewsItem[]
  sources: { name: string; ok: boolean; count: number }[]
  fetchedAt: number
}

export interface PricesPayload {
  prices: Record<string, { usd: number; change24h: number | null }>
  source: 'coingecko-pro' | 'coingecko-public'
  fetchedAt: number
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path)
  if (!res.ok) {
    let detail = ''
    try {
      detail = ((await res.json()) as { error?: string }).error ?? ''
    } catch {
      /* not JSON */
    }
    throw new Error(detail || `Request failed (${res.status})`)
  }
  return (await res.json()) as T
}

export const useNewsFeed = () =>
  useQuery({ queryKey: ['news'], queryFn: () => getJson<NewsPayload>('/api/news'), staleTime: 120_000, refetchInterval: 300_000, retry: 1 })

export const usePrices = () =>
  useQuery({ queryKey: ['prices'], queryFn: () => getJson<PricesPayload>('/api/prices'), staleTime: 30_000, refetchInterval: 60_000, retry: 1 })

export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.floor((now - ms) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)}d ago`
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function fmtPrice(usd: number): string {
  if (usd >= 1000) return usd.toLocaleString(undefined, { maximumFractionDigits: 0 })
  if (usd >= 1) return usd.toFixed(2)
  if (usd >= 0.01) return usd.toFixed(4)
  return usd.toPrecision(3)
}
