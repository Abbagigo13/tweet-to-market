import { getNews } from './_news.js'

export async function GET(): Promise<Response> {
  try {
    const payload = await getNews()
    return new Response(JSON.stringify(payload), {
      headers: { 'content-type': 'application/json', 'cache-control': 'public, s-maxage=300, stale-while-revalidate=900' },
    })
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : 'News unavailable' }), {
      status: 502,
      headers: { 'content-type': 'application/json' },
    })
  }
}
