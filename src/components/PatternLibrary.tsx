import { BookOpen, ChevronDown, ChevronUp } from 'lucide-react'
import { useMemo, useState } from 'react'
import { PATTERN_CATEGORIES } from '../lib/patternCategory'
import { PATTERN_LIBRARY } from '../lib/patternLib'
import { PatternItem } from './PatternItem'
import { Card } from './ui'

export function PatternLibrary({ accent }: { accent: 'us' | 'uk' }) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState('全部')

  const counts = useMemo(() => {
    const map = new Map<string, number>()
    for (const p of PATTERN_LIBRARY) map.set(p.category, (map.get(p.category) ?? 0) + 1)
    return map
  }, [])

  const sections = useMemo(() => {
    if (active === '全部') {
      return PATTERN_CATEGORIES.filter((c) => counts.has(c)).map((c) => ({
        category: c,
        items: PATTERN_LIBRARY.filter((p) => p.category === c),
      }))
    }
    return [{ category: active, items: PATTERN_LIBRARY.filter((p) => p.category === active) }]
  }, [active, counts])

  return (
    <Card className="p-4">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-start justify-between gap-2 text-left"
      >
        <div className="min-w-0">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-stone-500">
            <BookOpen size={15} />
            万能句总库
          </h2>
          <p className="mt-0.5 text-[11px] leading-5 text-stone-400">
            来自《英语作文笔记》第九章 + 《英语作文笔记2》第八章，共 {PATTERN_LIBRARY.length}{' '}
            条，按开头 / 过渡 / 顺承 / 逻辑词 / 论据 / 论点 / 结尾 / 应用文 / 替换词 / 谚语分类
          </p>
        </div>
        <span className="mt-0.5 flex shrink-0 items-center gap-0.5 text-xs text-indigo-500">
          {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          {open ? '收起' : '展开'}
        </span>
      </button>

      {open ? (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {['全部', ...PATTERN_CATEGORIES.filter((c) => counts.has(c))].map((c) => {
              const on = active === c
              const n = c === '全部' ? PATTERN_LIBRARY.length : (counts.get(c) ?? 0)
              return (
                <button
                  key={c}
                  onClick={() => setActive(c)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                    on
                      ? 'bg-indigo-600 text-white'
                      : 'bg-stone-100 text-stone-500 hover:bg-stone-200'
                  }`}
                >
                  {c} {n}
                </button>
              )
            })}
          </div>
          {sections.map(({ category, items }) => (
            <div key={category} className="space-y-2">
              <h3 className="text-[11px] font-semibold tracking-wide text-stone-400">
                {category} · {items.length} 条
              </h3>
              {items.map((p, i) => (
                <PatternItem
                  key={`${category}-${i}`}
                  pattern={{
                    en: p.en,
                    zh: p.zh,
                    category: p.category,
                    usage: p.usage,
                    position: p.position,
                    level: p.level,
                    grammar: p.grammar,
                    slots: p.slots,
                    risk: p.risk,
                  }}
                  accent={accent}
                  source={p.source}
                />
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </Card>
  )
}
