import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { PublicKey, type Transaction } from '@solana/web3.js'
import { fetchSolBalance, fetchUsdcBalance, type WalletSigner } from './program'

interface InjectedProvider {
  isPhantom?: boolean
  publicKey?: PublicKey | null
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey: PublicKey }>
  disconnect: () => Promise<void>
  signTransaction: (tx: Transaction) => Promise<Transaction>
  on?: (event: string, cb: (...args: unknown[]) => void) => void
  off?: (event: string, cb: (...args: unknown[]) => void) => void
}

declare global {
  interface Window {
    phantom?: { solana?: InjectedProvider }
    solana?: InjectedProvider
  }
}

const getProvider = (): InjectedProvider | null => window.phantom?.solana ?? window.solana ?? null

interface WalletState {
  available: boolean
  publicKey: PublicKey | null
  usdc: bigint | null
  sol: bigint | null
  connecting: boolean
  error: string | null
  connect: () => Promise<void>
  disconnect: () => Promise<void>
  refreshBalances: () => Promise<void>
  signer: WalletSigner | null
}

const Ctx = createContext<WalletState | null>(null)

export function WalletProvider({ children }: { children: ReactNode }) {
  const [publicKey, setPublicKey] = useState<PublicKey | null>(null)
  const [usdc, setUsdc] = useState<bigint | null>(null)
  const [sol, setSol] = useState<bigint | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const available = typeof window !== 'undefined' && !!getProvider()

  const refreshBalances = useCallback(async () => {
    if (!publicKey) return
    try {
      const [u, s] = await Promise.all([fetchUsdcBalance(publicKey), fetchSolBalance(publicKey)])
      setUsdc(u)
      setSol(s)
    } catch {
      /* keep the last known balances */
    }
  }, [publicKey])

  const connect = useCallback(async () => {
    const p = getProvider()
    if (!p) {
      setError('No Solana wallet found. Install Phantom, then reload.')
      return
    }
    setConnecting(true)
    setError(null)
    try {
      const r = await p.connect()
      setPublicKey(new PublicKey(r.publicKey.toString()))
    } catch (e) {
      setError(e instanceof Error && /reject/i.test(e.message) ? 'Connection cancelled.' : 'Could not connect to the wallet.')
    } finally {
      setConnecting(false)
    }
  }, [])

  const disconnect = useCallback(async () => {
    try {
      await getProvider()?.disconnect()
    } finally {
      setPublicKey(null)
      setUsdc(null)
      setSol(null)
    }
  }, [])

  // Silent reconnect for wallets the user already approved.
  useEffect(() => {
    const p = getProvider()
    if (!p) return
    p.connect({ onlyIfTrusted: true })
      .then((r) => setPublicKey(new PublicKey(r.publicKey.toString())))
      .catch(() => undefined)
    const onChange = (pk: unknown) => {
      const key = pk as PublicKey | null
      setPublicKey(key ? new PublicKey(key.toBase58()) : null)
    }
    p.on?.('accountChanged', onChange)
    return () => p.off?.('accountChanged', onChange)
  }, [])

  useEffect(() => {
    if (!publicKey) return
    let alive = true
    const run = () =>
      Promise.all([fetchUsdcBalance(publicKey), fetchSolBalance(publicKey)])
        .then(([u, s]) => {
          if (!alive) return
          setUsdc(u)
          setSol(s)
        })
        .catch(() => undefined)
    void run()
    const id = setInterval(() => void run(), 15_000)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [publicKey])

  const signer = useMemo<WalletSigner | null>(() => {
    if (!publicKey) return null
    return {
      publicKey,
      signTransaction: (tx) => {
        const p = getProvider()
        if (!p) throw new Error('Wallet not available')
        return p.signTransaction(tx)
      },
    }
  }, [publicKey])

  const value: WalletState = { available, publicKey, usdc, sol, connecting, error, connect, disconnect, refreshBalances, signer }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useWallet(): WalletState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useWallet must be used inside WalletProvider')
  return v
}
