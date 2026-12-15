import { db } from '../db'
import type { DictResult, Example, RelatedGroup, Sense } from '../types'

export const NEED_DEV = '当前网络无法连接在线查词服务，请检查网络后重试'

export async function lookupWord(word: string): Promise<DictResult> {
  const q = word.trim()
  if (!q) throw new Error('缺少查询内容')
  if (!localProxyAvailable()) return directLookup(q)
  let res: Response
  try {
    res = await fetch(`/api/dict?q=${encodeURIComponent(q)}`)
  } catch {
    return directLookup(q)
  }
  const type = res.headers.get('content-type') ?? ''
  if (!type.includes('json')) return directLookup(q)
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    if (body?.code === 'sites_gateway_route_not_found' || body?.message === 'route not found') {
      return directLookup(q)
    }
    throw new Error(body?.error || `查询失败（${res.status}）`)
  }
  if (!body || typeof body.word !== 'string') throw new Error('查询结果异常，请稍后重试')
  return body as DictResult
}

/** 手机 App / 线上网页直连在线词典：中文释义（谷歌翻译，失败换 MyMemory）+ 音标例句（Free Dictionary） */
async function directLookup(q: string): Promise<DictResult> {
  const key = q.toLowerCase()
  try {
    const local = await db.words.filter((w) => !w.deleted && w.word.toLowerCase() === key).first()
    if (local && local.senses.length) {
      return {
        word: local.word,
        phoneticUk: local.phoneticUk,
        phoneticUs: local.phoneticUs,
        audioUkUrl: local.audioUkUrl,
        audioUsUrl: local.audioUsUrl,
        senses: local.senses,
        examples: local.examples,
        related: local.related,
        source: local.source ? `本地词库 · ${local.source}` : '本地词库',
      }
    }
  } catch {
    /* 忽略本地库查询失败 */
  }

  const [zh, entry] = await Promise.all([translateZh(q), dictionaryEntry(q)])
  if (!zh && !entry) throw new Error('未找到该单词，请检查拼写或网络后重试')

  const senses: Sense[] = []
  if (zh) senses.push({ pos: '', means: [zh] })
  if (entry?.meanings.length) {
    for (const m of entry.meanings) {
      if (zh) break // 已有中文释义时不再塞英文释义，保持简洁
      senses.push({ pos: m.pos, means: m.defs })
    }
  }
  const encode = encodeURIComponent(q)
  return {
    word: q,
    phoneticUk: entry?.phonetic,
    phoneticUs: entry?.phonetic,
    audioUkUrl: `https://dict.youdao.com/dictvoice?audio=${encode}&type=1`,
    audioUsUrl: `https://dict.youdao.com/dictvoice?audio=${encode}&type=2`,
    senses,
    examples: entry?.examples ?? [],
    related: entry?.related ?? [],
    source: '在线词典',
  }
}

function hasCjk(s: string): boolean {
  return /[\u4e00-\u9fff]/.test(s)
}

async function translateZh(q: string): Promise<string> {
  // 谷歌翻译公开接口（支持跨域）
  try {
    const res = await fetch(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=${encodeURIComponent(q)}`,
      { signal: AbortSignal.timeout(8000) },
    )
    if (res.ok) {
      const data = (await res.json()) as unknown
      const segs = Array.isArray(data) && Array.isArray(data[0]) ? (data[0] as unknown[]) : []
      const text = segs
        .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
        .join('')
        .trim()
      if (text && hasCjk(text)) return text
    }
  } catch {
    /* 换下一个源 */
  }
  try {
    const res = await fetch(
      `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=en|zh-CN`,
      { signal: AbortSignal.timeout(8000) },
    )
    if (res.ok) {
      const data = (await res.json()) as { responseData?: { translatedText?: string } }
      const text = (data.responseData?.translatedText ?? '').trim()
      if (text && hasCjk(text)) return text
    }
  } catch {
    /* ignore */
  }
  return ''
}

interface EntryInfo {
  phonetic?: string
  meanings: { pos: string; defs: string[] }[]
  examples: Example[]
  related: RelatedGroup[]
}

async function dictionaryEntry(q: string): Promise<EntryInfo | null> {
  try {
    const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(q)}`, {
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return null
    const data = (await res.json()) as unknown
    if (!Array.isArray(data) || !data.length) return null
    const first = data[0] as Record<string, unknown>
    const phonetics = Array.isArray(first.phonetics) ? (first.phonetics as Record<string, unknown>[]) : []
    let phonetic = typeof first.phonetic === 'string' ? first.phonetic.trim() : ''
    if (!phonetic) phonetic = phonetics.map((p) => (typeof p.text === 'string' ? p.text.trim() : '')).find(Boolean) ?? ''
    const meanings: { pos: string; defs: string[] }[] = []
    const examples: Example[] = []
    const synSet = new Set<string>()
    for (const m of Array.isArray(first.meanings) ? (first.meanings as Record<string, unknown>[]) : []) {
      const pos = typeof m.partOfSpeech === 'string' ? m.partOfSpeech : ''
      const defs: string[] = []
      for (const d of Array.isArray(m.definitions) ? (m.definitions as Record<string, unknown>[]) : []) {
        if (typeof d.definition === 'string' && d.definition.trim()) defs.push(d.definition.trim())
        if (typeof d.example === 'string' && d.example.trim() && examples.length < 2) examples.push({ en: d.example.trim() })
        for (const s of Array.isArray(d.synonyms) ? d.synonyms : []) {
          if (typeof s === 'string' && s.trim()) synSet.add(s.trim())
        }
      }
      if (defs.length) meanings.push({ pos, defs: defs.slice(0, 2) })
    }
    const related: RelatedGroup[] = []
    if (synSet.size) related.push({ label: '近义词', words: [...synSet].slice(0, 8).map((w) => ({ w })) })
    return { phonetic: phonetic || undefined, meanings, examples, related }
  } catch {
    return null
  }
}

export async function cacheAudio(url?: string): Promise<Blob | undefined> {
  if (!url) return undefined
  try {
    const res = await fetch(`/api/audio?url=${encodeURIComponent(url)}`)
    if (!res.ok) return undefined
    if ((res.headers.get('content-type') ?? '').includes('text/html')) return undefined
    return await res.blob()
  } catch {
    return undefined
  }
}

export function isNativeApp(): boolean {
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
  return Boolean(cap?.isNativePlatform?.())
}

let localApiCache: boolean | null = null
let localApiProbe: Promise<boolean> | null = null

/** 本机是否可访问本地代理（/api/health 返回 JSON 才算） */
export function localProxyAvailable(): boolean {
  if (isNativeApp()) return false
  if (localApiCache !== null) return localApiCache
  if (typeof location !== 'undefined' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    // Capacitor 安卓 origin 也是 https://localhost，上面已排除原生环境
    return true
  }
  return false
}

export async function checkLocalApi(): Promise<boolean> {
  if (isNativeApp()) {
    localApiCache = false
    return false
  }
  if (localApiProbe) return localApiProbe
  localApiProbe = (async () => {
    try {
      const res = await fetch('/api/health', { signal: AbortSignal.timeout(4000) })
      const type = res.headers.get('content-type') ?? ''
      const ok = res.ok && type.includes('json')
      localApiCache = ok
      return ok
    } catch {
      localApiCache = false
      return false
    } finally {
      localApiProbe = null
    }
  })()
  return localApiProbe
}
