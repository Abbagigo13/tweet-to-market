import { PublicKey } from '@solana/web3.js'
import { quoteBuy } from '../../../src/lib/pool.js'
import { DEVNET_BLOCKCHAIN_ID, buildBuyTransaction, fetchMarketView, usdcBalance, type MarketView } from '../../_chain.js'

/**
 * Solana Action (Blink) for one market: GET describes the market and its buy buttons,
 * POST returns an unsigned buy transaction for the wallet that asked.
 */

const HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Content-Encoding, Accept-Encoding',
  'Access-Control-Expose-Headers': 'X-Action-Version, X-Blockchain-Ids',
  'Content-Type': 'application/json',
  'X-Action-Version': '2.1.3',
  'X-Blockchain-Ids': DEVNET_BLOCKCHAIN_ID,
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS })
const fail = (message: string, status = 400) => json({ message }, status)

export function OPTIONS(): Response {
  return new Response(null, { headers: HEADERS })
}

function parse(request: Request) {
  const url = new URL(request.url)
  const id = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() ?? '')
  const host = request.headers.get('x-forwarded-host') ?? url.host
  const proto = request.headers.get('x-forwarded-proto') ?? url.protocol.replace(':', '')
  return { url, id, origin: `${proto}://${host}` }
}

function key(v: string | null): PublicKey | null {
  if (!v) return null
  try {
    return new PublicKey(v)
  } catch {
    return null
  }
}

/** "1.5" -> 1_500_000n. Up to 6 decimals, null if malformed. */
function parseUsdc(v: string | null): bigint | null {
  if (!v || !/^\d+(\.\d{1,6})?$/.test(v.trim())) return null
  const [whole, frac = ''] = v.trim().split('.')
  return BigInt(whole) * 1_000_000n + BigInt(frac.padEnd(6, '0'))
}

const cents = (n: number) => Math.round(n * 100)
const money = (raw: bigint) => (Number(raw) / 1e6).toFixed(2)

function pools(m: MarketView) {
  const total = Number(m.yes + m.no)
  const priceYes = total === 0 ? 0.5 : Number(m.no) / total
  return { priceYes, priceNo: 1 - priceYes }
}

function state(m: MarketView, nowSec: number): 'open' | 'closed' | 'resolved' | 'voided' {
  if (m.status === 1) return 'resolved'
  if (m.status === 2) return 'voided'
  return nowSec >= m.closeTs ? 'closed' : 'open'
}

export async function GET(request: Request): Promise<Response> {
  const { url, id, origin } = parse(request)
  const address = key(id)
  if (!address) return fail('This market link is not valid.', 404)
  let market: MarketView | null
  try {
    market = await fetchMarketView(address)
  } catch {
    return fail('Could not reach the Solana network. Try again in a moment.', 502)
  }
  if (!market) return fail('Market not found.', 404)

  const nowSec = Math.floor(Date.now() / 1000)
  const st = state(market, nowSec)
  const { priceYes, priceNo } = pools(market)
  const ref = key(url.searchParams.get('ref'))
  const q = ref ? `&ref=${ref.toBase58()}` : ''
  const base = `${origin}/api/actions/market/${address.toBase58()}`
  const closes = new Date(market.closeTs * 1000).toUTCString().replace(' GMT', ' UTC')
  const outcomeText = market.outcome === 1 ? 'YES' : market.outcome === 2 ? 'NO' : 'INVALID'

  const description =
    st === 'open'
      ? `YES ${cents(priceYes)}c, NO ${cents(priceNo)}c. Pool $${money(market.sets)}. Closes ${closes}. Solana devnet, test USDC.`
      : st === 'closed'
        ? `Trading is closed. The creator resolves this market after ${closes}.`
        : st === 'resolved'
          ? `Resolved ${outcomeText}. Open the market to claim.`
          : 'Voided. Each share pays half a dollar. Open the market to claim.'

  const body: Record<string, unknown> = {
    type: 'action',
    icon: `${origin}/api/actions/icon?id=${address.toBase58()}`,
    title: market.question.length > 110 ? `${market.question.slice(0, 107)}...` : market.question,
    description,
    label: st === 'open' ? 'Trade' : st === 'closed' ? 'Trading closed' : st === 'resolved' ? `Resolved ${outcomeText}` : 'Voided',
  }
  if (st === 'open') {
    const buy = (side: 'yes' | 'no', amount: string) => ({
      type: 'transaction',
      label: `Buy ${side.toUpperCase()} $${amount}`,
      href: `${base}?side=${side}&amount=${amount}${q}`,
    })
    const custom = (side: 'yes' | 'no') => ({
      type: 'transaction',
      label: `Buy ${side.toUpperCase()}`,
      href: `${base}?side=${side}&amount={amount}${q}`,
      parameters: [{ name: 'amount', label: 'USDC amount', required: true }],
    })
    body.links = { actions: [buy('yes', '1'), buy('no', '1'), buy('yes', '5'), buy('no', '5'), custom('yes'), custom('no')] }
  } else {
    body.disabled = true
  }
  return json(body)
}

export async function POST(request: Request): Promise<Response> {
  const { url, id } = parse(request)
  const address = key(id)
  if (!address) return fail('This market link is not valid.', 404)

  let account: PublicKey | null = null
  try {
    const payload = (await request.json()) as { account?: string }
    account = key(payload.account ?? null)
  } catch {
    /* handled below */
  }
  if (!account) return fail('Connect a wallet to continue.')

  const side = url.searchParams.get('side')
  if (side !== 'yes' && side !== 'no') return fail('Choose YES or NO.')
  const amount = parseUsdc(url.searchParams.get('amount'))
  if (amount === null) return fail('Enter an amount like 1 or 2.5.')
  if (amount < 10_000n) return fail('The minimum trade is 0.01 USDC.')
  if (amount > 1_000_000_000n) return fail('The maximum trade here is 1,000 USDC.')

  let market: MarketView | null
  try {
    market = await fetchMarketView(address)
  } catch {
    return fail('Could not reach the Solana network. Try again in a moment.', 502)
  }
  if (!market) return fail('Market not found.', 404)
  if (state(market, Math.floor(Date.now() / 1000)) !== 'open') return fail('Trading is closed on this market.')

  const quote = quoteBuy({ yes: market.yes, no: market.no, sets: market.sets, lp: 0n }, market.fees, side, amount)
  if (!quote) return fail('That amount is too small to buy any shares.')
  if ((await usdcBalance(account)) < amount) return fail('Not enough devnet USDC in this wallet.')

  try {
    const transaction = await buildBuyTransaction({
      market: address,
      trader: account,
      side: side === 'yes' ? 0 : 1,
      usdcIn: amount,
      minSharesOut: (quote.sharesOut * 99n) / 100n,
      referrer: key(url.searchParams.get('ref')),
    })
    return json({
      type: 'transaction',
      transaction,
      message: `Buy about ${money(quote.sharesOut)} ${side.toUpperCase()} shares for $${money(amount)} (1% slippage allowed).`,
    })
  } catch {
    return fail('Could not prepare the transaction. Try again in a moment.', 502)
  }
}
