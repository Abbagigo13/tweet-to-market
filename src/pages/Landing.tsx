import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowRight, AtSign, BadgeCheck, Database, Gauge, Link2, Lock, Scale, Share2, Smartphone, Wallet } from 'lucide-react'
import TreeArt from '@/components/TreeArt'
import { MarketCard, MarketCardSkeleton } from '@/components/ui'
import { useNow } from '@/lib/clock'
import { useMarkets } from '@/lib/chain/hooks'

function Reveal({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.4, delay, ease: [0.25, 0.1, 0.25, 1] }}
    >
      {children}
    </motion.div>
  )
}

function Section({ id, eyebrow, title, children }: { id: string; eyebrow: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 border-t border-line">
      <div className="mx-auto max-w-6xl px-5 py-20 md:py-28">
        <Reveal>
          <p className="label">{eyebrow}</p>
          <h2 className="mt-3 max-w-2xl text-3xl font-bold tracking-tight md:text-5xl">{title}</h2>
        </Reveal>
        <div className="mt-12">{children}</div>
      </div>
    </section>
  )
}

const FACTS = [
  { k: '5 USDC', v: 'Minimum seed to open a market' },
  { k: '5 USDC bond', v: 'Locked by creators, returned when they resolve' },
  { k: 'Pyth', v: 'Price data coming soon, on the roadmap' },
  { k: '7 days', v: 'Default window before a silent creator is voided' },
]

const STEPS = [
  { n: '01', t: 'Spot a claim', d: 'Someone tweets a prediction, a dare, or a deadline. Paste the link or reply to it.' },
  { n: '02', t: 'Open the market', d: 'Write the question and the exact resolution rule, set a close time, and seed it with USDC.' },
  { n: '03', t: 'Trade inside the tweet', d: 'Share the market link. A Blink-capable wallet shows YES and NO buy buttons right under the post, so people trade without leaving the feed.' },
  { n: '04', t: 'Resolve and claim', d: 'After close the creator calls the outcome. Winners claim 1 USDC per share. A silent creator loses the bond.' },
]

const FEATURES: { i: typeof Link2; t: string; d: string; soon?: boolean }[] = [
  { i: AtSign, t: 'Tweet to market', d: 'Any status link becomes a market page with a stable URL you can share back to the thread.' },
  { i: Link2, t: 'Blink trading', d: 'Every market has a Blink with live prices and buy buttons. The trader signs one transaction. Buying only for now.' },
  { i: Scale, t: 'Constant-product pool', d: 'A simple pool prices every trade. Prices stay between 0 and 1 and the pool never runs dry.' },
  { i: Lock, t: 'Immutable program', d: 'No upgrade key after launch. Fees are snapshotted per market, so rules cannot change under a trader.' },
  { i: Lock, t: 'Exits never freeze', d: 'A pause key can stop new trades. Redeeming, removing liquidity and claiming always stay open.' },
  { i: Smartphone, t: 'Built for the phone', d: 'Trading opens as a bottom sheet with large targets, because most tweets are read on mobile.' },
  { i: BadgeCheck, t: 'Bonded creators', d: 'Creators lock a bond. Resolve honestly and get it back. Resolve invalid or go silent and it goes to the pool.' },
  { i: Gauge, t: 'Pyth price data', d: 'Coming soon. Price-based markets that read a Pyth price are on the roadmap. They are not built yet, so every market today is created and resolved manually.', soon: true },
  { i: Share2, t: 'Earn by sharing', d: 'Share a market with your referral link and earn part of the protocol fee on trades that come through it.' },
]

const FAQ = [
  { q: 'Who decides the outcome?', a: 'Every market is called by its creator, once, after close, using a rule written before anyone trades. Pyth price data is coming soon and is on the roadmap, so there is no automatic resolution yet. The creator locks a bond. If they never resolve, anyone can void the market, each share pays 0.50 USDC and the bond goes to the pool.' },
  { q: 'Why would I trust a creator?', a: 'You do not have to for price questions. For the rest, each market shows the creator record (created, resolved, invalid, left unresolved), whether they trade their own market, the written rule and a countdown. A bond limits sloppiness, not a confident lie, so size your bet to the creator.' },
  { q: 'Is this live on mainnet?', a: 'No. It runs on Solana devnet with test USDC. Mainnet comes only after an independent review.' },
  { q: 'What are the fees?', a: 'Defaults are 0.5% to the creator, 1.0% to liquidity providers and 0.5% to the protocol on each trade, fixed when the market opens. Each is capped at 2%. There is no fee on claims.' },
  { q: 'Can the team take my funds?', a: 'No path in the program lets an admin or pauser move USDC or change an outcome. The program is locked after launch.' },
  { q: 'Why Solana?', a: 'Sub-cent fees and fast confirmation make small bets under a tweet practical, and Blinks let a buy happen inside the feed, for wallets that support them.' },
]

export default function Landing() {
  const q = useMarkets()
  const now = useNow(1000)
  const featured = (q.data ?? []).filter((m) => m.status === 'open').slice(0, 3)

  return (
    <main>
      <section id="overview" className="relative scroll-mt-20 overflow-hidden">
        <div className="dotgrid absolute inset-0 opacity-70 [mask-image:radial-gradient(ellipse_at_70%_40%,black,transparent_70%)]" aria-hidden />
        <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-5 pb-20 pt-14 md:pb-28 md:pt-24 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <Reveal>
              <p className="label">Solana prediction markets</p>
              <h1 className="mt-5 text-5xl font-bold leading-[0.98] tracking-[-0.04em] md:text-7xl">
                Any tweet.
                <br />
                One <span className="text-signal">market</span>.
              </h1>
              <p className="mt-6 max-w-lg text-lg text-bone-dim">
                People already argue about what will happen in the replies. TweetMarket lets them put USDC behind it, right under the post.
              </p>
              <div className="mt-9 flex flex-wrap gap-3">
                <Link to="/app" className="btn btn-primary">Open the app <ArrowRight size={16} /></Link>
                <Link to="/docs" className="btn btn-ghost">Read the docs</Link>
              </div>
              <p className="mt-5 text-xs text-bone-mute">Live on Solana devnet with test USDC. Nothing here is real money.</p>
            </Reveal>
          </div>
          <div className="mx-auto w-full max-w-md lg:max-w-none">
            <TreeArt className="h-auto w-full" />
          </div>
        </div>
        <div className="border-y border-line bg-ink-2">
          <div className="mx-auto grid max-w-6xl grid-cols-2 gap-px bg-line md:grid-cols-4">
            {FACTS.map((f) => (
              <div key={f.k} className="bg-ink-2 px-5 py-6">
                <p className="num text-2xl font-semibold">{f.k}</p>
                <p className="mt-1 text-xs text-bone-mute">{f.v}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-line">
        <div className="mx-auto max-w-6xl px-5 py-16">
          <div className="mb-8 flex items-end justify-between">
            <div>
              <p className="label">Live on devnet</p>
              <h2 className="mt-2 text-2xl font-bold md:text-3xl">Open markets you can trade now</h2>
            </div>
            <Link to="/app" className="hidden text-sm text-bone-dim hover:text-signal sm:block">All markets</Link>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {q.isLoading
              ? [0, 1, 2].map((i) => <MarketCardSkeleton key={i} />)
              : featured.length === 0
                ? <p className="text-sm text-bone-mute md:col-span-3">No open markets yet. <Link to="/app/create" className="text-signal hover:underline">Create the first one.</Link></p>
                : featured.map((m) => <MarketCard key={m.id} m={m} now={now} />)}
          </div>
        </div>
      </section>

      <Section id="how" eyebrow="How it works" title="From a post to a payout in four steps">
        <div className="grid gap-px bg-line md:grid-cols-4">
          {STEPS.map((st, i) => (
            <Reveal key={st.n} delay={i * 0.06}>
              <div className="h-full bg-ink p-6">
                <p className="num text-sm text-signal">{st.n}</p>
                <h3 className="mt-6 text-xl font-semibold">{st.t}</h3>
                <p className="mt-3 text-sm text-bone-dim">{st.d}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </Section>

      <Section id="features" eyebrow="Features" title="Small surface, built to be understood">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f, i) => (
            <Reveal key={f.t} delay={i * 0.04}>
              <div className="hairline h-full bg-ink-2 p-6 transition-colors hover:border-signal/50">
                <div className="flex items-center justify-between">
                  <f.i size={22} className="text-bone-dim" />
                  {f.soon && <span className="label border border-line-strong px-2 py-1">Coming soon</span>}
                </div>
                <h3 className="mt-5 text-lg font-semibold">{f.t}</h3>
                <p className="mt-2 text-sm text-bone-dim">{f.d}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </Section>

      <Section id="architecture" eyebrow="Architecture" title="One program, one vault per market, no oracle">
        <div className="grid items-stretch gap-3 md:grid-cols-4">
          {[
            { i: AtSign, t: 'X post', d: 'The tweet and your shared link' },
            { i: Link2, t: 'Blink API', d: 'Builds an unsigned transaction' },
            { i: Wallet, t: 'Trader wallet', d: 'Signs one instruction' },
            { i: Database, t: 'Market program', d: 'Pool, vault and positions' },
          ].map((b, i) => (
            <div key={b.t} className="relative">
              <div className="hairline h-full bg-ink-2 p-5">
                <b.i size={20} className="text-signal" />
                <p className="mt-4 font-display font-semibold">{b.t}</p>
                <p className="mt-1 text-xs text-bone-mute">{b.d}</p>
              </div>
              {i < 3 && <ArrowRight size={16} className="absolute -right-3.5 top-1/2 z-10 hidden -translate-y-1/2 text-bone-mute md:block" />}
            </div>
          ))}
        </div>
        <div className="mt-8 overflow-x-auto">
          <table className="w-full min-w-[560px] border border-line text-left text-sm">
            <thead className="bg-ink-2">
              <tr>
                <th className="label px-4 py-3">Role</th>
                <th className="label px-4 py-3">Can do</th>
                <th className="label px-4 py-3">Cannot do</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {[
                ['Creator', 'Resolve their own market, earn creator fees', 'Change fees or touch the pool'],
                ['Pauser', 'Stop new trades and liquidity', 'Block exits or move funds'],
                ['Admin', 'Set fees for future markets', 'Move funds or change an outcome'],
                ['Anyone', 'Void a market whose creator went silent', 'Resolve a market they did not create'],
              ].map((r) => (
                <tr key={r[0]}>
                  <td className="px-4 py-3 font-medium">{r[0]}</td>
                  <td className="px-4 py-3 text-bone-dim">{r[1]}</td>
                  <td className="px-4 py-3 text-bone-dim">{r[2]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-6 text-sm text-bone-dim">
          Full account layout and security model in the <Link to="/docs" className="text-signal underline-offset-4 hover:underline">docs</Link>.
        </p>
      </Section>

      <Section id="faq" eyebrow="FAQ" title="Straight answers">
        <div className="max-w-3xl divide-y divide-line border-y border-line">
          {FAQ.map((f) => (
            <details key={f.q} className="group py-5">
              <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-4 font-display text-lg font-semibold">
                {f.q}
                <span className="num text-bone-mute transition-transform group-open:rotate-45">+</span>
              </summary>
              <p className="mt-3 max-w-2xl text-bone-dim">{f.a}</p>
            </details>
          ))}
        </div>
      </Section>

      <section className="border-t border-line bg-ink-2">
        <div className="mx-auto max-w-6xl px-5 py-20 text-center">
          <h2 className="mx-auto max-w-xl text-3xl font-bold tracking-tight md:text-5xl">Put a market under your next tweet</h2>
          <Link to="/app/create" className="btn btn-primary mt-9">Create a market <ArrowRight size={16} /></Link>
        </div>
      </section>
    </main>
  )
}
