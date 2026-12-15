import { X } from 'lucide-react'
import { useState } from 'react'

export function TagEditor({
  value,
  onChange,
  placeholder = '输入标签，回车添加',
}: {
  value: string[]
  onChange: (tags: string[]) => void
  placeholder?: string
}) {
  const [draft, setDraft] = useState('')

  const commit = () => {
    const parts = draft
      .split(/[,，;；\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (!parts.length) {
      setDraft('')
      return
    }
    onChange([...new Set([...value, ...parts])])
    setDraft('')
  }

  return (
    <div className="rounded-xl border border-stone-200 bg-white p-2">
      <div className="flex flex-wrap gap-1.5">
        {value.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2.5 py-1 text-xs text-stone-600"
          >
            {tag}
            <button
              type="button"
              onClick={() => onChange(value.filter((t) => t !== tag))}
              className="text-stone-400 hover:text-stone-600"
              aria-label={`移除标签 ${tag}`}
            >
              <X size={12} />
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',' || e.key === '，') {
              e.preventDefault()
              commit()
            } else if (e.key === 'Backspace' && !draft && value.length) {
              onChange(value.slice(0, -1))
            }
          }}
          onBlur={commit}
          placeholder={value.length ? '' : placeholder}
          className="min-w-[8rem] flex-1 bg-transparent px-1.5 py-1 text-sm outline-none placeholder:text-stone-400"
        />
      </div>
    </div>
  )
}
