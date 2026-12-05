import { useEffect, useState, type ReactNode } from 'react'
import { Check, ExternalLink, Loader2 } from 'lucide-react'
import { ErrorNote } from '@/components/ui'
import { useWallet } from '@/lib/chain/wallet'
import {
  INITIALIZER,
  PAUSER,
  PROGRAM_ID,
  USDC_MINT,
  buildIx,
  configPda,
  explainError,
  explorerAddr,
  explorerTx,
  fetchConfig,
  refVaultPda,
  sendInstructions,
  diagnoseRpc,
  rpcHost,
  type ConfigAccount,
  type RpcCheck,
} from '@/lib/chain/program'
import { shortId, usd } from '@/lib/format'

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="hairline bg-ink-2 p-5">
      <p className="label mb-3">{title}</p>
      {children}
    </section>
  )
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2 text-sm">
      <span className="text-bone-dim">{k}</span>
      <span className="num text-right">{v}</span>
    </div>
  )
}

const Link2 = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-signal hover:underline">
    {children} <ExternalLink size={12} />
  </a>
)

function RpcCheckCard() {
  const [running, setRunning] = useState(false)
  const [rows, setRows] = useState<RpcCheck[] | null>(null)
  const run = async () => {
    setRunning(true)
    try {
      setRows(await diagnoseRpc())
    } finally {
      setRunning(false)
    }
  }
  return (
    <Card title="RPC check">
      <p className="text-sm text-bone-dim">
        The app reads markets through <span className="num">{rpcHost()}</span>. This runs the requests it depends on and shows the exact result.
      </p>
      <button className="btn btn-ghost mt-3" onClick={() => void run()} disabled={running}>
        {running ? <><Loader2 size={16} className="animate-spin" /> Testing...</> : 'Run RPC check'}
      </button>
      {rows && (
        <ul className="mt-4 divide-y divide-line text-sm">
          {rows.map((r) => (
            <li key={r.name} className="py-2.5">
              <div className="flex items-center justify-between gap-3">
                <span>{r.name}</span>
                <span className={`num text-xs ${r.ok ? 'text-ok' : 'text-bad'}`}>{r.ok ? 'OK' : 'FAILED'} {r.ms}ms</span>
              </div>
              <p className="num mt-1 break-words text-xs text-bone-mute">{r.detail}</p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

export default function Admin() {
  const w = useWallet()
  const [config, setConfig] = useState<ConfigAccount | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sig, setSig] = useState<string | null>(null)

  const [tick, setTick] = useState(0)

  useEffect(() => {
    let alive = true
    fetchConfig()
      .then((c) => {
        if (alive) setConfig(c)
      })
      .catch(() => {
        if (alive) setConfig(null)
      })
    return () => {
      alive = false
    }
  }, [tick])

  const isInitializer = !!w.publicKey && w.publicKey.equals(INITIALIZER)

  const init = async () => {
    if (!w.signer) return
    setBusy(true)
    setError(null)
    setSig(null)
    try {
      const ix = buildIx(
        'initialize_config',
        {
          signer: w.signer.publicKey,
          config: configPda(),
          usdc_mint: USDC_MINT,
          ref_vault: refVaultPda(),
        },
        {
          pauser: PAUSER,
          fee_recipient: INITIALIZER,
          creator_fee_bps: 50,
          protocol_fee_bps: 50,
          lp_fee_bps: 100,
          referral_share_bps: 2000,
          bond_amount: 1_000_000n,
        },
      )
      setSig(await sendInstructions(w.signer, [ix]))
      setTick((t) => t + 1)
    } catch (e) {
      setError(explainError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <p className="label">Devnet setup</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight md:text-4xl">Connect and initialize</h1>
        <p className="mt-3 text-bone-dim">One-time setup for the deployed Solana program on devnet.</p>
      </div>

      <Card title="1. Wallet">
        {!w.publicKey ? (
          <>
            <p className="text-sm text-bone-dim">Connect a Solana wallet set to devnet.</p>
            <button className="btn btn-primary mt-4" onClick={() => void w.connect()} disabled={w.connecting}>
              {w.connecting ? <><Loader2 size={16} className="animate-spin" /> Connecting...</> : 'Connect wallet'}
            </button>
            {!w.available && <p className="mt-3 text-xs text-bone-mute">No wallet detected in this view. Install Phantom, then reload.</p>}
            {w.error && <div className="mt-3"><ErrorNote>{w.error}</ErrorNote></div>}
          </>
        ) : (
          <>
            <Row k="Address" v={<Link2 href={explorerAddr(w.publicKey.toBase58())}>{shortId(w.publicKey.toBase58())}</Link2>} />
            <Row k="SOL (devnet)" v={w.sol === null ? '...' : (Number(w.sol) / 1e9).toFixed(3)} />
            <Row k="USDC (devnet)" v={w.usdc === null ? '...' : usd(w.usdc)} />
            <button className="btn btn-ghost mt-3" onClick={() => void w.disconnect()}>Disconnect</button>
            <p className="mt-3 text-xs text-bone-mute">
              Need test funds? <Link2 href="https://faucet.solana.com">Devnet SOL</Link2> and <Link2 href="https://faucet.circle.com">Devnet USDC</Link2>.
            </p>
          </>
        )}
      </Card>

      <Card title="2. Program">
        <Row k="Program" v={<Link2 href={explorerAddr(PROGRAM_ID.toBase58())}>{shortId(PROGRAM_ID.toBase58())}</Link2>} />
        <Row k="USDC mint" v={<Link2 href={explorerAddr(USDC_MINT.toBase58())}>{shortId(USDC_MINT.toBase58())}</Link2>} />
        <Row k="Config" v={config === undefined ? 'Checking...' : config ? 'Initialized' : 'Not initialized'} />
        {config && (
          <>
            <Row k="Admin" v={shortId(config.admin.toBase58())} />
            <Row k="Fees (creator / protocol / LP)" v={`${config.creator_fee_bps / 100}% / ${config.protocol_fee_bps / 100}% / ${config.lp_fee_bps / 100}%`} />
            <Row k="Creator bond" v={`${usd(config.bond_amount)} USDC`} />
            <Row k="Paused" v={config.paused ? 'Yes' : 'No'} />
          </>
        )}
      </Card>

      <RpcCheckCard />

      {config === null && (
        <Card title="3. Initialize config">
          <p className="text-sm text-bone-dim">
            Sets the fees (0.5% creator, 0.5% protocol, 1.0% liquidity), a 1 USDC creator bond and the separate pauser key. Only the wallet
            <span className="num"> {shortId(INITIALIZER.toBase58())}</span> can run this.
          </p>
          {w.publicKey && !isInitializer && (
            <div className="mt-3"><ErrorNote>The connected wallet is not the initializer. Switch to {shortId(INITIALIZER.toBase58())}.</ErrorNote></div>
          )}
          <button className="btn btn-primary mt-4 w-full" disabled={!isInitializer || busy} onClick={() => void init()}>
            {busy ? <><Loader2 size={16} className="animate-spin" /> Confirm in wallet...</> : 'Initialize config'}
          </button>
          {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
        </Card>
      )}

      {sig && (
        <div className="flex items-center gap-2 border border-ok/40 bg-ok/10 px-3 py-2.5 text-sm text-ok" role="status">
          <Check size={16} /> Initialized. <Link2 href={explorerTx(sig)}>View transaction</Link2>
        </div>
      )}
    </div>
  )
}
