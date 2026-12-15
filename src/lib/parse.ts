const POS_TOKEN = /^(n|v|vt|vi|adj|adv|prep|pron|conj|num|art|int|aux|abbr|pl)\.?$/i
const ABBREV_WORDS = new Set(['sb', 'sth', 'etc', 'eg', 'ie', 'esp', 'approx', 'vs'])

const WORD_SRC = "[A-Za-z]+(?:['’\\-][A-Za-z]+)*(?:\\.[A-Za-z]+)*\\.?"
const CONNECTOR_SRC = '[\\/()（）\\[\\]{}|]+'
const PHRASE_SRC = `${WORD_SRC}(?:(?:\\s+|\\s*${CONNECTOR_SRC}\\s*)${WORD_SRC})*[)\\]）]*`
const WORD_RE = new RegExp(WORD_SRC, 'g')

export interface PhraseEntry {
  word: string
  count: number
  words: string[]
}

function keepTrailingDot(text: string): boolean {
  const m = text.match(/([A-Za-z]+(?:\.[A-Za-z]+)*)\.$/)
  if (!m) return false
  return m[1].includes('.') || ABBREV_WORDS.has(m[1].toLowerCase())
}

export function cleanWordToken(token: string): string {
  return token
    .replace(/[’‘]/g, "'")
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/^[^a-z]+|[^a-z]+$/g, '')
}

export function phraseRuns(text: string): string[] {
  return text.match(new RegExp(PHRASE_SRC, 'g')) ?? []
}

export function takeEntry(run: string): PhraseEntry | null {
  const tokens = [...run.matchAll(WORD_RE)].map((m) => {
    const start = m.index ?? 0
    return { text: m[0], start, end: start + m[0].length }
  })
  if (!tokens.length) return null

  let keep = tokens.length
  while (keep > 1) {
    const t = tokens[keep - 1].text
    if (POS_TOKEN.test(t) || t.replace(/\./g, '').length <= 1) keep -= 1
    else break
  }

  let end = tokens[keep - 1].end
  const close = /^[)\]）]*/.exec(run.slice(end))
  if (close) end += close[0].length

  let word = run
    .slice(tokens[0].start, end)
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[)\]）]+/, '')
    .toLowerCase()
  if (word.endsWith('.') && !keepTrailingDot(word)) word = word.replace(/\.+$/, '')
  if (word.length < 2 || word.length > 60) return null
  if (!/^[a-z' .\-\/()（）\[\]{}|]+$/.test(word)) return null

  const words = tokens
    .slice(0, keep)
    .map((t) => cleanWordToken(t.text))
    .filter((w) => w.length >= 2)
  return { word, count: keep, words }
}

export function extractCandidates(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/^[\s\d.、)\]）]*/, '').trim()
    if (!line) continue

    const run = phraseRuns(line)[0]
    if (!run) continue
    const entry = takeEntry(run)
    if (!entry || entry.count > 6) continue
    if (seen.has(entry.word)) continue
    seen.add(entry.word)
    out.push(entry.word)
  }

  return out
}

export function normalizeAnswer(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

export function normalizeWord(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ')
}
