import { Inbox, Loader2, MessageSquarePlus, RefreshCw, Send } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Card } from './ui'
import { cloudConfigured, cloudOwnerState, type OwnerState } from '../lib/cloud'
import {
  feedbackConfigured,
  fetchFeedback,
  submitFeedback,
  FEEDBACK_MAX,
  type FeedbackItem,
} from '../lib/feedback'

const COOLDOWN_KEY = 'vocab-feedback-at'
const COOLDOWN_MS = 20_000

export function FeedbackCard() {
  const [owner, setOwner] = useState<OwnerState | null>(null)
  const [content, setContent] = useState('')
  const [contact, setContact] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [tone, setTone] = useState<'info' | 'success' | 'error'>('info')
  const [items, setItems] = useState<FeedbackItem[]>([])
  const [loading, setLoading] = useState(false)
  const [listError, setListError] = useState<string | null>(null)

  useEffect(() => {
    if (!cloudConfigured) return
    let alive = true
    void cloudOwnerState().then((state) => {
      if (alive) setOwner(state)
    })
    return () => {
      alive = false
    }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setListError(null)
    try {
      setItems(await fetchFeedback())
    } catch (e) {
      setListError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (owner === 'owner') void load()
  }, [owner, load])

  const submit = async () => {
    const text = content.trim()
    if (!text) {
      setTone('error')
      setMessage('请先写下建议内容')
      return
    }
    const last = Number(localStorage.getItem(COOLDOWN_KEY) ?? 0)
    if (Date.now() - last < COOLDOWN_MS) {
      setTone('error')
      setMessage('刚提交过，请稍等半分钟再发')
      return
    }
    setBusy(true)
    setMessage(null)
    try {
      await submitFeedback(text, contact)
      localStorage.setItem(COOLDOWN_KEY, String(Date.now()))
      setContent('')
      setTone('success')
      setMessage('建议已提交，只有站主能看到，感谢反馈！')
      if (owner === 'owner') void load()
    } catch (e) {
      setTone('error')
      setMessage(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="p-4">
      <div className="flex items-center gap-1.5 text-stone-500">
        <MessageSquarePlus size={15} />
        <h2 className="text-sm font-semibold">修改建议</h2>
        {owner === 'owner' ? (
          <span className="ml-auto text-[11px] font-medium text-emerald-600">站主可见</span>
        ) : null}
      </div>
      <p className="mt-2 text-xs leading-5 text-stone-400">
        使用中遇到问题、发现错误或想要新功能，都可以写在这里。建议只会发送给站主账号，其他使用者看不到。
      </p>

      {!feedbackConfigured ? (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-700">
          云端未配置，暂时无法提交建议。
        </p>
      ) : (
        <>
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={3}
            maxLength={FEEDBACK_MAX}
            placeholder="比如：希望复习页增加……"
            className="mt-3 w-full resize-none rounded-xl border border-stone-200 px-3 py-2.5 text-sm leading-6 outline-none focus:border-indigo-300"
          />
          <div className="mt-2 flex gap-2">
            <input
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              maxLength={200}
              placeholder="联系方式（选填）"
              className="min-w-0 flex-1 rounded-xl border border-stone-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-300"
            />
            <button
              onClick={() => void submit()}
              disabled={busy}
              className="flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white disabled:opacity-60"
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              提交
            </button>
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-stone-300">
            <span>只有站主能读到建议</span>
            <span>
              {content.length}/{FEEDBACK_MAX}
            </span>
          </div>
          {message ? (
            <p
              className={`mt-2 text-xs leading-5 ${
                tone === 'error'
                  ? 'text-red-500'
                  : tone === 'success'
                    ? 'text-emerald-600'
                    : 'text-indigo-500'
              }`}
            >
              {message}
            </p>
          ) : null}
        </>
      )}

      {owner === 'owner' ? (
        <div className="mt-4 border-t border-stone-100 pt-3">
          <div className="flex items-center gap-1.5">
            <Inbox size={14} className="text-indigo-500" />
            <h3 className="text-xs font-semibold text-stone-600">收到的建议</h3>
            <span className="text-[11px] text-stone-400">
              {items.length ? `共 ${items.length} 条` : ''}
            </span>
            <button
              onClick={() => void load()}
              disabled={loading}
              className="ml-auto flex items-center gap-1 text-[11px] text-stone-400 hover:text-stone-600 disabled:opacity-50"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              刷新
            </button>
          </div>
          {listError ? (
            <p className="mt-2 text-xs leading-5 text-red-500">{listError}</p>
          ) : loading && items.length === 0 ? (
            <p className="mt-2 text-xs text-stone-400">正在读取…</p>
          ) : items.length === 0 ? (
            <p className="mt-2 text-xs text-stone-400">还没有收到建议。</p>
          ) : (
            <ul className="mt-2 max-h-72 space-y-2 overflow-y-auto pr-0.5">
              {items.map((item) => (
                <li key={item.id} className="rounded-xl bg-stone-50 px-3 py-2.5">
                  <p className="whitespace-pre-wrap break-words text-sm leading-6 text-stone-700">
                    {item.content}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-400">
                    <span>{new Date(item.created_at).toLocaleString()}</span>
                    {item.contact ? <span className="break-all">联系：{item.contact}</span> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </Card>
  )
}
