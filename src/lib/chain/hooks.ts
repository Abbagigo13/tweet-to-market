import { PublicKey } from '@solana/web3.js'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchConfig, fetchCreatorStats, fetchMarkets, fetchMarket, fetchPosition, fetchReferrer, fetchRuleText, fetchTrades, sha256Bytes } from './program'
import { toMarket, EMPTY_POSITION, type Market, type Position } from './view'

export function useMarkets() {
  return useQuery({
    queryKey: ['markets'],
    queryFn: async (): Promise<Market[]> => (await fetchMarkets()).map(toMarket),
    refetchInterval: 12_000,
    staleTime: 5_000,
    retry: 0,
  })
}

export function useMarket(id: string) {
  return useQuery({
    queryKey: ['market', id],
    enabled: !!id,
    queryFn: async (): Promise<Market | null> => {
      const addr = new PublicKey(id)
      const m = await fetchMarket(addr)
      return m ? toMarket({ address: addr, m }) : null
    },
    refetchInterval: 8_000,
  })
}

export function usePosition(marketId: string, owner: PublicKey | null) {
  return useQuery({
    queryKey: ['position', marketId, owner?.toBase58() ?? ''],
    enabled: !!owner,
    queryFn: async (): Promise<Position> => {
      const p = owner ? await fetchPosition(new PublicKey(marketId), owner) : null
      return p ? { yes: p.yes, no: p.no, lp: p.lp } : EMPTY_POSITION
    },
    refetchInterval: 8_000,
  })
}

export function useCreatorStats(creator: string) {
  return useQuery({
    queryKey: ['creator-stats', creator],
    queryFn: () => fetchCreatorStats(new PublicKey(creator)),
    staleTime: 10_000,
  })
}

export function useReferrer(wallet: PublicKey | null) {
  return useQuery({
    queryKey: ['referrer', wallet?.toBase58() ?? ''],
    enabled: !!wallet,
    queryFn: () => (wallet ? fetchReferrer(wallet) : Promise.resolve(null)),
    staleTime: 10_000,
  })
}

export function useConfig() {
  return useQuery({ queryKey: ['config'], queryFn: fetchConfig, staleTime: 60_000 })
}

export function useTrades(marketId: string) {
  return useQuery({
    queryKey: ['trades', marketId],
    enabled: !!marketId,
    queryFn: () => fetchTrades(new PublicKey(marketId)),
    refetchInterval: 15_000,
    retry: 3,
    retryDelay: (attempt) => 1000 * (attempt + 1),
  })
}

export function useRuleText(marketId: string, criteriaHash: string) {
  return useQuery({
    queryKey: ['rule', marketId],
    enabled: !!marketId && !!criteriaHash,
    queryFn: async (): Promise<{ text: string; verified: boolean } | null> => {
      const text = await fetchRuleText(new PublicKey(marketId))
      if (!text) return null
      const h = (await sha256Bytes(text)).map((b) => b.toString(16).padStart(2, '0')).join('')
      return { text, verified: h === criteriaHash }
    },
    staleTime: Infinity,
    retry: 1,
  })
}

/** Refresh everything that depends on onchain state after a transaction. */
export function useRefresh() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries()
}
