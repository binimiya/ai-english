import { db } from '../db'
import { normalizeStep } from './srs'
import type { StudyPlan, Word } from '../types'

/** 本地日期键（YYYY-MM-DD），用于每日新词配额 */
export function todayKey(): string {
  const d = new Date()
  const m = `${d.getMonth() + 1}`.padStart(2, '0')
  const day = `${d.getDate()}`.padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

export async function activePlan(): Promise<StudyPlan | undefined> {
  return db.plans.filter((p) => !p.deleted && p.status === 'active').first()
}

export async function startPlan(
  name: string,
  deckIds: number[],
  dailyNew: number,
  endMode: StudyPlan['endMode'],
): Promise<StudyPlan> {
  const now = Date.now()
  await db.transaction('rw', db.plans, async () => {
    const old = await db.plans.filter((p) => !p.deleted && p.status === 'active').toArray()
    for (const p of old) await db.plans.update(p.id!, { status: 'ended', endedAt: now })
  })
  const plan: StudyPlan = {
    name: name.trim() || '背诵阶段',
    deckIds,
    dailyNew,
    endMode,
    status: 'active',
    startedAt: now,
    lastSessionDate: todayKey(),
    newToday: 0,
  }
  const id = await db.plans.add(plan)
  return { ...plan, id }
}

export async function endPlan(): Promise<void> {
  const p = await activePlan()
  if (p) await db.plans.update(p.id!, { status: 'ended', endedAt: Date.now() })
}

/** 今日剩余可投放新词数；跨天自动重置配额 */
export async function remainingNewToday(plan: StudyPlan): Promise<number> {
  const key = todayKey()
  if (plan.lastSessionDate !== key) {
    await db.plans.update(plan.id!, { lastSessionDate: key, newToday: 0 })
    return Math.max(0, plan.dailyNew)
  }
  return Math.max(0, plan.dailyNew - (plan.newToday ?? 0))
}

export async function consumeNewQuota(plan: StudyPlan, count: number): Promise<void> {
  const key = todayKey()
  const used = plan.lastSessionDate === key ? (plan.newToday ?? 0) : 0
  await db.plans.update(plan.id!, { lastSessionDate: key, newToday: used + count })
}

/** 范围内单词 */
export async function scopeWords(plan: StudyPlan): Promise<Word[]> {
  const ids = plan.deckIds
  return db.words
    .filter((w) => !w.deleted && (!ids.length || ids.some((id) => w.deckIds.includes(id))))
    .toArray()
}

/** 背完范围自动结束：范围内所有单词都已完成新词第一轮（step >= 1） */
export async function scopeComplete(plan: StudyPlan): Promise<boolean> {
  if (plan.endMode !== 'finish') return false
  const words = await scopeWords(plan)
  if (!words.length) return false
  return words.every((w) => normalizeStep(w.srs) >= 1)
}
