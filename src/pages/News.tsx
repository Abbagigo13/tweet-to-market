import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, ExternalLink, Loader2, Plus, RefreshCw, Search } from 'lucide-react'
import { Empty, ErrorNote, Skeleton } from '@/components/ui'
import { useNow } from '@/lib/clock'
import { ago, fmtPrice, useNewsFeed, usePrices, type NewsItem } from '@/lib/news'

const TICKERS: { id: string; label: string }[] = [
  { id: 'solana', label: 'SOL' },
  { id: 'bitcoin', label: 'BTC' },
  { id: 'ethereum', label: 'ETH' },
  { id: 'jupiter-exchange-solana', label: 'JUP' },
  { id: 'bonk', label: 'BONK' },
  { id: 'raydium', label: 'RAY' },
]

const VOICES: { handle: string; name: string; note: string }[] = [
  { handle: 'solana', name: 'Solana', note: 'Official network account' },
  { handle: 'SolanaFndn', name: 'Solana Foundation', note: 'Grants, events and ecosystem updates' },
  { handle: 'aeyakovenko', name: 'Anatoly Yakovenko', note: 'Co-founder of Solana' },
  { handle: 'heliuslabs', name: 'Helius', note: 'Solana infrastructure and research' },
  { handle: 'JupiterExchange', name: 'Jupiter', note: 'Swaps, perps and prediction markets on Solana' },
  { handle: 'phantom', name: 'Phantom', note: 'The wallet this app connects to' },
]

const PAGE = 12

function PriceStrip() {
  const q = usePrices()
  return (
    <section aria-label="Prices" className="mt-6">
      <div className="grid grid-cols-2 gap-px bg-line sm:grid-cols-3 lg:grid-cols-6">
        {TICKERS.map((t) => {
          const p = q.data?.prices[t.id]
          const ch = p?.change24h ?? null
          return (
            <div key={t.id} className="bg-ink-2 px-4 py-3">
              <p className="label">{t.label}</p>
              {q.isLoading ? (
                <Skeleton className="mt-2 h-5 w-20" />
              ) : p ? (
                <>
                  <p className="num mt-1 text-base font-semibold">${fmtPrice(p.usd)}</p>
                  {ch !== null && (
                    <p className={`num text-xs ${ch >= 0 ? 'text-ok' : 'text-bad'}`}>
                      {ch >= 0 ? '+' : ''}
                      {ch.toFixed(1)}% 24h
                    </p>
                  )}
                </>
              ) : (
                <p className="num mt-1 text-sm text-bone-mute">n/a</p>
              )}
            </div>
          )
        })}
      </div>
      <p className="mt-2 text-xs text-bone-mute">
        {q.isError ? 'Prices are unavailable right now.' : 'Prices from CoinGecko, refreshed every minute.'}
      </p>
    </section>
  )
}

function NewsCard({ item, now }: { item: NewsItem; now: number }) {
  return (
    <article className="hairline group flex flex-col bg-ink-2 transition-colors hover:border-signal/50">
      {item.image && (
        <img src={item.image} alt="" loading="lazy" className="aspect-[16/9] w-full border-b border-line object-cover" onError={(e) => e.currentTarget.remove()} />
      )}
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="label border border-line-strong px-2 py-1">{item.source}</span>
          <span className="num text-bone-mute">{ago(item.publishedAt, now)}</span>
        </div>
        <h3 className="mt-3 line-clamp-3 font-display text-lg font-semibold leading-snug">{item.title}</h3>
        {item.summary && <p className="mt-2 line-clamp-3 text-sm text-bone-dim">{item.summary}</p>}
        <a
          href={item.link}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-auto inline-flex min-h-[44px] items-center gap-1.5 pt-4 text-sm font-medium text-bone transition-colors hover:text-signal"
        >
          Read story <ExternalLink size={14} />
        </a>
      </div>
    </article>
  )
}

function NewsSkeleton() {
  return (
    <div className="hairline bg-ink-2 p-5" aria-hidden>
      <Skeleton className="h-5 w-24" />
      <Skeleton className="mt-4 h-5 w-full" />
      <Skeleton className="mt-2 h-5 w-4/5" />
      <Skeleton className="mt-4 h-4 w-2/3" />
    </div>
  )
}

function XTimeline({ handle }: { handle: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle')

  const load = () => {
    setState('loading')
    const script = document.createElement('script')
    script.src = 'https://platform.twitter.com/widgets.js'
    script.async = true
    script.onload = () => {
      const t = (window as unknown as { twttr?: { widgets?: { load: (el?: Element) => void } } }).twttr
      if (ref.current && t?.widgets) {
        t.widgets.load(ref.current)
        setState('ready')
      } else setState('failed')
    }
    script.onerror = () => setState('failed')
    document.body.appendChild(script)
  }

  return (
    <div>
      {state === 'idle' ? (
        <div className="hairline dotgrid flex flex-col items-start gap-3 bg-ink-2 p-5">
          <p className="text-sm text-bone-dim">
            Show the live timeline for <span className="num text-bone">@{handle}</span>. This loads a script from X, so it only runs when you ask.
          </p>
          <button className="btn btn-ghost" onClick={load}>Load timeline</button>
        </div>
      ) : (
        <div ref={ref} className="hairline max-h-[620px] overflow-y-auto bg-ink-2 p-2">
          {state === 'loading' && (
            <p className="flex items-center gap-2 p-3 text-sm text-bone-dim">
              <Loader2 size={16} className="animate-spin" /> Loading timeline...
            </p>
          )}
          <a className="twitter-timeline" data-theme="dark" data-height="560" href={`https://twitter.com/${handle}?ref_src=twsrc%5Etfw`}>
            Posts by @{handle}
          </a>
        </div>
      )}
      {(state === 'ready' || state === 'failed') && (
        <p className="mt-2 text-xs text-bone-mute">
          {state === 'failed' ? 'X did not load here.' : 'If the timeline stays empty, X may be blocking embeds.'}{' '}
          <a className="underline underline-offset-2 hover:text-bone" href={`https://x.com/${handle}`} target="_blank" rel="noopener noreferrer">
            Open @{handle} on X
          </a>
        </p>
      )}
    </div>
  )
}

export default function News() {
  const q = useNewsFeed()
  const [source, setSource] = useState('All')
  const [search, setSearch] = useState('')
  const [shown, setShown] = useState(PAGE)
  const nowMs = useNow(60_000) * 1000

  const sources = useMemo(() => {
    const counts = new Map<string, number>()
    for (const i of q.data?.items ?? []) counts.set(i.source, (counts.get(i.source) ?? 0) + 1)
    return ['All', ...[...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([s]) => s)]
  }, [q.data])

  const list = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return (q.data?.items ?? []).filter((i) => (source === 'All' || i.source === source) && (!needle || i.title.toLowerCase().includes(needle)))
  }, [q.data, source, search])

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-8 sm:pb-16 sm:pt-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label">Solana news</p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight sm:text-4xl">What is moving Solana</h1>
          <p className="mt-2 max-w-xl text-sm text-bone-dim">
            Headlines and voices from the ecosystem. Read the news, then open a market on what happens next.
          </p>
        </div>
        <Link to="/app/create" className="btn btn-primary"><Plus size={16} /> Create a market</Link>
      </div>

      <PriceStrip />

      <section className="mt-10" aria-label="Headlines">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Source">
            {sources.map((s) => (
              <button
                key={s}
                role="tab"
                aria-selected={source === s}
                onClick={() => {
                  setSource(s)
                  setShown(PAGE)
                }}
                className={`min-h-[40px] border px-3 text-sm transition-colors ${source === s ? 'border-signal text-signal' : 'border-line text-bone-dim hover:text-bone'}`}
              >
                {s}
              </button>
            ))}
          </div>
          <label className="flex min-h-[40px] items-center gap-2 border border-line bg-ink-2 px-3 text-sm">
            <Search size={14} className="text-bone-mute" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setShown(PAGE)
              }}
              placeholder="Search headlines"
              aria-label="Search headlines"
              className="w-40 bg-transparent outline-none placeholder:text-bone-mute sm:w-56"
            />
          </label>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {q.isLoading && Array.from({ length: 6 }).map((_, i) => <NewsSkeleton key={i} />)}
          {list.slice(0, shown).map((i) => (
            <NewsCard key={i.id} item={i} now={nowMs} />
          ))}
        </div>

        {q.isError && !q.data && (
          <div className="mt-5 space-y-3">
            <ErrorNote>Could not load the news. {q.error instanceof Error ? q.error.message : ''}</ErrorNote>
            <button className="btn btn-ghost" onClick={() => void q.refetch()}><RefreshCw size={16} /> Retry</button>
          </div>
        )}
        {!q.isLoading && !q.isError && list.length === 0 && (
          <div className="mt-5">
            <Empty title="No stories match" body="Try another source or clear the search." />
          </div>
        )}
        {list.length > shown && (
          <div className="mt-6 text-center">
            <button className="btn btn-ghost" onClick={() => setShown((n) => n + PAGE)}>Show more</button>
          </div>
        )}
        {q.data && (
          <p className="mt-4 text-xs text-bone-mute">
            Sources: {q.data.sources.filter((s) => s.ok).map((s) => s.name).join(', ')}. Links open the publisher's site.
          </p>
        )}
      </section>

      <section className="mt-14" aria-label="Voices on X">
        <p className="label">Voices on X</p>
        <h2 className="mt-2 font-display text-2xl font-semibold">Follow the people building it</h2>
        <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_380px]">
          <div className="grid gap-px bg-line sm:grid-cols-2">
            {VOICES.map((v) => (
              <a
                key={v.handle}
                href={`https://x.com/${v.handle}`}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex min-h-[88px] items-start justify-between gap-3 bg-ink-2 p-4 transition-colors hover:bg-ink-3"
              >
                <span>
                  <span className="block font-semibold">{v.name}</span>
                  <span className="num block text-xs text-bone-mute">@{v.handle}</span>
                  <span className="mt-1 block text-sm text-bone-dim">{v.note}</span>
                </span>
                <ArrowUpRight size={16} className="mt-1 shrink-0 text-bone-mute transition-colors group-hover:text-signal" />
              </a>
            ))}
          </div>
          <XTimeline handle="solana" />
        </div>
      </section>
    </div>
  )
}
