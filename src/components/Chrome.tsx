import { useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { ArrowUpRight, Menu, X } from 'lucide-react'
import { AnimatePresence, motion } from 'framer-motion'
import { useWallet } from '@/lib/chain/wallet'
import { shortId } from '@/lib/format'
import { usd } from '@/lib/format'

export function Logo({ className = '' }: { className?: string }) {
  return (
    <Link to="/" className={`flex items-center gap-2.5 ${className}`} aria-label="TweetMarket home">
      <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden>
        <rect x="0" y="0" width="9" height="9" fill="#ff5a1f" />
        <rect x="13" y="0" width="9" height="9" fill="#b9c2cf" />
        <rect x="0" y="13" width="9" height="9" fill="#b9c2cf" opacity="0.5" />
        <rect x="13" y="13" width="9" height="9" fill="#ff5a1f" opacity="0.5" />
      </svg>
      <span className="font-display text-[17px] font-bold tracking-tight">
        Tweet<span className="text-signal">Market</span>
      </span>
    </Link>
  )
}

const SITE_LINKS = [
  { href: '/#overview', label: 'Overview' },
  { href: '/#how', label: 'How it works' },
  { href: '/#features', label: 'Features' },
  { href: '/#architecture', label: 'Architecture' },
  { href: '/docs', label: 'Docs' },
  { href: '/#faq', label: 'FAQ' },
]

export function SiteNav() {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-ink/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
        <Logo />
        <nav className="hidden items-center gap-7 md:flex" aria-label="Primary">
          {SITE_LINKS.map((l) => (
            <Link key={l.href} to={l.href} className="text-sm text-bone-dim transition-colors hover:text-bone">
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <Link to="/app" className="btn btn-primary hidden !min-h-[40px] md:inline-flex">
            Launch app <ArrowUpRight size={16} />
          </Link>
          <button
            className="flex h-11 w-11 items-center justify-center md:hidden"
            onClick={() => setOpen((o) => !o)}
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
          >
            {open ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </div>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden border-t border-line bg-ink md:hidden"
          >
            <div className="flex flex-col px-5 py-3">
              {SITE_LINKS.map((l) => (
                <Link key={l.href} to={l.href} onClick={close} className="flex min-h-[48px] items-center border-b border-line text-base text-bone">
                  {l.label}
                </Link>
              ))}
              <Link to="/app" onClick={close} className="btn btn-primary my-4">
                Launch app <ArrowUpRight size={16} />
              </Link>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  )
}

export function SiteFooter() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 md:grid-cols-4">
        <div className="md:col-span-2">
          <Logo />
          <p className="mt-4 max-w-sm text-sm text-bone-dim">
            Turn any tweet into a USDC prediction market on Solana. Built for the Perps and Prediction Markets hackathon.
          </p>
        </div>
        <div>
          <p className="label mb-4">Product</p>
          <ul className="space-y-3 text-sm text-bone-dim">
            <li><Link className="hover:text-bone" to="/app">Markets</Link></li>
            <li><Link className="hover:text-bone" to="/app/create">Create a market</Link></li>
            <li><Link className="hover:text-bone" to="/docs">Docs</Link></li>
          </ul>
        </div>
        <div>
          <p className="label mb-4">Build</p>
          <ul className="space-y-3 text-sm text-bone-dim">
            <li><Link className="hover:text-bone" to="/docs#getting-started">Getting started</Link></li>
            <li><Link className="hover:text-bone" to="/docs#api">API reference</Link></li>
            <li><Link className="hover:text-bone" to="/#faq">FAQ</Link></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-line">
        <p className="mx-auto max-w-6xl px-5 py-5 text-xs text-bone-mute">
          Solana devnet build with test USDC. Nothing here is financial advice.
        </p>
      </div>
    </footer>
  )
}

export function AppNav() {
  const w = useWallet()
  const link = ({ isActive }: { isActive: boolean }) =>
    `flex min-h-[44px] items-center px-3 text-sm transition-colors ${isActive ? 'text-signal' : 'text-bone-dim hover:text-bone'}`
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-ink/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
        <div className="flex items-center gap-4">
          <Logo />
          <nav className="hidden items-center sm:flex" aria-label="App">
            <NavLink to="/app" end className={link}>Markets</NavLink>
            <NavLink to="/app/create" className={link}>Create</NavLink>
            <NavLink to="/app/news" className={link}>News</NavLink>
            <NavLink to="/docs" className={link}>Docs</NavLink>
            <NavLink to="/app/admin" className={link}>Setup</NavLink>
          </nav>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden items-center gap-1.5 border border-line px-2.5 py-1 sm:flex">
            <span className="h-1.5 w-1.5 animate-pulseDot rounded-full bg-signal" />
            <span className="label !text-bone-dim">Devnet</span>
          </span>
          <Link
            to="/app/admin"
            className="num hidden min-h-[40px] items-center border border-line-strong px-3 text-sm hover:border-signal sm:flex"
            title="Wallet"
          >
            {w.publicKey ? shortId(w.publicKey.toBase58()) : 'Connect wallet'}
          </Link>
          {w.publicKey && (
            <span className="num border border-line-strong bg-ink-3 px-3 py-2 text-sm" title="Devnet USDC balance">
              {w.usdc === null ? '...' : usd(w.usdc)} <span className="text-bone-mute">USDC</span>
            </span>
          )}
        </div>
      </div>
    </header>
  )
}

export function MobileTabs() {
  const link = ({ isActive }: { isActive: boolean }) =>
    `flex min-h-[56px] flex-1 items-center justify-center text-sm ${isActive ? 'text-signal' : 'text-bone-dim'}`
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-ink/95 backdrop-blur-md sm:hidden" aria-label="App tabs">
      <NavLink to="/app" end className={link}>Markets</NavLink>
      <NavLink to="/app/create" className={link}>Create</NavLink>
      <NavLink to="/app/news" className={link}>News</NavLink>
      <NavLink to="/docs" className={link}>Docs</NavLink>
    </nav>
  )
}
