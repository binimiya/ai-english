import { cleanWordToken, phraseRuns, takeEntry } from './parse'

const WORD_SPLIT = /[^A-Za-z'’\-]+/
const ENTRY_SEPARATOR = /[\n,;，；、]+/

export type WordSplitMode = 'phrase' | 'words'

function splitWords(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of text.split(WORD_SPLIT)) {
    const word = cleanWordToken(raw)
    if (word.length < 2 || word.length > 40) continue
    if (!/^[a-z][a-z'-]*$/.test(word)) continue
    if (seen.has(word)) continue
    seen.add(word)
    out.push(word)
  }
  return out
}

function segmentEntries(segment: string): string[] {
  const out: string[] = []
  for (const run of phraseRuns(segment)) {
    const entry = takeEntry(run)
    if (!entry) continue
    if (entry.count <= 6) {
      out.push(entry.word)
      continue
    }
    for (const t of entry.words) {
      if (t.length <= 40) out.push(t)
    }
  }
  return out
}

export function extractWordsFromText(text: string, mode: WordSplitMode = 'phrase'): string[] {
  if (mode === 'words' || !ENTRY_SEPARATOR.test(text)) return splitWords(text)
  const seen = new Set<string>()
  const out: string[] = []
  for (const segment of text.split(ENTRY_SEPARATOR)) {
    for (const entry of segmentEntries(segment)) {
      if (seen.has(entry)) continue
      seen.add(entry)
      out.push(entry)
    }
  }
  return out
}

function decodeXml(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_m: string, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m: string, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

export async function extractDocxText(file: File): Promise<string> {
  const JSZip = (await import('jszip')).default
  const zip = await JSZip.loadAsync(await file.arrayBuffer())
  const entry = zip.file('word/document.xml')
  if (!entry) throw new Error('无法读取 Word 文档内容')
  const xml = await entry.async('string')
  const plain = xml
    .replace(/<w:tab[^>]*\/>/g, ' ')
    .replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
  return decodeXml(plain)
}

export async function extractPdfText(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist')
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

  const data = new Uint8Array(await file.arrayBuffer())
  const loadingTask = pdfjs.getDocument({ data })
  const doc = await loadingTask.promise
  const pages: string[] = []
  try {
    for (let i = 1; i <= Math.min(doc.numPages, 100); i += 1) {
      const page = await doc.getPage(i)
      const content = await page.getTextContent()
      let line = ''
      for (const item of content.items) {
        if (!('str' in item)) continue
        line += item.str
        line += item.hasEOL ? '\n' : ' '
      }
      pages.push(line)
      page.cleanup()
    }
  } finally {
    await loadingTask.destroy()
  }
  return pages.join('\n')
}

export async function extractFileText(file: File): Promise<string> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.docx')) return extractDocxText(file)
  if (name.endsWith('.pdf')) return extractPdfText(file)
  if (name.endsWith('.doc')) throw new Error('暂不支持旧版 .doc，请另存为 .docx 或 PDF')
  if (/\.(txt|md|csv)$/.test(name)) return file.text()
  throw new Error('支持 .txt / .md / .csv / .docx / .pdf')
}
