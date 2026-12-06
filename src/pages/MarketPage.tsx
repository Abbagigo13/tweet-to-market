import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowLeft, Check, Copy, ExternalLink, Loader2 } from 'lucide-react'
import { PublicKey, Transaction } from '@solana/web3.js'
import { useQuery } from '@tanstack/react-query'
import { Empty, OddsChart, Skeleton, StatusBadge, Stat, Ticker } from '@/components/ui'
import { SettlePanel, TradePanel, TxResult, useRunner } from '@/components/Trade'
import { useCreatorStats, useMarket, usePosition, useReferrer, useRuleText, useTrades } from '@/lib/chain/hooks'
import { usesNextIdl } from '@/lib/chain/codec'
import { useWallet } from '@/lib/chain/wallet'
import { explorerAddr, sendInstructions } from '@/lib/chain/program'
import * as act from '@/lib/chain/actions'
import type { Market, Position } from '@/lib/chain/view'
import { priceYes, totalBps } from '@/lib/pool'
import { useNow } from '@/lib/clock'
import { cents, parseInput, shortId, timeLeft, usd } from '@/lib/format'
import { buildShareLink } from '@/lib/share'

function useShareUrl(path: string) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void buildShareLink(path).then((u) => {
      if (live) setUrl(u)
    })
    return () => {
      live = false
    }
  }, [path])
  return url
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="hairline bg-ink-2 p-5">
      <p className="label mb-3">{title}</p>
      {children}
    </section>
  )
}

function validKey(id: string): PublicKey | null {
  try {
    return new PublicKey(id)
  } catch {
    return null
  }
}

function CreatorCard({ m }: { m: Market }) {
  const stats = useCreatorStats(m.creator)
  const creatorKey = useMemo(() => new PublicKey(m.creator), [m.creator])
  const pos = usePosition(m.id, creatorKey)
  const s = stats.data
  const bondText: Record<Market['bondState'], string> = {
    held: 'Locked until they resolve',
    claimable: 'Ready to claim',
    paid: 'Returned',
    forfeited: 'Forfeited to the pool',
  }
  const p = pos.data
  return (
    <Card title="Creator">
      <p className="num text-sm">
        <a href={explorerAddr(m.creator)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-signal">
          {shortId(m.creator)} <ExternalLink size={12} />
        </a>
      </p>
      <div className="mt-3 grid grid-cols-2 gap-px bg-line text-sm sm:grid-cols-4">
        {[
          ['Created', s?.created],
          ['Resolved', s?.resolved],
          ['Invalid', s?.invalid],
          ['Left unresolved', s?.voided],
        ].map(([k, v]) => (
          <div key={k as string} className="bg-ink-2 py-1 pr-3">
            <p className="text-bone-mute">{k}</p>
            <p className="num mt-1 text-lg font-semibold">{stats.isLoading ? '...' : String(v ?? 0)}</p>
          </div>
        ))}
      </div>
      <div className="mt-4 space-y-2 border-t border-line pt-3 text-sm">
        <div className="flex justify-between gap-4"><span className="text-bone-dim">Bond</span><span>{bondText[m.bondState]}</span></div>
        <div className="flex justify-between gap-4">
          <span className="text-bone-dim">Creator's own trades</span>
          <span className="num">{!p || (p.yes === 0n && p.no === 0n) ? 'None' : `YES ${usd(p.yes)} / NO ${usd(p.no)}`}</span>
        </div>
      </div>
    </Card>
  )
}

function ReferralCard({ m }: { m: Market }) {
  const w = useWallet()
  const r = useRunner()
  const refQ = useReferrer(w.publicKey)
  const me = w.publicKey?.toBase58() ?? ''
  const link = useShareUrl(`/app/market/${m.id}${me ? `?ref=${me}` : ''}`)
  const [copied, setCopied] = useState(false)
  // Referrer share of each trade, in percent: protocol fee x referral share.
  const earnPct = (Number(m.fees.protocolBps) * m.referralShareBps) / 10_000 / 100

  const copy = async () => {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      /* clipboard can be blocked in embedded views */
    }
  }

  return (
    <Card title="Earn by sharing">
      <p className="text-sm text-bone-dim">
        Share this market with your referral link. When someone buys through it, you earn about{' '}
        <span className="num text-bone">{earnPct.toFixed(2)}%</span> of their trade ({m.referralShareBps / 100}% of the protocol fee). The buyer pays the same fees either way.
      </p>
      {!w.publicKey ? (
        <button className="btn btn-primary mt-4" onClick={() => void w.connect()}>Connect wallet</button>
      ) : refQ.isLoading ? (
        <Skeleton className="mt-4 h-10 w-full" />
      ) : !refQ.data ? (
        <>
          <button className="btn btn-primary mt-4" disabled={r.busy} onClick={() => void r.run(() => act.registerReferrer(w.signer!), 'You are registered as a referrer')}>
            {r.busy ? <><Loader2 size={16} className="animate-spin" /> Confirm in wallet...</> : 'Register as a referrer'}
          </button>
          <p className="mt-2 text-xs text-bone-mute">One time per wallet. It needs a small SOL deposit for the account.</p>
        </>
      ) : (
        <>
          <div className="mt-4 flex items-center gap-2">
            <input readOnly value={link ?? ''} aria-label="Your referral link" className="num min-w-0 flex-1 border border-line bg-ink px-3 py-2.5 text-xs text-bone-dim" />
            <button className="btn btn-ghost" disabled={!link} onClick={() => void copy()}>
              {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <div className="mt-4 flex items-center justify-between text-sm">
            <span className="text-bone-dim">Earned so far, all markets</span>
            <span className="num font-semibold">{usd(refQ.data.accrued, 4)} USDC</span>
          </div>
          {refQ.data.accrued > 0n && (
            <button className="btn btn-primary mt-3 w-full" disabled={r.busy} onClick={() => void r.run(() => act.claimReferral(w.signer!), 'Referral earnings claimed')}>
              Claim {usd(refQ.data.accrued, 4)} USDC referral earnings
            </button>
          )}
        </>
      )}
      <TxResult error={r.error} note={r.note} sig={r.sig} />
    </Card>
  )
}

interface BlinkAction {
  label: string
  href: string
  parameters?: { name: string; label?: string }[]
}
interface BlinkJson {
  icon: string
  title: string
  description: string
  label: string
  disabled?: boolean
  links?: { actions: BlinkAction[] }
}

const sameOrigin = (u: string) => {
  const x = new URL(u, window.location.origin)
  return `${x.pathname}${x.search}`
}

/** A small Blink client: reads the market's Action, shows its buttons, and signs the transaction it returns. */
function BlinkPreview({ m }: { m: Market }) {
  const w = useWallet()
  const r = useRunner()
  const [amounts, setAmounts] = useState<Record<number, string>>({})
  const q = useQuery({
    queryKey: ['blink', m.id],
    queryFn: async () => {
      const res = await fetch(`/api/actions/market/${m.id}`)
      if (!res.ok) throw new Error('The Blink endpoint did not answer.')
      return (await res.json()) as BlinkJson
    },
    staleTime: 0,
    refetchInterval: 8000,
    retry: 1,
  })
  const refetchBlink = q.refetch

  const press = (a: BlinkAction, i: number) => {
    const typed = amounts[i] ?? ''
    void r.run(async () => {
      if (!w.publicKey || !w.signer) throw new Error('Connect your wallet first.')
      const href = a.parameters ? a.href.replace('{amount}', encodeURIComponent(typed)) : a.href
      const res = await fetch(sameOrigin(href), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ account: w.publicKey.toBase58() }),
      })
      const body = (await res.json()) as { transaction?: string; message?: string }
      if (!res.ok || !body.transaction) throw new Error(body.message ?? 'The Blink could not build a transaction.')
      const tx = Transaction.from(Buffer.from(body.transaction, 'base64'))
      const sig = await sendInstructions(w.signer, tx.instructions)
      void refetchBlink()
      return sig
    }, 'Bought through the Blink')
  }

  if (q.isLoading) return <Skeleton className="mt-4 h-48 w-full" />
  if (q.isError || !q.data) return <p className="mt-4 text-sm text-bad">Could not load the Blink. Try again in a moment.</p>
  const b = q.data
  const actions = b.links?.actions ?? []
  return (
    <div className="mt-4 border border-line bg-ink p-3">
      <img src={`${sameOrigin(b.icon)}${b.icon.includes('?') ? '&' : '?'}v=${q.dataUpdatedAt}`} alt="" className="aspect-[1200/630] w-full border border-line object-cover" />
      <p className="mt-3 text-sm font-semibold">{b.title}</p>
      <p className="mt-1 text-xs text-bone-dim">{b.description}</p>
      {b.disabled || actions.length === 0 ? (
        <button className="btn btn-ghost mt-3 w-full" disabled>{b.label}</button>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-2">
          {actions.map((a, i) =>
            a.parameters ? (
              <div key={a.href} className="col-span-2 flex gap-2">
                <input
                  inputMode="decimal"
                  placeholder={a.parameters[0]?.label ?? 'USDC amount'}
                  value={amounts[i] ?? ''}
                  onChange={(e) => setAmounts((v) => ({ ...v, [i]: e.target.value }))}
                  className="num min-w-0 flex-1 border border-line bg-ink-2 px-3 py-2 text-xs"
                />
                <button className="btn btn-ghost text-bone" disabled={r.busy || !(amounts[i] ?? '').trim()} onClick={() => press(a, i)}>{a.label}</button>
              </div>
            ) : (
              <button key={a.href} className="btn btn-ghost text-bone" disabled={r.busy} onClick={() => press(a, i)}>{a.label}</button>
            ),
          )}
        </div>
      )}
      {r.busy && <p className="mt-2 text-xs text-bone-dim">Confirm in your wallet...</p>}
      <TxResult error={r.error} note={r.note} sig={r.sig} />
    </div>
  )
}

function BlinkCard({ m }: { m: Market }) {
  const w = useWallet()
  const refQ = useReferrer(w.publicKey)
  // Carry your referral wallet in the link only when you are registered.
  const ref = usesNextIdl && refQ.data && w.publicKey ? `?ref=${w.publicKey.toBase58()}` : ''
  const link = useShareUrl(`/api/actions/market/${m.id}${ref}`)
  const [copied, setCopied] = useState(false)
  const [tryIt, setTryIt] = useState(false)

  const copy = async () => {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      /* clipboard can be blocked in embedded views */
    }
  }

  return (
    <Card title="Share as a Blink">
      <p className="text-sm text-bone-dim">
        This link shows live YES and NO prices with buy buttons in apps and wallets that support Solana Blinks, so people can trade from the post. It supports buying only. Selling and claiming happen here.
      </p>
      <div className="mt-4 flex items-center gap-2">
        <input readOnly value={link ?? ''} aria-label="Blink link" className="num min-w-0 flex-1 border border-line bg-ink px-3 py-2.5 text-xs text-bone-dim" />
        <button className="btn btn-ghost" disabled={!link} onClick={() => void copy()}>
          {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      {link && (
        <a
          className="mt-3 inline-flex items-center gap-1.5 text-xs text-bone-dim underline underline-offset-2 hover:text-bone"
          href={`https://dial.to/?action=${encodeURIComponent(`solana-action:${link}`)}&cluster=devnet`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Preview this Blink on dial.to <ExternalLink size={12} />
        </a>
      )}
      <button className="btn btn-ghost mt-3 w-full" onClick={() => setTryIt((v) => !v)}>
        {tryIt ? 'Hide the Blink' : 'Try the Blink here'}
      </button>
      {tryIt && <BlinkPreview m={m} />}
    </Card>
  )
}

function Liquidity({ m, pos }: { m: Market; pos: Position }) {
  const w = useWallet()
  const r = useRunner()
  const [amt, setAmt] = useState('')
  const open = m.status === 'open'
  const raw = parseInput(amt)
  return (
    <Card title="Liquidity">
      <div className="grid grid-cols-2 gap-px bg-line text-sm">
        <div className="bg-ink-2 pr-3">
          <p className="text-bone-mute">Pool backing</p>
          <p className="num mt-1 text-lg font-semibold">${usd(m.pool.sets)}</p>
        </div>
        <div className="bg-ink-2 pl-3">
          <p className="text-bone-mute">Your LP shares</p>
          <p className="num mt-1 text-lg font-semibold">{usd(pos.lp)}</p>
        </div>
      </div>
      <p className="mt-3 text-xs text-bone-mute">Liquidity providers earn the LP share of every trade fee, paid straight into the pool. Creator and protocol fees are separate.</p>
      {w.publicKey ? (
        <>
          <div className="mt-4 flex gap-2">
            <input
              aria-label="USDC to add"
              inputMode="decimal"
              placeholder="USDC"
              value={amt}
              onChange={(e) => /^\d*\.?\d{0,6}$/.test(e.target.value) && setAmt(e.target.value)}
              className="num hairline min-h-[44px] min-w-0 flex-1 bg-ink px-3 text-sm outline-none focus:border-signal"
            />
            <button
              className="btn btn-ghost"
              disabled={!open || !raw || r.busy}
              onClick={() => raw && w.signer && void r.run(() => act.addLiquidity(w.signer!, m, raw, 0n), 'Liquidity added').then((ok) => ok && setAmt(''))}
            >
              Add
            </button>
          </div>
          <button
            className="mt-2 min-h-[44px] w-full border border-line text-sm text-bone-dim hover:border-signal hover:text-signal disabled:opacity-40"
            disabled={pos.lp <= 0n || r.busy}
            onClick={() => w.signer && void r.run(() => act.removeLiquidity(w.signer!, m, pos.lp), 'Liquidity removed. Shares credited to your position.')}
          >
            Remove all my liquidity
          </button>
          {r.busy && <Loader2 size={16} className="mt-3 animate-spin text-bone-mute" />}
          <TxResult error={r.error} note={r.note} sig={r.sig} />
        </>
      ) : (
        <button className="btn btn-ghost mt-4 w-full" onClick={() => void w.connect()}>Connect wallet</button>
      )}
    </Card>
  )
}

export default function MarketPage() {
  const { id = '' } = useParams()
  const w = useWallet()
  const now = useNow(1000)
  const [sheet, setSheet] = useState(false)
  const [copied, setCopied] = useState(false)
  const shareUrl = useShareUrl(`/app/market/${id}`)
  const marketQ = useMarket(validKey(id) ? id : '')
  const m = marketQ.data
  const posQ = usePosition(id, w.publicKey)
  const pos = posQ.data ?? { yes: 0n, no: 0n, lp: 0n }
  const tradesQ = useTrades(validKey(id) ? id : '')
  const ruleQ = useRuleText(id, m?.criteriaHash ?? '')

  useEffect(() => {
    if (!sheet) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSheet(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sheet])

  if (!validKey(id) || marketQ.isError || (!marketQ.isLoading && !m)) {
    return (
      <Empty
        title="Market not found"
        body="This address is not a market of the TweetMarket program on devnet."
        action={<Link to="/app" className="btn btn-primary">Back to markets</Link>}
      />
    )
  }
  if (!m) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-12 w-3/4" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  const y = priceYes(m.pool)
  const tradable = m.status === 'open' && now < m.closeTs
  const trades = tradesQ.data ?? []
  const tradesFailed = tradesQ.isError && !tradesQ.data
  const history = trades.map((t) => ({ t: t.t, p: Number(t.no) / Number(t.yes + t.no) }))
  const volume = trades.reduce((a, t) => a + t.usdc, 0n)
  const value = (Number(pos.yes) * y + Number(pos.no) * (1 - y)) / 1e6
  const rule = ruleQ.data

  const copy = async () => {
    if (!shareUrl) return
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard unavailable */
    }
  }

  return (
    <div>
      <Link to="/app" className="inline-flex min-h-[44px] items-center gap-2 text-sm text-bone-dim hover:text-bone">
        <ArrowLeft size={16} /> Markets
      </Link>

      <div className="mt-2 flex flex-wrap items-center gap-3">
        <StatusBadge m={m} now={now} />
        {w.publicKey?.toBase58() === m.creator && <span className="label border border-line-strong px-2 py-1">You created this</span>}
      </div>
      <h1 className="mt-4 max-w-3xl text-3xl font-bold leading-tight tracking-tight md:text-4xl">{m.question}</h1>
      <div className="mt-4 flex flex-wrap items-center gap-4 text-sm text-bone-dim">
        <a href={m.tweetUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center gap-1.5 hover:text-signal">
          Source tweet <span className="num text-bone-mute">{m.tweetId.slice(-6)}</span> <ExternalLink size={14} />
        </a>
        <button onClick={() => void copy()} disabled={!shareUrl} className="inline-flex min-h-[44px] items-center gap-1.5 hover:text-bone disabled:opacity-40">
          {copied ? <Check size={14} className="text-ok" /> : <Copy size={14} />} {copied ? 'Link copied' : 'Copy market link'}
        </button>
        <a href={explorerAddr(m.id)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center gap-1.5 hover:text-bone">
          Onchain <ExternalLink size={14} />
        </a>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="min-w-0 space-y-6">
          <section className="hairline bg-ink-2 p-5">
            <div className="flex items-end justify-between">
              <div>
                <p className="label">Yes</p>
                <p className="text-5xl font-semibold text-signal md:text-6xl"><Ticker value={y * 100} format={(n) => `${Math.round(n)}c`} /></p>
              </div>
              <div className="text-right">
                <p className="label">No</p>
                <p className="text-5xl font-semibold text-cool md:text-6xl"><Ticker value={(1 - y) * 100} format={(n) => `${Math.round(n)}c`} /></p>
              </div>
            </div>
            <div className="mt-6">
              <OddsChart data={history} />
              <p className="mt-2 text-xs text-bone-mute">
                {tradesQ.isLoading
                  ? 'Loading trades...'
                  : tradesFailed
                    ? 'Trade history could not be loaded.'
                    : trades.length === 0
                      ? 'No trades yet.'
                      : `YES price after each of the last ${trades.length} trades.`}
              </p>
            </div>
          </section>

          <div className="grid grid-cols-2 gap-px bg-line md:grid-cols-4">
            <Stat label="Volume" value={tradesFailed ? '--' : `$${usd(volume)}`} sub="Recent trades" />
            <Stat label="Pool backing" value={`$${usd(m.pool.sets)}`} />
            <Stat label="Fees" value={`${Number(totalBps(m.fees)) / 100}%`} sub="Fixed at creation" />
            <Stat label={m.status === 'open' ? (now < m.closeTs ? 'Closes in' : 'Closed') : 'Settled'} value={m.status === 'open' && now < m.closeTs ? timeLeft(m.closeTs, now) : '--'} />
          </div>

          <Card title="Resolution rule">
            {ruleQ.isLoading ? (
              <Skeleton className="h-5 w-2/3" />
            ) : rule ? (
              <>
                <p className="text-bone">{rule.text}</p>
                <p className={`mt-3 text-xs ${rule.verified ? 'text-ok' : 'text-bad'}`}>
                  {rule.verified ? 'Matches the hash stored onchain.' : 'Warning: this text does not match the hash stored onchain.'}
                </p>
              </>
            ) : (
              <p className="text-sm text-bone-dim">The rule text could not be loaded. Its hash onchain is <span className="num">{m.criteriaHash.slice(0, 16)}...</span></p>
            )}
            <p className="mt-3 text-xs text-bone-mute">
              The creator decides the outcome after close. If they do not resolve within {Math.round((m.resolveDeadline - m.closeTs) / 86400)} days, anyone can void the market.
            </p>
          </Card>

          <Card title="Your position">
            {!w.publicKey ? (
              <p className="text-sm text-bone-mute">Connect a wallet to see your position.</p>
            ) : pos.yes === 0n && pos.no === 0n && pos.lp === 0n ? (
              <p className="text-sm text-bone-mute">You hold nothing in this market yet.</p>
            ) : (
              <div className="grid grid-cols-3 gap-px bg-line text-sm">
                <div className="bg-ink-2 pr-3"><p className="text-bone-mute">YES</p><p className="num mt-1 text-lg font-semibold text-signal">{usd(pos.yes)}</p></div>
                <div className="bg-ink-2 px-3"><p className="text-bone-mute">NO</p><p className="num mt-1 text-lg font-semibold text-cool">{usd(pos.no)}</p></div>
                <div className="bg-ink-2 pl-3"><p className="text-bone-mute">Value now</p><p className="num mt-1 text-lg font-semibold">${value.toFixed(2)}</p></div>
              </div>
            )}
          </Card>

          <CreatorCard m={m} />
          <Liquidity m={m} pos={pos} />
          {usesNextIdl && <ReferralCard m={m} />}
          {m.status === 'open' && <BlinkCard m={m} />}

          <Card title="Recent trades">
            {tradesFailed ? (
              <div className="flex flex-wrap items-center gap-3 text-sm text-bone-dim">
                <span>Could not load the trade history from the network.</span>
                <button className="btn btn-ghost !min-h-[36px]" onClick={() => void tradesQ.refetch()} disabled={tradesQ.isFetching}>
                  {tradesQ.isFetching ? 'Retrying...' : 'Retry'}
                </button>
              </div>
            ) : trades.length === 0 ? (
              <p className="text-sm text-bone-mute">{tradesQ.isLoading ? 'Loading...' : 'No trades yet.'}</p>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {[...trades].reverse().slice(0, 8).map((t) => (
                  <li key={t.sig} className="flex justify-between gap-4 py-2.5">
                    <span>
                      <span className="num text-bone-mute">{shortId(t.trader)}</span> {t.kind === 'sell' ? 'sold' : 'bought'} {t.side === 0 ? 'YES' : 'NO'} for <span className="num">{usd(t.usdc)}</span>
                    </span>
                    <span className="num shrink-0 text-xs text-bone-mute">{new Date(t.t * 1000).toLocaleTimeString()}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <aside className="hidden space-y-4 lg:block">
          <div className="sticky top-24 space-y-4">
            {tradable && <TradePanel m={m} pos={pos} />}
            <SettlePanel m={m} pos={pos} now={now} />
          </div>
        </aside>
      </div>

      <div className={`mt-6 space-y-4 lg:hidden ${tradable ? 'pb-20' : ''}`}>
        <SettlePanel m={m} pos={pos} now={now} />
      </div>

      {tradable && (
        <div className="fixed inset-x-0 bottom-[56px] z-30 border-t border-line bg-ink/95 p-3 backdrop-blur-md lg:hidden">
          <button className="btn btn-primary w-full" onClick={() => setSheet(true)}>
            Trade <span className="num">YES {cents(y)}c / NO {cents(1 - y)}c</span>
          </button>
        </div>
      )}

      <AnimatePresence>
        {sheet && tradable && (
          <motion.div className="fixed inset-0 z-50 flex items-end lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <button className="absolute inset-0 bg-black/60" aria-label="Close trade sheet" onClick={() => setSheet(false)} />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Trade"
              className="relative max-h-[92dvh] w-full overflow-y-auto bg-ink"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 400, damping: 36 }}
            >
              <div className="flex justify-center pb-1 pt-3"><div className="h-1 w-10 bg-line-strong" /></div>
              <div className="p-3 pb-6">
                <TradePanel m={m} pos={pos} />
                <button className="btn btn-ghost mt-3 w-full" onClick={() => setSheet(false)}>Close</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
