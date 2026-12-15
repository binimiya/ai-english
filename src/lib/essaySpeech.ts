export interface SpeechUnit {
  text: string
  para: number
}

export interface EssaySpeechLayout {
  units: SpeechUnit[]
  paraStart: number[]
  paraEnd: number[]
}

/** 把超长句子按逗号/空格切成不超过 max 的片段，避免单条朗读请求过长 */
function splitLong(text: string, max = 280): string[] {
  if (text.length <= max) return [text]
  const out: string[] = []
  let rest = text.trim()
  while (rest.length > max) {
    const slice = rest.slice(0, max)
    let cut = Math.max(slice.lastIndexOf(', '), slice.lastIndexOf('; '), slice.lastIndexOf(' '))
    if (cut < max * 0.4) cut = max
    const piece = rest.slice(0, cut).trim()
    if (piece) out.push(piece)
    rest = rest.slice(cut).trim()
  }
  if (rest) out.push(rest)
  return out
}

function splitParagraph(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const parts = clean.match(/[^.!?;]+[.!?;]*/g)?.map((s) => s.trim()).filter(Boolean) ?? [clean]
  const merged: string[] = []
  for (const part of parts) {
    const last = merged[merged.length - 1]
    // 太短的碎片（如引语、缩写残片）并入相邻句，避免一句只有一两个词
    if (last !== undefined && (part.length < 16 || last.length < 16)) {
      merged[merged.length - 1] = `${last} ${part}`.trim()
    } else {
      merged.push(part)
    }
  }
  const out: string[] = []
  for (const s of merged.length ? merged : [clean]) out.push(...splitLong(s))
  return out
}

/** 按段落拆成逐句朗读单元，记录每段对应的起止单元下标 */
export function buildSpeechUnits(paragraphs: string[]): EssaySpeechLayout {
  const units: SpeechUnit[] = []
  const paraStart: number[] = []
  const paraEnd: number[] = []
  paragraphs.forEach((p, pi) => {
    paraStart[pi] = units.length
    for (const s of splitParagraph(p)) units.push({ text: s, para: pi })
    paraEnd[pi] = units.length - 1
  })
  return { units, paraStart, paraEnd }
}
