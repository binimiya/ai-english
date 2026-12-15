import { useState } from 'react'
import { Modal } from './Modal'

export type BatchNoteMode = 'append' | 'replace' | 'clear'

const MODES: { key: BatchNoteMode; label: string }[] = [
  { key: 'append', label: '追加' },
  { key: 'replace', label: '替换' },
  { key: 'clear', label: '清除' },
]

export function BatchNoteModal({
  count,
  noun,
  onClose,
  onApply,
}: {
  count: number
  noun: string
  onClose: () => void
  onApply: (mode: BatchNoteMode, text: string) => void | Promise<void>
}) {
  const [mode, setMode] = useState<BatchNoteMode>('append')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  const apply = async () => {
    if (mode !== 'clear' && !text.trim()) return
    setBusy(true)
    try {
      await onApply(mode, text.trim())
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={`批量备注（${count} ${noun}）`}
      onClose={onClose}
      footer={
        <button
          onClick={() => void apply()}
          disabled={busy || (mode !== 'clear' && !text.trim())}
          className="min-h-11 w-full rounded-xl bg-indigo-600 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy ? '正在应用…' : `应用到 ${count} ${noun}`}
        </button>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-stone-100 p-1 text-xs font-medium">
          {MODES.map((m) => (
            <button
              key={m.key}
              onClick={() => setMode(m.key)}
              className={`rounded-lg py-2 transition ${
                mode === m.key ? 'bg-white text-indigo-600 shadow-sm' : 'text-stone-500'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {mode === 'clear' ? (
          <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-700">
            会清空选中的 {count} {noun}的原有备注，其他内容不受影响。
          </p>
        ) : (
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={4}
            maxLength={500}
            placeholder="输入备注，例如：Unit 5 重点 / 待背诵 / 写作模板"
            className="w-full resize-y rounded-xl border border-stone-200 px-3.5 py-2.5 text-sm leading-6 outline-none focus:border-indigo-300"
          />
        )}

        <p className="text-[11px] leading-5 text-stone-400">
          {mode === 'append'
            ? '追加会保留原有备注，并在末尾换行添加新内容。'
            : mode === 'replace'
              ? '替换会覆盖原有备注。'
              : '只删除备注，不删除内容。'}
        </p>
      </div>
    </Modal>
  )
}
