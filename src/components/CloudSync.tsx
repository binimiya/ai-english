import {
  Cloud,
  CloudOff,
  Loader2,
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Card } from './ui'
import {
  cloudConfigured,
  cloudOwnerState,
  cloudSessionEmail,
  humanError,
  recoverEssays,
  signInCloud,
  signOutCloud,
  signUpCloud,
  subscribeAuth,
  syncNow,
  type OwnerState,
  type SyncResult,
} from '../lib/cloud'

const LAST_SYNC_KEY = 'vocab-last-sync'

function timeLabel(t: number | null): string {
  if (!t) return '尚未同步'
  const diff = Date.now() - t
  if (diff < 60_000) return '刚刚同步'
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)} 分钟前同步`
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)} 小时前同步`
  return `${new Date(t).toLocaleDateString()} 同步`
}

export function CloudSyncCard() {
  const [email, setEmail] = useState<string | null>(null)
  const [owner, setOwner] = useState<OwnerState | null>(null)
  const [checking, setChecking] = useState(cloudConfigured)
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [emailInput, setEmailInput] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [lastSync, setLastSync] = useState<number | null>(() => {
    const raw = localStorage.getItem(LAST_SYNC_KEY)
    return raw ? Number(raw) || null : null
  })

  const finishSync = (result: SyncResult) => {
    const now = Date.now()
    localStorage.setItem(LAST_SYNC_KEY, String(now))
    setLastSync(now)
    const essayPart = result.essaysTableMissing
      ? '；作文未同步：云端还缺 essays 表，请在 Supabase SQL Editor 重新执行 supabase/owner-lock.sql'
      : `、作文 ${result.essaysTotal ?? result.essays} 篇（更新 ${result.essays} 篇）`
    setMessage(
      `已同步：词库 ${result.decks} 条、单词 ${result.words} 条、复习记录 ${result.reviews} 条${essayPart}`,
    )
  }

  useEffect(() => {
    if (!cloudConfigured) return
    void cloudSessionEmail().then((e) => {
      setEmail(e)
      setChecking(false)
    })
    return subscribeAuth((e) => {
      setEmail(e)
      setChecking(false)
      // 登录完成时立刻拉一次云端数据：应用启动时可能还没恢复会话，autoSync 会直接跳过
      if (e) void syncNow().then(finishSync).catch((err) => setMessage(humanError(err)))
    })
  }, [])

  useEffect(() => {
    if (!email) {
      setOwner(null)
      return
    }
    let alive = true
    void cloudOwnerState().then((state) => {
      if (alive) setOwner(state)
    })
    return () => {
      alive = false
    }
  }, [email])

  const doRecover = async () => {
    setBusy('正在检查作文…')
    setMessage(null)
    try {
      const r = await recoverEssays()
      setMessage(
        `云端作文 ${r.cloudTotal} 篇（已删除 ${r.cloudDeleted}）；本机 ${r.localTotal} 篇（已删除 ${r.localDeleted}）。已补回 ${r.restored} 篇、复活 ${r.revived} 篇、修复本机空正文 ${r.contentFixed} 篇、回填云端空正文 ${r.cloudFixed} 篇。`,
      )
    } catch (e) {
      setMessage(humanError(e))
    } finally {
      setBusy(null)
    }
  }

  const doSync = async () => {
    setBusy('正在同步…')
    setMessage(null)
    try {
      finishSync(await syncNow())
    } catch (e) {
      setMessage(humanError(e))
    } finally {
      setBusy(null)
    }
  }

  const submit = async () => {
    if (!emailInput.trim() || !password) {
      setMessage('请填写邮箱和密码')
      return
    }
    setBusy(mode === 'login' ? '正在登录…' : '正在注册…')
    setMessage(null)
    try {
      if (mode === 'login') {
        await signInCloud(emailInput, password)
        setPassword('')
        setOwner(await cloudOwnerState(true))
        setBusy('正在同步…')
        finishSync(await syncNow())
      } else {
        const { needsConfirm } = await signUpCloud(emailInput, password)
        setPassword('')
        if (needsConfirm) {
          setMessage('注册成功，请到邮箱点击验证链接后再回来登录')
        } else {
          setOwner(await cloudOwnerState(true))
          setBusy('正在同步…')
          finishSync(await syncNow())
        }
      }
    } catch (e) {
      setMessage(humanError(e))
    } finally {
      setBusy(null)
    }
  }

  const logout = async () => {
    setBusy('正在退出…')
    try {
      await signOutCloud()
      setEmail(null)
      setOwner(null)
      setMessage('已退出云同步，本地数据不受影响')
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card className="p-4">
      <div className="flex items-center gap-1.5 text-stone-500">
        <Cloud size={15} />
        <h2 className="text-sm font-semibold">云同步</h2>
        {email ? (
          <span className="ml-auto flex items-center gap-1 text-[11px] font-medium text-emerald-600">
            <ShieldCheck size={13} />
            已连接
          </span>
        ) : null}
      </div>

      {!cloudConfigured ? (
        <div className="mt-3 space-y-2 text-xs leading-5 text-stone-400">
          <p className="flex items-start gap-1.5 text-amber-600">
            <CloudOff size={14} className="mt-0.5 shrink-0" />
            尚未配置云端。在项目根目录创建 .env.local，填入 Supabase 的地址和 anon key，然后重新运行 npm run dev。
          </p>
          <pre className="overflow-x-auto rounded-lg bg-stone-50 p-2.5 text-[11px] leading-5 text-stone-500">
            {`VITE_SUPABASE_URL=https://xxx.supabase.co\nVITE_SUPABASE_ANON_KEY=eyJ...`}
          </pre>
          <p>
            首次使用还需在 Supabase SQL Editor 执行 supabase/schema.sql 创建数据表（含行级权限）。手机端部署同一份构建后登录即可查看与复习。
          </p>
        </div>
      ) : checking ? (
        <p className="mt-3 flex items-center gap-2 text-xs text-stone-400">
          <Loader2 size={14} className="animate-spin" />
          正在检查登录状态…
        </p>
      ) : email ? (
        <div className="mt-3 space-y-3">
          <div className="rounded-xl bg-stone-50 px-3 py-2.5">
            <p className="truncate text-sm text-stone-700">{email}</p>
            <p className="mt-0.5 text-[11px] text-stone-400">{timeLabel(lastSync)}</p>
          </div>
          {owner === 'owner' ? (
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-600">
              <ShieldCheck size={13} />
              站主账号：同步自己的数据，并能在首页查看修改建议
            </p>
          ) : owner === 'guest' ? (
            <p className="flex items-start gap-1.5 text-[11px] leading-5 text-stone-500">
              <ShieldCheck size={13} className="mt-0.5 shrink-0 text-emerald-600" />
              个人账号：只同步你自己的词库、复习进度和作文，看不到也改不了站主的数据。
            </p>
          ) : owner === 'unset' ? (
            <p className="flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] leading-5 text-amber-700">
              <ShieldAlert size={14} className="mt-0.5 shrink-0" />
              站点尚未完成账号权限设置：请在 Supabase SQL Editor 执行 supabase/owner-lock.sql。
            </p>
          ) : null}
          <button
            onClick={() => void doSync()}
            disabled={busy != null}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-semibold text-white disabled:opacity-60"
          >
            {busy ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
            {busy ?? '立即同步'}
          </button>
          <button
            onClick={() => void doRecover()}
            disabled={busy != null}
            className="flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white text-xs font-medium text-stone-600 disabled:opacity-60"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
            {busy ?? '检查并恢复作文'}
          </button>
          <button
            onClick={() => void logout()}
            disabled={busy != null}
            className="flex min-h-9 w-full items-center justify-center gap-1.5 text-xs text-stone-400 hover:text-stone-600"
          >
            <LogOut size={13} />
            退出登录
          </button>
        </div>
      ) : (
        <div className="mt-3 space-y-2.5">
          <p className="text-xs leading-5 text-stone-400">
            登录后，电脑端的单词、复习进度和作文会同步到云端，手机在任意网络下登录同一账号即可互通。每个账号只同步自己的数据，互相看不到；站主账号额外能在首页查看修改建议。
          </p>
          <input
            type="email"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="邮箱"
            autoComplete="email"
            className="w-full rounded-xl border border-stone-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-300"
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit()
            }}
            placeholder={mode === 'login' ? '密码' : '设置密码（至少 6 位）'}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            className="w-full rounded-xl border border-stone-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-300"
          />
          <button
            onClick={() => void submit()}
            disabled={busy != null}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-semibold text-white disabled:opacity-60"
          >
            {busy ? <Loader2 size={15} className="animate-spin" /> : null}
            {busy ?? (mode === 'login' ? '登录并同步' : '注册账号')}
          </button>
          <button
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login')
              setMessage(null)
            }}
            className="w-full text-center text-xs text-indigo-600"
          >
            {mode === 'login' ? '没有账号？注册一个' : '已有账号？去登录'}
          </button>
          <p className="text-[11px] leading-5 text-stone-400">
            仅用于个人词库同步，数据存放在你自己的 Supabase 项目中。
          </p>
        </div>
      )}

      {message ? <p className="mt-3 text-xs leading-5 text-indigo-500">{message}</p> : null}
    </Card>
  )
}
