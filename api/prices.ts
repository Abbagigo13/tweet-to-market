import { getPrices } from './_news.js'

export async function GET(): Promise<Response> {
  try {
    // COINGECKO_API_KEY is set in the host's environment variables and never reaches the browser.
    const payload = await getPrices(process.env.COINGECKO_API_KEY || undefined)
    return new Response(JSON.stringify(payload), {
      headers: { 'content-type': 'application/json', 'cache-control': 'public, s-maxage=30, stale-while-revalidate=120' },
    })
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : 'Prices unavailable' }), {
      status: 502,
      headers: { 'content-type': 'application/json' },
    })
  }
}
