import { useLiveQuery } from 'dexie-react-hooks'
import { Check, FolderPlus, Plus, Search, Star, StickyNote, Tags, Trash2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { db, softDeleteWords } from '../db'
import { seedCet } from '../lib/cet'
import { downloadWordPack } from '../lib/share'
import type { ReactNode } from 'react'
import type { Deck } from '../types'
import { BatchNoteModal, type BatchNoteMode } from '../components/BatchNoteModal'
import { Modal } from '../components/Modal'
import { WordDetail } from '../components/WordDetail'
import { Button } from '../components/ui'

type FilterKey = 'all' | 'none' | 'star' | 'mistake' | number

const BASE_FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'none', label: '未分类' },
  { key: 'star', label: '星标' },
  { key: 'mistake', label: '错词本' },
]

export function Library() {
  const words = useLiveQuery(() => db.words.filter((w) => !w.deleted).toArray(), []) ?? []
  const decks = useLiveQuery(() => db.decks.orderBy('createdAt').filter((d) => !d.deleted).toArray(), []) ?? []

  const [filter, setFilter] = useState<FilterKey>('all')
  const [tag, setTag] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [detailId, setDetailId] = useState<number | null>(null)
  const [showDeckManager, setShowDeckManager] = useState(false)
  const [showMove, setShowMove] = useState(false)
  const [showNote, setShowNote] = useState(false)

  const allTags = useMemo(() => {
    const set = new Set<string>()
    for (const w of words) for (const t of w.tags ?? []) set.add(t)
    return [...set].sort()
  }, [words])

  const deckCounts = useMemo(() => {
    const map = new Map<number, number>()
    for (const w of words) for (const id of w.deckIds ?? []) map.set(id, (map.get(id) ?? 0) + 1)
    return map
  }, [words])

  const filtered = useMemo(() => {
    let list = words
    if (typeof filter === 'number') list = list.filter((w) => w.deckIds.includes(filter))
    else if (filter === 'none') list = list.filter((w) => !w.deckIds.length)
    else if (filter === 'star') list = list.filter((w) => w.starred)
    else if (filter === 'mistake') list = list.filter((w) => w.srs.lapses >= 3)
    if (tag) list = list.filter((w) => (w.tags ?? []).includes(tag))
    const q = query.trim().toLowerCase()
    if (q) {
      list = list.filter(
        (w) =>
          w.word.includes(q) ||
          w.senses.some((s) => s.means.some((m) => m.toLowerCase().includes(q))),
      )
    }
    return [...list].sort((a, b) => a.word.localeCompare(b.word))
  }, [words, filter, tag, query])

  const detailWord = detailId != null ? words.find((w) => w.id === detailId) : undefined

  const toggleSelect = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const clearSelection = () => {
    setSelected(new Set())
    setSelectMode(false)
  }

  const batchTag = async () => {
    const input = window.prompt('输入要添加的标签（多个用逗号分隔）')
    if (!input) return
    const tags = input.split(/[,，;；\s]+/).map((s) => s.trim()).filter(Boolean)
    if (!tags.length) return
    await db.transaction('rw', db.words, async () => {
      for (const id of selected) {
        const w = await db.words.get(id)
        if (!w) continue
        await db.words.update(id, {
          tags: [...new Set([...(w.tags ?? []), ...tags])],
          updatedAt: Date.now(),
        })
      }
    })
    clearSelection()
  }

  const batchDelete = async () => {
    if (!selected.size) return
    if (!window.confirm(`删除选中的 ${selected.size} 个单词？同步后其他设备也会移除。`)) return
    await softDeleteWords([...selected])
    clearSelection()
  }

  const applyBatchNote = async (mode: BatchNoteMode, text: string) => {
    const ids = [...selected]
    const now = Date.now()
    await db.transaction('rw', db.words, async () => {
      for (const id of ids) {
        const w = await db.words.get(id)
        if (!w) continue
        const next =
          mode === 'clear'
            ? undefined
            : mode === 'replace'
              ? text
              : w.note?.trim()
                ? `${w.note.trim()}\n${text}`
                : text
        await db.words.update(id, { note: next, updatedAt: now })
      }
    })
    setShowNote(false)
    clearSelection()
  }

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between px-1">
        <h1 className="text-2xl font-bold tracking-tight">词库</h1>
        <div className="flex items-center gap-2 text-sm">
          <button
            onClick={() => setShowDeckManager(true)}
            className="rounded-lg px-2 py-1.5 text-stone-500 hover:bg-stone-100"
          >
            管理词库
          </button>
          <button
            onClick={() => {
              if (selectMode) clearSelection()
              else setSelectMode(true)
            }}
            className={`rounded-lg px-2 py-1.5 ${
              selectMode ? 'bg-indigo-50 font-medium text-indigo-600' : 'text-stone-500 hover:bg-stone-100'
            }`}
          >
            {selectMode ? '完成' : '多选'}
          </button>
        </div>
      </header>

      <div className="relative">
        <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索单词或释义"
          className="w-full rounded-xl border border-stone-200 bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-indigo-300"
        />
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {BASE_FILTERS.map((f) => (
          <Chip key={String(f.key)} active={filter === f.key} onClick={() => setFilter(f.key)}>
            {f.label}
          </Chip>
        ))}
        {decks.map((d) => (
          <Chip key={d.id} active={filter === d.id} onClick={() => setFilter(d.id!)}>
            {d.name}
            <span className="ml-1 text-[10px] opacity-60">{deckCounts.get(d.id!) ?? 0}</span>
          </Chip>
        ))}
      </div>

      {allTags.length ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {allTags.slice(0, 12).map((t) => (
            <button
              key={t}
              onClick={() => setTag(tag === t ? null : t)}
              className={`rounded-full px-2.5 py-1 text-xs transition ${
                tag === t ? 'bg-stone-800 text-white' : 'bg-white text-stone-500 border border-stone-200'
              }`}
            >
              #{t}
            </button>
          ))}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-2xl border border-stone-200/70 bg-white shadow-sm">
        {filtered.length ? (
          <ul className="divide-y divide-stone-100">
            {filtered.map((w) => (
              <li key={w.id}>
                <button
                  onClick={() => (selectMode ? toggleSelect(w.id!) : setDetailId(w.id!))}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-stone-50"
                >
                  {selectMode ? (
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                        selected.has(w.id!)
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-stone-300'
                      }`}
                    >
                      {selected.has(w.id!) ? <Check size={13} /> : null}
                    </span>
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="truncate font-serif text-lg font-semibold text-stone-800">
                        {w.word}
                      </span>
                      {w.phoneticUs ? (
                        <span className="truncate text-xs text-stone-400">/{w.phoneticUs}/</span>
                      ) : null}
                      {w.starred ? <Star size={12} className="shrink-0 fill-amber-400 text-amber-400" /> : null}
                    </div>
                    <p className="mt-0.5 truncate text-sm text-stone-500">
                      {w.senses.length
                        ? `${w.senses[0].pos} ${w.senses[0].means.join('；')}`
                        : '暂无释义'}
                    </p>
                    {w.note ? (
                      <p className="mt-0.5 truncate text-[11px] text-amber-600">备注：{w.note}</p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {w.srs.lapses >= 3 ? (
                      <span className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] text-red-500">错 {w.srs.lapses}</span>
                    ) : null}
                    {w.deckIds.length ? (
                      <span className="text-[10px] text-stone-300">{w.deckIds.length} 个词库</span>
                    ) : null}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="px-6 py-14 text-center">
            <p className="text-sm text-stone-400">
              {words.length ? '没有符合筛选条件的单词' : '词库还是空的，去拍照导入吧'}
            </p>
          </div>
        )}
      </div>

      {selectMode ? (
        <div className="fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 px-4 md:bottom-6">
          <div className="mx-auto flex max-w-3xl items-center gap-2 rounded-2xl border border-stone-200 bg-white/95 p-2 shadow-lg backdrop-blur">
            <button
              onClick={() =>
                setSelected(
                  selected.size === filtered.length
                    ? new Set()
                    : new Set(filtered.map((w) => w.id!)),
                )
              }
              className="rounded-lg px-3 py-2 text-sm text-stone-500 hover:bg-stone-100"
            >
              {selected.size === filtered.length && filtered.length ? '取消全选' : '全选'}
            </button>
            <span className="text-sm text-stone-400">{selected.size} 个</span>
            <div className="ml-auto flex items-center gap-1.5">
              <Button size="sm" variant="secondary" disabled={!selected.size} onClick={() => setShowMove(true)}>
                <FolderPlus size={15} />
                加入词库
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={!selected.size}
                aria-label="批量标签"
                title="批量标签"
                onClick={() => void batchTag()}
              >
                <Tags size={15} />
                <span className="hidden sm:inline">标签</span>
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={!selected.size}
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
                disabled={!selected.size}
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

      {showMove ? (
        <MoveModal
          decks={decks}
          count={selected.size}
          onClose={() => setShowMove(false)}
          onMove={async (deckId, newName) => {
            let target = deckId
            if (newName) {
              const existing = await db.decks.where('name').equals(newName).first()
              target = existing?.id ?? (await db.decks.add({ name: newName, createdAt: Date.now() }))
            }
            if (!target) return
            const ids = [...selected]
            await db.transaction('rw', db.words, async () => {
              for (const id of ids) {
                const w = await db.words.get(id)
                if (!w) continue
                await db.words.update(id, {
                  deckIds: [...new Set([...(w.deckIds ?? []), target!])],
                  updatedAt: Date.now(),
                })
              }
            })
            setShowMove(false)
            clearSelection()
          }}
        />
      ) : null}

      {showNote ? (
        <BatchNoteModal
          count={selected.size}
          noun="个单词"
          onClose={() => setShowNote(false)}
          onApply={applyBatchNote}
        />
      ) : null}

      {showDeckManager ? (
        <DeckManager
          decks={decks}
          counts={deckCounts}
          onClose={() => setShowDeckManager(false)}
          onDeleted={(id) => {
            if (filter === id) setFilter('all')
          }}
        />
      ) : null}

      {detailWord ? (
        <WordDetail word={detailWord} decks={decks} onClose={() => setDetailId(null)} />
      ) : null}
    </div>
  )
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={`shrink-0 rounded-full px-3 py-1.5 text-sm transition ${
        active ? 'bg-stone-800 text-white' : 'bg-white text-stone-500 border border-stone-200 hover:bg-stone-50'
      }`}
    >
      {children}
    </button>
  )
}

function MoveModal({
  decks,
  count,
  onClose,
  onMove,
}: {
  decks: Deck[]
  count: number
  onClose: () => void
  onMove: (deckId?: number, newName?: string) => void | Promise<void>
}) {
  const [name, setName] = useState('')
  return (
    <Modal title={`把 ${count} 个单词加入词库`} onClose={onClose}>
      <div className="space-y-4">
        {decks.length ? (
          <div className="flex flex-wrap gap-2">
            {decks.map((d) => (
              <button
                key={d.id}
                onClick={() => void onMove(d.id)}
                className="rounded-full border border-stone-200 bg-white px-3 py-1.5 text-sm text-stone-600 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-600"
              >
                {d.name}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-sm text-stone-400">还没有词库，先新建一个吧。</p>
        )}
        <div className="flex gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="新建词库名称，如：Unit 5"
            className="flex-1 rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-indigo-300"
          />
          <Button
            disabled={!name.trim()}
            onClick={() => void onMove(undefined, name.trim())}
          >
            <Plus size={15} />
            新建并加入
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function DeckManager({
  decks,
  counts,
  onClose,
  onDeleted,
}: {
  decks: Deck[]
  counts: Map<number, number>
  onClose: () => void
  onDeleted: (deckId: number) => void
}) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<4 | 6 | string | null>(null)
  const [msg, setMsg] = useState('')
  const publishedWordPacks = useLiveQuery(
    () => db.packs.filter((p) => !p.deleted && p.status === 'approved' && p.kind === 'words').toArray(),
    [],
  ) ?? []

  const importPack = async (uid: string, packName: string) => {
    const pack = publishedWordPacks.find((p) => p.uid === uid)
    if (!pack) return
    setBusy(uid)
    setMsg('')
    try {
      const r = await downloadWordPack(pack)
      setMsg(`已下载「${packName}」：新增 ${r.decks} 个词库、${r.words} 个单词。`)
    } catch (e) {
      setMsg(`下载失败：${e instanceof Error ? e.message : '未知错误'}`)
    } finally {
      setBusy(null)
    }
  }

  const importCet = async (level: 4 | 6) => {
    setBusy(level)
    setMsg('')
    try {
      const r = await seedCet(level)
      setMsg(
        `已导入${level === 4 ? '四级' : '六级'}词库：新增 ${r.added} 个单词，更新 ${r.updated} 个，其中重点词 ${r.core} 个。`,
      )
    } catch (e) {
      setMsg(`导入失败：${e instanceof Error ? e.message : '未知错误'}`)
    } finally {
      setBusy(null)
    }
  }

  const create = async () => {
    const n = name.trim()
    if (!n) return
    const found = (await db.decks.where('name').equals(n).toArray()).find((d) => !d.deleted)
    if (!found) await db.decks.add({ name: n, createdAt: Date.now() })
    setName('')
  }

  const rename = async (deck: Deck) => {
    const next = window.prompt('新的词库名称', deck.name)?.trim()
    if (!next || next === deck.name) return
    await db.decks.update(deck.id!, { name: next, updatedAt: Date.now() })
  }

  const remove = async (deck: Deck) => {
    if (!window.confirm(`删除词库「${deck.name}」？单词本身会保留，只解除归类。`)) return
    await db.transaction('rw', [db.decks, db.words], async () => {
      const affected = await db.words.filter((w) => w.deckIds.includes(deck.id!)).toArray()
      for (const w of affected) {
        await db.words.update(w.id!, {
          deckIds: w.deckIds.filter((id) => id !== deck.id),
          updatedAt: Date.now(),
        })
      }
      await db.decks.update(deck.id!, { deleted: 1, updatedAt: Date.now() })
    })
    onDeleted(deck.id!)
  }

  return (
    <Modal title="管理词库" onClose={onClose}>
      <div className="space-y-4">
        <div className="rounded-xl border border-stone-100 bg-stone-50/70 p-3">
          <p className="text-sm font-medium text-stone-700">四六级词库</p>
          <p className="mt-1 text-[11px] leading-5 text-stone-400">
            来自 ECDICT 开源词典（MIT），含音标、中文释义和四六级重点标记。导入后可在复习页按词库学习，重点词会单独归入「四级重点 / 六级重点」。
          </p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => void importCet(4)}>
              {busy === 4 ? '导入中…' : '导入四级'}
            </Button>
            <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => void importCet(6)}>
              {busy === 6 ? '导入中…' : '导入六级'}
            </Button>
          </div>
          {msg ? <p className="mt-2 text-[11px] leading-5 text-indigo-500">{msg}</p> : null}
        </div>
        <div className="rounded-xl border border-stone-100 bg-stone-50/70 p-3">
          <p className="text-sm font-medium text-stone-700">公开合集</p>
          <p className="mt-1 text-[11px] leading-5 text-stone-400">
            其他用户上传、站主审核通过的单词集。下载后每个分类成为独立词库，可在背诵页选为范围。
          </p>
          {publishedWordPacks.length ? (
            <div className="mt-2 space-y-1.5">
              {publishedWordPacks.map((p) => (
                <div key={p.uid} className="flex items-center gap-2 rounded-lg bg-white px-2.5 py-2">
                  <span className="min-w-0 flex-1 truncate text-xs text-stone-700">{p.name}</span>
                  <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => void importPack(p.uid!, p.name)}>
                    {busy === p.uid ? '下载中…' : '下载'}
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-[11px] text-stone-400">暂无公开合集。</p>
          )}
        </div>
        <div className="flex gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void create()
            }}
            placeholder="新词库名称"
            className="flex-1 rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-indigo-300"
          />
          <Button onClick={() => void create()} disabled={!name.trim()}>
            <Plus size={15} />
            新建
          </Button>
        </div>
        {decks.length ? (
          <ul className="divide-y divide-stone-100 rounded-xl border border-stone-100">
            {decks.map((d) => (
              <li key={d.id} className="flex items-center gap-2 px-3 py-2.5">
                <span className="flex-1 truncate text-sm text-stone-700">{d.name}</span>
                <span className="text-xs text-stone-400">{counts.get(d.id!) ?? 0} 词</span>
                <button
                  onClick={() => void rename(d)}
                  className="rounded-lg px-2 py-1 text-xs text-stone-400 hover:bg-stone-100"
                >
                  重命名
                </button>
                <button
                  onClick={() => void remove(d)}
                  className="rounded-lg px-2 py-1 text-xs text-red-400 hover:bg-red-50"
                >
                  删除
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-stone-400">还没有词库。</p>
        )}
      </div>
    </Modal>
  )
}
