import { useState, type ReactNode } from 'react'
import { Check, ExternalLink, Loader2 } from 'lucide-react'
import { claimable, priceOf, quoteBuy, quoteSellShares, type Side } from '@/lib/pool'
import { cents, parseInput, pct, timeLeft, usd } from '@/lib/format'
import { ErrorNote } from '@/components/ui'
import { useWallet } from '@/lib/chain/wallet'
import { useConfig, useRefresh, useReferrer } from '@/lib/chain/hooks'
import { usesNextIdl } from '@/lib/chain/codec'
import { getReferral } from '@/lib/referral'
import { UnconfirmedTxError, explainError, explorerTx } from '@/lib/chain/program'
import * as act from '@/lib/chain/actions'
import type { Market, Position } from '@/lib/chain/view'

const SLIPPAGE_NUM = 99n // 1% floor

export function useRunner() {
  const refresh = useRefresh()
  const w = useWallet()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sig, setSig] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const reset = () => {
    setError(null)
    setSig(null)
    setNote(null)
  }
  const run = async (fn: () => Promise<string>, message: string): Promise<boolean> => {
    reset()
    setBusy(true)
    try {
      const s = await fn()
      setSig(s)
      setNote(message)
      await refresh()
      void w.refreshBalances()
      return true
    } catch (e) {
      setError(explainError(e))
      if (e instanceof UnconfirmedTxError) {
        setSig(e.signature)
        await refresh()
        void w.refreshBalances()
      }
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, sig, note, run, reset }
}

export function TxResult({ error, note, sig }: { error: string | null; note: string | null; sig: string | null }) {
  return (
    <>
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
      {error && sig && (
        <a href={explorerTx(sig)} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs text-bone-dim underline underline-offset-2">
          Check this transaction on the explorer <ExternalLink size={12} />
        </a>
      )}
      {note && (
        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border border-ok/40 bg-ok/10 px-3 py-2.5 text-sm text-ok" role="status">
          <Check size={16} /> {note}
          {sig && (
            <a href={explorerTx(sig)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2">
              View <ExternalLink size={12} />
            </a>
          )}
        </div>
      )}
    </>
  )
}

function Row({ k, v, strong }: { k: string; v: ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2 text-sm">
      <span className="text-bone-dim">{k}</span>
      <span className={`num text-right ${strong ? 'font-semibold text-bone' : ''}`}>{v}</span>
    </div>
  )
}

function WalletGate({ children }: { children: ReactNode }) {
  const w = useWallet()
  if (w.publicKey) return <>{children}</>
  return (
    <button className="btn btn-primary w-full" onClick={() => void w.connect()} disabled={w.connecting}>
      {w.connecting ? 'Connecting...' : 'Connect wallet to trade'}
    </button>
  )
}

export function TradePanel({ m, pos }: { m: Market; pos: Position }) {
  const w = useWallet()
  const r = useRunner()
  const [mode, setMode] = useState<'buy' | 'sell'>('buy')
  const [side, setSide] = useState<Side>('yes')
  const [amount, setAmount] = useState('')

  const refWallet = usesNextIdl ? getReferral() : null
  const refQ = useReferrer(refWallet)
  // Only count the referral when that wallet is registered onchain and is not the buyer.
  const refActive = !!refWallet && !!refQ.data && !(w.publicKey && refWallet.equals(w.publicKey))

  const raw = parseInput(amount)
  const held = pos[side]
  const balance = w.usdc ?? 0n
  const buyQ = mode === 'buy' && raw ? quoteBuy(m.pool, m.fees, side, raw) : null
  const sellQ = mode === 'sell' && raw ? quoteSellShares(m.pool, m.fees, side, raw) : null

  let blocked: string | null = null
  if (!raw) blocked = mode === 'buy' ? 'Enter an amount' : 'Enter shares to sell'
  else if (mode === 'buy' && raw > balance) blocked = 'Not enough USDC'
  else if (mode === 'buy' && !buyQ) blocked = 'Amount too small'
  else if (mode === 'sell' && raw > held) blocked = `You only hold ${usd(held)} ${side.toUpperCase()}`
  else if (mode === 'sell' && !sellQ) blocked = 'Pool cannot fill that size'

  const submit = async () => {
    if (!w.signer || !raw) return
    const sideNum = side === 'yes' ? 0 : 1
    let ok = false
    if (mode === 'buy' && buyQ) {
      ok = await r.run(() => act.buy(w.signer!, m, sideNum, raw, (buyQ.sharesOut * SLIPPAGE_NUM) / 100n, refActive ? refWallet : null), `Bought ${usd(buyQ.sharesOut)} ${side.toUpperCase()} shares`)
    } else if (mode === 'sell' && sellQ) {
      ok = await r.run(() => act.sell(w.signer!, m, sideNum, sellQ.usdcOut, raw), `Sold for ${usd(sellQ.usdcOut)} USDC`)
    }
    if (ok) setAmount('')
  }

  const sideBtn = (v: Side) => {
    const on = side === v
    const tone = v === 'yes' ? 'border-signal bg-signal/10 text-signal' : 'border-cool bg-cool/10 text-cool'
    return (
      <button
        key={v}
        onClick={() => {
          setSide(v)
          r.reset()
        }}
        aria-pressed={on}
        className={`min-h-[64px] flex-1 border px-4 py-3 text-left transition-all active:scale-[0.99] ${on ? tone : 'border-line text-bone-dim hover:border-line-strong'}`}
      >
        <span className="label !text-current">{v}</span>
        <span className="num mt-1 block text-2xl font-semibold">{cents(priceOf(m.pool, v))}c</span>
      </button>
    )
  }

  return (
    <div className="hairline bg-ink-2">
      <div className="flex border-b border-line" role="tablist">
        {(['buy', 'sell'] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={mode === t}
            onClick={() => {
              setMode(t)
              setAmount('')
              r.reset()
            }}
            className={`min-h-[48px] flex-1 text-sm font-semibold capitalize transition-colors ${mode === t ? 'bg-ink-3 text-bone' : 'text-bone-mute hover:text-bone'}`}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="space-y-4 p-4">
        <div className="flex gap-2">{(['yes', 'no'] as const).map(sideBtn)}</div>

        <div className="hairline bg-ink p-4">
          <label htmlFor="amt" className="label">{mode === 'buy' ? 'You pay (USDC)' : `${side.toUpperCase()} shares to sell`}</label>
          <input
            id="amt"
            inputMode="decimal"
            placeholder="0.00"
            value={amount}
            onChange={(e) => {
              const v = e.target.value.replace(/[^0-9.]/g, '')
              if (/^\d*\.?\d{0,6}$/.test(v)) {
                setAmount(v)
                r.reset()
              }
            }}
            className="num mt-2 w-full bg-transparent text-4xl font-semibold outline-none placeholder:text-bone-mute/50"
          />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {mode === 'buy'
              ? ['1', '5', '10', '25'].map((v) => (
                  <button key={v} onClick={() => setAmount(v)} className="num min-h-[36px] border border-line px-3 text-sm text-bone-dim hover:border-signal hover:text-signal">
                    ${v}
                  </button>
                ))
              : [25, 50, 100].map((p) => (
                  <button
                    key={p}
                    disabled={held <= 0n}
                    onClick={() => setAmount(usd((held * BigInt(p)) / 100n, 6).replace(/\.?0+$/, ''))}
                    className="num min-h-[36px] border border-line px-3 text-sm text-bone-dim hover:border-signal hover:text-signal disabled:opacity-40"
                  >
                    {p === 100 ? 'Max' : `${p}%`}
                  </button>
                ))}
            <span className="num ml-auto text-xs text-bone-mute">
              {mode === 'buy' ? (w.usdc === null ? 'Balance ...' : `Balance ${usd(balance)}`) : `Holding ${usd(held)}`}
            </span>
          </div>
        </div>

        {(buyQ || sellQ) && (
          <div className="divide-y divide-line border-y border-line">
            {buyQ && (
              <>
                <Row k="Shares received" v={usd(buyQ.sharesOut)} strong />
                <Row k="Average price" v={`${(buyQ.avgPrice * 100).toFixed(1)}c`} />
                <Row k="Price after trade" v={`${(buyQ.priceAfter * 100).toFixed(1)}c`} />
                <Row k="Fees" v={`${usd(buyQ.fee, 4)} USDC`} />
                <Row k="Paid to liquidity providers" v={`${usd(buyQ.lpFee, 4)} USDC`} />
                <Row k={`Payout if ${side.toUpperCase()} wins`} v={`${usd(buyQ.sharesOut)} USDC`} />
              </>
            )}
            {sellQ && (
              <>
                <Row k="You receive" v={`${usd(sellQ.usdcOut)} USDC`} strong />
                <Row k="Shares sold" v={usd(sellQ.sharesIn)} />
                <Row k="Fees" v={`${usd(sellQ.fee, 4)} USDC`} />
              </>
            )}
            <Row k="Slippage limit" v="1.0%" />
          </div>
        )}

        <WalletGate>
          <button onClick={() => void submit()} disabled={!!blocked || r.busy} className={`btn w-full ${side === 'yes' ? 'btn-primary' : 'btn-cool'}`}>
            {r.busy ? <><Loader2 size={16} className="animate-spin" /> Confirm in wallet...</> : (blocked ?? `${mode === 'buy' ? 'Buy' : 'Sell'} ${side.toUpperCase()}`)}
          </button>
        </WalletGate>
        <TxResult error={r.error} note={r.note} sig={r.sig} />
        {refActive && (
          <p className="text-center text-xs text-bone-dim">
            You arrived through a referral link. Part of the protocol fee goes to the person who shared it. Your price does not change.
          </p>
        )}
        <p className="text-center text-xs text-bone-mute">Solana devnet, test USDC. Price now {pct(priceOf(m.pool, side))}.</p>
      </div>
    </div>
  )
}

/** What a wallet receives on claim, including any liquidity shares that are withdrawn first. */
export function claimEstimate(m: Market, pos: Position): bigint {
  const lpYes = m.pool.lp > 0n ? (pos.lp * m.pool.yes) / m.pool.lp : 0n
  const lpNo = m.pool.lp > 0n ? (pos.lp * m.pool.no) / m.pool.lp : 0n
  return claimable(m.outcome, pos.yes + lpYes, pos.no + lpNo)
}

export function SettlePanel({ m, pos, now }: { m: Market; pos: Position; now: number }) {
  const w = useWallet()
  const r = useRunner()
  const signer = w.signer
  const mine = !!w.publicKey && w.publicKey.toBase58() === m.creator
  const feeRecipient = useConfig().data?.fee_recipient.toBase58()
  const isFeeRecipient = !!w.publicKey && w.publicKey.toBase58() === feeRecipient

  const closed = now >= m.closeTs
  const pastDeadline = now > m.resolveDeadline
  const payout = claimEstimate(m, pos)
  const sets = pos.yes < pos.no ? pos.yes : pos.no

  let body: ReactNode
  if (m.status === 'open' && !closed) {
    body = <p className="text-sm text-bone-dim">Trading closes in <span className="num text-bone">{timeLeft(m.closeTs, now)}</span>.</p>
  } else if (m.status === 'open' && mine && !pastDeadline) {
    body = (
      <>
        <p className="text-sm text-bone-dim">
          Trading has closed. Call the outcome using your written rule. You have <span className="num text-bone">{timeLeft(m.resolveDeadline, now)}</span> left.
        </p>
        <div className="mt-4 grid grid-cols-3 gap-2">
          <button disabled={r.busy || !signer} className="btn btn-primary" onClick={() => void r.run(() => act.resolveMarket(signer!, m, 1), 'Resolved YES')}>YES</button>
          <button disabled={r.busy || !signer} className="btn btn-cool" onClick={() => void r.run(() => act.resolveMarket(signer!, m, 2), 'Resolved NO')}>NO</button>
          <button disabled={r.busy || !signer} className="btn btn-ghost" onClick={() => void r.run(() => act.resolveMarket(signer!, m, 3), 'Resolved invalid, bond sent to the pool')}>Invalid</button>
        </div>
        <p className="mt-3 text-xs text-bone-mute">Resolution is final and cannot be changed.</p>
      </>
    )
  } else if (m.status === 'open' && !pastDeadline) {
    body = (
      <p className="text-sm text-bone-dim">
        Waiting for the creator to resolve. If they stay silent, anyone can void this market in <span className="num text-bone">{timeLeft(m.resolveDeadline, now)}</span>.
      </p>
    )
  } else if (m.status === 'open') {
    body = (
      <>
        <p className="text-sm text-bone-dim">The creator did not resolve in time. Voiding pays 0.50 USDC for every share, YES or NO, and the bond goes to the pool.</p>
        <WalletGate>
          <button disabled={r.busy} className="btn btn-primary mt-4 w-full" onClick={() => void r.run(() => act.voidExpired(signer!, m), 'Market voided')}>Void market</button>
        </WalletGate>
      </>
    )
  } else {
    body = (
      <>
        <p className="font-display text-xl font-semibold">{m.status === 'voided' ? 'Voided' : `Resolved ${m.outcome.toUpperCase()}`}</p>
        <p className="mt-1 text-sm text-bone-dim">
          {m.outcome === 'invalid'
            ? 'Each YES or NO share pays 0.50 USDC (half of your YES + NO shares).'
            : 'Each winning share pays 1.00 USDC.'}
        </p>
        <WalletGate>
          <button
            disabled={r.busy || payout <= 0n}
            className="btn btn-primary mt-4 w-full"
            onClick={() => void r.run(() => act.claim(signer!, m, pos), `Claimed about ${usd(payout)} USDC`)}
          >
            {payout > 0n ? `Claim ${usd(payout)} USDC` : 'Nothing to claim'}
          </button>
        </WalletGate>
      </>
    )
  }

  return (
    <div className="hairline bg-ink-2 p-5">
      <p className="label mb-3">{m.status === 'open' ? (closed ? 'Settlement' : 'Status') : 'Result'}</p>
      {body}
      {mine && m.creatorFees > 0n && (
        <button className="btn btn-ghost mt-3 w-full" disabled={r.busy} onClick={() => void r.run(() => act.claimCreatorFees(signer!, m), 'Creator fees claimed')}>
          Claim {usd(m.creatorFees, 4)} USDC creator fees
        </button>
      )}
      {isFeeRecipient && m.protocolFees > 0n && (
        <button className="btn btn-ghost mt-3 w-full" disabled={r.busy} onClick={() => void r.run(() => act.claimProtocolFees(signer!, m), 'Protocol fees claimed')}>
          Claim {usd(m.protocolFees, 4)} USDC protocol fees
        </button>
      )}
      {mine && m.bondState === 'claimable' && (
        <button className="btn btn-ghost mt-3 w-full" disabled={r.busy} onClick={() => void r.run(() => act.claimBond(signer!, m), 'Bond returned')}>
          Claim {usd(m.bond)} USDC bond
        </button>
      )}
      {sets > 0n && (
        <button className="btn btn-ghost mt-3 w-full" disabled={r.busy} onClick={() => void r.run(() => act.redeemSets(signer!, m, sets), `Redeemed ${usd(sets)} USDC`)}>
          Redeem {usd(sets)} complete sets
        </button>
      )}
      {r.busy && <Loader2 size={16} className="mt-3 animate-spin text-bone-mute" />}
      <TxResult error={r.error} note={r.note} sig={r.sig} />
    </div>
  )
}
