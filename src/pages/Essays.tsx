import { useLiveQuery } from 'dexie-react-hooks'
import { BookOpen, Camera, Check, Eraser, FileText, Loader2, Plus, Sparkles, StickyNote, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BatchNoteModal, type BatchNoteMode } from '../components/BatchNoteModal'
import { PatternLibrary } from '../components/PatternLibrary'
import { Button, Card } from '../components/ui'
import { db } from '../db'
import { aiCleanEssay, aiEssayPatterns } from '../lib/ai'
import { autoSync } from '../lib/cloud'
import { stripAnnotations, toParagraphs } from '../lib/essay'
import { compressImage } from '../lib/image'
import { ocrImage } from '../lib/ocr'
import { aiConfigured, useSettings } from '../lib/settings'
import { extractFileText } from '../lib/textImport'

function fmtDate(t: number): string {
  return new Date(t).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
}

export function Essays() {
  const navigate = useNavigate()
  const settings = useSettings()
  const aiReady = aiConfigured(settings.ai)
  const essays = useLiveQuery(
    () => db.essays.orderBy('createdAt').reverse().filter((e) => !e.deleted).toArray(),
    [],
  )

  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [cleanBusy, setCleanBusy] = useState<'local' | 'ai' | null>(null)
  const [cleanMsg, setCleanMsg] = useState<string | null>(null)
  const [cleanErr, setCleanErr] = useState<string | null>(null)
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [showNote, setShowNote] = useState(false)
  const [extractBusy, setExtractBusy] = useState(false)
  const [extractMsg, setExtractMsg] = useState<string | null>(null)
  const [extractErr, setExtractErr] = useState<string | null>(null)

  const fileRef = useRef<HTMLInputElement | null>(null)
  const imageRef = useRef<HTMLInputElement | null>(null)

  const cleanLocal = () => {
    if (cleanBusy) return
    const cleaned = stripAnnotations(draft)
    if (!cleaned) {
      setCleanErr('没有识别到英文原文，请检查内容或改用 AI 提取')
      return
    }
    setDraft(cleaned)
    setCleanErr(null)
    setCleanMsg('已清理中文注释，请检查后再保存')
  }

  const cleanAi = async () => {
    if (cleanBusy) return
    if (!aiReady) {
      setCleanErr('请先在「设置 → AI 识别」配置免费 Key')
      return
    }
    setCleanBusy('ai')
    setCleanErr(null)
    setCleanMsg('AI 正在提取原文…')
    try {
      const cleaned = await aiCleanEssay(draft)
      setDraft(cleaned)
      setCleanMsg('已用 AI 提取原文，请检查后再保存')
    } catch (e) {
      setCleanMsg(null)
      setCleanErr(e instanceof Error ? e.message : '提取失败')
    } finally {
      setCleanBusy(null)
    }
  }

  const appendText = (text: string) => {
    const clean = text.replace(/\r\n?/g, '\n').trim()
    if (!clean) return
    setDraft((prev) => (prev.trim() ? `${prev.replace(/\s+$/, '')}\n\n${clean}` : clean))
  }

  const importFile = async (file: File) => {
    if (busy) return
    setBusy('读取文件…')
    try {
      appendText(await extractFileText(file))
    } catch (e) {
      window.alert(`读取失败：${e instanceof Error ? e.message : '无法读取文件'}`)
    } finally {
      setBusy(null)
    }
  }

  const runOcr = async (files: File[]) => {
    if (busy || !files.length) return
    try {
      for (let i = 0; i < files.length; i += 1) {
        setBusy(`识别图片 ${i + 1}/${files.length}…`)
        const blob = await compressImage(files[i])
        const text = await ocrImage(blob, (p) => setBusy(`识别图片 ${i + 1}/${files.length} ${Math.round(p * 100)}%`))
        appendText(text)
      }
    } finally {
      setBusy(null)
    }
  }

  const save = async () => {
    const paras = toParagraphs(draft)
    if (!paras.length) {
      window.alert('还没有作文内容：粘贴文本、导入文件或拍照识别后再保存')
      return
    }
    setSaving(true)
    try {
      const now = Date.now()
      const id = await db.essays.add({
        title: title.trim() || `作文 ${fmtDate(now)}`,
        content: paras.join('\n\n'),
        phrases: [],
        createdAt: now,
        updatedAt: now,
      })
      // 已登录时立即后台同步，手机端导入的作文不用再手动点「立即同步」
      void autoSync()
      navigate(`/essays/${id}`, { state: { created: true } })
    } finally {
      setSaving(false)
    }
  }

  const resetForm = () => {
    setCreating(false)
    setTitle('')
    setDraft('')
    setBusy(null)
    setCleanBusy(null)
    setCleanMsg(null)
    setCleanErr(null)
  }

  const clearSelection = () => {
    setSelectMode(false)
    setSelected(new Set())
  }

  const toggleSelect = (id: number) => {
    if (extractBusy) return
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const applyBatchNote = async (mode: BatchNoteMode, text: string) => {
    const ids = [...selected]
    if (!ids.length) return
    const now = Date.now()
    await db.transaction('rw', db.essays, async () => {
      for (const id of ids) {
        const e = await db.essays.get(id)
        if (!e) continue
        const next =
          mode === 'clear'
            ? undefined
            : mode === 'replace'
              ? text
              : e.note?.trim()
                ? `${e.note.trim()}\n${text}`
                : text
        await db.essays.update(id, { note: next, updatedAt: now })
      }
    })
    setShowNote(false)
    clearSelection()
  }

  const batchDelete = async () => {
    const ids = [...selected]
    if (!ids.length) return
    if (!window.confirm(`删除选中的 ${ids.length} 篇作文？删除后不可恢复。`)) return
    const now = Date.now()
    await db.transaction('rw', db.essays, async () => {
      for (const id of ids) await db.essays.update(id, { deleted: 1, updatedAt: now })
    })
    void autoSync()
    clearSelection()
  }

  const batchExtractPatterns = async () => {
    if (extractBusy) return
    const ids = [...selected]
    if (!ids.length) return
    if (!aiReady) {
      setExtractMsg(null)
      setExtractErr('请先在「设置 → AI 识别」配置免费 Key（需在电脑端运行）')
      return
    }
    setExtractBusy(true)
    setExtractErr(null)
    setExtractMsg(`准备提取 ${ids.length} 篇作文…`)
    const retryIds: number[] = []
    let ok = 0
    let total = 0
    let failed = 0
    let empty = 0
    let firstError = ''
    try {
      for (let i = 0; i < ids.length; i += 1) {
        const id = ids[i]
        const e = await db.essays.get(id)
        if (!e || e.deleted) continue
        setExtractMsg(`正在提取 ${i + 1}/${ids.length}：《${e.title}》…`)
        try {
          const patterns = await aiEssayPatterns(e.content)
          if (patterns.length) {
            await db.essays.update(id, { patterns, updatedAt: Date.now() })
            ok += 1
            total += patterns.length
          } else {
            empty += 1
            retryIds.push(id)
          }
        } catch (err) {
          failed += 1
          retryIds.push(id)
          if (!firstError) firstError = err instanceof Error ? err.message : '提取失败'
        }
      }
      if (retryIds.length) {
        setSelected(new Set(retryIds))
        setExtractMsg(null)
        const parts = [`已完成 ${ok} 篇，共提取 ${total} 个万能句`]
        if (empty) parts.push(`${empty} 篇未提取到符合标准的句子`)
        if (failed) parts.push(`${failed} 篇失败${firstError ? `（${firstError}）` : ''}`)
        setExtractErr(`${parts.join('；')}。未完成的作文已保留选中，可再次点击提取。`)
      } else {
        setExtractMsg(`已为 ${ok} 篇作文提取 ${total} 个万能句`)
        clearSelection()
      }
    } finally {
      setExtractBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between px-1">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">作文本</h1>
          <p className="mt-1 text-sm text-stone-400">收录英语作文，标注重点词组，逐段朗读</p>
        </div>
        {creating ? (
          <button
            onClick={resetForm}
            className="flex h-9 w-9 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100"
            aria-label="取消新建"
          >
            <X size={18} />
          </button>
        ) : selectMode ? (
          <button
            onClick={clearSelection}
            className="flex h-9 w-9 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100"
            aria-label="退出多选"
          >
            <X size={18} />
          </button>
        ) : (
          <div className="flex items-center gap-1.5">
            {essays?.length ? (
              <button
                onClick={() => setSelectMode(true)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 text-sm font-medium text-stone-600 shadow-sm"
              >
                <Check size={15} />
                多选
              </button>
            ) : null}
            <button
              onClick={() => setCreating(true)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-sm font-semibold text-white shadow-sm active:scale-[0.98]"
            >
              <Plus size={16} />
              新建
            </button>
          </div>
        )}
      </header>

      {extractBusy || extractMsg || extractErr ? (
        <div
          className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs leading-5 ${
            extractErr
              ? 'border-red-100 bg-red-50 text-red-600'
              : 'border-indigo-100 bg-indigo-50 text-indigo-600'
          }`}
        >
          {extractBusy ? (
            <Loader2 size={14} className="mt-0.5 shrink-0 animate-spin" />
          ) : (
            <Sparkles size={14} className="mt-0.5 shrink-0" />
          )}
          <span className="min-w-0">{extractErr ?? extractMsg}</span>
        </div>
      ) : null}

      {!creating ? <PatternLibrary accent={settings.accent} /> : null}

      {creating ? (
        <Card className="space-y-3 p-4">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="作文标题（可留空）"
            className="w-full rounded-xl border border-stone-200 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-300"
          />
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={'粘贴英语作文，空行分段，例如：\n\n第一段……\n\n第二段……'}
            rows={10}
            className="w-full resize-y rounded-xl border border-stone-200 px-3.5 py-2.5 text-sm leading-6 outline-none focus:border-indigo-300"
          />
          <p className="text-xs leading-5 text-stone-400">
            段落按空行划分：普通换行在同一段内保留。支持直接粘贴、导入文件，或用拍照识别。
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => fileRef.current?.click()}
              disabled={!!busy}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white text-sm font-medium text-stone-600 disabled:opacity-50"
            >
              <FileText size={15} />
              导入文件
            </button>
            <button
              onClick={() => imageRef.current?.click()}
              disabled={!!busy}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white text-sm font-medium text-stone-600 disabled:opacity-50"
            >
              <Camera size={15} />
              拍照 / 相册
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={cleanLocal}
              disabled={!!busy || !draft.trim() || !!cleanBusy}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white text-sm font-medium text-stone-600 disabled:opacity-50"
            >
              <Eraser size={15} />
              本地清理注释
            </button>
            <button
              onClick={() => void cleanAi()}
              disabled={!!busy || !draft.trim() || !!cleanBusy}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 text-sm font-medium text-indigo-600 disabled:opacity-50"
            >
              {cleanBusy === 'ai' ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
              AI 提取原文
            </button>
          </div>
          {cleanErr ? (
            <p className="text-xs leading-5 text-red-500">{cleanErr}</p>
          ) : cleanMsg ? (
            <p className="text-xs leading-5 text-indigo-500">{cleanMsg}</p>
          ) : (
            <p className="text-xs leading-5 text-stone-400">
              内容夹带中文注释、翻译或旁批时，可先点「本地清理注释」；效果不好再用「AI 提取原文」（需配置 Key，电脑端运行）。
            </p>
          )}
          <input
            ref={fileRef}
            type="file"
            accept=".txt,.md,.docx,.pdf"            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void importFile(f)
            }}
          />
          <input
            ref={imageRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])].slice(0, 6)
              e.target.value = ''
              void runOcr(files)
            }}
          />
          {busy ? (
            <p className="flex items-center gap-2 text-xs text-indigo-500">
              <Loader2 size={13} className="animate-spin" />
              {busy}
            </p>
          ) : null}
          <button
            onClick={() => void save()}
            disabled={saving || !!busy}
            className="min-h-12 w-full rounded-xl bg-indigo-600 text-sm font-semibold text-white shadow-sm active:scale-[0.99] disabled:opacity-50"
          >
            {saving ? '保存中…' : '保存作文'}
          </button>
        </Card>
      ) : null}

      {!creating && essays && !essays.length ? (
        <Card className="flex flex-col items-center gap-2 px-4 py-10 text-center">
          <BookOpen size={22} className="text-stone-300" />
          <p className="text-sm text-stone-400">还没有作文，点右上角「新建」收录第一篇</p>
          <p className="text-[11px] text-stone-400">
            之前保存过却看不到？去「设置 → 云同步 → 检查并恢复作文」找回
          </p>
        </Card>
      ) : null}

      {!creating
        ? (essays ?? []).map((e) => {
            const preview = toParagraphs(e.content)[0] ?? ''
            const picked = selected.has(e.id!)
            return (
              <button
                key={e.id}
                onClick={() => (selectMode ? toggleSelect(e.id!) : navigate(`/essays/${e.id}`))}
                className="block w-full text-left"
              >
                <Card
                  className={`px-4 py-3.5 transition ${
                    picked ? 'border-indigo-300 bg-indigo-50/60 ring-1 ring-indigo-300' : 'hover:bg-stone-50/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      {selectMode ? (
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                            picked ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-stone-300 bg-white'
                          }`}
                        >
                          {picked ? <Check size={12} /> : null}
                        </span>
                      ) : null}
                      <p className="min-w-0 truncate text-sm font-semibold text-stone-700">{e.title}</p>
                    </div>
                    <span className="shrink-0 text-[11px] text-stone-400">{fmtDate(e.createdAt)}</span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs leading-5 text-stone-400">{preview}</p>
                  {e.note ? (
                    <p className="mt-1 line-clamp-2 text-[11px] leading-5 text-amber-600">备注：{e.note}</p>
                  ) : null}
                  <div className="mt-2 flex gap-3 text-[11px] text-stone-300">
                    <span>{toParagraphs(e.content).length} 段</span>
                    {e.phrases.length ? <span>{e.phrases.length} 个重点词组</span> : null}
                    {e.patterns?.length ? <span>{e.patterns.length} 个万能句</span> : null}
                    {e.translation ? <span>含译文</span> : null}
                  </div>
                </Card>
              </button>
            )
          })
        : null}

      {selectMode ? (
        <div className="fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 px-4 md:bottom-6">
          <div className="mx-auto flex max-w-3xl items-center gap-2 rounded-2xl border border-stone-200 bg-white/95 p-2 shadow-lg backdrop-blur">
            <button
              onClick={() =>
                setSelected(
                  selected.size === (essays ?? []).length
                    ? new Set()
                    : new Set((essays ?? []).map((e) => e.id!)),
                )
              }
              disabled={extractBusy}
              className="rounded-lg px-3 py-2 text-sm text-stone-500 hover:bg-stone-100 disabled:opacity-50"
            >
              {selected.size === (essays ?? []).length && essays?.length ? '取消全选' : '全选'}
            </button>
            <span className="text-sm text-stone-400">{selected.size} 篇</span>
            <div className="ml-auto flex items-center gap-1.5">
              <Button
                size="sm"
                variant="primary"
                disabled={!selected.size || extractBusy}
                aria-label="一键提取万能句"
                title="一键提取选中作文的万能句"
                onClick={() => void batchExtractPatterns()}
              >
                {extractBusy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                <span className="hidden sm:inline">万能句</span>
                <span className="sm:hidden">提取</span>
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={!selected.size || extractBusy}
                aria-label="批量备注"
                title="批量备注"
                onClick={() => setShowNote(true)}
              >
                <StickyNote size={15} />
                <span className="hidden sm:inline">备注</span>
              </Button>
              <Button
                size="sm"
                variant="danger"
                disabled={!selected.size || extractBusy}
                aria-label="批量删除"
                title="批量删除"
                onClick={() => void batchDelete()}
              >
                <Trash2 size={15} />
              </Button>
              <button
                onClick={clearSelection}
                className="rounded-lg p-2 text-stone-400 hover:bg-stone-100"
                aria-label="退出多选"
              >
                <X size={16} />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {showNote ? (
        <BatchNoteModal
          count={selected.size}
          noun="篇作文"
          onClose={() => setShowNote(false)}
          onApply={applyBatchNote}
        />
      ) : null}
    </div>
  )
}
