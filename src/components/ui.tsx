import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { animate } from 'framer-motion'
import { Clock, Inbox, AlertTriangle } from 'lucide-react'
import { priceYes } from '@/lib/pool'
import { cents, timeLeft, usd } from '@/lib/format'
import type { Market } from '@/lib/chain/view'

export interface HistoryPoint {
  t: number
  p: number
}

export function Ticker({ value, format, className = '' }: { value: number; format: (n: number) => string; className?: string }) {
  const [shown, setShown] = useState(value)
  const prev = useRef(value)
  useEffect(() => {
    const c = animate(prev.current, value, {
      duration: 0.5,
      ease: 'easeOut',
      onUpdate: (v) => setShown(v),
    })
    prev.current = value
    return () => c.stop()
  }, [value])
  return <span className={`num ${className}`}>{format(shown)}</span>
}

export function OddsBar({ yes, className = '' }: { yes: number; className?: string }) {
  return (
    <div className={`flex h-2 w-full overflow-hidden bg-cool/25 ${className}`} role="img" aria-label={`YES ${cents(yes)} cents, NO ${cents(1 - yes)} cents`}>
      <div className="h-full bg-signal transition-[width] duration-500 ease-out" style={{ width: `${yes * 100}%` }} />
    </div>
  )
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden />
}

export function MarketCardSkeleton() {
  return (
    <div className="hairline bg-ink-2 p-5" aria-hidden>
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="mt-2 h-4 w-1/2" />
      <Skeleton className="mt-6 h-2 w-full" />
      <div className="mt-5 flex justify-between">
        <Skeleton className="h-8 w-20" />
        <Skeleton className="h-8 w-20" />
      </div>
    </div>
  )
}

export function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="hairline dotgrid flex flex-col items-center px-6 py-16 text-center">
      <Inbox className="text-bone-mute" size={28} />
      <h3 className="mt-4 text-lg font-semibold">{title}</h3>
      <p className="mt-2 max-w-sm text-sm text-bone-dim">{body}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 border border-bad/40 bg-bad/10 px-3 py-2.5 text-sm text-bad" role="alert">
      <AlertTriangle size={16} className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </div>
  )
}

export function StatusBadge({ m, now }: { m: Market; now: number }) {
  const base = 'label inline-flex items-center gap-1.5 border px-2 py-1'
  if (m.status === 'resolved')
    return <span className={`${base} border-signal/50 !text-signal`}>Resolved {m.outcome.toUpperCase()}</span>
  if (m.status === 'voided') return <span className={`${base} border-line-strong`}>Voided</span>
  if (now >= m.closeTs) return <span className={`${base} border-line-strong`}>Awaiting resolution</span>
  return (
    <span className={`${base} border-line-strong`}>
      <span className="h-1.5 w-1.5 animate-pulseDot rounded-full bg-signal" /> Live
    </span>
  )
}

export function MarketCard({ m, now }: { m: Market; now: number }) {
  const y = priceYes(m.pool)
  return (
    <Link
      to={`/app/market/${m.id}`}
      className="group block hairline bg-ink-2 p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-signal/60"
    >
      <div className="flex items-center justify-between gap-2">
        <StatusBadge m={m} now={now} />
      </div>
      <h3 className="mt-4 line-clamp-2 min-h-[3rem] font-display text-[17px] font-semibold leading-snug">{m.question}</h3>
      <OddsBar yes={y} className="mt-5" />
      <div className="mt-3 flex items-end justify-between">
        <div>
          <p className="label">Yes</p>
          <p className="num text-2xl font-semibold text-signal">{cents(y)}c</p>
        </div>
        <div className="text-right">
          <p className="label">No</p>
          <p className="num text-2xl font-semibold text-cool">{cents(1 - y)}c</p>
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between border-t border-line pt-3 text-xs text-bone-mute">
        <span className="num">Pool ${usd(m.pool.sets)}</span>
        <span className="flex items-center gap-1.5">
          <Clock size={12} /> <span className="num">{m.status === 'open' ? timeLeft(m.closeTs, now) : 'Settled'}</span>
        </span>
      </div>
    </Link>
  )
}

export function OddsChart({ data, height = 180 }: { data: HistoryPoint[]; height?: number }) {
  const w = 600
  const pad = 6
  if (data.length === 0) {
    return <div className="flex items-center justify-center border border-dashed border-line text-xs text-bone-mute" style={{ height }}>No trades yet</div>
  }
  const pts = data.length === 1 ? [data[0], { ...data[0], t: data[0].t + 1 }] : data
  const t0 = pts[0].t
  const t1 = pts[pts.length - 1].t
  const span = Math.max(1, t1 - t0)
  const x = (t: number) => pad + ((t - t0) / span) * (w - pad * 2)
  const yv = (p: number) => pad + (1 - p) * (height - pad * 2)
  const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.t).toFixed(1)},${yv(p.p).toFixed(1)}`).join(' ')
  const area = `${line} L${x(t1)},${height} L${x(t0)},${height} Z`
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${w} ${height}`} className="h-auto w-full" role="img" aria-label="YES price over time" preserveAspectRatio="none">
        <defs>
          <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ff5a1f" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#ff5a1f" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((g) => (
          <line key={g} x1="0" x2={w} y1={yv(g)} y2={yv(g)} stroke="#25252a" strokeDasharray={g === 0.5 ? '4 4' : '1 5'} />
        ))}
        <path d={area} fill="url(#area)" />
        <path d={line} fill="none" stroke="#ff5a1f" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="num pointer-events-none absolute inset-y-0 right-1 flex flex-col justify-between py-1 text-[10px] text-bone-mute">
        <span>100c</span>
        <span>50c</span>
        <span>0c</span>
      </div>
    </div>
  )
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: string }) {
  return (
    <div className="bg-ink-2 p-4">
      <p className="label">{label}</p>
      <p className="num mt-1.5 text-xl font-semibold">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-bone-mute">{sub}</p>}
    </div>
  )
}
