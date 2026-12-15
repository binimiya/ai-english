import { Download, RefreshCw, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { UpdateInfo } from '../lib/appUpdate'
import {
  checkAppUpdate,
  downloadAppUpdate,
  restartDesktopApp,
  updateChannel,
} from '../lib/appUpdate'

type Phase = 'idle' | 'downloading' | 'ready' | 'permission' | 'error'

function formatSize(bytes?: number) {
  if (!bytes) return ''
  if (bytes > 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export function AppUpdate() {
  const [info, setInfo] = useState<UpdateInfo | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [percent, setPercent] = useState(0)
  const [hidden, setHidden] = useState(false)

  async function run() {
    const channel = updateChannel()
    if (!channel) return
    setPhase('downloading')
    setPercent(0)
    try {
      const result = await downloadAppUpdate(setPercent, channel)
      if (channel === 'android' && result.needsPermission) {
        setPhase('permission')
        return
      }
      setPhase('ready')
    } catch {
      setPhase('error')
    }
  }

  useEffect(() => {
    const channel = updateChannel()
    if (!channel) return
    let cancelled = false
    const timer = window.setTimeout(async () => {
      try {
        const next = await checkAppUpdate()
        if (cancelled || !next) return
        setInfo(next)
        await run()
      } catch {
        // 启动时的静默检查失败不打扰用户，下次打开再试
      }
    }, 1500)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [])

  if (hidden || !info || phase === 'idle') return null
  const channel = updateChannel()

  return (
    <div className="fixed inset-x-3 bottom-24 z-50 md:inset-x-auto md:bottom-6 md:right-6 md:w-96">
      <div className="rounded-2xl border border-stone-200 bg-white/95 p-4 shadow-xl shadow-stone-900/10 backdrop-blur">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
            {phase === 'ready' ? <RefreshCw size={17} /> : <Download size={17} />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-stone-800">
                {phase === 'downloading' ? '正在下载新版本' : `发现新版本 v${info.version}`}
              </p>
              <button
                type="button"
                onClick={() => setHidden(true)}
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-600"
                aria-label="稍后再说"
              >
                <X size={15} />
              </button>
            </div>
            {phase === 'downloading' ? (
              <div className="mt-2">
                <div className="h-1.5 overflow-hidden rounded-full bg-stone-100">
                  <div
                    className="h-full rounded-full bg-indigo-600 transition-all"
                    style={{ width: `${Math.max(3, percent)}%` }}
                  />
                </div>
                <p className="mt-1.5 text-xs text-stone-500">
                  {percent}%{info.size ? ` · 共 ${formatSize(info.size)}` : ''}，完成后可立即重启使用
                </p>
              </div>
            ) : phase === 'ready' ? (
              <p className="mt-1 text-xs leading-5 text-stone-500">
                {channel === 'android'
                  ? '安装包已下载，请按系统提示完成安装（首次需允许安装未知应用）。'
                  : '更新已下载完成，重启后自动生效。'}
              </p>
            ) : phase === 'permission' ? (
              <p className="mt-1 text-xs leading-5 text-stone-500">
                请在系统设置中为本应用打开「允许安装未知应用」，再回来点「继续更新」。
              </p>
            ) : (
              <p className="mt-1 text-xs leading-5 text-stone-500">
                下载失败，请检查网络后点重试。
              </p>
            )}
            {info.notes && phase !== 'ready' ? (
              <p className="mt-2 line-clamp-3 whitespace-pre-line text-xs leading-5 text-stone-400">
                {info.notes}
              </p>
            ) : null}
            <div className="mt-3 flex items-center gap-2">
              {phase === 'ready' && channel === 'desktop' ? (
                <button
                  type="button"
                  onClick={() => void restartDesktopApp()}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white active:scale-[0.98]"
                >
                  <RefreshCw size={13} /> 立即重启更新
                </button>
              ) : null}
              {phase === 'ready' && channel === 'android' ? (
                <button
                  type="button"
                  onClick={() => setHidden(true)}
                  className="inline-flex min-h-9 items-center rounded-lg bg-stone-800 px-3 text-xs font-semibold text-white"
                >
                  知道了
                </button>
              ) : null}
              {phase === 'permission' || phase === 'error' ? (
                <button
                  type="button"
                  onClick={() => void run()}
                  className="inline-flex min-h-9 items-center rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white active:scale-[0.98]"
                >
                  {phase === 'permission' ? '继续更新' : '重试'}
                </button>
              ) : null}
              {phase === 'downloading' ? null : (
                <button
                  type="button"
                  onClick={() => setHidden(true)}
                  className="min-h-9 rounded-lg px-3 text-xs font-medium text-stone-500 hover:bg-stone-100"
                >
                  稍后
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
