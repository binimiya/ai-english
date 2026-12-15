import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Camera,
  Check,
  FileText,
  ImagePlus,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  TriangleAlert,
  Upload,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card } from '../components/ui'
import { TagEditor } from '../components/TagEditor'
import { db, newSrsState } from '../db'
import { aiDefine, recognizeWithAi } from '../lib/ai'
import { cacheAudio, checkLocalApi, lookupWord, NEED_DEV } from '../lib/api'
import { compressImage } from '../lib/image'
import { extractCandidates, normalizeWord } from '../lib/parse'
import { ocrImage } from '../lib/ocr'
import { aiConfigured, useSettings } from '../lib/settings'
import { extractFileText, extractWordsFromText } from '../lib/textImport'
import type { WordSplitMode } from '../lib/textImport'
import type { DictResult } from '../types'

type Step = 'pick' | 'correct' | 'fetch' | 'save'
type LookupStatus = 'pending' | 'loading' | 'ok' | 'notfound' | 'error'

interface LookupEntry {
  status: LookupStatus
  data?: DictResult
  error?: string
}

interface PickedImage {
  id: string
  file: File
  url: string
}

const SAMPLE_TEXT = `1. abandon v. 放弃，抛弃
2. ability n. 能力，才能
3. absorb v. 吸收；理解
4. brilliant adj. 灿烂的；杰出的
5. cautious adj. 谨慎的
6. decline v. 下降；拒绝
7. efficient adj. 高效的
8. fragile adj. 脆弱的
9. hesitate v. 犹豫
10. reliable adj. 可靠的`

const AI_PRESETS = ['只识别绿色字体的单词', '只识别加粗的单词', '只识别方框里的单词', '识别所有英文单词']

export function ImportPage() {
  const navigate = useNavigate()
  const decks = useLiveQuery(() => db.decks.orderBy('createdAt').filter((d) => !d.deleted).toArray(), []) ?? []
  const ai = useSettings((s) => s.ai)
  const aiReady = aiConfigured(ai)

  const [step, setStep] = useState<Step>('pick')
  const [images, setImages] = useState<PickedImage[]>([])
  const [candidates, setCandidates] = useState<{ word: string; checked: boolean }[]>([])
  const [rawLines, setRawLines] = useState(0)
  const [aiUsed, setAiUsed] = useState(false)
  const [ocrBusy, setOcrBusy] = useState(false)
  const [ocrMsg, setOcrMsg] = useState('')
  const [ocrProgress, setOcrProgress] = useState(0)
  const [aiInstruction, setAiInstruction] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  const [aiMsg, setAiMsg] = useState('')
  const [aiProgress, setAiProgress] = useState(0)
  const [textDraft, setTextDraft] = useState('')
  const [textMode, setTextMode] = useState<WordSplitMode>('phrase')
  const [textBusy, setTextBusy] = useState(false)
  const [textMsg, setTextMsg] = useState('')
  const [addWord, setAddWord] = useState('')

  const [results, setResults] = useState<Record<string, LookupEntry>>({})
  const [existing, setExisting] = useState<Set<string>>(new Set())
  const [fetching, setFetching] = useState(false)
  const [aiFilling, setAiFilling] = useState(false)
  const [aiFillMsg, setAiFillMsg] = useState('')

  const [selectedDeck, setSelectedDeck] = useState<number | ''>('')
  const [newDeckName, setNewDeckName] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [updateExisting, setUpdateExisting] = useState(false)
  const [downloadAudio, setDownloadAudio] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saveProgress, setSaveProgress] = useState({ done: 0, total: 0 })
  const [saveSummary, setSaveSummary] = useState<{ saved: number; skipped: number; failed: number } | null>(null)

  const [apiOk, setApiOk] = useState<boolean | null>(null)
  useEffect(() => {
    void checkLocalApi().then(setApiOk)
  }, [])

  const checkedWords = useMemo(
    () => candidates.filter((c) => c.checked && c.word.trim()).map((c) => normalizeWord(c.word)),
    [candidates],
  )

  const okCount = useMemo(
    () => checkedWords.filter((w) => results[w]?.status === 'ok').length,
    [checkedWords, results],
  )
  const failCount = useMemo(
    () =>
      checkedWords.filter((w) => {
        const s = results[w]?.status
        return s === 'notfound' || s === 'error'
      }).length,
    [checkedWords, results],
  )
  const doneCount = useMemo(
    () =>
      Object.values(results).filter((r) => r.status === 'ok' || r.status === 'notfound' || r.status === 'error').length,
    [results],
  )

  const busy = ocrBusy || aiBusy
  const busyMsg = aiBusy ? aiMsg : ocrMsg
  const busyProgress = aiBusy ? aiProgress : ocrProgress
  const busyHint = aiBusy
    ? 'AI 正在读图，一张大约几秒到十几秒；照片越清晰越准。'
    : '首次识别会下载约 4MB 的英文识别模型，之后可离线使用。'

  const addFiles = (files: FileList | null) => {    if (!files) return
    const next: PickedImage[] = []
    for (const file of Array.from(files).slice(0, 6)) {
      if (!file.type.startsWith('image/')) continue
      next.push({ id: crypto.randomUUID(), file, url: URL.createObjectURL(file) })
    }
    setImages((prev) => [...prev, ...next].slice(0, 6))
  }

  const removeImage = (id: string) => {
    setImages((prev) => {
      const target = prev.find((i) => i.id === id)
      if (target) URL.revokeObjectURL(target.url)
      return prev.filter((i) => i.id !== id)
    })
  }

  const resetAll = () => {
    for (const img of images) URL.revokeObjectURL(img.url)
    setImages([])
    setCandidates([])
    setResults({})
    setExisting(new Set())
    setFetching(false)
    setSaveSummary(null)
    setSaveProgress({ done: 0, total: 0 })
    setSelectedDeck('')
    setNewDeckName('')
    setTags([])
    setAiUsed(false)
    setTextDraft('')
    setStep('pick')
  }

  const runOcr = async () => {
    if (!images.length) return
    setOcrBusy(true)
    setOcrProgress(0)
    try {
      const texts: string[] = []
      for (let i = 0; i < images.length; i += 1) {
        setOcrMsg(`压缩图片 ${i + 1}/${images.length}`)
        const blob = await compressImage(images[i].file)
        setOcrMsg(`识别文字 ${i + 1}/${images.length}`)
        const text = await ocrImage(blob, (p) => setOcrProgress(Math.round(p * 100)))
        texts.push(text)
      }
      const joined = texts.join('\n')
      setRawLines(joined.split(/\r?\n/).filter((l) => l.trim()).length)
      const found = extractCandidates(joined)
      if (!found.length) {
        window.alert('没有识别到英文单词，请换一张更清晰、正对镜头的照片')
        return
      }
      setCandidates(found.map((word) => ({ word, checked: true })))
      setAiUsed(false)
      setStep('correct')
    } catch (e) {
      window.alert(`识别失败：${e instanceof Error ? e.message : '未知错误'}`)
    } finally {
      setOcrBusy(false)
      setOcrMsg('')
    }
  }

  const runAi = async () => {
    if (!images.length || aiBusy) return
    setAiBusy(true)
    setAiProgress(0)
    setAiMsg('准备中')
    try {
      const blobs: Blob[] = []
      for (let i = 0; i < images.length; i += 1) {
        setAiMsg(`压缩图片 ${i + 1}/${images.length}`)
        blobs.push(await compressImage(images[i].file, 1800, 0.85))
      }
      const words = await recognizeWithAi(blobs, aiInstruction.trim(), ({ msg, progress }) => {
        setAiMsg(msg)
        setAiProgress(progress)
      })
      if (!words.length) {
        window.alert('AI 没有找到符合条件的单词。可以换个说法，比如「只识别绿色字体」，或者去掉限制再试。')
        return
      }
      setRawLines(words.length)
      setAiUsed(true)
      setCandidates(words.map((word) => ({ word, checked: true })))
      setStep('correct')
    } catch (e) {
      window.alert(e instanceof Error ? e.message : 'AI 识别失败')
    } finally {
      setAiBusy(false)
      setAiMsg('')
    }
  }

  const useSample = () => {
    setRawLines(SAMPLE_TEXT.split('\n').length)
    setCandidates(extractCandidates(SAMPLE_TEXT).map((word) => ({ word, checked: true })))
    setAiUsed(false)
    setStep('correct')
  }

  const startFromText = (text: string, mode: WordSplitMode = textMode): boolean => {
    const words = extractWordsFromText(text, mode)
    if (!words.length) return false
    setRawLines(text.split(/\r?\n/).filter((l) => l.trim()).length || 1)
    setCandidates(words.map((word) => ({ word, checked: true })))
    setAiUsed(false)
    setStep('correct')
    return true
  }

  const importTextFile = async (file: File) => {
    if (textBusy) return
    setTextBusy(true)
    setTextMsg(file.name.toLowerCase().endsWith('.pdf') ? '解析 PDF…' : '读取文件…')
    try {
      const text = await extractFileText(file)
      if (!startFromText(text)) {
        window.alert('文件里没有找到英文单词。PDF 若是扫描件（图片），请改用拍照识别。')
      }
    } catch (e) {
      window.alert(`导入失败：${e instanceof Error ? e.message : '无法读取文件'}`)
    } finally {
      setTextBusy(false)
      setTextMsg('')
    }
  }

  const lookupMany = async (list: string[]) => {
    if (!list.length) return
    setFetching(true)
    setResults((prev) => {
      const next = { ...prev }
      for (const w of list) next[w] = { status: 'pending' }
      return next
    })

    const rows = await db.words.where('word').anyOf(list).toArray()
    setExisting((prev) => new Set([...prev, ...rows.map((w) => w.word)]))

    let cursor = 0
    const worker = async () => {
      while (cursor < list.length) {
        const word = list[cursor]
        cursor += 1
        setResults((prev) => ({ ...prev, [word]: { status: 'loading' } }))
        try {
          const data = await lookupWord(word)
          setResults((prev) => ({ ...prev, [word]: { status: 'ok', data } }))
        } catch (e) {
          const msg = e instanceof Error ? e.message : '查询失败'
          const notfound = msg.includes('未找到')
          setResults((prev) => ({
            ...prev,
            [word]: { status: notfound ? 'notfound' : 'error', error: msg },
          }))
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, list.length) }, () => worker()))
    setFetching(false)
  }

  const startFetch = () => {
    if (apiOk === false) {
      window.alert(NEED_DEV)
      return
    }
    setStep('fetch')
    void lookupMany(checkedWords)
  }

  const retryFailed = () => {
    const failed = checkedWords.filter((w) => {
      const s = results[w]?.status
      return s === 'notfound' || s === 'error'
    })
    void lookupMany(failed)
  }

  const aiFillFailed = async () => {
    if (aiFilling) return
    const failed = checkedWords.filter((w) => {
      const s = results[w]?.status
      return s === 'notfound' || s === 'error'
    })
    if (!failed.length) return
    setAiFilling(true)
    let streak = 0
    try {
      for (let i = 0; i < failed.length; i += 1) {
        const word = failed[i]
        setAiFillMsg(`AI 补全 ${i + 1}/${failed.length}`)
        setResults((prev) => ({ ...prev, [word]: { status: 'loading' } }))
        try {
          const data = await aiDefine(word)
          streak = 0
          setResults((prev) => ({ ...prev, [word]: { status: 'ok', data } }))
        } catch (e) {
          const msg = e instanceof Error ? e.message : 'AI 查词失败'
          setResults((prev) => ({ ...prev, [word]: { status: 'notfound', error: msg } }))
          streak += 1
          if (streak >= 2) {
            window.alert(`AI 查词失败：${msg}`)
            break
          }
        }
      }
    } finally {
      setAiFilling(false)
      setAiFillMsg('')
    }
  }

  const saveAll = async () => {
    const okWords = checkedWords.filter((w) => results[w]?.status === 'ok')
    if (!okWords.length) return
    setSaving(true)
    setSaveProgress({ done: 0, total: okWords.length })
    try {
      let deckId: number | undefined = selectedDeck === '' ? undefined : selectedDeck
      if (newDeckName.trim()) {
        const name = newDeckName.trim()
        const found = (await db.decks.where('name').equals(name).toArray()).find((d) => !d.deleted)
        deckId = found?.id ?? (await db.decks.add({ name, createdAt: Date.now() }))
      }

      const rows = await db.words.where('word').anyOf(okWords).toArray()
      const existingMap = new Map(rows.map((w) => [w.word, w]))
      let saved = 0
      let skipped = 0
      let failed = 0
      let done = 0
      const now = Date.now()

      for (const word of okWords) {
        const data = results[word].data!
        const prev = existingMap.get(word)
        if (prev && !updateExisting) {
          skipped += 1
          done += 1
          setSaveProgress({ done, total: okWords.length })
          continue
        }
        try {
          let audioUk = prev?.audioUk
          let audioUs = prev?.audioUs
          if (downloadAudio) {
            if (!audioUk && data.audioUkUrl) audioUk = await cacheAudio(data.audioUkUrl)
            if (!audioUs && data.audioUsUrl) audioUs = await cacheAudio(data.audioUsUrl)
          }
          const content = {
            word,
            phoneticUk: data.phoneticUk,
            phoneticUs: data.phoneticUs,
            audioUkUrl: data.audioUkUrl,
            audioUsUrl: data.audioUsUrl,
            senses: data.senses,
            examples: data.examples,
            related: data.related,
            source: data.source,
            updatedAt: now,
            deleted: 0 as const,
          }
          if (prev) {
            await db.words.update(prev.id!, {
              ...content,
              audioUk,
              audioUs,
              deckIds: [...new Set([...prev.deckIds, ...(deckId ? [deckId] : [])])],
              tags: [...new Set([...prev.tags, ...tags])],
            })
          } else {
            await db.words.add({
              ...content,
              audioUk,
              audioUs,
              tags,
              deckIds: deckId ? [deckId] : [],
              createdAt: now,
              srs: newSrsState(),
            })
          }
          saved += 1
        } catch {
          failed += 1
        }
        done += 1
        setSaveProgress({ done, total: okWords.length })
      }
      setSaveSummary({ saved, skipped, failed })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <header className="flex items-center gap-3 px-1">
        {step !== 'pick' && !saving ? (
          <button
            onClick={() => {
              if (step === 'save') setStep('fetch')
              else if (step === 'fetch') setStep('correct')
              else setStep('pick')
            }}
            className="flex h-9 w-9 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100"
            aria-label="返回上一步"
          >
            <ArrowLeft size={18} />
          </button>
        ) : null}
        <div>
          <h1 className="text-2xl font-bold tracking-tight">拍照导入</h1>
          <p className="mt-0.5 text-xs text-stone-400">
            {step === 'pick' && '选择单词表照片，自动识别'}
            {step === 'correct' && '校对识别结果'}
            {step === 'fetch' && '自动查询释义、音标、发音、例句'}
            {step === 'save' && '选择词库并保存'}
          </p>
        </div>
      </header>

      {apiOk === false ? (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-700">
          <TriangleAlert size={15} className="mt-0.5 shrink-0" />
          查词需要在电脑端运行（npm run dev）。手机端用于查看和复习，不参与导入。
        </div>
      ) : null}

      {step === 'pick' ? (
        <div className="space-y-4">
          <Card className="p-4">
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white active:scale-[0.98]">
                <Camera size={17} />
                拍照
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    addFiles(e.target.files)
                    e.target.value = ''
                  }}
                />
              </label>
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 text-sm font-medium text-stone-600 active:scale-[0.98]">
                <ImagePlus size={17} />
                从相册选择
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    addFiles(e.target.files)
                    e.target.value = ''
                  }}
                />
              </label>
              <button
                onClick={useSample}
                className="ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm text-stone-500 hover:bg-stone-100"
              >
                <Sparkles size={15} />
                示例文本
              </button>
            </div>
            <p className="mt-3 text-xs leading-5 text-stone-400">
              建议正对书页、光线充足，一页一拍。识别只提取英文单词，后续会自动查词补全。
              也可以用一句话让 AI 只挑出绿色字体、加粗或方框里的词。
            </p>
          </Card>

          <Card className="space-y-3 p-4">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-stone-700">
              <FileText size={16} className="text-indigo-500" />
              文本 / 文档导入
              <span className="ml-auto text-[10px] font-normal text-stone-400">支持词组</span>
            </div>
            <textarea
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              rows={3}
              placeholder={
                textMode === 'phrase'
                  ? '粘贴内容，每行或逗号分隔一条，如：take off, give up, in order to'
                  : '粘贴单词，如：abandon ability absorb brilliant cautious decline'
              }
              className="w-full resize-y rounded-xl border border-stone-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-300"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { mode: 'phrase', label: '保留词组' },
                  { mode: 'words', label: '拆成单词' },
                ] as const
              ).map(({ mode, label }) => (
                <button
                  key={mode}
                  onClick={() => setTextMode(mode)}
                  className={`rounded-full border px-2.5 py-1 text-[11px] ${
                    textMode === mode
                      ? 'border-indigo-200 bg-indigo-50 text-indigo-600'
                      : 'border-stone-200 bg-white text-stone-500'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  if (!startFromText(textDraft)) {
                    window.alert('没有找到英文单词。请确认粘贴的是英文单词，用空格、逗号或换行隔开。')
                  }
                }}
                disabled={!textDraft.trim() || textBusy}
                className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 text-sm font-semibold text-white disabled:opacity-40"
              >
                <Sparkles size={15} />
                识别文本
              </button>
              <label
                className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-white px-4 text-sm font-medium text-stone-600 ${
                  textBusy ? 'opacity-50' : ''
                }`}
              >
                {textBusy ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                {textBusy ? textMsg : '选择文件'}
                <input
                  type="file"
                  accept=".txt,.md,.csv,.docx,.pdf,text/plain,application/pdf"
                  className="hidden"
                  disabled={textBusy}
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) void importTextFile(file)
                    e.target.value = ''
                  }}
                />
              </label>
            </div>
            <p className="text-[11px] leading-5 text-stone-400">
              {textMode === 'phrase'
                ? '每行 / 逗号分隔一条，条内空格保留为 1–6 个词的词组（如 take off、in order to）；超过 6 个词或全段只有空格时按单个单词拆。sb.、sth. 等缩写算 1 个词，/ 和 () 原样保留、不占词数。'
                : '所有内容按空格和标点拆成单个单词。'}
              支持 .txt / .md / .csv / .docx / .pdf；PDF 需是可选中文字的电子版，扫描件请用拍照。
            </p>
          </Card>

          {images.length ? (
            <div className="grid grid-cols-3 gap-2">
              {images.map((img) => (
                <div key={img.id} className="group relative aspect-[3/4] overflow-hidden rounded-xl border border-stone-200 bg-white">
                  <img src={img.url} alt="待识别" className="h-full w-full object-cover" />
                  <button
                    onClick={() => removeImage(img.id)}
                    className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/50 text-white"
                    aria-label="移除图片"
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          {images.length ? (
            <Card className="space-y-3 p-4">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-stone-700">
                <Bot size={16} className="text-indigo-500" />
                AI 精确识别
                <span className="ml-auto text-[10px] font-normal text-stone-400">可指定颜色、加粗等条件</span>
              </div>
              <input
                value={aiInstruction}
                onChange={(e) => setAiInstruction(e.target.value)}
                placeholder="识别要求，如：只识别绿色字体的单词（留空=全部）"
                className="w-full rounded-xl border border-stone-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-300"
              />
              <div className="flex flex-wrap gap-1.5">
                {AI_PRESETS.map((p) => (
                  <button
                    key={p}
                    onClick={() => setAiInstruction((prev) => (prev === p ? '' : p))}
                    className={`rounded-full border px-2.5 py-1 text-[11px] ${
                      aiInstruction === p
                        ? 'border-indigo-200 bg-indigo-50 text-indigo-600'
                        : 'border-stone-200 bg-white text-stone-500'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
              <button
                onClick={() => void runAi()}
                disabled={aiBusy || ocrBusy || !aiReady || apiOk === false}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-semibold text-white disabled:opacity-50"
              >
                {aiBusy ? <Loader2 size={16} className="animate-spin" /> : <Bot size={16} />}
                {aiBusy ? `${aiMsg}…` : `AI 识别 ${images.length} 张图片`}
              </button>
              {apiOk === false ? (
                <p className="text-[11px] leading-5 text-amber-600">AI 识别需要在电脑端运行（npm run dev），手机端只用于查看和复习。</p>
              ) : !aiReady ? (
                <p className="text-[11px] leading-5 text-amber-600">
                  还没配置 AI：到「设置 → AI 识别」填入智谱的免费 API Key（模型 GLM-4V-Flash 免费）。
                </p>
              ) : null}
            </Card>
          ) : null}

          {images.length ? (
            <button
              onClick={() => void runOcr()}
              disabled={busy}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white text-sm font-semibold text-stone-600 disabled:opacity-60"
            >
              {ocrBusy ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />}
              {ocrBusy ? `${ocrMsg}…` : `本地识别 ${images.length} 张（离线，不遵循条件）`}
            </button>
          ) : null}

          {busy ? (
            <div className="rounded-xl border border-stone-200 bg-white p-3">
              <div className="mb-1.5 flex justify-between text-xs text-stone-400">
                <span>{busyMsg}</span>
                <span>{busyProgress}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-stone-100">
                <div className="h-full bg-indigo-500 transition-all" style={{ width: `${busyProgress}%` }} />
              </div>
              <p className="mt-2 text-[11px] text-stone-400">{busyHint}</p>
            </div>
          ) : null}
        </div>
      ) : null}

      {step === 'correct' ? (
        <div className="space-y-4">
          <Card className="p-4">
            <div className="flex items-center justify-between">
              {aiUsed ? (
                <p className="text-sm text-stone-500">
                  AI 按「{aiInstruction || '全部英文单词'}」识别出{' '}
                  <span className="font-semibold text-stone-800">{candidates.length}</span> 个单词
                </p>
              ) : (
                <p className="text-sm text-stone-500">
                  共识别 {rawLines} 行，提取到 <span className="font-semibold text-stone-800">{checkedWords.length}</span>{' '}
                  个单词
                </p>
              )}
              <button
                onClick={() => setCandidates((prev) => prev.map((c) => ({ ...c, checked: true })))}
                className="text-xs text-indigo-600"
              >
                全选
              </button>
            </div>
            <div className="mt-3 max-h-[50dvh] space-y-1.5 overflow-y-auto pr-1">
              {candidates.map((c, i) => (
                <div key={`${c.word}-${i}`} className="flex items-center gap-2">
                  <button
                    onClick={() =>
                      setCandidates((prev) =>
                        prev.map((item, idx) => (idx === i ? { ...item, checked: !item.checked } : item)),
                      )
                    }
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                      c.checked ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-stone-300'
                    }`}
                    aria-label="选择单词"
                  >
                    {c.checked ? <Check size={13} /> : null}
                  </button>
                  <input
                    value={c.word}
                    onChange={(e) =>
                      setCandidates((prev) =>
                        prev.map((item, idx) => (idx === i ? { ...item, word: e.target.value } : item)),
                      )
                    }
                    className="flex-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-sm outline-none focus:border-indigo-300"
                  />
                  <button
                    onClick={() => setCandidates((prev) => prev.filter((_, idx) => idx !== i))}
                    className="rounded-lg p-1.5 text-stone-300 hover:bg-stone-100 hover:text-stone-500"
                    aria-label="移除"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <input
                value={addWord}
                onChange={(e) => setAddWord(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return
                  const w = normalizeWord(addWord)
                  if (w && !candidates.some((c) => c.word === w)) {
                    setCandidates((prev) => [...prev, { word: w, checked: true }])
                  }
                  setAddWord('')
                }}
                placeholder="漏词了？手动补充"
                className="flex-1 rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-indigo-300"
              />
              <button
                onClick={() => {
                  const w = normalizeWord(addWord)
                  if (w && !candidates.some((c) => c.word === w)) {
                    setCandidates((prev) => [...prev, { word: w, checked: true }])
                  }
                  setAddWord('')
                }}
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-stone-100 text-stone-500"
                aria-label="添加单词"
              >
                <Plus size={16} />
              </button>
            </div>
          </Card>

          <button
            onClick={startFetch}
            disabled={!checkedWords.length}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-semibold text-white disabled:opacity-40"
          >
            查询 {checkedWords.length} 个单词
            <ArrowRight size={16} />
          </button>
        </div>
      ) : null}

      {step === 'fetch' ? (
        <div className="space-y-4">
          <Card className="p-4">
            <div className="mb-2 flex items-center justify-between text-sm">
              <span className="text-stone-500">
                已完成 {doneCount} / {checkedWords.length}
              </span>
              <span className="text-xs text-stone-400">
                成功 {okCount} · 已有 {checkedWords.filter((w) => existing.has(w)).length}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-stone-100">
              <div
                className="h-full bg-indigo-500 transition-all"
                style={{ width: `${(doneCount / Math.max(checkedWords.length, 1)) * 100}%` }}
              />
            </div>
            <div className="mt-3 max-h-[50dvh] space-y-1 overflow-y-auto pr-1">
              {checkedWords.map((w) => {
                const r = results[w]
                return (
                  <div key={w} className="flex items-center gap-2 rounded-lg px-1 py-1.5 text-sm">
                    <span className="w-6 shrink-0">
                      <StatusIcon status={r?.status ?? 'pending'} />
                    </span>
                    <span className="w-28 shrink-0 truncate font-serif text-stone-700">{w}</span>
                    <span className="min-w-0 flex-1 truncate text-xs text-stone-400">
                      {r?.status === 'ok'
                        ? `${r.data?.source ?? ''} · ${r.data?.senses[0]?.pos ?? ''} ${r.data?.senses[0]?.means.join('；') ?? ''}`
                        : r?.status === 'loading'
                          ? '查询中…'
                          : r?.status === 'notfound'
                            ? '未找到'
                            : r?.status === 'error'
                              ? r.error
                              : ''}
                    </span>
                    {existing.has(w) ? (
                      <span className="shrink-0 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-600">已存在</span>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </Card>

          {aiReady && failCount > 0 ? (
            <button
              onClick={() => void aiFillFailed()}
              disabled={fetching || aiFilling}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 text-sm font-medium text-indigo-600 disabled:opacity-50"
            >
              {aiFilling ? <Loader2 size={15} className="animate-spin" /> : <Bot size={15} />}
              {aiFilling ? aiFillMsg : `AI 补全未找到的 ${failCount} 个词`}
            </button>
          ) : null}

          <div className="flex gap-2">
            <button
              onClick={retryFailed}
              disabled={fetching || aiFilling}
              className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white text-sm font-medium text-stone-600 disabled:opacity-40"
            >
              <RefreshCw size={15} />
              重试失败
            </button>
            <button
              onClick={() => setStep('save')}
              disabled={fetching || aiFilling || !okCount}
              className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-semibold text-white disabled:opacity-40"
            >
              下一步
              <ArrowRight size={15} />
            </button>
          </div>
        </div>
      ) : null}

      {step === 'save' ? (
        <div className="space-y-4">
          {saveSummary ? (
            <Card className="p-6 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                <Check size={22} />
              </div>
              <p className="mt-3 font-semibold text-stone-800">保存完成</p>
              <p className="mt-1 text-sm text-stone-500">
                新增 {saveSummary.saved} 个
                {saveSummary.skipped ? `，跳过已存在 ${saveSummary.skipped} 个` : ''}
                {saveSummary.failed ? `，失败 ${saveSummary.failed} 个` : ''}
              </p>
              <div className="mt-5 flex gap-2">
                <button
                  onClick={resetAll}
                  className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-stone-200 bg-white text-sm font-medium text-stone-600"
                >
                  再导入一批
                </button>
                <button
                  onClick={() => navigate('/library')}
                  className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-indigo-600 text-sm font-semibold text-white"
                >
                  查看词库
                </button>
              </div>
            </Card>
          ) : (
            <>
              <Card className="space-y-4 p-4">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-stone-600">加入词库</label>
                  <select
                    value={selectedDeck}
                    onChange={(e) => setSelectedDeck(e.target.value === '' ? '' : Number(e.target.value))}
                    className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-300"
                  >
                    <option value="">不归类</option>
                    {decks.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <input
                    value={newDeckName}
                    onChange={(e) => setNewDeckName(e.target.value)}
                    placeholder="或新建词库，如：Unit 5（优先生效）"
                    className="mt-2 w-full rounded-xl border border-stone-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-300"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-medium text-stone-600">标签</label>
                  <TagEditor value={tags} onChange={setTags} />
                </div>

                <label className="flex items-center gap-2 text-sm text-stone-600">
                  <input
                    type="checkbox"
                    checked={updateExisting}
                    onChange={(e) => setUpdateExisting(e.target.checked)}
                    className="h-4 w-4 accent-indigo-600"
                  />
                  更新已存在的单词（保留复习进度）
                </label>
                <label className="flex items-center gap-2 text-sm text-stone-600">
                  <input
                    type="checkbox"
                    checked={downloadAudio}
                    onChange={(e) => setDownloadAudio(e.target.checked)}
                    className="h-4 w-4 accent-indigo-600"
                  />
                  缓存英美发音到本地（第一次会慢一些）
                </label>
              </Card>

              <div className="rounded-xl border border-stone-200 bg-white p-4 text-sm text-stone-500">
                <div className="flex justify-between">
                  <span>将保存</span>
                  <span className="font-semibold text-stone-800">{okCount} 个单词</span>
                </div>
                <div className="mt-1 flex justify-between">
                  <span>已存在</span>
                  <span>{checkedWords.filter((w) => existing.has(w)).length} 个</span>
                </div>
              </div>

              <button
                onClick={() => void saveAll()}
                disabled={saving || !okCount}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-semibold text-white disabled:opacity-50"
              >
                {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
                {saving ? `保存中 ${saveProgress.done}/${saveProgress.total}` : '保存到词库'}
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}

function StatusIcon({ status }: { status: LookupStatus }) {
  if (status === 'loading' || status === 'pending') {
    return <Loader2 size={14} className="animate-spin text-stone-300" />
  }
  if (status === 'ok') return <Check size={14} className="text-emerald-500" />
  if (status === 'notfound') return <X size={14} className="text-stone-300" />
  return <TriangleAlert size={14} className="text-red-400" />
}
