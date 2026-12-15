import { Star, Trash2, Volume2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { db } from '../db'
import { remoteAudioUrl, speakText } from '../lib/pronounce'
import { useSettings } from '../lib/settings'
import type { Deck, Word } from '../types'
import { AudioButton } from './AudioButton'
import { Modal } from './Modal'
import { SpeakTextButton } from './SpeakTextButton'
import { TagEditor } from './TagEditor'
import { Button } from './ui'

function RelatedWordChip({ text, note }: { text: string; note?: string }) {
  const [playing, setPlaying] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const fallback = () => {
    setPlaying(false)
    speakText(text, 'us')
  }

  const play = async () => {
    audioRef.current?.pause()
    setPlaying(true)
    if (/\s/.test(text.trim())) {
      speakText(text, 'us', { onend: () => setPlaying(false) })
      return
    }
    try {
      const audio = new Audio(remoteAudioUrl(text, 'us'))
      audioRef.current = audio
      audio.onended = () => setPlaying(false)
      audio.onerror = fallback
      await audio.play()
    } catch {
      fallback()
    }
  }

  return (
    <button
      type="button"
      onClick={() => void play()}
      title={`点击发音：${text}`}
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition active:scale-95 ${
        playing
          ? 'border-indigo-200 bg-indigo-50 text-indigo-600'
          : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
      }`}
    >
      <Volume2 size={12} className={playing ? 'animate-pulse' : 'text-stone-400'} />
      {text}
      {note ? <span className="text-stone-400">{note}</span> : null}
    </button>
  )
}

export function WordDetail({
  word,
  decks,
  onClose,
}: {
  word: Word
  decks: Deck[]
  onClose: () => void
}) {
  const { accent } = useSettings()
  const [tags, setTags] = useState<string[]>(word.tags ?? [])
  const [deckIds, setDeckIds] = useState<number[]>(word.deckIds ?? [])
  const [note, setNote] = useState(word.note ?? '')
  const [starred, setStarred] = useState(!!word.starred)
  const [saving, setSaving] = useState(false)

  const save = async () => {
    if (word.id == null) return
    setSaving(true)
    await db.words.update(word.id, {
      tags,
      deckIds,
      note: note.trim() || undefined,
      starred,
      updatedAt: Date.now(),
    })
    onClose()
  }

  const remove = async () => {
    if (word.id == null) return
    if (!window.confirm(`从词库删除「${word.word}」？同步后其他设备也会移除。`)) return
    await db.words.update(word.id, { deleted: 1, updatedAt: Date.now() })
    onClose()
  }

  return (
    <Modal
      title={<span className="font-serif text-xl">{word.word}</span>}
      onClose={onClose}
      footer={
        <div className="flex items-center justify-between gap-3">
          <Button variant="danger" size="md" onClick={() => void remove()}>
            <Trash2 size={16} />
            删除
          </Button>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              取消
            </Button>
            <Button onClick={() => void save()} disabled={saving}>
              {saving ? '保存中…' : '保存修改'}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          {word.phoneticUs ? <span className="text-sm text-stone-500">美 /{word.phoneticUs}/</span> : null}
          {word.phoneticUk ? <span className="text-sm text-stone-500">英 /{word.phoneticUk}/</span> : null}
          <AudioButton word={word} type="us" />
          <AudioButton word={word} type="uk" />
          <button
            type="button"
            onClick={() => setStarred((v) => !v)}
            className={`ml-auto flex h-9 w-9 items-center justify-center rounded-full border ${
              starred
                ? 'border-amber-200 bg-amber-50 text-amber-500'
                : 'border-stone-200 text-stone-400 hover:bg-stone-50'
            }`}
            title={starred ? '取消星标' : '加星标'}
          >
            <Star size={16} fill={starred ? 'currentColor' : 'none'} />
          </button>
        </div>

        {word.senses.length ? (
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-400">释义</h3>
            <div className="space-y-2">
              {word.senses.map((s, i) => (
                <div key={`${s.pos}-${i}`} className="flex gap-2 text-[15px] leading-6">
                  {s.pos ? <span className="shrink-0 rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-500">{s.pos}</span> : null}
                  <span className="text-stone-700">{s.means.join('；')}</span>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {word.examples.length ? (
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-400">例句</h3>
            <div className="space-y-3">
              {word.examples.map((e, i) => (
                <div key={i} className="rounded-xl bg-stone-50 px-3 py-2 text-sm leading-6">
                  <div className="flex items-start gap-1">
                    <p className="min-w-0 flex-1 text-stone-700">{e.en}</p>
                    <SpeakTextButton text={e.en} accent={accent} />
                  </div>
                  {e.zh ? <p className="mt-1 text-stone-500">{e.zh}</p> : null}
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {word.related.length ? (
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-400">拓展</h3>
            <div className="space-y-3">
              {word.related.map((group) => (
                <div key={group.label}>
                  <p className="mb-1 text-xs text-stone-400">{group.label}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {group.words.map((w) => (
                      <RelatedWordChip key={`${group.label}-${w.w}`} text={w.w} note={w.note} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <section className="space-y-3 border-t border-stone-100 pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-400">整理</h3>
          <div>
            <p className="mb-1 text-xs text-stone-500">标签</p>
            <TagEditor value={tags} onChange={setTags} />
          </div>
          {decks.length ? (
            <div>
              <p className="mb-1 text-xs text-stone-500">所属词库</p>
              <div className="flex flex-wrap gap-2">
                {decks.map((d) => {
                  const checked = deckIds.includes(d.id!)
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() =>
                        setDeckIds((prev) =>
                          checked ? prev.filter((id) => id !== d.id) : [...prev, d.id!],
                        )
                      }
                      className={`rounded-full border px-3 py-1.5 text-xs transition ${
                        checked
                          ? 'border-indigo-200 bg-indigo-50 text-indigo-600'
                          : 'border-stone-200 bg-white text-stone-500 hover:bg-stone-50'
                      }`}
                    >
                      {d.name}
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}
          <div>
            <p className="mb-1 text-xs text-stone-500">备注</p>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              placeholder="记下助记、易错点…"
              className="w-full resize-none rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-300"
            />
          </div>
          {word.source ? (
            <p className="text-[11px] text-stone-300">数据来源：{word.source}</p>
          ) : null}
        </section>
      </div>
    </Modal>
  )
}
