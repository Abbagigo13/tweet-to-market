import { PublicKey } from '@solana/web3.js'
import { fetchMarketView } from '../_chain.js'

/** Dynamic SVG card for a market, used as the Blink image. Shows the question and live YES/NO prices. */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function wrap(text: string, max: number, lines: number): string[] {
  const out: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    if ((line + ' ' + word).trim().length > max) {
      out.push(line)
      line = word
    } else {
      line = (line + ' ' + word).trim()
    }
  }
  if (line) out.push(line)
  if (out.length > lines) {
    const cut = out.slice(0, lines)
    cut[lines - 1] = `${cut[lines - 1].slice(0, max - 3)}...`
    return cut
  }
  return out
}

function card(question: string, yes: number, no: number, note: string): string {
  const q = wrap(question, 34, 4)
    .map((l, i) => `<text x="64" y="${190 + i * 62}" font-size="50" font-weight="700" fill="#ecebe6">${esc(l)}</text>`)
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<rect width="1200" height="630" fill="#0a0a0b"/>
<g fill="#25252a">${Array.from({ length: 40 }, (_, r) => Array.from({ length: 76 }, (_, c) => `<circle cx="${12 + c * 16}" cy="${12 + r * 16}" r="1"/>`).join('')).join('')}</g>
<g font-family="Helvetica, Arial, sans-serif">
<text x="64" y="92" font-size="26" letter-spacing="4" fill="#ff5a1f">TWEETMARKET</text>
${q}
<rect x="64" y="476" width="520" height="92" fill="#ff5a1f"/>
<text x="96" y="538" font-size="46" font-weight="700" fill="#0a0a0b">YES ${yes}c</text>
<rect x="616" y="476" width="520" height="92" fill="none" stroke="#b9c2cf" stroke-width="3"/>
<text x="648" y="538" font-size="46" font-weight="700" fill="#b9c2cf">NO ${no}c</text>
<text x="1136" y="92" font-size="24" text-anchor="end" fill="#6f6e69">${esc(note)}</text>
</g></svg>`
}

export async function GET(request: Request): Promise<Response> {
  const id = new URL(request.url).searchParams.get('id') ?? ''
  const headers = {
    'Content-Type': 'image/svg+xml',
    'Cache-Control': 'public, max-age=20, s-maxage=20, stale-while-revalidate=60',
    'Access-Control-Allow-Origin': '*',
  }
  try {
    const m = await fetchMarketView(new PublicKey(id))
    if (!m) return new Response(card('Market not found', 50, 50, 'Solana devnet'), { headers })
    const total = Number(m.yes + m.no)
    const yes = total === 0 ? 50 : Math.round((Number(m.no) / total) * 100)
    return new Response(card(m.question, yes, 100 - yes, 'Solana devnet, test USDC'), { headers })
  } catch {
    return new Response(card('TweetMarket', 50, 50, 'Solana devnet'), { headers })
  }
}
