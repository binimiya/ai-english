import { useLiveQuery } from 'dexie-react-hooks'
import { BookOpen, Bot, CloudCheck, Download, FileSpreadsheet, HardDrive, Info, Lock, Share2, Sparkles, Trash2, Upload } from 'lucide-react'
import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CloudSyncCard } from '../components/CloudSync'
import { Card } from '../components/ui'
import { db } from '../db'
import { exportBackup, importBackup } from '../lib/backup'
import { toAnkiCsv } from '../lib/csv'
import { seedDemo } from '../lib/demo'
import { downloadFile } from '../lib/format'
import { EDGE_VOICES, loadVoices, speakText, voiceDiagnostics } from '../lib/pronounce'
import { checkCloudAi, syncAiConfig } from '../lib/aiSync'
import { useSettings } from '../lib/settings'

export function Settings() {
  const {
    dailyNew,
    setDailyNew,
    accent,
    setAccent,
    voiceUs,
    voiceUk,
    setVoice,
    edgeVoiceUs,
    edgeVoiceUk,
    setEdgeVoice,
    ai,
    aiFromCloud,
    setAi,
  } = useSettings()
  const [aiUnlock, setAiUnlock] = useState(false)
  const [aiCheck, setAiCheck] = useState<{ busy: boolean; msg: string; ok: boolean }>({ busy: false, msg: '', ok: true })
  const navigate = useNavigate()
  const [busy, setBusy] = useState<string | null>(null)
  const importRef = useRef<HTMLInputElement>(null)
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [diag, setDiag] = useState({ total: 0, english: [] as string[], hasUs: false, hasUk: false })

  useEffect(() => {
    void syncAiConfig()
  }, [])

  useEffect(() => {
    let alive = true
    const sync = () => {
      if (!alive) return
      setDiag(voiceDiagnostics())
      const list = window.speechSynthesis?.getVoices?.() ?? []
      setVoices(list)
    }
    void loadVoices().then(sync)
    const handler = () => sync()
    try {
      window.speechSynthesis?.addEventListener('voiceschanged', handler)
    } catch {
      /* ignore */
    }
    return () => {
      alive = false
      try {
        window.speechSynthesis?.removeEventListener('voiceschanged', handler)
      } catch {
        /* ignore */
      }
    }
  }, [])

  const stats = useLiveQuery(async () => {
    const [words, decks, reviews] = await Promise.all([
      db.words.filter((w) => !w.deleted).count(),
      db.decks.filter((d) => !d.deleted).count(),
      db.reviews.count(),
    ])
    return { words, decks, reviews }
  }, [])

  const doExportJson = async () => {
    setBusy('正在打包备份…')
    try {
      const payload = await exportBackup()
      const date = new Date().toISOString().slice(0, 10)
      downloadFile(JSON.stringify(payload), `ai英语备份-${date}.json`, 'application/json')
    } finally {
      setBusy(null)
    }
  }

  const doExportCsv = async () => {
    const words = await db.words.filter((w) => !w.deleted).toArray()
    if (!words.length) {
      window.alert('词库为空')
      return
    }
    const date = new Date().toISOString().slice(0, 10)
    downloadFile(toAnkiCsv(words), `单词列表-${date}.csv`, 'text/csv;charset=utf-8')
  }

  const doImport = async (file: File) => {
    setBusy('正在导入备份…')
    try {
      const stats = await importBackup(file)
      window.alert(
        `导入完成：单词 ${stats.words} 个，跳过 ${stats.skipped} 个，词库 ${stats.decks} 个，复习记录 ${stats.reviews} 条，作文 ${stats.essays} 篇`,
      )
    } catch (e) {
      window.alert(`导入失败：${e instanceof Error ? e.message : '文件格式不正确'}`)
    } finally {
      setBusy(null)
    }
  }

  const doSeed = async () => {
    const added = await seedDemo()
    window.alert(added ? `已载入 ${added} 个示例单词` : '示例词已存在')
  }

  const doClear = async () => {
    if (
      !window.confirm(
        '将删除本机所有单词、词库、复习记录和作文，且不可恢复。已开启云同步时，下次联网同步会从云端重新拉回数据；作文若没回来，可到「设置 → 云同步 → 检查并恢复作文」找回。确定继续？',
      )
    )
      return
    await db.transaction('rw', [db.words, db.decks, db.reviews, db.essays], async () => {
      await db.words.clear()
      await db.decks.clear()
      await db.reviews.clear()
      await db.essays.clear()
    })
    window.alert('已清空')
  }

  return (
    <div className="space-y-4">
      <header className="px-1">
        <h1 className="text-2xl font-bold tracking-tight">设置</h1>
      </header>

      <Card className="p-4">
        <h2 className="text-sm font-semibold text-stone-500">学习偏好</h2>
        <div className="mt-4 space-y-5">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm text-stone-600">每组新词上限</span>
              <span className="text-sm font-medium text-indigo-600">{dailyNew} 个</span>
            </div>
            <input
              type="range"
              min={0}
              max={60}
              step={5}
              value={dailyNew}
              onChange={(e) => setDailyNew(Number(e.target.value))}
              className="w-full accent-indigo-600"
            />
          </div>
          <div>
            <p className="mb-2 text-sm text-stone-600">默认发音</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setAccent('us')}
                className={`rounded-xl border px-3 py-2.5 text-sm ${
                  accent === 'us'
                    ? 'border-indigo-200 bg-indigo-50 font-medium text-indigo-600'
                    : 'border-stone-200 bg-white text-stone-500'
                }`}
              >
                美式发音
              </button>
              <button
                onClick={() => setAccent('uk')}
                className={`rounded-xl border px-3 py-2.5 text-sm ${
                  accent === 'uk'
                    ? 'border-indigo-200 bg-indigo-50 font-medium text-indigo-600'
                    : 'border-stone-200 bg-white text-stone-500'
                }`}
              >
                英式发音
              </button>
            </div>
          </div>
        </div>
      </Card>

      <Card className="p-4">
        <h2 className="text-sm font-semibold text-stone-500">发音音色</h2>
        <p className="mt-1 text-[11px] leading-5 text-stone-400">
          朗读优先使用 Edge 自然语音（和 Edge 浏览器「大声朗读 / 翻译」同款神经音色，需要联网）。
          合成失败时会自动退回有道词典音、百度朗读和系统语音。
        </p>
        <div className="mt-3 space-y-3">
          {(['us', 'uk'] as const).map((key) => {
            const value = key === 'us' ? edgeVoiceUs : edgeVoiceUk
            return (
              <div key={`edge-${key}`}>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-sm text-stone-600">
                    {key === 'us' ? '美音 · Edge 语音' : '英音 · Edge 语音'}
                  </span>
                  <button
                    onClick={() =>
                      speakText('Reading English aloud every day makes your sense of language stronger.', key)
                    }
                    className="text-[11px] font-medium text-indigo-600"
                  >
                    试听（Edge 语音）
                  </button>
                </div>
                <select
                  value={value}
                  onChange={(e) => setEdgeVoice(key, e.target.value)}
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-700 outline-none focus:border-indigo-300"
                >
                  <option value="">自动选择（推荐）</option>
                  {EDGE_VOICES[key].map((v) => (
                    <option key={`${key}-${v.id}`} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
            )
          })}
        </div>
        <div className="mt-4 border-t border-stone-100 pt-3">
          <p className="text-sm font-medium text-stone-600">系统语音（离线兜底）</p>
          <p className="mt-1 text-[11px] leading-5 text-stone-400">
            联网正常时一般用不到，只有 Edge 和在线朗读都失败才会用。
          </p>
        </div>
        <div className="mt-3 space-y-3">
          {(['us', 'uk'] as const).map((key) => {
            const value = key === 'us' ? voiceUs : voiceUk
            return (
              <div key={key}>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-sm text-stone-600">{key === 'us' ? '美音音色' : '英音音色'}</span>
                  <button
                    onClick={() =>
                      speakText('Reading English aloud every day makes your sense of language stronger.', key, {
                        voiceName: value || undefined,
                        systemOnly: true,
                      })
                    }
                    className="text-[11px] font-medium text-indigo-600"
                  >
                    试听（系统语音）
                  </button>
                </div>
                <select
                  value={value}
                  onChange={(e) => setVoice(key, e.target.value)}
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-700 outline-none focus:border-indigo-300"
                >
                  <option value="">自动选择（推荐）</option>
                  {voices.map((v) => (
                    <option key={`${key}-${v.name}-${v.lang}`} value={v.name}>
                      {v.name} · {v.lang}
                    </option>
                  ))}
                </select>
              </div>
            )
          })}
          <div className="rounded-xl bg-stone-50 px-3 py-2.5 text-[11px] leading-5 text-stone-500">
            系统里共 {diag.total} 个语音，英语语音 {diag.english.length} 个
            {diag.english.length ? `：${diag.english.join('、')}` : ''}。
            {diag.total > 0 && diag.english.length === 0 ? (
              <span className="mt-1 block text-amber-600">
                这台电脑没装英语语音，朗读英文会退回中文音色，英美音也听不出区别。
                请点下面按钮，在「语言和区域」里添加 English (United States) 或 English (United Kingdom)，装完回到这里重新试听。
              </span>
            ) : null}
            {diag.english.length > 0 && !diag.hasUk ? (
              <span className="mt-1 block text-amber-600">
                当前没有英式语音（en-GB），英音会先用美式音色代替。装上 English (United Kingdom) 后就会区分。
              </span>
            ) : null}
          </div>
          <button
            onClick={() => {
              const bridge = window.aiEnglishSystem
              if (bridge) void bridge.openSpeechSettings()
              else
                window.alert(
                  '请在系统设置里打开「时间和语言 → 语言和区域 → 添加语言」，添加 English (United States) 或 English (United Kingdom)，并勾选语音包。装完重启软件即可。',
                )
            }}
            className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm font-medium text-stone-600 active:scale-[0.99]"
          >
            打开系统语音设置
          </button>
        </div>
      </Card>

      <Card className="p-2">
        <ActionRow
          icon={<BookOpen size={17} />}
          title="使用说明"
          hint="功能讲解、AI Key 配置、手机同步"
          onClick={() => navigate('/help')}
        />
        <div className="my-1 h-px bg-stone-100" />
        <ActionRow
          icon={<Share2 size={17} />}
          title="共享合集"
          hint="下载别人上传的词库/作文集，或投稿自己的集合"
          onClick={() => navigate('/share')}
        />
      </Card>

      <Card className="p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-stone-500">
            <Bot size={16} />
            <h2 className="text-sm font-semibold">AI 识别（拍照导入）</h2>
          </div>
          <div className="flex items-center gap-1.5">
            {aiFromCloud && !aiUnlock ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-600">
                <CloudCheck size={12} />
                云端已同步配置
              </span>
            ) : null}
            <button
              type="button"
              disabled={aiCheck.busy}
              onClick={async () => {
                setAiCheck({ busy: true, msg: '', ok: true })
                try {
                  const r = await checkCloudAi()
                  if (r.status === 'pulled') setAiUnlock(false)
                  setAiCheck({ busy: false, msg: r.message, ok: r.status !== 'error' && r.status !== 'no-session' && r.status !== 'no-cloud' })
                } catch (e) {
                  setAiCheck({ busy: false, msg: e instanceof Error ? e.message : '检测失败', ok: false })
                }
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-600 disabled:opacity-50"
            >
              {aiCheck.busy ? '检测中…' : '检测云端接入'}
            </button>
          </div>
        </div>
        {aiCheck.msg ? (
          <p className={`mt-2 rounded-lg px-2.5 py-1.5 text-[11px] leading-5 ${aiCheck.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
            {aiCheck.msg}
          </p>
        ) : null}
        <p className="mt-2 text-xs leading-5 text-stone-400">
          导入时可以一句话指定识别哪些词，例如「只识别绿色字体的单词」。推荐智谱 GLM-4V-Flash（免费）：到{' '}
          <a
            href="https://open.bigmodel.cn/"
            target="_blank"
            rel="noreferrer"
            className="text-indigo-600 underline underline-offset-2"
          >
            open.bigmodel.cn
          </a>{' '}
          注册，在「API Keys」创建 Key 后粘到下面。一台设备配置好后，另一台登录同一账号会自动同步。
        </p>
        <div className="mt-3 space-y-2">
          <input
            type="password"
            value={ai.apiKey}
            onChange={(e) => setAi({ apiKey: e.target.value })}
            placeholder="API Key（登录账号后在电脑/手机间自动同步）"
            autoComplete="off"
            disabled={aiFromCloud && !aiUnlock}
            className="w-full rounded-xl border border-stone-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-300 disabled:cursor-not-allowed disabled:bg-stone-50 disabled:text-stone-400"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              value={ai.baseUrl}
              onChange={(e) => setAi({ baseUrl: e.target.value })}
              placeholder="服务地址"
              disabled={aiFromCloud && !aiUnlock}
              className="w-full rounded-xl border border-stone-200 px-3 py-2.5 text-xs outline-none focus:border-indigo-300 disabled:cursor-not-allowed disabled:bg-stone-50 disabled:text-stone-400"
            />
            <input
              value={ai.model}
              onChange={(e) => setAi({ model: e.target.value })}
              placeholder="模型"
              disabled={aiFromCloud && !aiUnlock}
              className="w-full rounded-xl border border-stone-200 px-3 py-2.5 text-xs outline-none focus:border-indigo-300 disabled:cursor-not-allowed disabled:bg-stone-50 disabled:text-stone-400"
            />
          </div>
          {aiFromCloud && !aiUnlock ? (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-50/70 px-3 py-2 text-[11px] leading-5 text-emerald-700">
              <span className="flex items-center gap-1">
                <Lock size={12} className="shrink-0" />
                本机已自动匹配云端配置，内容已锁定，避免两端不一致。
              </span>
              <button
                type="button"
                onClick={() => setAiUnlock(true)}
                className="shrink-0 font-medium text-indigo-600 underline underline-offset-2"
              >
                解锁修改
              </button>
            </div>
          ) : (
            <p className="text-[11px] leading-5 text-stone-400">
              识别时照片经本机代理直接发往上面的服务，不经过其他服务器。改完立即生效。
            </p>
          )}
        </div>
      </Card>

      <Card className="p-4">
        <h2 className="text-sm font-semibold text-stone-500">数据</h2>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-stone-50 py-2.5">
            <p className="text-lg font-bold text-stone-800">{stats?.words ?? 0}</p>
            <p className="text-[10px] text-stone-400">单词</p>
          </div>
          <div className="rounded-xl bg-stone-50 py-2.5">
            <p className="text-lg font-bold text-stone-800">{stats?.decks ?? 0}</p>
            <p className="text-[10px] text-stone-400">词库</p>
          </div>
          <div className="rounded-xl bg-stone-50 py-2.5">
            <p className="text-lg font-bold text-stone-800">{stats?.reviews ?? 0}</p>
            <p className="text-[10px] text-stone-400">复习次数</p>
          </div>
        </div>

        <div className="mt-4 grid gap-2">
          <ActionRow
            icon={<Download size={17} />}
            title="导出完整备份 (JSON)"
            hint="包含单词、词库、发音、复习进度"
            onClick={() => void doExportJson()}
          />
          <ActionRow
            icon={<Upload size={17} />}
            title="导入备份"
            hint="其他设备的备份可在这里合并"
            onClick={() => importRef.current?.click()}
          />
          <ActionRow
            icon={<FileSpreadsheet size={17} />}
            title="导出 Anki CSV"
            hint="可导入 Anki / 其他背单词软件"
            onClick={() => void doExportCsv()}
          />
          <ActionRow
            icon={<Sparkles size={17} />}
            title="载入示例词库"
            hint="8 个演示单词，用于体验复习"
            onClick={() => void doSeed()}
          />
          <ActionRow
            icon={<Trash2 size={17} />}
            title="清空所有数据"
            hint="不可恢复，请先导出备份"
            danger
            onClick={() => void doClear()}
          />
        </div>

        <input
          ref={importRef}
          type="file"
          accept="application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void doImport(file)
            e.target.value = ''
          }}
        />
        {busy ? <p className="mt-3 text-xs text-indigo-500">{busy}</p> : null}
      </Card>

      <CloudSyncCard />

      <Card className="p-4 text-xs leading-6 text-stone-400">
        <div className="mb-2 flex items-center gap-1.5 text-stone-500">
          <Info size={15} />
          <span className="text-sm font-semibold">数据来源</span>
        </div>
        <p>
          释义、音标、例句、拓展来自有道词典网页接口（非官方、免费）及开源词典 fallback；OCR 使用
          Tesseract.js 本地识别；拍摄条件筛选（如绿色单词）可选使用智谱 GLM-4V-Flash 视觉模型；双语例句来自 Tatoeba（CC BY 2.0
          FR）；四六级词库来自 ECDICT 开源词典（MIT）与 maoyu-vocab 真题高频词表（MIT）。以上内容版权归原始网站与词典作者所有，仅供个人学习使用，请勿公开分发或大规模抓取。
        </p>
        <p className="mt-2 flex items-center gap-1.5">
          <HardDrive size={13} />
          推荐定期导出 JSON 备份，防止浏览器清理网站数据。
        </p>
      </Card>
    </div>
  )
}

function ActionRow({
  icon,
  title,
  hint,
  onClick,
  danger,
}: {
  icon: ReactNode
  title: string
  hint: string
  onClick: () => void
  danger?: boolean
}) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-3 rounded-xl border border-stone-100 bg-white px-3 py-2.5 text-left transition hover:bg-stone-50"
    >
      <span
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
          danger ? 'bg-red-50 text-red-500' : 'bg-stone-100 text-stone-500'
        }`}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block text-sm ${danger ? 'text-red-500' : 'text-stone-700'}`}>{title}</span>
        <span className="block truncate text-[11px] text-stone-400">{hint}</span>
      </span>
    </button>
  )
}
