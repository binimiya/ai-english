import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArrowLeft,
  Check,
  Eye,
  Keyboard,
  List,
  Lock,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AudioButton } from '../components/AudioButton'
import { SpeakTextButton } from '../components/SpeakTextButton'
import { Card } from '../components/ui'
import { db } from '../db'
import { autoSync } from '../lib/cloud'
import {
  activePlan,
  consumeNewQuota,
  endPlan,
  remainingNewToday,
  scopeComplete,
  startPlan,
} from '../lib/plan'
import { normalizeAnswer } from '../lib/parse'
import { useSettings } from '../lib/settings'
import {
  applyGrade,
  applyNewWordGiveUp,
  applyNewWordResult,
  intervalLabel,
  isMastered,
  nextNewWordLabel,
  normalizeStep,
  type Grade,
} from '../lib/srs'
import type { Word } from '../types'

type Phase = 'setup' | 'session' | 'summary'
type Mode = 'self' | 'spell'
type WordKind = 'new' | 'due'

interface QueueItem {
  id: number
  kind: WordKind
  /** 新词第一轮=1（看词+释义），第二轮=2（遮中文） */
  round: 1 | 2
  retries: number
}

interface Stats {
  newDone: number
  known: number
  fuzzy: number
  forgot: number
}

const EBBINGHAUS_LABEL = '1 / 2 / 4 / 7 / 15 / 30 天'

export function Review() {
  const navigate = useNavigate()
  const settings = useSettings()

  const decks = useLiveQuery(() => db.decks.orderBy('createdAt').filter((d) => !d.deleted).toArray(), []) ?? []
  const plan = useLiveQuery(() => activePlan(), [])
  const [name, setName] = useState('')
  const [selectedDecks, setSelectedDecks] = useState<number[]>([])
  const [dailyNew, setDailyNew] = useState(settings.dailyNew)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [tocOpen, setTocOpen] = useState(false)
  const tocListRef = useRef<HTMLDivElement | null>(null)

  const allWords = useLiveQuery(() => db.words.filter((w) => !w.deleted).toArray(), []) ?? []
  const inScope = (w: Word, ids: number[]) => !ids.length || ids.some((id) => w.deckIds.includes(id))

  const scopeDue = allWords.filter(
    (w) => inScope(w, plan?.deckIds ?? []) && normalizeStep(w.srs) >= 1 && !isMastered(w.srs) && w.srs.due <= Date.now(),
  ).length
  const scopeFresh = allWords.filter(
    (w) => inScope(w, plan?.deckIds ?? []) && normalizeStep(w.srs) === 0,
  ).length

  const [phase, setPhase] = useState<Phase>('setup')
  const [mode, setMode] = useState<Mode>('self')
  const [words, setWords] = useState<Map<number, Word>>(new Map())
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [index, setIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [spellInput, setSpellInput] = useState('')
  const [spellChecked, setSpellChecked] = useState(false)
  const [spellCorrect, setSpellCorrect] = useState(false)
  const [stats, setStats] = useState<Stats>({ newDone: 0, known: 0, fuzzy: 0, forgot: 0 })
  const [remaining, setRemaining] = useState(0)

  useEffect(() => {
    if (phase === 'summary') void autoSync()
  }, [phase])

  useEffect(() => {
    if (!plan) return
    void remainingNewToday(plan).then(setRemaining)
  }, [plan])

  // 结束方式固定为「背完范围自动结束」：旧的手动结束阶段也一并升级
  useEffect(() => {
    if (plan && plan.endMode !== 'finish') {
      void db.plans.update(plan.id!, { endMode: 'finish' })
    }
  }, [plan])

  useEffect(() => {
    if (!tocOpen) return
    const el = tocListRef.current?.querySelector('[data-current="true"]')
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center' })
    }
  }, [tocOpen])

  const currentItem = queue[index]
  const current = currentItem ? words.get(currentItem.id) : undefined

  const resetCard = () => {
    setRevealed(false)
    setSpellInput('')
    setSpellChecked(false)
    setSpellCorrect(false)
  }

  const handleStartPlan = async () => {
    if (!plan) {
      setBusy(true)
      setMsg('')
      try {
        await startPlan(name, selectedDecks, dailyNew, 'finish')
      } catch (e) {
        setMsg(e instanceof Error ? e.message : '创建阶段失败')
        setBusy(false)
        return
      }
      setBusy(false)
    }
    await beginSession()
  }

  const beginSession = async () => {
    const active = plan ?? (await activePlan())
    if (!active) return
    const now = Date.now()
    const ids = active.deckIds
    const dueWords = allWords.filter(
      (w) => inScope(w, ids) && normalizeStep(w.srs) >= 1 && !isMastered(w.srs) && w.srs.due <= now,
    )
    const quota = await remainingNewToday(active)
    setRemaining(quota)
    const freshPool = allWords.filter((w) => inScope(w, ids) && normalizeStep(w.srs) === 0)
    for (let i = freshPool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[freshPool[i], freshPool[j]] = [freshPool[j], freshPool[i]]
    }
    const freshWords = freshPool.slice(0, Math.max(0, quota))
    const all: QueueItem[] = [
      ...dueWords.map((w) => ({ id: w.id!, kind: 'due' as WordKind, round: 1 as const, retries: 0 })),
      ...freshWords.map((w) => ({ id: w.id!, kind: 'new' as WordKind, round: 1 as const, retries: 0 })),
    ]
    if (!all.length) {
      window.alert('今天没有待复习或新词了。可以调整每日新词量，或结束阶段重新选范围。')
      return
    }
    setWords(new Map(all.map((q) => [q.id, allWords.find((w) => w.id === q.id)!])))
    setQueue(all)
    setIndex(0)
    resetCard()
    setStats({ newDone: 0, known: 0, fuzzy: 0, forgot: 0 })
    setPhase('session')
  }

  const finishIfComplete = async () => {
    const active = await activePlan()
    if (active && (await scopeComplete(active))) {
      await endPlan()
      void autoSync()
    }
  }

  const persistGrade = async (id: number, srs: Word['srs'], grade: Grade | null) => {
    await db.words.update(id, { srs, updatedAt: Date.now() })
    await db.reviews.add({
      wordId: id,
      grade: grade ?? 2,
      t: Date.now(),
      mode: grade === null ? 'new' : mode,
    })
    setWords((prev) => {
      const old = prev.get(id)
      if (!old) return prev
      return new Map(prev).set(id, { ...old, srs })
    })
  }

  const advance = (nextQueue: QueueItem[]) => {
    setQueue(nextQueue)
    resetCard()
    if (index + 1 >= nextQueue.length) {
      setPhase('summary')
      void finishIfComplete()
    } else {
      setIndex(index + 1)
    }
  }

  const gradeDue = async (g: Grade) => {
    if (!current || !currentItem || busy) return
    setBusy(true)
    try {
      const srs = applyGrade(current.srs, g)
      await persistGrade(current.id!, srs, g)
      setStats((prev) => ({
        ...prev,
        known: prev.known + (g === 2 ? 1 : 0),
        fuzzy: prev.fuzzy + (g === 1 ? 1 : 0),
        forgot: prev.forgot + (g === 0 ? 1 : 0),
      }))
      let nextQueue = queue
      if (g === 0 && !queue.slice(0, index).some((q) => q.id === current.id!)) {
        nextQueue = [...queue, { id: current.id!, kind: 'due', round: 1, retries: 1 }]
      }
      advance(nextQueue)
    } finally {
      setBusy(false)
    }
  }

  const newRoundOne = () => {
    setQueue((prev) => prev.map((q, i) => (i === index ? { ...q, round: 2 } : q)))
    resetCard()
  }

  const gradeNew = async (remembered: boolean) => {
    if (!current || !currentItem || busy) return
    setBusy(true)
    try {
      const retries = currentItem.retries
      if (!remembered && retries === 0) {
        const srs = applyNewWordResult(current.srs, false)
        await persistGrade(current.id!, srs, null)
        advance([
          ...queue.map((q, i) => (i === index ? { ...q, retries: 1 } : q)),
          { id: current.id!, kind: 'new', round: 1, retries: 1 },
        ])
        return
      }
      const srs = remembered ? applyNewWordResult(current.srs, true) : applyNewWordGiveUp(current.srs)
      await persistGrade(current.id!, srs, null)
      setStats((prev) => ({ ...prev, newDone: prev.newDone + 1 }))
      const active = await activePlan()
      if (active) {
        await consumeNewQuota(active, 1)
        setRemaining((r) => Math.max(0, r - 1))
      }
      advance(queue)
    } finally {
      setBusy(false)
    }
  }

  const submitSpell = () => {
    if (!current) return
    const ok = normalizeAnswer(spellInput) === normalizeAnswer(current.word)
    setSpellCorrect(ok)
    setSpellChecked(true)
  }

  const exitSession = () => {
    if (phase === 'session') {
      if (!window.confirm('退出本轮背诵？已评分的单词会保留。')) return
    }
    setPhase('setup')
    resetCard()
  }

  const handleEndPlan = async () => {
    if (!window.confirm('结束当前背诵环节？结束后可以重新选定范围。')) return
    await endPlan()
    void autoSync()
    setTocOpen(false)
    resetCard()
    setPhase('setup')
    setMsg('')
  }

  if (phase === 'setup') {
    return (
      <div className="space-y-4">
        <header className="px-1">
          <h1 className="text-2xl font-bold tracking-tight">背诵</h1>
          <p className="mt-1 text-sm text-stone-400">选定范围后锁定，按 {EBBINGHAUS_LABEL} 复习</p>
        </header>

        <div className="grid grid-cols-2 gap-3">
          <Card className="p-4">
            <p className="text-xs text-stone-400">到期复习</p>
            <p className="mt-1 text-3xl font-bold text-indigo-600">{scopeDue}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-stone-400">范围内新词</p>
            <p className="mt-1 text-3xl font-bold text-stone-800">{scopeFresh}</p>
          </Card>
        </div>

        {plan ? (
          <Card className="space-y-4 p-4">
            <div className="flex items-center gap-2">
              <Lock size={15} className="text-indigo-500" />
              <span className="text-sm font-semibold text-stone-700">当前阶段：{plan.name}</span>
            </div>
            <p className="text-xs leading-5 text-stone-400">
              锁定范围：{plan.deckIds.length ? plan.deckIds.map((id) => decks.find((d) => d.id === id)?.name).filter(Boolean).join('、') : '全部词库'}
              <br />
              每日新词 {plan.dailyNew} 个 · 今天剩余 {Math.max(0, remaining)} 个 · 背完范围自动结束
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => void beginSession()}
                className="min-h-12 flex-1 rounded-xl bg-indigo-600 text-sm font-semibold text-white active:scale-[0.99]"
              >
                {scopeDue || remaining ? '继续背诵' : '今天已完成'}
              </button>
              <button
                onClick={() => void handleEndPlan()}
                className="min-h-12 rounded-xl border border-stone-200 bg-white px-4 text-sm font-medium text-stone-600"
              >
                结束阶段
              </button>
            </div>
          </Card>
        ) : (
          <Card className="space-y-4 p-4">
            <div>
              <p className="mb-2 text-sm font-medium text-stone-600">阶段名称</p>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：高三核心词汇"
                className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-indigo-300"
              />
            </div>
            <div>
              <p className="mb-2 text-sm font-medium text-stone-600">选定范围（可多选，不选=全部词库）</p>
              <div className="flex flex-wrap gap-1.5">
                {decks.map((d) => {
                  const on = selectedDecks.includes(d.id!)
                  return (
                    <button
                      key={d.id}
                      onClick={() =>
                        setSelectedDecks((prev) => (on ? prev.filter((x) => x !== d.id) : [...prev, d.id!]))
                      }
                      className={`rounded-full border px-3 py-1.5 text-xs transition ${
                        on
                          ? 'border-indigo-200 bg-indigo-50 font-medium text-indigo-600'
                          : 'border-stone-200 bg-white text-stone-500 hover:bg-stone-50'
                      }`}
                    >
                      {d.name}
                    </button>
                  )
                })}
                {!decks.length ? <p className="text-xs text-stone-400">还没有词库，先去「导入」添加。</p> : null}
              </div>
            </div>
            <div>
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-medium text-stone-600">每日新词量</p>
                <span className="text-sm text-stone-400">{dailyNew} 个</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={dailyNew}
                onChange={(e) => setDailyNew(Number(e.target.value))}
                className="w-full accent-indigo-600"
              />
            </div>
            <div>
              <p className="mb-2 text-sm font-medium text-stone-600">到期词复习方式</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setMode('self')}
                  className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-sm ${
                    mode === 'self'
                      ? 'border-indigo-200 bg-indigo-50 font-medium text-indigo-600'
                      : 'border-stone-200 bg-white text-stone-500'
                  }`}
                >
                  <Eye size={16} />
                  看词自评
                </button>
                <button
                  onClick={() => setMode('spell')}
                  className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-sm ${
                    mode === 'spell'
                      ? 'border-indigo-200 bg-indigo-50 font-medium text-indigo-600'
                      : 'border-stone-200 bg-white text-stone-500'
                  }`}
                >
                  <Keyboard size={16} />
                  看义拼写
                </button>
              </div>
            </div>
            <button
              onClick={() => void handleStartPlan()}
              disabled={busy || (!scopeDue && !scopeFresh)}
              className="min-h-12 w-full rounded-xl bg-indigo-600 text-sm font-semibold text-white shadow-sm active:scale-[0.99] disabled:opacity-40"
            >
              {busy ? '创建中…' : '开始背诵阶段'}
            </button>
            {msg ? <p className="text-center text-xs text-red-500">{msg}</p> : null}
            {!scopeDue && !scopeFresh ? (
              <p className="text-center text-xs text-stone-400">所选范围内暂时没有可背内容。</p>
            ) : null}
          </Card>
        )}
      </div>
    )
  }

  if (phase === 'summary') {
    const attempts = stats.known + stats.fuzzy + stats.forgot
    const accuracy = attempts ? Math.round((stats.known / attempts) * 100) : 0
    return (
      <div className="space-y-4 pt-6">
        <Card className="p-6 text-center">
          <p className="text-sm text-stone-400">本轮完成</p>
          <p className="mt-2 text-5xl font-bold text-indigo-600">{stats.newDone}</p>
          <p className="mt-1 text-sm text-stone-400">新词两轮完成</p>
          <div className="mt-6 grid grid-cols-3 gap-2 text-sm">
            <div className="rounded-xl bg-emerald-50 py-3">
              <p className="text-lg font-bold text-emerald-600">{stats.known}</p>
              <p className="text-xs text-emerald-500">记得</p>
            </div>
            <div className="rounded-xl bg-amber-50 py-3">
              <p className="text-lg font-bold text-amber-600">{stats.fuzzy}</p>
              <p className="text-xs text-amber-500">模糊</p>
            </div>
            <div className="rounded-xl bg-red-50 py-3">
              <p className="text-lg font-bold text-red-500">{stats.forgot}</p>
              <p className="text-xs text-red-400">忘记</p>
            </div>
          </div>
          <p className="mt-4 text-xs text-stone-400">到期词准确率 {accuracy}%</p>
        </Card>
        <div className="flex gap-2">
          <button
            onClick={() => void beginSession()}
            className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white text-sm font-medium text-stone-600"
          >
            <RotateCcw size={16} />
            继续下一组
          </button>
          <button
            onClick={() => navigate('/')}
            className="inline-flex min-h-12 flex-1 items-center justify-center rounded-xl bg-indigo-600 text-sm font-semibold text-white"
          >
            回首页
          </button>
        </div>
      </div>
    )
  }

  if (!current || !currentItem) return null

  const isNew = currentItem.kind === 'new'
  const progress = Math.min(index + 1, queue.length)
  const meanings = current.senses.map((s) => `${s.pos} ${s.means.join('；')}`.trim()).join('\n')

  return (
    <>
      <div className="space-y-4">
      <header className="flex items-center gap-2 px-1">
        <button
          onClick={() => setTocOpen(true)}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-stone-500 hover:bg-stone-100"
          aria-label="打开背诵目录"
          title="背诵目录"
        >
          <List size={19} />
        </button>
        <button
          onClick={exitSession}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100"
          aria-label="退出背诵"
        >
          <ArrowLeft size={18} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center justify-between text-xs text-stone-400">
            <span>
              {progress} / {queue.length} · {isNew ? (currentItem.round === 1 ? '新词·学习' : '新词·测试') : '到期复习'}
            </span>
            <span>今天剩余新词 {remaining}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-stone-200">
            <div
              className="h-full rounded-full bg-indigo-500 transition-all"
              style={{ width: `${(progress / Math.max(queue.length, 1)) * 100}%` }}
            />
          </div>
        </div>
      </header>

      {isNew && currentItem.round === 1 ? (
        <Card className="min-h-[22rem] p-5">
          <div className="flex min-h-[20rem] flex-col">
            <div className="flex items-center gap-2 text-xs font-medium text-stone-400">
              <Sparkles size={14} className="text-indigo-500" />
              第一轮 · 记住它的样子和意思
            </div>
            <div className="flex flex-1 flex-col items-center justify-center gap-3 py-6">
              <p className="font-serif text-4xl font-bold tracking-tight text-stone-800">{current.word}</p>
              <div className="flex items-center gap-2 text-sm text-stone-400">
                {current.phoneticUs ? <span>美 /{current.phoneticUs}/</span> : null}
                {current.phoneticUk ? <span>英 /{current.phoneticUk}/</span> : null}
              </div>
              <AudioButton
                word={current}
                type={settings.accent}
                label={settings.accent === 'us' ? '美音' : '英音'}
              />
              <div className="mt-2 w-full space-y-2">
                {current.senses.map((s, i) => (
                  <div key={i} className="flex gap-2 text-[15px] leading-6">
                    {s.pos ? (
                      <span className="shrink-0 rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-500">{s.pos}</span>
                    ) : null}
                    <span className="text-stone-700">{s.means.join('；')}</span>
                  </div>
                ))}
              </div>
              {current.examples.length ? (
                <div className="w-full space-y-2 border-t border-stone-100 pt-3">
                  {current.examples.slice(0, 2).map((e, i) => (
                    <div key={i} className="text-sm leading-6">
                      <div className="flex items-start gap-1">
                        <p className="min-w-0 flex-1 text-stone-600">{e.en}</p>
                        <SpeakTextButton text={e.en} accent={settings.accent} />
                      </div>
                      {e.zh ? <p className="text-stone-400">{e.zh}</p> : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
            <button
              onClick={newRoundOne}
              className="min-h-12 w-full rounded-xl bg-stone-800 text-sm font-semibold text-white active:scale-[0.99]"
            >
              记住了，去测试
            </button>
          </div>
        </Card>
      ) : isNew ? (
        <Card className="min-h-[22rem] p-5">
          <div className="flex min-h-[20rem] flex-col">
            <div className="flex items-center gap-2 text-xs font-medium text-stone-400">
              <Lock size={14} className="text-indigo-500" />
              第二轮 · 遮住中文，你还记得吗
            </div>
            <div className="flex flex-1 flex-col items-center justify-center gap-3 py-6">
              <p className="font-serif text-4xl font-bold tracking-tight text-stone-800">{current.word}</p>
              <div className="flex items-center gap-2 text-sm text-stone-400">
                {current.phoneticUs ? <span>美 /{current.phoneticUs}/</span> : null}
                {current.phoneticUk ? <span>英 /{current.phoneticUk}/</span> : null}
              </div>
              <AudioButton word={current} type={settings.accent} label="听发音" />
              <p className="mt-2 rounded-full bg-stone-100 px-3 py-1 text-xs text-stone-400">中文已遮住</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => void gradeNew(false)}
                className="flex min-h-16 flex-col items-center justify-center rounded-xl border border-red-100 bg-red-50 text-sm font-semibold text-red-600 active:scale-[0.98]"
              >
                未记住
                <span className="mt-0.5 text-[10px] font-normal opacity-70">今天再来一次</span>
              </button>
              <button
                onClick={() => void gradeNew(true)}
                className="flex min-h-16 flex-col items-center justify-center rounded-xl border border-emerald-100 bg-emerald-50 text-sm font-semibold text-emerald-600 active:scale-[0.98]"
              >
                记住
                <span className="mt-0.5 text-[10px] font-normal opacity-70">{nextNewWordLabel()}</span>
              </button>
            </div>
          </div>
        </Card>
      ) : (
        <Card className="min-h-[22rem] p-5">
          {mode === 'self' ? (
            <div className="flex min-h-[20rem] flex-col">
              <div className="flex flex-1 flex-col items-center justify-center gap-3">
                <p className="font-serif text-4xl font-bold tracking-tight text-stone-800">{current.word}</p>
                <div className="flex items-center gap-2 text-sm text-stone-400">
                  {current.phoneticUs ? <span>美 /{current.phoneticUs}/</span> : null}
                  {current.phoneticUk ? <span>英 /{current.phoneticUk}/</span> : null}
                </div>
                <AudioButton
                  word={current}
                  type={settings.accent}
                  label={settings.accent === 'us' ? '美音' : '英音'}
                />
              </div>

              {!revealed ? (
                <button
                  onClick={() => setRevealed(true)}
                  className="min-h-12 w-full rounded-xl bg-stone-800 text-sm font-semibold text-white active:scale-[0.99]"
                >
                  显示答案
                </button>
              ) : (
                <div className="space-y-5">
                  <div className="space-y-2">
                    {current.senses.map((s, i) => (
                      <div key={i} className="flex gap-2 text-[15px] leading-6">
                        {s.pos ? (
                          <span className="shrink-0 rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-500">
                            {s.pos}
                          </span>
                        ) : null}
                        <span className="text-stone-700">{s.means.join('；')}</span>
                      </div>
                    ))}
                  </div>
                  {current.examples.length ? (
                    <div className="space-y-2 border-t border-stone-100 pt-3">
                      {current.examples.slice(0, 2).map((e, i) => (
                        <div key={i} className="text-sm leading-6">
                          <div className="flex items-start gap-1">
                            <p className="min-w-0 flex-1 text-stone-600">{e.en}</p>
                            <SpeakTextButton text={e.en} accent={settings.accent} />
                          </div>
                          {e.zh ? <p className="text-stone-400">{e.zh}</p> : null}
                        </div>
                      ))}
                    </div>
                  ) : null}
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <GradeButton label="忘记" hint={intervalLabel(current.srs, 0)} tone="red" onClick={() => void gradeDue(0)} />
                    <GradeButton label="模糊" hint={intervalLabel(current.srs, 1)} tone="amber" onClick={() => void gradeDue(1)} />
                    <GradeButton label="记得" hint={intervalLabel(current.srs, 2)} tone="green" onClick={() => void gradeDue(2)} />
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex min-h-[20rem] flex-col">
              <div className="flex-1 space-y-4">
                <p className="text-xs font-medium uppercase tracking-wide text-stone-400">根据释义拼写</p>
                <p className="whitespace-pre-line text-[15px] leading-7 text-stone-700">{meanings}</p>
                <AudioButton word={current} type={settings.accent} label="听发音" />
                <input
                  value={spellInput}
                  onChange={(e) => setSpellInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !spellChecked) submitSpell()
                  }}
                  disabled={spellChecked}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="输入英文单词"
                  className="w-full rounded-xl border border-stone-200 px-4 py-3 font-serif text-xl outline-none focus:border-indigo-300 disabled:bg-stone-50"
                />
                {spellChecked ? (
                  <div
                    className={`rounded-xl px-4 py-3 text-sm ${
                      spellCorrect ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'
                    }`}
                  >
                    <p className="flex items-center gap-1.5 font-medium">
                      {spellCorrect ? <Check size={15} /> : <X size={15} />}
                      {spellCorrect ? '拼写正确' : '再记一遍'}
                    </p>
                    <p className="mt-1 font-serif text-lg">{current.word}</p>
                  </div>
                ) : null}
              </div>
              {spellChecked ? (
                <button
                  onClick={() => void gradeDue(spellCorrect ? 2 : 0)}
                  className="mt-4 min-h-12 w-full rounded-xl bg-indigo-600 text-sm font-semibold text-white active:scale-[0.99]"
                >
                  继续
                </button>
              ) : (
                <button
                  onClick={submitSpell}
                  disabled={!spellInput.trim()}
                  className="mt-4 min-h-12 w-full rounded-xl bg-stone-800 text-sm font-semibold text-white disabled:opacity-40"
                >
                  检查
                </button>
              )}
            </div>
          )}
        </Card>
      )}
      </div>

      {tocOpen ? (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="absolute inset-0 bg-stone-900/30"
            onClick={() => setTocOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative flex h-full w-[82%] max-w-sm flex-col bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-2 border-b border-stone-100 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-stone-800">
                  {plan?.name ? `${plan.name} · 背诵目录` : '当前环节 · 背诵目录'}
                </p>
                <p className="mt-0.5 text-[11px] text-stone-400">
                  本轮共 {queue.length} 词 · 已背 {Math.min(index, queue.length)} · 当前第 {progress} 个 · 今天剩余新词 {remaining}
                </p>
              </div>
              <button
                onClick={() => setTocOpen(false)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100"
                aria-label="关闭目录"
              >
                <X size={17} />
              </button>
            </div>

            <div ref={tocListRef} className="flex-1 space-y-0.5 overflow-y-auto px-2 py-2">
              {queue.map((q, i) => {
                const w = words.get(q.id)
                if (!w) return null
                const isCur = i === index
                const done = i < index
                const tag = q.kind === 'new' ? (q.round === 1 ? '新词·学习' : '新词·测试') : '到期复习'
                const meaning = w.senses[0] ? w.senses[0].means.join('；') : ''
                return (
                  <div
                    key={`${q.id}-${i}`}
                    data-current={isCur ? 'true' : undefined}
                    className={`flex items-start gap-2 rounded-xl px-2.5 py-2 ${isCur ? 'bg-indigo-50' : ''}`}
                  >
                    <span
                      className={`mt-0.5 w-5 shrink-0 text-right text-[11px] tabular-nums ${
                        isCur ? 'text-indigo-500' : 'text-stone-300'
                      }`}
                    >
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate font-serif text-sm font-semibold ${
                          done ? 'text-stone-400 line-through' : isCur ? 'text-indigo-700' : 'text-stone-800'
                        }`}
                      >
                        {w.word}
                      </p>
                      <p className="truncate text-[11px] text-stone-400">
                        {tag}
                        {meaning ? ` · ${meaning}` : ''}
                      </p>
                    </div>
                    <span
                      className={`mt-0.5 shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                        isCur
                          ? 'bg-indigo-600 text-white'
                          : done
                            ? 'bg-stone-100 text-stone-400'
                            : 'bg-stone-100 text-stone-500'
                      }`}
                    >
                      {isCur ? '当前' : done ? '已背' : '待背'}
                    </span>
                  </div>
                )
              })}
            </div>

            <div
              className="border-t border-stone-100 px-4 pt-3"
              style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}
            >
              <button
                onClick={() => void handleEndPlan()}
                className="min-h-12 w-full rounded-xl border border-red-100 bg-red-50 text-sm font-semibold text-red-600 active:scale-[0.99]"
              >
                结束该环节
              </button>
              <p className="mt-1.5 text-center text-[10px] text-stone-400">
                手动结束当前背诵环节，之后可重新选定范围
              </p>
            </div>
          </aside>
        </div>
      ) : null}
    </>
  )
}

function GradeButton({
  label,
  hint,
  tone,
  onClick,
}: {
  label: string
  hint: string
  tone: 'red' | 'amber' | 'green'
  onClick: () => void
}) {
  const tones = {
    red: 'border-red-100 bg-red-50 text-red-600 hover:bg-red-100',
    amber: 'border-amber-100 bg-amber-50 text-amber-600 hover:bg-amber-100',
    green: 'border-emerald-100 bg-emerald-50 text-emerald-600 hover:bg-emerald-100',
  }
  return (
    <button
      onClick={onClick}
      className={`flex min-h-16 flex-col items-center justify-center rounded-xl border text-sm font-semibold transition active:scale-[0.98] ${tones[tone]}`}
    >
      {label}
      <span className="mt-0.5 text-[10px] font-normal opacity-70">{hint}</span>
    </button>
  )
}
