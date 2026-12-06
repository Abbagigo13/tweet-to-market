import { useState, type ReactNode } from 'react'
import { Check, Copy } from 'lucide-react'

const TOC = [
  { id: 'overview', label: 'Overview' },
  { id: 'getting-started', label: 'Getting started' },
  { id: 'pricing', label: 'Pricing and fees' },
  { id: 'program', label: 'Program reference' },
  { id: 'api', label: 'API reference' },
  { id: 'security', label: 'Security model' },
]

function Code({ children, label }: { children: string; label?: string }) {
  const [done, setDone] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(children)
      setDone(true)
      setTimeout(() => setDone(false), 1500)
    } catch {
      /* clipboard blocked: leave the text selectable */
    }
  }
  return (
    <div className="hairline my-4 bg-ink-2">
      <div className="flex items-center justify-between border-b border-line px-4 py-2">
        <span className="label">{label ?? 'code'}</span>
        <button onClick={() => void copy()} className="flex min-h-[32px] items-center gap-1.5 text-xs text-bone-dim hover:text-bone" aria-label="Copy code">
          {done ? <Check size={14} className="text-ok" /> : <Copy size={14} />}
          {done ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="num overflow-x-auto p-4 text-[13px] leading-relaxed text-bone-dim">{children}</pre>
    </div>
  )
}

function Block({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 border-b border-line py-12 first:pt-0">
      <h2 className="text-2xl font-bold tracking-tight md:text-3xl">{title}</h2>
      <div className="mt-5 space-y-4 text-bone-dim [&_strong]:text-bone">{children}</div>
    </section>
  )
}

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] border border-line text-left text-sm">
        <thead className="bg-ink-2">
          <tr>
            {head.map((h) => (
              <th key={h} className="label px-4 py-3">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r[0]}>
              {r.map((c, i) => (
                <td key={i} className={`px-4 py-3 align-top ${i === 0 ? 'num whitespace-nowrap text-bone' : ''}`}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function Docs() {
  return (
    <main className="mx-auto grid max-w-6xl gap-12 px-5 py-14 lg:grid-cols-[200px_1fr]">
      <aside className="lg:sticky lg:top-24 lg:self-start">
        <p className="label mb-3">Documentation</p>
        <nav className="flex gap-1 overflow-x-auto lg:flex-col" aria-label="Docs">
          {TOC.map((t) => (
            <a key={t.id} href={`#${t.id}`} className="flex min-h-[40px] shrink-0 items-center whitespace-nowrap border border-line px-3 text-sm text-bone-dim hover:border-signal/60 hover:text-bone lg:border-0 lg:border-l-2 lg:px-3">
              {t.label}
            </a>
          ))}
        </nav>
      </aside>

      <article className="min-w-0">
        <Block id="overview" title="Overview">
          <p>
            TweetMarket turns a tweet into a binary YES/NO market funded in USDC. Traders buy shares from a pool. Each winning share pays 1 USDC when the market resolves.
          </p>
          <p>
            <strong>Status.</strong> The program is deployed on Solana devnet and this app talks to it directly with your wallet, using test USDC. Markets are created manually and resolved by their creator, and referrals are live. Pyth price data is coming soon and is on the roadmap. The program id is shown on the Setup page.
          </p>
        </Block>

        <Block id="getting-started" title="Getting started">
          <p><strong>Try it on devnet</strong></p>
          <ol className="list-decimal space-y-2 pl-5">
            <li>Switch your wallet to devnet, connect it, and get devnet SOL and USDC from the links on the <a className="text-signal hover:underline" href="/app/admin">Setup</a> page.</li>
            <li>Open <a className="text-signal hover:underline" href="/app">Markets</a> and pick a market.</li>
            <li>Buy YES or NO with devnet USDC. The trade panel previews shares, fees and price impact first.</li>
            <li>Open <a className="text-signal hover:underline" href="/app/create">Create</a>, paste a tweet link, write the question and rule, seed it, and pick a short close time to watch the full lifecycle.</li>
            <li>After the close time, resolve your market from its page, then claim.</li>
          </ol>
          <p><strong>Run it locally</strong></p>
          <Code label="terminal">{`bun install\nbun run dev`}</Code>
          <p><strong>Deploy the program (Solana Playground)</strong></p>
          <Code label="after devnet testing, as the last step">{`solana program set-upgrade-authority <PROGRAM_ID> --final`}</Code>
        </Block>

        <Block id="pricing" title="Pricing and fees">
          <p>The pool holds YES and NO reserves with <span className="num text-bone">yes x no = k</span>. The YES price is <span className="num text-bone">no / (yes + no)</span>, so it always sits between 0 and 1 USDC.</p>
          <Table
            head={['Action', 'What happens']}
            rows={[
              ['Buy', 'Fee is taken first. The rest mints complete sets (1 YES + 1 NO per USDC). The pool swaps the opposite side into the shares you asked for.'],
              ['Sell', 'You name the USDC you want out. The program computes the shares it needs and rejects it if that exceeds your maximum.'],
              ['Add liquidity', 'Mints sets into both sides. Any leftover shares of the heavier side are credited to your position.'],
              ['Claim', 'YES win pays YES shares, NO win pays NO shares, invalid pays half of all your shares.'],
            ]}
          />
          <p>Each trade fee has three parts: creator (default 0.5%), liquidity providers (1.0%, added to both pool reserves so LPs earn when they withdraw) and protocol (0.5%). Each part is capped at 2%, and all are copied into the market when it is created, so they cannot change afterwards. When a trade comes through a referral link, half of the protocol part goes to the referrer instead.</p>
          <p><strong>Creator bond.</strong> A manual market locks 5 USDC from its creator. It is returned after a YES or NO resolve. It goes into the pool if the creator resolves invalid or misses the deadline.</p>
        </Block>

        <Block id="program" title="Program reference">
          <Table
            head={['Instruction', 'Caller', 'Notes']}
            rows={[
              ['create_market', 'Anyone', 'Seed at least 5 USDC. Locks 1,000 LP units forever.'],
              ['buy / sell', 'Trader', 'Slippage bound required. Only before close.'],
              ['add_liquidity', 'LP', 'Open markets only, not while paused.'],
              ['remove_liquidity', 'LP', 'Always allowed, even paused.'],
              ['redeem_sets', 'Holder', 'Burn YES + NO for USDC, always allowed.'],
              ['resolve', 'Creator', 'Manual markets only, between close and the resolve deadline, once.'],
              ['claim_bond', 'Creator', 'After a YES or NO resolve.'],
              ['register_referrer / claim_referral', 'Referrer', 'Registers once, then claims earned referral fees.'],
              ['void_expired', 'Anyone', 'After the deadline if unresolved.'],
              ['claim', 'Owner', 'After resolve or void.'],
              ['claim_creator_fees', 'Creator', 'Pull-based.'],
              ['pause / unpause', 'Pauser', 'Blocks create, buy, sell and add liquidity only.'],
            ]}
          />
          <p>Accounts: Config (one), Market per creator and nonce, a USDC Vault owned by the market, a Position per market and owner, a Referrer per referrer, and CreatorStats per creator. See <span className="num text-bone">contracts/TweetMarket-design.md</span> for the full layout.</p>
        </Block>

        <Block id="api" title="API reference">
          <p>Each market has a Blink: a Solana Action that Blink-capable wallets and apps can show as buy buttons. It supports buying only. Selling, resolving and claiming happen on the website. These endpoints are live on devnet and need no API key or login: the trader signs the returned transaction.</p>
          <Table
            head={['Endpoint', 'Returns']}
            rows={[
              ['GET /api/actions/market/{market}', 'Title, a live image with YES and NO prices, and buttons: Buy YES or NO for $1 or $5, or a custom amount. Closed markets show a disabled button.'],
              ['POST /api/actions/market/{market}?side=yes&amount=5', 'An unsigned buy transaction for the wallet in the body. Opens the position if needed and allows 1% slippage. Optional ref=<wallet> credits a referrer.'],
              ['GET /api/actions/icon?id={market}', 'The market card image (SVG) used by the Blink.'],
              ['GET /actions.json', 'Maps market page URLs to the Blink endpoint, so a shared market link can unfurl as a Blink.'],
            ]}
          />
          <Code label="example request">{`POST /api/actions/market/<MARKET_PUBKEY>?side=yes&amount=5\n{ "account": "<TRADER_WALLET_PUBKEY>" }`}</Code>
          <Code label="example response">{`{\n  "type": "transaction",\n  "transaction": "<base64 unsigned transaction>",\n  "message": "Buy about 9.80 YES shares for $5.00 (1% slippage allowed)."\n}`}</Code>
        </Block>

        <Block id="security" title="Security model">
          <ul className="list-disc space-y-2 pl-5">
            <li>The vault always holds exactly the USDC backing outstanding shares plus unclaimed fees and any held bond.</li>
            <li>Pyth price data is coming soon. It is on the roadmap and is not built yet, so every market today is created and resolved manually by its creator.</li>
            <li>Admin and pauser keys cannot move funds or set an outcome.</li>
            <li>The pause switch never blocks exits.</li>
            <li><strong>Creator trust (manual markets):</strong> the creator picks the outcome. The bond only covers sloppiness, not a confident lie. Read the rule, the creator record and their own trades before you trade.</li>
            <li>USDC is issued by Circle, which can freeze token accounts. A frozen vault would block exits for that market.</li>
          </ul>
        </Block>
      </article>
    </main>
  )
}
