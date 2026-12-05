import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, RefreshCw, Search } from 'lucide-react'
import { Empty, ErrorNote, MarketCard, MarketCardSkeleton } from '@/components/ui'
import { useMarkets } from '@/lib/chain/hooks'
import { useWallet } from '@/lib/chain/wallet'
import { useNow } from '@/lib/clock'
import { usd } from '@/lib/format'
import type { Market } from '@/lib/chain/view'

type Tab = 'live' | 'soon' | 'settled' | 'mine'

const TABS: { id: Tab; label: string }[] = [
  { id: 'live', label: 'Live' },
  { id: 'soon', label: 'Closing soon' },
  { id: 'settled', label: 'Settled' },
  { id: 'mine', label: 'Created by me' },
]

export default function Feed() {
  const q = useMarkets()
  const w = useWallet()
  const now = useNow(1000)
  const [tab, setTab] = useState<Tab>('live')
  const [search, setSearch] = useState('')
  const me = w.publicKey?.toBase58()

  const list = useMemo(() => {
    const all = q.data ?? []
    const match = (m: Market) => m.question.toLowerCase().includes(search.trim().toLowerCase())
    const open = (m: Market) => m.status === 'open'
    let out = all.filter(match)
    if (tab === 'live') out = out.filter(open)
    if (tab === 'soon') out = out.filter((m) => open(m) && m.closeTs > now && m.closeTs - now < 86_400 * 3).sort((a, b) => a.closeTs - b.closeTs)
    if (tab === 'settled') out = out.filter((m) => !open(m))
    if (tab === 'mine') out = out.filter((m) => m.creator === me)
    return out
  }, [q.data, tab, search, now, me])

  const totalBacking = (q.data ?? []).reduce((a, m) => a + m.pool.sets, 0n)

  return (
    <div>
      <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="label">Markets on Solana devnet</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight md:text-4xl">What will happen next?</h1>
          <p className="num mt-2 text-sm text-bone-mute">
            {q.isLoading ? 'Loading markets...' : `${q.data?.length ?? 0} markets, $${usd(totalBacking)} test USDC in pools`}
          </p>
        </div>
        <div className="flex gap-2">
          <button className="btn btn-ghost" onClick={() => void q.refetch()} aria-label="Refresh markets" disabled={q.isFetching}>
            <RefreshCw size={16} className={q.isFetching ? 'animate-spin' : ''} />
          </button>
          <Link to="/app/create" className="btn btn-primary hidden sm:inline-flex">
            <Plus size={16} /> Create market
          </Link>
        </div>
      </div>

      <div className="mt-8 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Filter markets">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`min-h-[44px] shrink-0 border px-4 text-sm transition-colors ${
                tab === t.id ? 'border-signal bg-signal/10 text-signal' : 'border-line text-bone-dim hover:border-line-strong hover:text-bone'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <label className="relative block lg:w-72">
          <span className="sr-only">Search markets</span>
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-bone-mute" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search questions"
            className="hairline min-h-[44px] w-full bg-ink-2 pl-9 pr-3 text-sm outline-none placeholder:text-bone-mute focus:border-signal"
          />
        </label>
      </div>

      <div className="mt-6">
        {q.isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => <MarketCardSkeleton key={i} />)}
          </div>
        ) : q.isError ? (
          <div className="space-y-3">
            <ErrorNote>{q.error instanceof Error ? q.error.message : 'Could not load markets from devnet.'}</ErrorNote>
            <button className="btn btn-ghost" onClick={() => void q.refetch()} disabled={q.isFetching}>
              {q.isFetching ? 'Retrying...' : 'Retry'}
            </button>
            <p className="text-xs text-bone-mute">The Setup page has an RPC check that shows which request fails.</p>
          </div>
        ) : list.length === 0 ? (
          search ? (
            <Empty title="No markets match" body="Try a different search, or switch the filter above." />
          ) : tab === 'mine' && !w.publicKey ? (
            <Empty title="Connect a wallet" body="Connect your wallet to see the markets you created." action={<button className="btn btn-primary" onClick={() => void w.connect()}>Connect wallet</button>} />
          ) : tab === 'mine' ? (
            <Empty
              title="You have not created a market yet"
              body="Paste a tweet link, write the question and the rule, and seed it with USDC."
              action={<Link to="/app/create" className="btn btn-primary">Create your first market</Link>}
            />
          ) : (
            <Empty
              title="No markets here yet"
              body="Be the first to open one under a tweet."
              action={<Link to="/app/create" className="btn btn-primary">Create a market</Link>}
            />
          )
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((m) => (
              <MarketCard key={m.id} m={m} now={now} />
            ))}
          </div>
        )}
      </div>

      <Link to="/app/create" className="btn btn-primary fixed bottom-[68px] right-4 z-20 shadow-glow sm:hidden" aria-label="Create market">
        <Plus size={18} /> Create
      </Link>
    </div>
  )
}
