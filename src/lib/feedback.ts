import { cloudConfigured, humanError, supabase } from './cloud'

export const FEEDBACK_MAX = 1000

export interface FeedbackItem {
  id: string
  content: string
  contact: string | null
  created_at: string
}

export const feedbackConfigured = cloudConfigured

function feedbackError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e)
  if (/does not exist/i.test(raw) && /relation|table/i.test(raw)) {
    return '反馈箱尚未启用：请在 Supabase SQL Editor 执行 supabase/owner-lock.sql'
  }
  if (/row-level security|permission denied/i.test(raw)) {
    return '反馈箱尚未启用：请站主先执行 supabase/owner-lock.sql'
  }
  return humanError(e)
}

export async function submitFeedback(content: string, contact: string): Promise<void> {
  const sb = supabase()
  if (!sb) throw new Error('云端未配置，暂时无法提交建议')
  const text = content.trim()
  if (!text) throw new Error('请先写下建议内容')
  if (text.length > FEEDBACK_MAX) throw new Error(`建议最多 ${FEEDBACK_MAX} 字`)
  const { error } = await sb.schema('api').from('feedback').insert({
    content: text,
    contact: contact.trim() || null,
  })
  if (error) throw new Error(feedbackError(error))
}

export async function fetchFeedback(): Promise<FeedbackItem[]> {
  const sb = supabase()
  if (!sb) throw new Error('云端未配置，暂时无法读取建议')
  const { data, error } = await sb
    .schema('api')
    .from('feedback')
    .select('id, content, contact, created_at')
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) throw new Error(feedbackError(error))
  return (data ?? []) as FeedbackItem[]
}
