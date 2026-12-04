import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Search } from 'lucide-react'
import { Empty, MarketCard } from '@/components/ui'
import { resetSandbox, topUp, useNow, useSandbox, type Market } from '@/lib/store'
import { usd } from '@/lib/format'

type Tab = 'live' | 'soon' | 'settled' | 'mine'

const TABS: { id: Tab; label: string }[] = [
  { id: 'live', label: 'Live' },
  { id: 'soon', label: 'Closing soon' },
  { id: 'settled', label: 'Settled' },
  { id: 'mine', label: 'Created by me' },
]

export default function Feed() {
  const s = useSandbox()
  const now = useNow(1000)
  const [tab, setTab] = useState<Tab>('live')
  const [q, setQ] = useState('')

  const list = useMemo(() => {
    const match = (m: Market) => m.question.toLowerCase().includes(q.trim().toLowerCase())
    const open = (m: Market) => m.status === 'open'
    let out = s.markets.filter(match)
    if (tab === 'live') out = out.filter(open)
    if (tab === 'soon') out = out.filter((m) => open(m) && m.closeTs - now < 86_400 * 3).sort((a, b) => a.closeTs - b.closeTs)
    if (tab === 'settled') out = out.filter((m) => !open(m))
    if (tab === 'mine') out = out.filter((m) => m.mine)
    return out
  }, [s.markets, tab, q, now])

  const totalVolume = s.markets.reduce((a, m) => a + m.volume, 0n)

  return (
    <div>
      <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="label">Markets</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight md:text-4xl">What will happen next?</h1>
          <p className="num mt-2 text-sm text-bone-mute">
            {s.markets.length} markets, ${usd(totalVolume)} sandbox volume
          </p>
        </div>
        <Link to="/app/create" className="btn btn-primary hidden sm:inline-flex">
          <Plus size={16} /> Create market
        </Link>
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
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search questions"
            className="hairline min-h-[44px] w-full bg-ink-2 pl-9 pr-3 text-sm outline-none placeholder:text-bone-mute focus:border-signal"
          />
        </label>
      </div>

      <div className="mt-6">
        {list.length === 0 ? (
          q ? (
            <Empty title="No markets match" body="Try a different search, or switch the filter above." />
          ) : tab === 'mine' ? (
            <Empty
              title="You have not created a market yet"
              body="Paste a tweet link, write the question and the rule, and seed it with USDC."
              action={<Link to="/app/create" className="btn btn-primary">Create your first market</Link>}
            />
          ) : (
            <Empty title="Nothing here yet" body="No markets in this view right now." />
          )
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((m) => (
              <MarketCard key={m.id} m={m} now={now} />
            ))}
          </div>
        )}
      </div>

      <div className="hairline mt-12 flex flex-col gap-3 bg-ink-2 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-display font-semibold">Sandbox tools</p>
          <p className="mt-1 text-sm text-bone-mute">Test balances live in this browser only.</p>
        </div>
        <div className="flex gap-2">
          <button className="btn btn-ghost" onClick={topUp}>Add 100 test USDC</button>
          <button
            className="btn btn-ghost"
            onClick={() => {
              if (window.confirm('Reset all sandbox markets, positions and balance?')) resetSandbox()
            }}
          >
            Reset
          </button>
        </div>
      </div>

      <Link to="/app/create" className="btn btn-primary fixed bottom-[68px] right-4 z-20 shadow-glow sm:hidden" aria-label="Create market">
        <Plus size={18} /> Create
      </Link>
    </div>
  )
}
