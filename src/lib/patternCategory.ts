import type { EssayPattern } from '../types'

export const PATTERN_CATEGORIES = [
  '开头',
  '过渡',
  '顺承',
  '逻辑词',
  '论据',
  '论点',
  '结尾',
  '应用文',
  '替换词',
  '谚语',
] as const

export type PatternCategory = (typeof PATTERN_CATEGORIES)[number]

const CATEGORY_SET = new Set<string>(PATTERN_CATEGORIES)

const POSITION_CATEGORY: Record<string, PatternCategory> = {
  'P1-1': '开头',
  'P1-2': '论点',
  'P2-L': '逻辑词',
  'P2-G': '顺承',
  'P2-E': '论据',
  'P3-1': '结尾',
  'P3-2': '结尾',
  APP: '应用文',
}

export function positionCategory(position?: string): PatternCategory | undefined {
  if (!position) return undefined
  return POSITION_CATEGORY[position.trim().toUpperCase()]
}

export function coerceCategory(raw: unknown, position?: string): PatternCategory | undefined {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (CATEGORY_SET.has(text)) return text as PatternCategory
  return positionCategory(position)
}

export function patternCategory(p: EssayPattern): PatternCategory | undefined {
  return coerceCategory(p.category, p.position)
}
