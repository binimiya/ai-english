import {
  BookOpen,
  Camera,
  GraduationCap,
  House,
  Library as LibraryIcon,
  Settings as SettingsIcon,
  Share2 as ShareIcon,
} from 'lucide-react'
import { useEffect } from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import { autoSync, subscribeAuth } from './lib/cloud'
import { syncAiConfig, watchAiConfig } from './lib/aiSync'
import { AppUpdate } from './components/AppUpdate'
import { SelectionLookup } from './components/SelectionLookup'
import { EssayDetail } from './pages/EssayDetail'
import { Essays } from './pages/Essays'
import { Help } from './pages/Help'
import { Home } from './pages/Home'
import { ImportPage } from './pages/ImportPage'
import { Library } from './pages/Library'
import { Review } from './pages/Review'
import { Settings } from './pages/Settings'
import { Share } from './pages/Share'

const tabs = [
  { to: '/', label: '首页', icon: House },
  { to: '/library', label: '词库', icon: LibraryIcon },
  { to: '/import', label: '导入', icon: Camera, primary: true },
  { to: '/essays', label: '作文', icon: BookOpen },
  { to: '/review', label: '背诵', icon: GraduationCap },
  { to: '/share', label: '共享', icon: ShareIcon },
  { to: '/settings', label: '设置', icon: SettingsIcon },
]

function DesktopNav() {
  return (
    <header className="sticky top-0 z-30 hidden border-b border-stone-200/70 bg-[#f6f5f1]/85 backdrop-blur md:block">
      <div className="mx-auto flex h-16 w-full max-w-3xl items-center gap-6 px-4">
        <NavLink to="/" className="flex items-center gap-2 font-bold tracking-tight text-stone-800">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white">
            <Camera size={17} />
          </span>
          ai英语
        </NavLink>
        <nav className="flex items-center gap-1">
          {tabs.map(({ to, label }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `rounded-lg px-3 py-2 text-sm font-medium transition ${
                  isActive ? 'bg-white text-indigo-600 shadow-sm' : 'text-stone-500 hover:text-stone-800'
                }`
              }
            >
              {label}
            </NavLink>
          ))}
        </nav>
      </div>
    </header>
  )
}

function MobileNav() {
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-stone-200/80 bg-white/95 backdrop-blur md:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="grid grid-cols-7">
        {tabs.map(({ to, label, icon: Icon, primary }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-1 py-2 text-[10px] font-medium transition ${
                isActive ? 'text-indigo-600' : 'text-stone-400'
              }`
            }
          >
            {primary ? (
              <span className="-mt-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-600/30">
                <Icon size={22} />
              </span>
            ) : (
              <Icon size={20} />
            )}
            <span className={primary ? '-mt-0.5' : ''}>{label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  )
}

export default function App() {
  useEffect(() => {
    watchAiConfig()
    void autoSync()
    void syncAiConfig()
    const onOnline = () => {
      void autoSync()
      void syncAiConfig()
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void syncAiConfig()
        void autoSync()
      }
    }
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)
    // 启动时会话可能还没恢复；登录完成后再同步一次，确保作文和 AI 配置能从云端拉回来
    const unsubscribe = subscribeAuth((email) => {
      if (email) {
        void autoSync()
        void syncAiConfig()
      }
    })
    return () => {
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
      unsubscribe()
    }
  }, [])

  return (
    <div className="min-h-dvh">
      <DesktopNav />
      <main className="mx-auto w-full max-w-3xl px-4 pb-28 pt-5 md:pb-14">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/import" element={<ImportPage />} />
          <Route path="/essays" element={<Essays />} />
          <Route path="/essays/:id" element={<EssayDetail />} />
          <Route path="/library" element={<Library />} />
          <Route path="/review" element={<Review />} />
          <Route path="/share" element={<Share />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/help" element={<Help />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </main>
      <SelectionLookup />
      <AppUpdate />
      <MobileNav />
    </div>
  )
}
