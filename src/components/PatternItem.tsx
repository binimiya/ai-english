import { Check, Copy, Volume2 } from 'lucide-react'
import { useState } from 'react'
import { patternCategory } from '../lib/patternCategory'
import { speakText } from '../lib/pronounce'
import type { EssayPattern } from '../types'

export function PatternItem({
  pattern,
  accent,
  source,
  onOpenSource,
}: {
  pattern: EssayPattern
  accent: 'us' | 'uk'
  source?: string
  onOpenSource?: () => void
}) {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    let ok = false
    try {
      await navigator.clipboard.writeText(pattern.en)
      ok = true
    } catch {
      try {
        const ta = document.createElement('textarea')
        ta.value = pattern.en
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

  const grammar = pattern.grammar ?? pattern.note
  const category = patternCategory(pattern)
  const levelStyle =
    pattern.level === 'S'
      ? 'bg-emerald-50 text-emerald-600'
      : pattern.level === 'A'
        ? 'bg-indigo-50 text-indigo-600'
        : 'bg-amber-50 text-amber-600'

  return (
    <div className="rounded-xl bg-stone-50 px-3.5 py-3">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-sm leading-6 text-stone-700">{pattern.en}</p>
        <div className="flex shrink-0 gap-1">
          <button
            onClick={() => speakText(pattern.en.replace(/_{3,}/g, ' blank '), accent)}
            title="朗读这句（空位读作 blank）"
            aria-label="朗读这句"
            className="flex h-7 w-7 items-center justify-center rounded-full text-stone-400 hover:bg-white hover:text-indigo-500"
          >
            <Volume2 size={14} />
          </button>
          <button
            onClick={() => void copy()}
            title="复制句子"
            aria-label="复制句子"
            className="flex h-7 w-7 items-center justify-center rounded-full text-stone-400 hover:bg-white hover:text-indigo-500"
          >
            {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
          </button>
        </div>
      </div>
      {category || pattern.level || typeof pattern.slots === 'number' ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
          {category ? (
            <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-medium text-indigo-500">
              {category}
            </span>
          ) : null}
          {pattern.level ? (
            <span className={`rounded px-1.5 py-0.5 font-semibold ${levelStyle}`}>{pattern.level} 级</span>
          ) : null}
          {typeof pattern.slots === 'number' ? (
            <span className="rounded bg-stone-200/70 px-1.5 py-0.5 text-stone-500">槽位 {pattern.slots}</span>
          ) : null}
        </div>
      ) : null}
      {pattern.zh ? <p className="mt-1.5 text-xs leading-5 text-stone-400">{pattern.zh}</p> : null}
      {grammar ? (
        <p className="mt-1 text-[11px] leading-5 text-indigo-500">语法点：{grammar}</p>
      ) : null}
      {pattern.risk ? (
        <p className="text-[11px] leading-5 text-amber-600">风险：{pattern.risk}</p>
      ) : null}
      {pattern.usage ? (
        <p className="text-[11px] leading-5 text-stone-500">适用：{pattern.usage}</p>
      ) : null}
      {source ? (
        <p className="mt-1 text-[11px] text-stone-300">
          来自
          {onOpenSource ? (
            <button onClick={onOpenSource} className="text-stone-400 underline underline-offset-2">
              《{source}》
            </button>
          ) : (
            `《${source}》`
          )}
        </p>
      ) : null}
    </div>
  )
}
