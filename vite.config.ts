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
      server.middlewares.use(async (req, res, next) => {
        const url = req.url ?? ''
        const route = url.startsWith('/api/news') ? '/api/news.ts' : url.startsWith('/api/prices') ? '/api/prices.ts' : null
        if (!route) return next()
        try {
          const mod = (await server.ssrLoadModule(route)) as { GET: () => Promise<Response> }
          const out = await mod.GET()
          res.statusCode = out.status
          out.headers.forEach((v, k) => res.setHeader(k, v))
          res.end(await out.text())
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
