import { useLiveQuery } from 'dexie-react-hooks'
import {
  Check,
  Download,
  FileText,
  FolderOpen,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Modal } from '../components/Modal'
import { Button } from '../components/ui'
import { db } from '../db'
import {
  cloudConfigured,
  cloudOwnerState,
  cloudSessionEmail,
  refreshPacks,
  reviewPack,
  submitPack,
  type OwnerState,
} from '../lib/cloud'
import { countPack, downloadEssayPack, downloadWordPack, parseEssaysText, parseWordsText, readImportFile } from '../lib/share'
import type { SharedPack } from '../types'

type Tab = 'browse' | 'mine' | 'review' | 'upload'

const statusText: Record<SharedPack['status'], string> = {
  pending: '待审核',
  approved: '已发布',
  rejected: '未通过',
}

export function Share() {
  const [tab, setTab] = useState<Tab>('browse')
  const [owner, setOwner] = useState<OwnerState>('unknown')
  const [email, setEmail] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [editor, setEditor] = useState<SharedPack | null>(null)

  const packs = useLiveQuery(() => db.packs.filter((p) => !p.deleted).toArray(), []) ?? []

  const loadIdentity = async () => {
    setEmail(await cloudSessionEmail())
    setOwner(await cloudOwnerState(true))
  }

  useEffect(() => {
    void loadIdentity()
    if (cloudConfigured) void refreshPacks().catch(() => {})
  }, [])

  const doRefresh = async () => {
    setBusy(true)
    setMsg('')
    try {
      await refreshPacks()
      await loadIdentity()
      setMsg('已刷新。')
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '刷新失败')
    } finally {
      setBusy(false)
    }
  }

  const published = packs.filter((p) => p.status === 'approved')
  const mine = packs.filter((p) => p.userId === undefined || p.authorEmail === email || !p.userId)
  const forReview = packs.filter((p) => p.status === 'pending')

  const openEditor = () => {
    setMsg('')
    setEditor({
      kind: 'words',
      name: '',
      description: '',
      groups: [],
      essays: [],
      status: 'pending',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    })
  }

  const handleDownload = async (pack: SharedPack) => {
    setBusy(true)
    setMsg('')
    try {
      if (pack.kind === 'words') {
        const r = await downloadWordPack(pack)
        setMsg(`已下载「${pack.name}」：新增 ${r.decks} 个词库、${r.words} 个单词，${r.skipped} 个已存在。`)
      } else {
        const n = await downloadEssayPack(pack)
        setMsg(`已下载「${pack.name}」：新增 ${n} 篇作文。`)
      }
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '下载失败')
    } finally {
      setBusy(false)
    }
  }

  const handleReview = async (pack: SharedPack, approve: boolean) => {
    setBusy(true)
    setMsg('')
    try {
      const note = approve ? '' : window.prompt('未通过原因（可选）', '') ?? ''
      await reviewPack(pack, approve, note)
      await refreshPacks()
      setMsg(approve ? `已发布「${pack.name}」。` : `已退回「${pack.name}」。`)
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '审核失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <header className="flex items-start justify-between gap-3 px-1">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">共享</h1>
          <p className="mt-1 text-sm text-stone-400">上传自己的词库/作文集，审核通过后供所有人下载</p>
        </div>
        <button
          onClick={() => void doRefresh()}
          disabled={busy}
          className="flex h-9 w-9 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100 disabled:opacity-40"
          aria-label="刷新"
        >
          <RefreshCw size={18} className={busy ? 'animate-spin' : ''} />
        </button>
      </header>

      <div className="grid grid-cols-4 gap-1 rounded-xl bg-stone-100 p-1 text-xs">
        {(
          [
            ['browse', '公开合集'],
            ['mine', '我的投稿'],
            ['review', '审核'],
            ['upload', '上传'],
          ] as [Tab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => {
              setTab(key)
              setMsg('')
            }}
            className={`rounded-lg py-2 font-medium transition ${
              tab === key ? 'bg-white text-indigo-600 shadow-sm' : 'text-stone-500'
            }`}
          >
            {label}
            {key === 'review' && owner === 'owner' && forReview.length ? (
              <span className="ml-1 rounded-full bg-red-500 px-1.5 text-[10px] text-white">{forReview.length}</span>
            ) : null}
          </button>
        ))}
      </div>

      {msg ? <p className="rounded-xl bg-indigo-50 px-3 py-2 text-xs text-indigo-600">{msg}</p> : null}

      {tab === 'browse' ? (
        <div className="space-y-3">
          {published.length ? (
            published.map((p) => (
              <div key={p.uid} className="rounded-2xl border border-stone-200/70 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-stone-800">{p.name}</p>
                    <p className="mt-1 text-xs text-stone-400">
                      {p.kind === 'words' ? '单词集' : '作文集'} · {countPack(p)} 条
                      {p.description ? ` · ${p.description}` : ''}
                    </p>
                    {p.kind === 'words' ? (
                      <p className="mt-1 truncate text-[11px] text-stone-300">
                        {p.groups.map((g) => `${g.name}(${g.words.length})`).join('、')}
                      </p>
                    ) : null}
                  </div>
                  <Button size="sm" disabled={busy} onClick={() => void handleDownload(p)}>
                    <Download size={14} />
                    下载
                  </Button>
                </div>
              </div>
            ))
          ) : (
            <p className="rounded-xl border border-dashed border-stone-200 py-10 text-center text-sm text-stone-400">
              还没有已发布的合集。先去「上传」贡献一个吧。
            </p>
          )}
        </div>
      ) : null}

      {tab === 'mine' ? (
        <div className="space-y-3">
          {!email ? (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-700">登录账号后才能上传和查看投稿状态，请到「设置 → 云同步」登录。</p>
          ) : null}
          {mine.length ? (
            mine.map((p) => (
              <div key={p.uid} className="rounded-2xl border border-stone-200/70 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-stone-800">{p.name}</p>
                    <p className="mt-1 text-xs text-stone-400">
                      {p.kind === 'words' ? '单词集' : '作文集'} · {countPack(p)} 条
                    </p>
                    {p.reviewerNote ? <p className="mt-1 text-xs text-amber-600">审核留言：{p.reviewerNote}</p> : null}
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-1 text-[11px] ${
                      p.status === 'approved'
                        ? 'bg-emerald-50 text-emerald-600'
                        : p.status === 'pending'
                          ? 'bg-amber-50 text-amber-600'
                          : 'bg-red-50 text-red-500'
                    }`}
                  >
                    {statusText[p.status]}
                  </span>
                </div>
              </div>
            ))
          ) : (
            <p className="rounded-xl border border-dashed border-stone-200 py-10 text-center text-sm text-stone-400">
              还没有投稿。
            </p>
          )}
        </div>
      ) : null}

      {tab === 'review' ? (
        <div className="space-y-3">
          {owner !== 'owner' ? (
            <p className="rounded-xl bg-stone-100 px-3 py-2 text-xs text-stone-500">
              仅站主可审核。当前身份：{owner === 'guest' ? '普通用户' : '未登录/未知'}
            </p>
          ) : null}
          {forReview.length ? (
            forReview.map((p) => (
              <div key={p.uid} className="rounded-2xl border border-stone-200/70 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-stone-800">{p.name}</p>
                    <p className="mt-1 text-xs text-stone-400">
                      {p.authorEmail ?? '匿名'} · {p.kind === 'words' ? '单词集' : '作文集'} · {countPack(p)} 条
                    </p>
                    {p.kind === 'words' ? (
                      <p className="mt-1 truncate text-[11px] text-stone-300">
                        {p.groups.map((g) => `${g.name}(${g.words.length})`).join('、')}
                      </p>
                    ) : (
                      <p className="mt-1 truncate text-[11px] text-stone-300">
                        {p.essays.map((e) => e.title).join('、')}
                      </p>
                    )}
                  </div>
                </div>
                {owner === 'owner' ? (
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" variant="success" disabled={busy} onClick={() => void handleReview(p, true)}>
                      <Check size={14} />
                      通过并发布
                    </Button>
                    <Button size="sm" variant="danger" disabled={busy} onClick={() => void handleReview(p, false)}>
                      <X size={14} />
                      退回
                    </Button>
                  </div>
                ) : null}
              </div>
            ))
          ) : (
            <p className="rounded-xl border border-dashed border-stone-200 py-10 text-center text-sm text-stone-400">
              没有待审核的投稿。
            </p>
          )}
        </div>
      ) : null}

      {tab === 'upload' ? (
        <div className="space-y-3">
          {!cloudConfigured ? (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-700">尚未配置云同步，无法上传。</p>
          ) : !email ? (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-700">请先到「设置 → 云同步」登录账号。</p>
          ) : (
            <CardUpload onOpen={openEditor} />
          )}
        </div>
      ) : null}

      {editor ? (
        <PackEditor
          pack={editor}
          onClose={() => setEditor(null)}
          onSaved={async (p) => {
            setBusy(true)
            setMsg('')
            try {
              await submitPack(p)
              setMsg('投稿已提交，等待站主审核。')
              setEditor(null)
              setTab('mine')
              await refreshPacks()
            } catch (e) {
              setMsg(e instanceof Error ? e.message : '提交失败')
            } finally {
              setBusy(false)
            }
          }}
          busy={busy}
        />
      ) : null}
    </div>
  )
}

function CardUpload({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      onClick={onOpen}
      className="flex w-full items-center gap-3 rounded-2xl border border-dashed border-indigo-200 bg-indigo-50/40 p-5 text-left transition hover:bg-indigo-50"
    >
      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white">
        <Upload size={20} />
      </span>
      <span>
        <span className="block text-sm font-semibold text-stone-800">新建投稿</span>
        <span className="mt-0.5 block text-xs text-stone-400">命名集合、自由编辑分类和词条，或导入文件后编辑</span>
      </span>
      <Plus size={18} className="ml-auto text-indigo-500" />
    </button>
  )
}

function PackEditor({
  pack,
  onClose,
  onSaved,
  busy,
}: {
  pack: SharedPack
  onClose: () => void
  onSaved: (p: SharedPack) => void | Promise<void>
  busy: boolean
}) {
  const [draft, setDraft] = useState<SharedPack>({ ...pack })
  const [fileMsg, setFileMsg] = useState('')
  const [wordText, setWordText] = useState('')
  const [essayText, setEssayText] = useState('')

  const setKind = (kind: SharedPack['kind']) => setDraft((d) => ({ ...d, kind }))

  const importFile = async (file: File | undefined) => {
    if (!file) return
    setFileMsg('')
    try {
      const text = await readImportFile(file, draft.kind)
      if (draft.kind === 'words') {
        const items = parseWordsText(text)
        if (!items.length) {
          setFileMsg('未解析出词条，请用「单词 释义」每行一条的格式')
          return
        }
        setDraft((d) => ({
          ...d,
          groups: [...d.groups, { name: file.name.replace(/\.[^.]+$/, ''), words: items }],
        }))
        setFileMsg(`已导入 ${items.length} 个单词到新分类。`)
      } else {
        const items = parseEssaysText(text)
        if (!items.length) {
          setFileMsg('未解析出作文，请用空行分段')
          return
        }
        setDraft((d) => ({ ...d, essays: [...d.essays, ...items] }))
        setFileMsg(`已导入 ${items.length} 篇作文。`)
      }
    } catch (e) {
      setFileMsg(e instanceof Error ? e.message : '导入失败')
    }
  }

  const addGroup = () => {
    const name = window.prompt('分类名称', `分类 ${draft.groups.length + 1}`)?.trim()
    if (!name) return
    setDraft((d) => ({ ...d, groups: [...d.groups, { name, words: [] }] }))
  }

  const renameGroup = (i: number) => {
    const name = window.prompt('新的分类名称', draft.groups[i].name)?.trim()
    if (!name) return
    setDraft((d) => ({
      ...d,
      groups: d.groups.map((g, idx) => (idx === i ? { ...g, name } : g)),
    }))
  }

  const removeGroup = (i: number) => {
    setDraft((d) => ({ ...d, groups: d.groups.filter((_, idx) => idx !== i) }))
  }

  const addWords = (i: number) => {
    const items = parseWordsText(wordText)
    if (!items.length) {
      setFileMsg('未解析出词条，格式：每行「单词 释义」')
      return
    }
    setDraft((d) => ({
      ...d,
      groups: d.groups.map((g, idx) =>
        idx === i ? { ...g, words: [...g.words, ...items] } : g,
      ),
    }))
    setWordText('')
    setFileMsg(`已添加 ${items.length} 个单词。`)
  }

  const removeWord = (gi: number, wi: number) => {
    setDraft((d) => ({
      ...d,
      groups: d.groups.map((g, idx) =>
        idx === gi ? { ...g, words: g.words.filter((_, w) => w !== wi) } : g,
      ),
    }))
  }

  const addEssay = () => {
    const items = parseEssaysText(essayText)
    if (!items.length) {
      setFileMsg('未解析出作文，请用空行分段')
      return
    }
    setDraft((d) => ({ ...d, essays: [...d.essays, ...items] }))
    setEssayText('')
    setFileMsg(`已添加 ${items.length} 篇作文。`)
  }

  const total = countPack(draft)
  const canSave = draft.name.trim().length > 0 && total > 0

  return (
    <Modal
      title="新建投稿"
      onClose={onClose}
      footer={
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button disabled={!canSave || busy} onClick={() => void onSaved({ ...draft, updatedAt: Date.now() })}>
            {busy ? '提交中…' : `提交投稿（${total} 条）`}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => setKind('words')}
            className={`rounded-xl border px-3 py-2 text-sm ${
              draft.kind === 'words'
                ? 'border-indigo-200 bg-indigo-50 font-medium text-indigo-600'
                : 'border-stone-200 text-stone-500'
            }`}
          >
            <FolderOpen size={15} className="mr-1 inline" />
            单词集
          </button>
          <button
            onClick={() => setKind('essays')}
            className={`rounded-xl border px-3 py-2 text-sm ${
              draft.kind === 'essays'
                ? 'border-indigo-200 bg-indigo-50 font-medium text-indigo-600'
                : 'border-stone-200 text-stone-500'
            }`}
          >
            <FileText size={15} className="mr-1 inline" />
            作文集
          </button>
        </div>

        <div>
          <p className="mb-1 text-xs font-medium text-stone-500">集合名称（必填）</p>
          <input
            value={draft.name}
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
            placeholder="例如：高三英语单词"
            className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-indigo-300"
          />
        </div>
        <div>
          <p className="mb-1 text-xs font-medium text-stone-500">简介（可选）</p>
          <input
            value={draft.description ?? ''}
            onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
            placeholder="一句话说明这个集合"
            className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-indigo-300"
          />
        </div>

        <div className="rounded-xl border border-stone-100 bg-stone-50/70 p-3">
          <p className="text-xs font-medium text-stone-600">导入文件后仍可编辑（.txt/.md/.csv/.docx/.pdf）</p>
          <input
            type="file"
            accept=".txt,.md,.csv,.docx,.pdf"
            onChange={(e) => void importFile(e.target.files?.[0])}
            className="mt-2 block w-full text-xs text-stone-500"
          />
          {fileMsg ? <p className="mt-2 text-[11px] text-indigo-500">{fileMsg}</p> : null}
        </div>

        {draft.kind === 'words' ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-stone-600">分类组（下载后各自成为词库）</p>
              <Button size="sm" variant="secondary" onClick={addGroup}>
                <Plus size={14} />
                新建分类
              </Button>
            </div>
            {draft.groups.map((g, i) => (
              <div key={i} className="rounded-xl border border-stone-200 p-3">
                <div className="flex items-center justify-between gap-2">
                  <button onClick={() => renameGroup(i)} className="truncate text-sm font-medium text-stone-700">
                    {g.name} <span className="text-xs text-stone-400">({g.words.length} 词)</span>
                  </button>
                  <button onClick={() => removeGroup(i)} className="text-stone-300 hover:text-red-500" aria-label="删除分类">
                    <Trash2 size={15} />
                  </button>
                </div>
                {g.words.length ? (
                  <div className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                    {g.words.map((w, wi) => (
                      <div key={wi} className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate text-stone-600">
                          <span className="font-medium text-stone-800">{w.word}</span> {w.pos ? `${w.pos}. ` : ''}
                          {w.meaning}
                        </span>
                        <button onClick={() => removeWord(i, wi)} className="shrink-0 text-stone-300 hover:text-red-500" aria-label="删除单词">
                          <X size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-stone-400">暂无单词</p>
                )}
                <div className="mt-2 flex gap-1">
                  <input
                    value={wordText}
                    onChange={(e) => setWordText(e.target.value)}
                    placeholder="每行：单词 释义"
                    className="min-w-0 flex-1 rounded-lg border border-stone-200 px-2 py-1.5 text-xs outline-none focus:border-indigo-300"
                  />
                  <button onClick={() => addWords(i)} className="shrink-0 rounded-lg bg-stone-800 px-3 text-xs text-white">
                    添加
                  </button>
                </div>
              </div>
            ))}
            {!draft.groups.length ? (
              <p className="rounded-xl border border-dashed border-stone-200 py-6 text-center text-xs text-stone-400">
                先「新建分类」，或直接导入文件自动建组。
              </p>
            ) : null}
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm font-semibold text-stone-600">作文（空行分段，第一段标题）</p>
            {draft.essays.map((e, i) => (
              <div key={i} className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 px-3 py-2 text-xs">
                <span className="truncate text-stone-700">{e.title}</span>
                <button
                  onClick={() => setDraft((d) => ({ ...d, essays: d.essays.filter((_, x) => x !== i) }))}
                  className="shrink-0 text-stone-300 hover:text-red-500"
                  aria-label="删除作文"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            <textarea
              value={essayText}
              onChange={(e) => setEssayText(e.target.value)}
              placeholder="粘贴作文，空行分隔多篇，每篇第一行为标题"
              rows={5}
              className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-indigo-300"
            />
            <Button size="sm" variant="secondary" onClick={addEssay}>
              <Plus size={14} />
              添加作文
            </Button>
          </div>
        )}

        {draft.status === 'approved' ? (
          <p className="flex items-center gap-1 text-xs text-emerald-600">
            <ShieldCheck size={14} />
            已发布合集
          </p>
        ) : null}
      </div>
    </Modal>
  )
}
