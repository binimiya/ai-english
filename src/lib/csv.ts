import type { Word } from '../types'

function esc(v: string): string {
  if (/[",\n]/.test(v)) return `"${v.replace(/"/g, '""')}"`
  return v
}

export function toAnkiCsv(words: Word[]): string {
  const header = ['单词', '音标(美)', '释义', '例句', '标签', '发音(美)', '发音(英)']
  const rows = words.map((w) => {
    const meaning = w.senses.map((s) => `${s.pos} ${s.means.join('；')}`.trim()).join('\n')
    const examples = w.examples
      .slice(0, 3)
      .map((e) => `${e.en}${e.zh ? `\n${e.zh}` : ''}`)
      .join('\n\n')
    return [
      w.word,
      w.phoneticUs ?? '',
      meaning,
      examples,
      w.tags.join(' '),
      w.audioUsUrl ?? '',
      w.audioUkUrl ?? '',
    ]
      .map(esc)
      .join(',')
  })
  return '\ufeff' + [header.map(esc).join(','), ...rows].join('\r\n')
}
