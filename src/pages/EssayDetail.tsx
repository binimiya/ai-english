import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, Loader2, Sparkles, Square, StickyNote, Trash2, Volume2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Modal } from '../components/Modal'
import { PatternItem } from '../components/PatternItem'
import { Card } from '../components/ui'
import { db } from '../db'
import { aiEssayPatterns, aiEssayPhrases, aiTranslateEssay } from '../lib/ai'
import { autoSync } from '../lib/cloud'
import { lookupWord } from '../lib/api'
import { paragraphsToText, splitWithPhrases, toParagraphs } from '../lib/essay'
import { PATTERN_CATEGORIES, patternCategory } from '../lib/patternCategory'
import { remoteAudioUrl, speakText } from '../lib/pronounce'
import { aiConfigured, useSettings } from '../lib/settings'

type Tab = 'read' | 'edit'

interface AiState {
  busy: boolean
  msg?: string
  err?: string
}

export function EssayDetail() {
  const { id } = useParams()
  const essayId = Number(id)
  const navigate = useNavigate()
  const location = useLocation()
  const settings = useSettings()
  const record = useLiveQuery(async () => ({ essay: await db.essays.get(essayId) }), [essayId])
  const essay = record?.essay

  const [tab, setTab] = useState<Tab>('read')
  const [phraseState, setPhraseState] = useState<AiState>({ busy: false })
  const [transState, setTransState] = useState<AiState>({ busy: false })
  const [patternState, setPatternState] = useState<AiState>({ busy: false })
  const [activePhrase, setActivePhrase] = useState<{ w: string; zh?: string } | null>(null)
  const [speaking, setSpeaking] = useState<number | null>(null)
  const stopRef = useRef<(() => void) | null>(null)

  const [editTitle, setEditTitle] = useState('')
  const [editContent, setEditContent] = useState('')
  const [editTranslation, setEditTranslation] = useState('')
  const [editNote, setEditNote] = useState('')

  const created = Boolean((location.state as { created?: boolean } | null)?.created)
  const aiReady = aiConfigured(settings.ai)
  const autoRan = useRef(false)

  useEffect(() => {
    return () => {
      stopRef.current?.()
      stopRef.current = null
    }
  }, [])

  const extractPhrases = async () => {
    if (!essay || phraseState.busy) return
    if (!aiReady) {
      setPhraseState({ busy: false, err: '请先在「设置 → AI 识别」配置免费 Key' })
      return
    }
    setPhraseState({ busy: true, msg: '正在标注重点词组…' })
    try {
      const phrases = await aiEssayPhrases(essay.content)
      if (!phrases.length) throw new Error('AI 没有找到合适的词组')
      await db.essays.update(essay.id!, { phrases, updatedAt: Date.now() })
      void autoSync()
      setPhraseState({ busy: false, msg: `已标注 ${phrases.length} 个词组` })
    } catch (e) {
      setPhraseState({ busy: false, err: e instanceof Error ? e.message : '标注失败' })
    }
  }

  const generateTranslation = async () => {
    if (!essay || transState.busy) return
    if (!aiReady) {
      setTransState({ busy: false, err: '请先在「设置 → AI 识别」配置免费 Key' })
      return
    }
    setTransState({ busy: true, msg: '正在生成译文…' })
    try {
      const translation = await aiTranslateEssay(essay.content)
      await db.essays.update(essay.id!, { translation, updatedAt: Date.now() })
      void autoSync()
      setTransState({ busy: false, msg: '译文已生成' })
    } catch (e) {
      setTransState({ busy: false, err: e instanceof Error ? e.message : '生成失败' })
    }
  }

  const extractPatterns = async () => {
    if (!essay || patternState.busy) return
    if (!aiReady) {
      setPatternState({ busy: false, err: '请先在「设置 → AI 识别」配置免费 Key' })
      return
    }
    setPatternState({ busy: true, msg: '正在筛选万能句…' })
    try {
      const patterns = await aiEssayPatterns(essay.content)
      if (!patterns.length) throw new Error('AI 没有找到合适的万能句')
      await db.essays.update(essay.id!, { patterns, updatedAt: Date.now() })
      void autoSync()
      setPatternState({ busy: false, msg: `已提取 ${patterns.length} 个万能句` })
    } catch (e) {
      setPatternState({ busy: false, err: e instanceof Error ? e.message : '提取失败' })
    }
  }

  useEffect(() => {
    if (!essay || autoRan.current) return
    autoRan.current = true
    if (!created || !aiReady) return
    if (!essay.phrases.length) void extractPhrases()
    if (!essay.translation) void generateTranslation()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [essay])

  const openEdit = () => {
    if (!essay) return
    setEditTitle(essay.title)
    setEditContent(essay.content)
    setEditTranslation(essay.translation ?? '')
    setEditNote(essay.note ?? '')
    setTab('edit')
  }

  const saveEdit = async () => {
    if (!essay) return
    const paras = toParagraphs(editContent)
    if (!paras.length) {
      window.alert('正文不能为空')
      return
    }
    const transParas = toParagraphs(editTranslation)
    const content = paragraphsToText(paras)
    const keptPatterns = essay.patterns ?? []
    await db.essays.update(essay.id!, {
      title: editTitle.trim() || essay.title,
      content,
      translation: transParas.length ? paragraphsToText(transParas) : '',
      note: editNote.trim() || undefined,
      patterns: keptPatterns,
      updatedAt: Date.now(),
    })
    void autoSync()
    setTab('read')
  }

  const removeEssay = async () => {
    if (!essay) return
    if (!window.confirm('删除这篇作文？删除后不可恢复。')) return
    await db.essays.update(essay.id!, { deleted: 1, updatedAt: Date.now() })
    void autoSync()
    navigate('/essays')
  }

  const speakParagraph = (i: number, text: string) => {
    if (!('speechSynthesis' in window)) return
    if (speaking === i) {
      stopRef.current?.()
      stopRef.current = null
      setSpeaking(null)
      return
    }
    stopRef.current?.()
    setSpeaking(i)
    stopRef.current = speakText(text, settings.accent, {
      rate: 0.95,
      onend: () => setSpeaking(null),
    })
  }

  if (!record) return null
  if (!essay || essay.deleted) {
    return (
      <div className="space-y-4">
        <header className="flex items-center gap-3 px-1">
          <button
            onClick={() => navigate('/essays')}
            className="flex h-9 w-9 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100"
            aria-label="返回"
          >
            <ArrowLeft size={18} />
          </button>
          <h1 className="text-xl font-bold">作文不存在或已删除</h1>
        </header>
      </div>
    )
  }

  const paragraphs = toParagraphs(essay.content)
  const transParas = toParagraphs(essay.translation ?? '')
  const patterns = essay.patterns ?? []
  const patternBuckets = new Map<string, typeof patterns>()
  for (const p of patterns) {
    const c = patternCategory(p) ?? '其他'
    const list = patternBuckets.get(c)
    if (list) list.push(p)
    else patternBuckets.set(c, [p])
  }
  const patternGroups = [...PATTERN_CATEGORIES, '其他']
    .filter((c) => patternBuckets.has(c))
    .map((c) => ({ category: c, items: patternBuckets.get(c)! }))

  return (
    <div className="space-y-4">
      <header className="flex items-center gap-3 px-1">
        <button
          onClick={() => navigate('/essays')}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100"
          aria-label="返回"
        >
          <ArrowLeft size={18} />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-bold tracking-tight">{essay.title}</h1>
          <p className="text-xs text-stone-400">
            {new Date(essay.createdAt).toLocaleDateString('zh-CN')} · {paragraphs.length} 段
          </p>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1 text-sm font-medium">
        <button
          onClick={() => setTab('read')}
          className={`rounded-lg py-2 transition ${
            tab === 'read' ? 'bg-white text-indigo-600 shadow-sm' : 'text-stone-500'
          }`}
        >
          阅读
        </button>
        <button
          onClick={openEdit}
          className={`rounded-lg py-2 transition ${
            tab === 'edit' ? 'bg-white text-indigo-600 shadow-sm' : 'text-stone-500'
          }`}
        >
          修改
        </button>
      </div>

      {tab === 'read' && essay.note ? (
        <Card className="border-amber-200/70 bg-amber-50/70 px-4 py-3">
          <p className="flex items-start gap-2 text-xs leading-5 text-amber-700">
            <StickyNote size={14} className="mt-0.5 shrink-0" />
            <span className="whitespace-pre-line">{essay.note}</span>
          </p>
        </Card>
      ) : null}

      {tab === 'read' ? (
        <div className="space-y-4">
          <Card className="flex items-center justify-between gap-2 px-3.5 py-2.5">
            <p className="min-w-0 text-xs leading-5 text-stone-400">
              {essay.phrases.length
                ? `已标注 ${essay.phrases.length} 个重点词组，点击词组查看含义和发音`
                : '还没有标注重点词组。'}
              {!aiReady ? '（配置 AI Key 后可自动标注）' : ''}
            </p>
            <button
              onClick={() => void extractPhrases()}
              disabled={phraseState.busy}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-medium text-indigo-600 disabled:opacity-50"
            >
              {phraseState.busy ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
              {essay.phrases.length ? '重新标注' : 'AI 标注'}
            </button>
          </Card>
          {phraseState.err ? <p className="px-1 text-xs text-red-500">{phraseState.err}</p> : null}

          <Card className="p-5">
            {paragraphs.map((p, i) => (
              <div key={i} className={i ? 'mt-5' : ''}>
                <div className="mb-1 flex justify-end">
                  <button
                    onClick={() => speakParagraph(i, p)}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                      speaking === i
                        ? 'border-indigo-200 bg-indigo-50 text-indigo-600'
                        : 'border-stone-200 bg-white text-stone-400 hover:bg-stone-50'
                    }`}
                  >
                    {speaking === i ? <Square size={11} /> : <Volume2 size={12} />}
                    {speaking === i ? '停止' : `朗读第 ${i + 1} 段`}
                  </button>
                </div>
                <p className="whitespace-pre-line text-[15px] leading-7 text-stone-700">
                  {splitWithPhrases(p, essay.phrases).map((seg, j) =>
                    seg.phrase ? (
                      <button
                        key={j}
                        onClick={() => setActivePhrase({ w: seg.phrase!, zh: seg.zh })}
                        className="rounded bg-indigo-50 px-0.5 font-medium text-indigo-700 underline decoration-indigo-300 decoration-dotted underline-offset-2"
                        title="查看含义和发音"
                      >
                        {seg.text}
                      </button>
                    ) : (
                      <span key={j}>{seg.text}</span>
                    ),
                  )}
                </p>
              </div>
            ))}
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-stone-500">译文</h2>
              <button
                onClick={() => void generateTranslation()}
                disabled={transState.busy}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-medium text-indigo-600 disabled:opacity-50"
              >
                {transState.busy ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                {essay.translation ? '重新生成' : 'AI 生成译文'}
              </button>
            </div>
            {transState.err ? <p className="mt-2 text-xs text-red-500">{transState.err}</p> : null}
            {transParas.length ? (
              <div className="mt-2 space-y-3">
                {transParas.map((p, i) => (
                  <p key={i} className="text-sm leading-7 text-stone-500">
                    {p}
                  </p>
                ))}
              </div>
            ) : transState.busy ? (
              <p className="mt-2 text-xs text-stone-400">正在生成译文…</p>
            ) : (
              <p className="mt-2 text-xs leading-5 text-stone-400">
                暂无译文。配置 AI 后可自动生成；也可以在「修改」里手动粘贴译文。
              </p>
            )}
          </Card>

          <Card className="p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-stone-500">万能句</h2>
                <p className="mt-0.5 text-[11px] leading-5 text-stone-400">
                  按《万能句子总库》分类（开头 / 过渡 / 顺承 / 逻辑词 / 论据 / 论点 / 结尾 / 应用文），标注等级、槽位和写作风险
                </p>
              </div>
              <button
                onClick={() => void extractPatterns()}
                disabled={patternState.busy}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-medium text-indigo-600 disabled:opacity-50"
              >
                {patternState.busy ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                {patterns.length ? '重新提取' : 'AI 提取'}
              </button>
            </div>
            {patternState.err ? <p className="mt-2 text-xs text-red-500">{patternState.err}</p> : null}
            {patternState.msg ? <p className="mt-2 text-xs text-indigo-500">{patternState.msg}</p> : null}
            {patterns.length ? (
              <div className="mt-3 space-y-3">
                {patternGroups.map(({ category, items }) => (
                  <div key={category} className="space-y-2">
                    <h3 className="text-[11px] font-semibold tracking-wide text-stone-400">
                      {category} · {items.length} 句
                    </h3>
                    {items.map((p, i) => (
                      <PatternItem
                        key={`${category}-${i}-${p.en.slice(0, 20)}`}
                        pattern={p}
                        accent={settings.accent}
                      />
                    ))}
                  </div>
                ))}
              </div>
            ) : patternState.busy ? (
              <p className="mt-2 text-xs text-stone-400">正在筛选万能句…</p>
            ) : (
              <p className="mt-2 text-xs leading-5 text-stone-400">
                还没有万能句。点「AI 提取」（需配置 Key，电脑端运行），会按总库分类（开头 / 过渡 / 顺承 / 逻辑词 / 论据 / 论点 / 结尾 / 应用文）挖槽，提取可跨话题套用的语法外壳。
              </p>
            )}
          </Card>
        </div>
      ) : (
        <div className="space-y-3">
          <Card className="space-y-3 p-4">
            <label className="block text-xs font-medium text-stone-500">
              标题
              <input
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-200 px-3.5 py-2.5 text-sm font-normal outline-none focus:border-indigo-300"
              />
            </label>
            <label className="block text-xs font-medium text-stone-500">
              正文（空行分段）
              <textarea
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
                rows={12}
                className="mt-1 w-full resize-y rounded-xl border border-stone-200 px-3.5 py-2.5 text-sm font-normal leading-6 outline-none focus:border-indigo-300"
              />
            </label>
            <label className="block text-xs font-medium text-stone-500">
              译文（可留空，空行分段）
              <textarea
                value={editTranslation}
                onChange={(e) => setEditTranslation(e.target.value)}
                rows={6}
                className="mt-1 w-full resize-y rounded-xl border border-stone-200 px-3.5 py-2.5 text-sm font-normal leading-6 outline-none focus:border-indigo-300"
              />
            </label>
            <label className="block text-xs font-medium text-stone-500">
              备注（可留空，例如好句摘抄、写作思路）
              <textarea
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                rows={3}
                maxLength={500}
                placeholder="写给自己的备注…"
                className="mt-1 w-full resize-y rounded-xl border border-stone-200 px-3.5 py-2.5 text-sm font-normal leading-6 outline-none focus:border-indigo-300"
              />
            </label>
            <p className="text-[11px] leading-5 text-stone-400">
              改动正文后，已标注的重点词组和万能句不会自动删除；需要更新时可在阅读页点「重新标注」或「重新提取」。
            </p>
            <button
              onClick={() => void saveEdit()}
              className="min-h-12 w-full rounded-xl bg-indigo-600 text-sm font-semibold text-white shadow-sm active:scale-[0.99]"
            >
              保存修改
            </button>
          </Card>
          <button
            onClick={() => void removeEssay()}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-red-100 bg-red-50 text-sm font-medium text-red-600"
          >
            <Trash2 size={15} />
            删除这篇作文
          </button>
        </div>
      )}

      {activePhrase ? (
        <PhraseModal
          phrase={activePhrase}
          accent={settings.accent}
          onClose={() => setActivePhrase(null)}
        />
      ) : null}
    </div>
  )
}

function PhraseModal({
  phrase,
  accent,
  onClose,
}: {
  phrase: { w: string; zh?: string }
  accent: 'us' | 'uk'
  onClose: () => void
}) {
  const [zh, setZh] = useState(phrase.zh ?? '')
  const [loading, setLoading] = useState(false)
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    if (phrase.zh) return
    let cancelled = false
    setLoading(true)
    lookupWord(phrase.w)
      .then((d) => {
        if (cancelled) return
        const meaning = d.senses
          .map((s) => `${s.pos ? `${s.pos} ` : ''}${s.means.join('；')}`)
          .join(' / ')
        setZh(meaning || '未收录释义')
      })
      .catch(() => {
        if (!cancelled) setZh('未收录释义')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [phrase])

  const play = () => {
    setPlaying(true)
    const audio = new Audio(remoteAudioUrl(phrase.w, accent))
    audio.onended = () => setPlaying(false)
    audio.onerror = () => {
      setPlaying(false)
      speakText(phrase.w, accent)
    }
    void audio.play().catch(() => {
      setPlaying(false)
      speakText(phrase.w, accent)
    })
  }

  return (
    <Modal title="重点词组" onClose={onClose}>
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 font-serif text-2xl font-bold text-stone-800">{phrase.w}</p>
          <button
            onClick={play}
            className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition ${
              playing ? 'border-indigo-200 bg-indigo-50 text-indigo-600' : 'border-stone-200 bg-white text-stone-600'
            }`}
          >
            <Volume2 size={15} className={playing ? 'animate-pulse' : ''} />
            {accent === 'uk' ? '英音' : '美音'}
          </button>
        </div>
        <div className="rounded-xl bg-stone-50 px-3.5 py-3 text-sm leading-6 text-stone-600">
          {loading ? '查询释义中…' : zh || '未收录释义'}
        </div>
        <p className="text-[11px] leading-5 text-stone-400">
          释义来自 AI 标注或词典兜底，仅帮助理解原文。
        </p>
      </div>
    </Modal>
  )
}
