import type { EssayPhrase } from '../types'

export function toParagraphs(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
}

export function paragraphsToText(paras: string[]): string {
  return paras.join('\n\n')
}

const CJK_G = /[\u4e00-\u9fff]/g
const CJK_RUN = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]+/g
const ANNOTATION_LINE =
  /^\s*(注|注释|译文|翻译|解析|点评|批注|老师|教师|答案|语法|单词|词组|知识点|讲解|拓展|上下句|Note|Notes|Translation|Meaning|Answer)\s*[:：]/i

export function stripAnnotations(text: string): string {
  let s = text.replace(/\r\n?/g, '\n')
  s = s.replace(/[（(][^（）()\n]*[\u4e00-\u9fff][^（）()\n]*[）)]/g, ' ')
  s = s.replace(/[【［[][^】］\]\n]*[\u4e00-\u9fff][^】］\]\n]*[】］\]]/g, ' ')
  const lines = s.split('\n').map((line) => {
    if (!line.trim()) return ''
    if (ANNOTATION_LINE.test(line)) return ''
    const cjk = (line.match(CJK_G) ?? []).length
    const letters = (line.match(/[A-Za-z]/g) ?? []).length
    if (!cjk) return line.replace(/[ \t]{2,}/g, ' ').trimEnd()
    if (!letters) return ''
    if (cjk / (cjk + letters) > 0.6 && letters < 6) return ''
    return line
      .replace(CJK_RUN, ' ')
      .replace(/\s+([.,!?;:])/g, '$1')
      .replace(/[ \t]{2,}/g, ' ')
      .trim()
  })
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export interface Segment {
  text: string
  phrase?: string
  zh?: string
}

export function splitWithPhrases(paragraph: string, phrases: EssayPhrase[]): Segment[] {
  const valid = [...phrases]
    .filter((p) => p.w && p.w.trim().length > 1)
    .sort((a, b) => b.w.trim().length - a.w.trim().length)
  const hits: { start: number; end: number; phrase: EssayPhrase }[] = []
  for (const p of valid) {
    const re = new RegExp(`(?<![A-Za-z])${escapeRe(p.w.trim())}(?![A-Za-z])`, 'gi')
    let m: RegExpExecArray | null
    while ((m = re.exec(paragraph))) {
      const start = m.index
      const end = start + m[0].length
      if (!hits.some((h) => start < h.end && end > h.start)) {
        hits.push({ start, end, phrase: p })
      }
      if (m.index === re.lastIndex) re.lastIndex += 1
    }
  }
  hits.sort((a, b) => a.start - b.start)
  const out: Segment[] = []
  let pos = 0
  for (const h of hits) {
    if (h.start > pos) out.push({ text: paragraph.slice(pos, h.start) })
    out.push({ text: paragraph.slice(h.start, h.end), phrase: h.phrase.w, zh: h.phrase.zh })
    pos = h.end
  }
  if (pos < paragraph.length) out.push({ text: paragraph.slice(pos) })
  return out
}
