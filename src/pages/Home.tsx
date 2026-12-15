import { useLiveQuery } from 'dexie-react-hooks'
import { BookOpen, Camera, ChevronRight, Flame, GraduationCap, Lightbulb, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { db } from '../db'
import { seedDemo } from '../lib/demo'
import { calcStreak, toDateKey, todayLabel } from '../lib/format'
import { Card } from '../components/ui'
import { FeedbackCard } from '../components/FeedbackCard'

interface HomeStats {
  total: number
  due: number
  fresh: number
  mistakes: number
}

export function Home() {
  const navigate = useNavigate()
  const [seeding, setSeeding] = useState(false)

  const stats = useLiveQuery<HomeStats>(async () => {
    const now = Date.now()
    const words = await db.words.filter((w) => !w.deleted).toArray()
    return {
      total: words.length,
      due: words.filter((w) => w.srs.reps > 0 && w.srs.due <= now).length,
      fresh: words.filter((w) => w.srs.reps === 0).length,
      mistakes: words.filter((w) => w.srs.lapses >= 3).length,
    }
  }, [])

  const activity = useLiveQuery(async () => {
    const since = Date.now() - 400 * 864e5
    const logs = await db.reviews.where('t').above(since).toArray()
    const counts = new Map<string, number>()
    for (const log of logs) {
      const key = toDateKey(log.t)
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    const days: { key: string; label: string; count: number }[] = []
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      const key = toDateKey(d.getTime())
      days.push({ key, label: `${d.getMonth() + 1}/${d.getDate()}`, count: counts.get(key) ?? 0 })
    }
    return { days, streak: calcStreak(logs.map((l) => l.t)) }
  }, [])

  const maxCount = Math.max(1, ...(activity?.days.map((d) => d.count) ?? [1]))
  const isEmpty = stats && stats.total === 0

  const loadDemo = async () => {
    setSeeding(true)
    try {
      const added = await seedDemo()
      if (added === 0) window.alert('示例词已存在')
    } finally {
      setSeeding(false)
    }
  }

  return (
    <div className="space-y-4">
      <header className="flex items-end justify-between px-1">
        <div>
          <p className="text-xs text-stone-400">{todayLabel()}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-stone-800">学习台</h1>
        </div>
        <div className="flex items-center gap-1.5 rounded-full bg-orange-50 px-3 py-1.5 text-sm font-semibold text-orange-600">
          <Flame size={16} />
          {activity?.streak ?? 0} 天
        </div>
      </header>

      <section className="relative overflow-hidden rounded-3xl bg-indigo-600 p-5 text-white shadow-lg shadow-indigo-600/20">
        <div className="pointer-events-none absolute -right-10 -top-16 h-44 w-44 rounded-full bg-white/10" />
        <div className="pointer-events-none absolute -bottom-20 right-16 h-36 w-36 rounded-full bg-indigo-400/20" />
        <p className="text-sm text-indigo-100">今日待复习</p>
        <p className="mt-1 text-5xl font-bold">
          {stats?.due ?? 0}
          <span className="ml-2 text-base font-normal text-indigo-200">个单词</span>
        </p>
        <div className="mt-5 flex gap-2">
          <button
            onClick={() => navigate('/review')}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-indigo-700 shadow-sm active:scale-[0.98]"
          >
            <GraduationCap size={16} />
            开始复习
          </button>
          <button
            onClick={() => navigate('/import')}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white/15 px-4 text-sm font-medium text-white active:scale-[0.98]"
          >
            <Camera size={16} />
            拍照导入
          </button>
        </div>
      </section>

      <div className="grid grid-cols-3 gap-3">
        <StatCard label="词库总数" value={stats?.total ?? 0} />
        <StatCard label="新词待学" value={stats?.fresh ?? 0} />
        <StatCard label="错词本" value={stats?.mistakes ?? 0} accent="text-red-500" />
      </div>

      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-stone-500">近两周学习</h2>
          <span className="text-xs text-stone-400">
            共 {activity?.days.reduce((sum, d) => sum + d.count, 0) ?? 0} 次
          </span>
        </div>
        <div className="flex h-20 items-end gap-1.5">
          {activity?.days.map((d) => (
            <div key={d.key} className="group flex flex-1 flex-col items-center gap-1">
              <div
                className={`w-full rounded-md transition ${
                  d.count > 0 ? 'bg-indigo-500' : 'bg-stone-100'
                }`}
                style={{ height: `${Math.max(6, (d.count / maxCount) * 64)}px` }}
                title={`${d.label}：${d.count} 次`}
              />
              <span className="text-[9px] text-stone-300">{d.label}</span>
            </div>
          ))}
        </div>
      </Card>

      <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200/70 bg-amber-50/70 px-3.5 py-3 text-xs leading-5 text-amber-700">
        <Lightbulb size={15} className="mt-0.5 shrink-0" />
        <p>
          小贴士：图片识别模型还不够聪明，偶尔会认错。追求准确性时，可以先用你自己的 AI 把单词整理成
          「word1, word2」这样的格式，再用文本导入。
        </p>
      </div>

      <FeedbackCard />

      {isEmpty ? (
        <Card className="overflow-hidden">
          <div className="border-b border-stone-100 bg-gradient-to-br from-indigo-50 to-white p-5">
            <div className="flex items-center gap-2 text-indigo-600">
              <Sparkles size={18} />
              <h2 className="font-semibold">从第一张单词表开始</h2>
            </div>
            <p className="mt-2 text-sm leading-6 text-stone-500">
              拍下课本或单词书的照片，自动识别单词并抓取音标、释义、发音、例句。也可以先载入示例词库体验复习流程。
            </p>
          </div>
          <div className="flex gap-2 p-4">
            <button
              onClick={() => navigate('/import')}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white active:scale-[0.98]"
            >
              <Camera size={16} />
              拍照导入
            </button>
            <button
              onClick={() => void loadDemo()}
              disabled={seeding}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-4 text-sm font-medium text-stone-600 active:scale-[0.98] disabled:opacity-50"
            >
              <BookOpen size={16} />
              {seeding ? '载入中…' : '载入示例词库'}
            </button>
          </div>
        </Card>
      ) : (
        <button
          onClick={() => navigate('/library')}
          className="flex w-full items-center justify-between rounded-2xl border border-stone-200/70 bg-white px-4 py-3.5 text-sm text-stone-600 shadow-sm active:scale-[0.99]"
        >
          <span className="flex items-center gap-2">
            <BookOpen size={17} className="text-indigo-500" />
            管理我的词库
          </span>
          <ChevronRight size={16} className="text-stone-300" />
        </button>
      )}
    </div>
  )
}

function StatCard({ label, value, accent }: { label: string; value: number; accent?: string }) {
  return (
    <Card className="px-3 py-3">
      <p className="text-xs text-stone-400">{label}</p>
      <p className={`mt-1 text-xl font-bold ${accent ?? 'text-stone-800'}`}>{value}</p>
    </Card>
  )
}


