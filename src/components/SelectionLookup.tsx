import { Check, Copy, Loader2, Volume2, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { db } from '../db'
import { lookupWord } from '../lib/api'
import { remoteAudioUrl, speakText } from '../lib/pronounce'
import { useSettings } from '../lib/settings'
import type { DictResult } from '../types'

interface Target {
  query: string
  x: number
  y: number
}

const LONG_SELECTION = 80
const cache = new Map<string, DictResult>()

function cleanSelection(raw: string): string {
  const text = raw.replace(/\s+/g, ' ').trim()
  if (!text) return ''
  return text.replace(/^[^A-Za-z]+/, '').replace(/[^A-Za-z0-9]+$/, '')
}

function isWordChar(c: string): boolean {
  return /[A-Za-z0-9'’-]/.test(c)
}

function wordAtPoint(x: number, y: number): string | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
    caretRangeFromPoint?: (x: number, y: number) => Range | null
  }
  let node: Node | null = null
  let offset = 0
  const pos = doc.caretPositionFromPoint?.(x, y)
  if (pos) {
    node = pos.offsetNode
    offset = pos.offset
  } else {
    const range = doc.caretRangeFromPoint?.(x, y)
    if (range) {
      node = range.startContainer
      offset = range.startOffset
    }
  }
  if (!node || node.nodeType !== Node.TEXT_NODE) return null
  const text = node.textContent ?? ''
  let start = offset
  while (start > 0 && isWordChar(text[start - 1])) start--
  let end = offset
  while (end < text.length && isWordChar(text[end])) end++
  if (start === end) return null
  const word = text.slice(start, end).replace(/^[^A-Za-z]+|[^A-Za-z0-9]+$/g, '')
  if (!word || !/[A-Za-z]/.test(word) || /[\u4e00-\u9fff]/.test(word)) return null
  const range = document.createRange()
  range.setStart(node, start)
  range.setEnd(node, end)
  const hit = Array.from(range.getClientRects()).some(
    (r) => x >= r.left - 2 && x <= r.right + 2 && y >= r.top - 10 && y <= r.bottom + 10,
  )
  return hit ? word : null
}

export function SelectionLookup() {
  const { accent } = useSettings()
  const [target, setTarget] = useState<Target | null>(null)
  const [result, setResult] = useState<DictResult | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState(false)
  const seqRef = useRef(0)
  const cardRef = useRef<HTMLDivElement | null>(null)
  const lastPointer = useRef<{ type: string; x: number; y: number; t: number } | null>(null)

  const run = useCallback(async (query: string) => {
    const seq = ++seqRef.current
    setLoading(true)
    setError('')
    const key = query.toLowerCase()
    const cached = cache.get(key)
    if (cached) {
      setResult(cached)
      setLoading(false)
      return
    }
    try {
      const local = await db.words
        .filter((w) => !w.deleted && w.word.toLowerCase() === key)
        .first()
      if (local && local.senses.length) {
        const data: DictResult = {
          word: local.word,
          phoneticUk: local.phoneticUk,
          phoneticUs: local.phoneticUs,
          audioUkUrl: local.audioUkUrl,
          audioUsUrl: local.audioUsUrl,
          senses: local.senses,
          examples: local.examples,
          related: local.related,
          source: local.source ? `本地词库 · ${local.source}` : '本地词库',
        }
        cache.set(key, data)
        if (seq === seqRef.current) {
          setResult(data)
          setLoading(false)
        }
        return
      }
      const data = await lookupWord(query)
      cache.set(key, data)
      if (seq === seqRef.current) {
        setResult(data)
        setLoading(false)
      }
    } catch (e) {
      if (seq === seqRef.current) {
        setResult(null)
        setError(e instanceof Error ? e.message : '查词失败，请稍后重试')
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null
      if (el?.closest('input, textarea, [contenteditable="true"]')) return
      const query = cleanSelection(window.getSelection()?.toString() ?? '')
      if (!query || !/[A-Za-z]/.test(query) || /[\u4e00-\u9fff]/.test(query)) return
      e.preventDefault()
      setTarget({ query, x: e.clientX, y: e.clientY })
      setResult(null)
      setError('')
      setCopied(false)
      if (query.length > LONG_SELECTION) {
        setLoading(false)
        setError('选中内容太长，请只选一个单词或词组（如 take off、in the long run）再试')
        return
      }
      void run(query)
    }
    document.addEventListener('contextmenu', onContextMenu)
    return () => document.removeEventListener('contextmenu', onContextMenu)
  }, [run])

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      lastPointer.current = { type: e.pointerType, x: e.clientX, y: e.clientY, t: Date.now() }
    }
    const onClick = (e: MouseEvent) => {
      const lp = lastPointer.current
      if (!lp || lp.type !== 'touch') return
      if (Date.now() - lp.t > 800 || Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 12) return
      const el = e.target as HTMLElement | null
      if (!el) return
      if (cardRef.current?.contains(el)) return
      if (
        el.closest(
          'button, a, input, textarea, select, option, label, summary, [role="button"], [contenteditable="true"], .fixed.inset-0',
        )
      ) {
        return
      }
      const word = wordAtPoint(e.clientX, e.clientY)
      if (!word) return
      setTarget({ query: word, x: e.clientX, y: e.clientY })
      setResult(null)
      setError('')
      setCopied(false)
      void run(word)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('click', onClick)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('click', onClick)
    }
  }, [run])

  useEffect(() => {
    if (!target) return
    const onDown = (e: MouseEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) setTarget(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTarget(null)
    }
    const onScroll = () => setTarget(null)
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
    }
  }, [target])

  const requery = (query: string) => {
    setTarget((t) => (t ? { ...t, query } : t))
    setResult(null)
    setError('')
    setCopied(false)
    void run(query)
  }

  const copy = async () => {
    if (!target) return
    let ok = false
    try {
      await navigator.clipboard.writeText(target.query)
      ok = true
    } catch {
      try {
        const ta = document.createElement('textarea')
        ta.value = target.query
        document.body.appendChild(ta)
        ta.select()
        ok = document.execCommand('copy')
        ta.remove()
      } catch {
        ok = false
      }
    }
    if (!ok) return
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  const play = (text: string, url?: string) => {
    const clean = text.trim()
    // 有道词典音对多词词组会逐词拖长停顿（听起来很慢很怪），词组改走自然语音；单词仍用有道发音
    if (/\s/.test(clean)) {
      speakText(clean, accent)
      return
    }
    const audio = new Audio(url || remoteAudioUrl(clean, accent))
    audio.onerror = () => speakText(clean, accent)
    void audio.play().catch(() => speakText(clean, accent))
  }

  if (!target) return null

  const width = Math.min(360, window.innerWidth - 16)
  const left = Math.max(8, Math.min(target.x, window.innerWidth - width - 8))
  const top = Math.max(8, Math.min(target.y + 12, window.innerHeight - 240))
  const maxHeight = Math.max(160, window.innerHeight - top - 12)

  const usPhonetic = result?.phoneticUs
  const ukPhonetic = result?.phoneticUk

  return (
    <div
      ref={cardRef}
      className="fixed z-50 overflow-y-auto rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xl shadow-stone-900/10"
      style={{ left, top, width, maxHeight }}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="break-words font-serif text-lg leading-6 text-stone-800">{target.query}</p>
          {result && (usPhonetic || ukPhonetic) ? (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500">
              {usPhonetic ? (
                <button
                  type="button"
                  onClick={() => play(target.query, result.audioUsUrl)}
                  title="美式发音"
                  className="inline-flex items-center gap-1 hover:text-indigo-600"
                >
                  <Volume2 size={12} className="text-stone-400" />美 /{usPhonetic}/
                </button>
              ) : null}
              {ukPhonetic ? (
                <button
                  type="button"
                  onClick={() => play(target.query, result.audioUkUrl)}
                  title="英式发音"
                  className="inline-flex items-center gap-1 hover:text-indigo-600"
                >
                  <Volume2 size={12} className="text-stone-400" />英 /{ukPhonetic}/
                </button>
              ) : null}
            </div>
          ) : result ? (
            <button
              type="button"
              onClick={() => play(target.query, accent === 'uk' ? result.audioUkUrl : result.audioUsUrl)}
              className="mt-1 inline-flex items-center gap-1 text-xs text-stone-500 hover:text-indigo-600"
            >
              <Volume2 size={12} className="text-stone-400" />发音
            </button>
          ) : null}
        </div>
        <div className="flex shrink-0 gap-0.5">
          <button
            type="button"
            onClick={() => void copy()}
            title="复制选中的内容"
            aria-label="复制选中的内容"
            className="flex h-7 w-7 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100 hover:text-indigo-500"
          >
            {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
          </button>
          <button
            type="button"
            onClick={() => setTarget(null)}
            title="关闭"
            aria-label="关闭"
            className="flex h-7 w-7 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100 hover:text-stone-600"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {loading ? (
        <p className="mt-3 flex items-center gap-2 text-xs text-stone-400">
          <Loader2 size={13} className="animate-spin" />
          查词中…
        </p>
      ) : null}

      {error ? (
        <div className="mt-3">
          <p className="rounded-lg bg-amber-50 px-2.5 py-2 text-xs leading-5 text-amber-700">{error}</p>
          <p className="mt-1 text-[10px] leading-4 text-stone-400">
            离线时能直接查词库里已有的词；联网查新词需要电脑端保持 npm run dev。
          </p>
        </div>
      ) : null}

      {result && result.senses.length ? (
        <div className="mt-2.5 space-y-1.5">
          {result.senses.slice(0, 5).map((s, i) => (
            <div key={`${s.pos}-${i}`} className="flex gap-1.5 text-[13px] leading-5">
              {s.pos ? (
                <span className="mt-0.5 shrink-0 rounded bg-stone-100 px-1 text-[10px] leading-4 text-stone-500">
                  {s.pos}
                </span>
              ) : null}
              <span className="text-stone-700">{s.means.join('；')}</span>
            </div>
          ))}
        </div>
      ) : null}

      {result && result.examples.length ? (
        <div className="mt-2.5 space-y-1.5 border-t border-stone-100 pt-2">
          {result.examples.slice(0, 2).map((e, i) => (
            <div key={i}>
              <p className="text-xs leading-5 text-stone-600">{e.en}</p>
              {e.zh ? <p className="text-[11px] leading-4 text-stone-400">{e.zh}</p> : null}
            </div>
          ))}
        </div>
      ) : null}

      {result && result.related.length ? (
        <div className="mt-2 space-y-1.5 border-t border-stone-100 pt-2">
          {result.related.slice(0, 4).map((g) => (
            <div key={g.label}>
              <p className="text-[10px] text-stone-400">{g.label}</p>
              <div className="mt-0.5 flex flex-wrap gap-1">
                {g.words.slice(0, 10).map((w) => (
                  <button
                    key={`${g.label}-${w.w}`}
                    type="button"
                    onClick={() => requery(w.w)}
                    title={`查 ${w.w}`}
                    className="rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-[11px] text-stone-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-600"
                  >
                    {w.w}
                    {w.note ? <span className="text-stone-400"> {w.note}</span> : null}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {result ? (
        <p className="mt-2 text-[10px] text-stone-300">来源：{result.source}</p>
      ) : null}
    </div>
  )
}
