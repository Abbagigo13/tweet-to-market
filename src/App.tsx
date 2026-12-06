import { useEffect } from 'react'
import { BrowserRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { AppNav, MobileTabs, SiteFooter, SiteNav } from '@/components/Chrome'
import Landing from '@/pages/Landing'
import Docs from '@/pages/Docs'
import News from '@/pages/News'
import Feed from '@/pages/Feed'
import Create from '@/pages/Create'
import MarketPage from '@/pages/MarketPage'
import Admin from '@/pages/Admin'
import { WalletProvider } from '@/lib/chain/wallet'

function ScrollManager() {
  const { pathname, hash } = useLocation()
  useEffect(() => {
    if (hash) {
      const el = document.getElementById(hash.slice(1))
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' })
        return
      }
    }
    window.scrollTo({ top: 0 })
  }, [pathname, hash])
  return null
}

function SiteLayout() {
  return (
    <div className="min-h-dvh">
      <SiteNav />
      <Outlet />
      <SiteFooter />
    </div>
  )
}

function AppLayout() {
  return (
    <div className="min-h-dvh pb-20 sm:pb-0">
      <AppNav />
      <main className="mx-auto max-w-6xl px-4 py-8">
        <Outlet />
      </main>
      <MobileTabs />
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <WalletProvider>
      <ScrollManager />
      <Routes>
        <Route element={<SiteLayout />}>
          <Route path="/" element={<Landing />} />
          <Route path="/docs" element={<Docs />} />
        </Route>
        <Route path="/app" element={<AppLayout />}>
          <Route index element={<Feed />} />
          <Route path="create" element={<Create />} />
          <Route path="news" element={<News />} />
          <Route path="admin" element={<Admin />} />
          <Route path="market/:id" element={<MarketPage />} />
        </Route>
        <Route path="*" element={<SiteLayout />}>
          <Route
            path="*"
            element={
              <div className="mx-auto max-w-xl px-5 py-32 text-center">
                <p className="label">404</p>
                <h1 className="mt-3 text-3xl font-bold">This page does not exist</h1>
                <a href="/app" className="btn btn-primary mt-8">Browse markets</a>
              </div>
            }
          />
        </Route>
      </Routes>
      </WalletProvider>
    </BrowserRouter>
  )
}
