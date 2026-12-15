import type { SrsState } from '../types'

export type Grade = 0 | 1 | 2

const DAY = 24 * 60 * 60 * 1000

/** 艾宾浩斯固定阶梯（天）：1 / 2 / 4 / 7 / 15 / 30 */
export const EBBINGHAUS_STEPS = [1, 2, 4, 7, 15, 30] as const
export const MASTERED_STEP = 7

/** 兼容旧数据：没有 step 字段时按 reps / interval 推断当前档位 */
export function normalizeStep(srs: SrsState): number {
  if (typeof srs.step === 'number' && srs.step >= 0) return srs.step
  if (srs.reps <= 0) return 0
  const d = srs.interval || 0
  if (d <= 1) return 1
  let best = 1
  for (let i = 0; i < EBBINGHAUS_STEPS.length; i += 1) {
    if (d >= EBBINGHAUS_STEPS[i]) best = i + 1
  }
  return best
}

export function isMastered(srs: SrsState): boolean {
  return normalizeStep(srs) >= MASTERED_STEP
}

/** 当前档位对应的间隔天数 */
export function stepDays(step: number): number {
  if (step <= 0) return 0
  if (step >= MASTERED_STEP) return 365
  return EBBINGHAUS_STEPS[step - 1]
}

/**
 * 到期复习词评分（三档）：
 * 记得 → 升一档；模糊 → 保持当前档位；忘记 → 退回第 1 档。
 * 30 天档再「记得」→ 毕业，不再进入复习。
 */
export function applyGrade(srs: SrsState, grade: Grade): SrsState {
  const now = Date.now()
  const step = normalizeStep(srs)
  let nextStep = step
  let lapses = srs.lapses

  if (grade === 0) {
    nextStep = 1
    lapses += 1
  } else if (grade === 2) {
    nextStep = Math.min(MASTERED_STEP, step + 1)
  }

  const days = stepDays(nextStep)
  return {
    ...srs,
    step: nextStep,
    interval: days,
    reps: srs.reps + 1,
    lapses,
    due: now + days * DAY,
    lastReview: now,
  }
}

/**
 * 新词第二轮（遮中文，两档）结果：
 * 记住 → 进入艾宾浩斯第 1 档，1 天后复习；
 * 未记住 → 仍为新词，当天重排，不计入正式复习。
 */
export function applyNewWordResult(srs: SrsState, remembered: boolean): SrsState {
  const now = Date.now()
  if (remembered) {
    return {
      ...srs,
      step: 1,
      interval: 1,
      reps: Math.max(1, srs.reps + 1),
      due: now + 1 * DAY,
      lastReview: now,
    }
  }
  return {
    ...srs,
    step: 0,
    interval: 0,
    lapses: srs.lapses + 1,
    due: now,
    lastReview: now,
  }
}

/** 新词连续两次未记住：退回第 1 档，次日重来并计入配额 */
export function applyNewWordGiveUp(srs: SrsState): SrsState {
  const now = Date.now()
  return {
    ...srs,
    step: 1,
    interval: 1,
    reps: Math.max(1, srs.reps + 1),
    lapses: srs.lapses + 1,
    due: now + 1 * DAY,
    lastReview: now,
  }
}

export function intervalLabel(srs: SrsState, grade: Grade): string {
  if (grade === 0) return '退回 1 天后'
  const step = normalizeStep(srs)
  const next = applyGrade(srs, grade)
  if (next.step === MASTERED_STEP) return '已掌握'
  const d = next.interval
  if (d === stepDays(step)) return `仍 ${d} 天后`
  return `${d} 天后`
}

export function nextNewWordLabel(): string {
  return '1 天后'
}
