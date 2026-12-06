import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { ErrorNote } from '@/components/ui'
import { useWallet } from '@/lib/chain/wallet'
import { useConfig, useRefresh } from '@/lib/chain/hooks'
import { createMarket } from '@/lib/chain/actions'
import { UnconfirmedTxError, explainError, explorerTx } from '@/lib/chain/program'
import { MIN_SEED } from '@/lib/pool'
import { parseInput, tweetIdFromUrl, usd } from '@/lib/format'

const CLOSE_OPTIONS = [
  { label: '2 minutes (demo)', sec: 120 },
  { label: '10 minutes (demo)', sec: 600 },
  { label: '1 hour', sec: 3600 },
  { label: '1 day', sec: 86_400 },
  { label: '7 days', sec: 7 * 86_400 },
  { label: '30 days', sec: 30 * 86_400 },
]

const field = 'hairline min-h-[48px] w-full bg-ink-2 px-3 text-[15px] outline-none placeholder:text-bone-mute focus:border-signal'

export default function Create() {
  const nav = useNavigate()
  const w = useWallet()
  const cfg = useConfig()
  const refresh = useRefresh()
  const [url, setUrl] = useState('')
  const [question, setQuestion] = useState('')
  const [criteria, setCriteria] = useState('')
  const [closeSec, setCloseSec] = useState(600)
  const [windowDays, setWindowDays] = useState(7)
  const [seed, setSeed] = useState('10')
  const [error, setError] = useState<string | null>(null)
  const [pendingSig, setPendingSig] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const tweetId = tweetIdFromUrl(url)
  const qBytes = useMemo(() => new TextEncoder().encode(question).length, [question])
  const cBytes = useMemo(() => new TextEncoder().encode(criteria).length, [criteria])
  const bond = cfg.data?.bond_amount ?? 0n
  const seedRaw = parseInput(seed)
  const seedOk = seedRaw !== null && seedRaw >= MIN_SEED
  const enough = seedRaw !== null && w.usdc !== null && seedRaw + bond <= w.usdc
  const canSubmit = !!w.signer && !!tweetId && question.trim().length > 0 && qBytes <= 140 && criteria.trim().length > 0 && cBytes <= 400 && seedOk && enough && !busy

  const submit = async () => {
    if (!w.signer || !seedRaw || !tweetId) return
    setError(null)
    setPendingSig(null)
    setBusy(true)
    try {
      const r = await createMarket(w.signer, {
        tweetId: BigInt(tweetId),
        question: question.trim(),
        criteria: criteria.trim(),
        closeInSec: closeSec,
        resolveWindowDays: windowDays,
        seed: seedRaw,
      })
      await refresh()
      void w.refreshBalances()
      nav(`/app/market/${r.market.toBase58()}`)
    } catch (e) {
      setError(explainError(e))
      if (e instanceof UnconfirmedTxError) {
        setPendingSig(e.signature)
        await refresh()
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <p className="label">Create</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight md:text-4xl">Turn a tweet into a market</h1>
      <p className="mt-3 text-bone-dim">Write the rule before anyone trades. It is saved onchain with your market and cannot be edited.</p>

      <div className="mt-8 space-y-6">
        <div>
          <label htmlFor="url" className="label">Tweet link</label>
          <input id="url" className={`${field} mt-2`} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://x.com/user/status/123456789" inputMode="url" />
          {url && !tweetId && <p className="mt-2 text-xs text-bad">That does not look like a tweet link. Use the share link of a post.</p>}
          {tweetId && <p className="num mt-2 text-xs text-bone-mute">Tweet id {tweetId}</p>}
        </div>

        <fieldset>
          <legend className="label">Resolution type</legend>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <div className="border border-signal bg-signal/10 p-4">
              <p className="font-display font-semibold text-signal">Manual</p>
              <p className="mt-1 text-xs text-bone-dim">You call the outcome after close and lock a bond.</p>
            </div>
            <div className="border border-line p-4 opacity-60" aria-disabled="true">
              <p className="font-display font-semibold">Pyth price data</p>
              <p className="mt-1 text-xs text-bone-mute">Coming soon. On the roadmap, not built yet. Every market today is created and resolved manually.</p>
            </div>
          </div>
        </fieldset>

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="q" className="label">Question</label>
            <span className={`num text-xs ${qBytes > 140 ? 'text-bad' : 'text-bone-mute'}`}>{qBytes}/140</span>
          </div>
          <input id="q" className={`${field} mt-2`} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Will this ship before Friday?" />
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="c" className="label">Resolution rule</label>
            <span className={`num text-xs ${cBytes > 400 ? 'text-bad' : 'text-bone-mute'}`}>{cBytes}/400</span>
          </div>
          <textarea id="c" rows={3} className={`${field} mt-2 py-3`} value={criteria} onChange={(e) => setCriteria(e.target.value)} placeholder="Resolves YES if... Source of truth is..." />
          <p className="mt-2 text-xs text-bone-mute">Be exact about the source and the time. Traders see this text next to a hash check.</p>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <label htmlFor="close" className="label">Trading closes in</label>
            <select id="close" className={`${field} mt-2`} value={closeSec} onChange={(e) => setCloseSec(Number(e.target.value))}>
              {CLOSE_OPTIONS.map((o) => <option key={o.sec} value={o.sec}>{o.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="win" className="label">Time to resolve</label>
            <select id="win" className={`${field} mt-2`} value={windowDays} onChange={(e) => setWindowDays(Number(e.target.value))}>
              {[1, 3, 7, 14].map((d) => <option key={d} value={d}>{d} {d === 1 ? 'day' : 'days'}</option>)}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="seed" className="label">Seed liquidity (USDC)</label>
          <div className="hairline mt-2 bg-ink-2 p-4">
            <input
              id="seed"
              inputMode="decimal"
              value={seed}
              onChange={(e) => {
                const v = e.target.value.replace(/[^0-9.]/g, '')
                if (/^\d*\.?\d{0,6}$/.test(v)) setSeed(v)
              }}
              className="num w-full bg-transparent text-4xl font-semibold outline-none"
              aria-describedby="seed-help"
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-2">
                {['5', '10', '25', '50'].map((v) => (
                  <button key={v} onClick={() => setSeed(v)} className="num min-h-[36px] border border-line px-3 text-sm text-bone-dim hover:border-signal hover:text-signal">{v}</button>
                ))}
              </div>
              <span className="num text-xs text-bone-mute">{w.usdc === null ? 'Connect a wallet' : `Balance ${usd(w.usdc)}`}</span>
            </div>
          </div>
          <p id="seed-help" className={`mt-2 text-xs ${seed && !seedOk ? 'text-bad' : 'text-bone-mute'}`}>
            Minimum 5.00 USDC. Starts at 50/50. 1,000 liquidity units stay locked forever.
          </p>
        </div>

        <div className="hairline divide-y divide-line bg-ink-2 text-sm">
          {[
            ['Bond', cfg.data ? `${usd(bond)} USDC locked, returned when you resolve YES or NO` : 'Loading...'],
            ['Creator fee', cfg.data ? `${cfg.data.creator_fee_bps / 100}% of each trade, yours to claim` : '...'],
            ['Liquidity fee', cfg.data ? `${cfg.data.lp_fee_bps / 100}% of each trade, paid into the pool` : '...'],
            ['Protocol fee', cfg.data ? `${cfg.data.protocol_fee_bps / 100}% of each trade` : '...'],
            ['You decide the outcome', `within ${windowDays} ${windowDays === 1 ? 'day' : 'days'} of close, or the market is voided and the bond goes to the pool`],
          ].map((r) => (
            <div key={r[0]} className="flex justify-between gap-4 px-4 py-3">
              <span className="text-bone-dim">{r[0]}</span>
              <span className="text-right">{r[1]}</span>
            </div>
          ))}
        </div>

        {error && <ErrorNote>{error}</ErrorNote>}
        {error && pendingSig && (
          <a href={explorerTx(pendingSig)} target="_blank" rel="noopener noreferrer" className="text-xs text-bone-dim underline underline-offset-2">
            Check this transaction on the explorer. If it succeeded, your market is already in the Markets list.
          </a>
        )}

        {w.publicKey ? (
          <button className="btn btn-primary w-full" disabled={!canSubmit} onClick={() => void submit()}>
            {busy ? <><Loader2 size={16} className="animate-spin" /> Confirm in wallet...</> : 'Open market'}
          </button>
        ) : (
          <button className="btn btn-primary w-full" onClick={() => void w.connect()} disabled={w.connecting}>Connect wallet to continue</button>
        )}
        {w.publicKey && !canSubmit && !busy && (
          <p className="text-center text-xs text-bone-mute">
            {!enough && seedOk ? 'Not enough devnet USDC for the seed plus the bond.' : 'Add a valid tweet link, a question, a rule and at least 5 USDC to continue.'}
          </p>
        )}
      </div>
    </div>
  )
}
