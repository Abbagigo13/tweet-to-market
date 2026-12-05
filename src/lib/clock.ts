import { useEffect, useState } from 'react'

export const nowSec = (): number => Math.floor(Date.now() / 1000)

/** Re-renders every `intervalMs` with the current unix time in seconds. */
export function useNow(intervalMs = 1000): number {
  const [n, setN] = useState(nowSec())
  useEffect(() => {
    const id = setInterval(() => setN(nowSec()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return n
}
