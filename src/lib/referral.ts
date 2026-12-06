import { PublicKey } from '@solana/web3.js'

const KEY = 'tm.ref'

function valid(v: string | null): string | null {
  if (!v) return null
  try {
    return new PublicKey(v).toBase58()
  } catch {
    return null
  }
}

/** Remember a ?ref=<wallet> link for this browser session. Called once when the app loads. */
export function captureReferral(): void {
  try {
    const fromUrl = valid(new URLSearchParams(window.location.search).get('ref'))
    if (fromUrl) sessionStorage.setItem(KEY, fromUrl)
  } catch {
    /* storage can be blocked in some embedded views */
  }
}

export function getReferral(): PublicKey | null {
  try {
    const v = valid(sessionStorage.getItem(KEY))
    return v ? new PublicKey(v) : null
  } catch {
    return null
  }
}
