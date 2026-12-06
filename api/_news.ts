/**
 * Server-side news aggregation. Browsers cannot read these feeds directly (CORS), so a small
 * function fetches public RSS feeds, keeps the Solana-related items and returns clean JSON.
 * Runs as a Vercel function in production and through the Vite dev server in development.
 */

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

interface Feed {
  name: string
  url: string
  /** When true, keep only items that mention Solana or a well-known Solana project. */
  filter: boolean
}

const FEEDS: Feed[] = [
  { name: 'Cointelegraph', url: 'https://cointelegraph.com/rss/tag/solana', filter: false },
  { name: 'Google News', url: 'https://news.google.com/rss/search?q=solana+crypto&hl=en-US&gl=US&ceid=US:en', filter: false },
  { name: 'The Block', url: 'https://www.theblock.co/rss.xml', filter: true },
  { name: 'Decrypt', url: 'https://decrypt.co/feed', filter: true },
]

const SOLANA_WORDS =
  /\b(solana|sol|spl|jupiter|raydium|phantom|firedancer|bonk|pump\.fun|helius|marinade|jito|drift|kamino|orca|meteora|anza|alpenglow)\b/i

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", '#8217': "'", '#8216': "'", '#8220': '"', '#8221': '"', '#8211': '-', '#8212': '-' }

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#?\w+);/g, (m, k: string) => ENTITIES[k] ?? m)
}

function strip(s: string): string {
  return decode(decode(s)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
}

function tag(block: string, name: string): string {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(block)
  return m ? m[1] : ''
}

function attr(block: string, name: string, attribute: string): string | null {
  const m = new RegExp(`<${name}\\s[^>]*${attribute}="([^"]+)"`, 'i').exec(block)
  return m ? decode(m[1]) : null
}

function parseFeed(xml: string, feed: Feed): NewsItem[] {
  const out: NewsItem[] = []
  for (const block of xml.split(/<item[\s>]/i).slice(1)) {
    let title = strip(tag(block, 'title'))
    const link = strip(tag(block, 'link')) || attr(block, 'link', 'href') || ''
    if (!title || !link.startsWith('http')) continue
    const time = Date.parse(strip(tag(block, 'pubDate')))
    if (!Number.isFinite(time)) continue

    let source = feed.name
    let summary = strip(tag(block, 'description'))
    if (feed.name === 'Google News') {
      // Google News titles end with " - Publisher" and the description is only a list of links.
      const pub = strip(tag(block, 'source'))
      if (pub) {
        source = pub
        if (title.endsWith(` - ${pub}`)) title = title.slice(0, -(pub.length + 3))
      }
      summary = ''
    }
    if (feed.filter && !SOLANA_WORDS.test(`${title} ${summary}`)) continue

    const image = attr(block, 'enclosure', 'url') ?? attr(block, 'media:content', 'url') ?? attr(block, 'media:thumbnail', 'url')
    out.push({
      id: link,
      title,
      link,
      source,
      publishedAt: time,
      summary: summary.length > 220 ? `${summary.slice(0, 217).trimEnd()}...` : summary,
      image: image && /^https:/.test(image) ? image : null,
    })
  }
  return out
}

async function fetchFeed(feed: Feed): Promise<NewsItem[]> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), 8000)
  try {
    const res = await fetch(feed.url, { signal: ctl.signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; TweetMarketNews/1.0)', accept: 'application/rss+xml, application/xml, text/xml' } })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return parseFeed(await res.text(), feed)
  } finally {
    clearTimeout(timer)
  }
}

export async function getNews(): Promise<NewsPayload> {
  const results = await Promise.allSettled(FEEDS.map(fetchFeed))
  const sources = FEEDS.map((f, i) => {
    const r = results[i]
    return { name: f.name, ok: r.status === 'fulfilled', count: r.status === 'fulfilled' ? r.value.length : 0 }
  })

  const seen = new Set<string>()
  const items: NewsItem[] = []
  const all = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
  all.sort((a, b) => b.publishedAt - a.publishedAt)
  for (const it of all) {
    const key = it.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 80)
    if (seen.has(key)) continue
    seen.add(key)
    items.push(it)
    if (items.length >= 48) break
  }
  return { items, sources, fetchedAt: Date.now() }
}

// ---------- Prices (CoinGecko) ----------

export const PRICE_IDS = ['solana', 'bitcoin', 'ethereum', 'jupiter-exchange-solana', 'bonk', 'raydium'] as const

export interface PricesPayload {
  prices: Record<string, { usd: number; change24h: number | null }>
  source: 'coingecko-pro' | 'coingecko-public'
  fetchedAt: number
}

/** The API key stays on the server. A Pro key uses the Pro host; without a key the public host is used. */
export async function getPrices(apiKey: string | undefined): Promise<PricesPayload> {
  const base = apiKey ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3'
  const url = `${base}/simple/price?ids=${PRICE_IDS.join(',')}&vs_currencies=usd&include_24hr_change=true`
  const res = await fetch(url, { headers: apiKey ? { 'x-cg-pro-api-key': apiKey } : {} })
  if (!res.ok) throw new Error(`CoinGecko HTTP ${res.status}`)
  const raw = (await res.json()) as Record<string, { usd?: number; usd_24h_change?: number }>
  const prices: PricesPayload['prices'] = {}
  for (const id of PRICE_IDS) {
    const r = raw[id]
    if (r && typeof r.usd === 'number') prices[id] = { usd: r.usd, change24h: typeof r.usd_24h_change === 'number' ? r.usd_24h_change : null }
  }
  return { prices, source: apiKey ? 'coingecko-pro' : 'coingecko-public', fetchedAt: Date.now() }
}
