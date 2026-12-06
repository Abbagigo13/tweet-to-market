import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { nodePolyfills } from 'vite-plugin-node-polyfills'

/** Serves the /api/* functions from the dev server, so the news page works in the preview too. */
function devApi(): Plugin {
  return {
    name: 'dev-api',
    configureServer(server) {
      const env = loadEnv('development', process.cwd(), '')
      if (env.COINGECKO_API_KEY) process.env.COINGECKO_API_KEY = env.COINGECKO_API_KEY
      const resolveApi = (path: string): string | null => {
        if (path === '/api/news') return '/api/news.ts'
        if (path === '/api/prices') return '/api/prices.ts'
        if (path === '/api/actions/icon') return '/api/actions/icon.ts'
        if (/^\/api\/actions\/market\/[^/]+$/.test(path)) return '/api/actions/market/[id].ts'
        return null
      }
      server.middlewares.use(async (req, res, next) => {
        const url = req.url ?? ''
        const route = resolveApi(url.split('?')[0])
        if (!route) return next()
        try {
          const method = req.method ?? 'GET'
          const chunks: Buffer[] = []
          for await (const c of req) chunks.push(Buffer.from(c as Uint8Array))
          const body = chunks.length ? Buffer.concat(chunks) : undefined
          const request = new Request(`http://localhost:5173${url}`, {
            method,
            headers: { 'content-type': 'application/json' },
            body: method === 'GET' || method === 'HEAD' ? undefined : body,
          })
          const mod = (await server.ssrLoadModule(route)) as Record<string, (r: Request) => Promise<Response> | Response>
          const handler = mod[method]
          if (!handler) {
            res.statusCode = 405
            return res.end()
          }
          const out = await handler(request)
          res.statusCode = out.status
          out.headers.forEach((v, k) => res.setHeader(k, v))
          res.end(Buffer.from(await out.arrayBuffer()))
        } catch (e) {
          res.statusCode = 500
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify({ error: e instanceof Error ? e.message : 'API error' }))
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), nodePolyfills(), devApi()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
    dedupe: ['react', 'react-dom'],
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      '@tanstack/react-query',
      'wagmi',
      'wagmi/chains',
      'wagmi/connectors',
      'viem',
      'viem/chains',
      'connectkit',
      'framer-motion',
      'lucide-react',
      'sonner',
      'clsx',
      'tailwind-merge',
      'vite-plugin-node-polyfills/shims/buffer',
      'vite-plugin-node-polyfills/shims/global',
      'vite-plugin-node-polyfills/shims/process',
    ],
  },
  server: {
    allowedHosts: true,
    cors: true,
  },
})
