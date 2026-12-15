import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts'
import type { DictResult, Example, RelatedGroup, RelatedWord, Sense } from '../src/types.ts'

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const DICT_URL = 'https://dict.youdao.com/jsonapi'
const AUDIO_HOSTS = [
  'dict.youdao.com',
  'dictionaryapi.dev',
  'api.dictionaryapi.dev',
  'static.dictionaryapi.dev',
  'upload.wikimedia.org',
]
const CACHE_TTL = 7 * 24 * 60 * 60 * 1000
const CACHE_MAX = 500

const AI_HOSTS = [
  'open.bigmodel.cn',
  'api.siliconflow.cn',
  'dashscope.aliyuncs.com',
  'api.deepseek.com',
  'api.openai.com',
  'generativelanguage.googleapis.com',
]
const AI_BODY_LIMIT = 40 * 1024 * 1024

// Edge 朗读语音（Azure Neural 同款音色）
const TTS_VOICES = new Set([
  'en-US-AriaNeural',
  'en-US-JennyNeural',
  'en-US-AvaNeural',
  'en-US-GuyNeural',
  'en-US-AndrewNeural',
  'en-GB-SoniaNeural',
  'en-GB-HollieNeural',
  'en-GB-RyanNeural',
  'en-GB-OliverNeural',
])
const TTS_MAX_CHARS = 600
const TTS_CACHE_TTL = 7 * 24 * 60 * 60 * 1000
const TTS_CACHE_MAX = 300
const ttsCache = new Map<string, { t: number; buf: Buffer }>()
const ttsPending = new Map<string, Promise<Buffer>>()

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

async function edgeTts(text: string, voice: string, rate: number): Promise<Buffer> {
  const key = `${voice}|${rate}|${text}`
  const hit = ttsCache.get(key)
  if (hit && Date.now() - hit.t < TTS_CACHE_TTL) return hit.buf
  const pending = ttsPending.get(key)
  if (pending) return pending
  const job = (async () => {
    const tts = new MsEdgeTTS({ connectionTimeoutMs: 12000, synthesisTimeoutMs: 30000 })
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3)
    const { audioStream } = tts.toStream(escapeXml(text), { rate })
    const chunks: Buffer[] = []
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('语音合成超时')), 30000)
      audioStream.on('data', (c: Buffer) => chunks.push(Buffer.from(c)))
      audioStream.on('end', () => {
        clearTimeout(timer)
        resolve()
      })
      audioStream.on('error', (e: Error) => {
        clearTimeout(timer)
        reject(e)
      })
    })
    const buf = Buffer.concat(chunks)
    if (!buf.length) throw new Error('语音合成返回空音频')
    ttsCache.set(key, { t: Date.now(), buf })
    if (ttsCache.size > TTS_CACHE_MAX) {
      const oldest = ttsCache.keys().next().value
      if (oldest) ttsCache.delete(oldest)
    }
    return buf
  })()
  ttsPending.set(key, job)
  try {
    return await job
  } finally {
    ttsPending.delete(key)
  }
}

const cache = new Map<string, { t: number; data: DictResult }>()

function arr<T>(v: T | T[] | null | undefined): T[] {
  if (v == null) return []
  return Array.isArray(v) ? v : [v]
}

function cleanText(s: unknown): string {
  if (typeof s !== 'string') return ''
  return s
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim()
}

function sendJson(res: ServerResponse, status: number, data: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(data))
}

function readJsonBody(req: IncomingMessage, limit: number): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('图片太大，请减少张数或换更小的照片'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!chunks.length) return resolve({})
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(new Error('请求格式不正确'))
      }
    })
    req.on('error', reject)
  })
}

const LOCAL_AI_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

function isLocalAiHost(hostname: string): boolean {
  return LOCAL_AI_HOSTS.has(hostname)
}

async function aiCompletion(req: IncomingMessage, res: ServerResponse) {
  let body: any
  try {
    body = await readJsonBody(req, AI_BODY_LIMIT)
  } catch (e) {
    return sendJson(res, 400, { error: e instanceof Error ? e.message : '请求读取失败' })
  }

  const baseUrl = typeof body?.baseUrl === 'string' ? body.baseUrl.trim() : ''
  const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : ''
  const model = typeof body?.model === 'string' ? body.model.trim() : ''
  const messages = body?.messages
  if (!baseUrl || !model || !Array.isArray(messages) || !messages.length) {
    return sendJson(res, 400, { error: 'AI 配置不完整，请到设置页检查服务地址、模型和 Key' })
  }
  if (baseUrl.length > 300 || model.length > 80 || apiKey.length > 300 || messages.length > 10) {
    return sendJson(res, 400, { error: 'AI 配置超出长度限制' })
  }

  let target: URL
  try {
    target = new URL(baseUrl)
  } catch {
    return sendJson(res, 400, { error: 'AI 服务地址格式不正确' })
  }
  if (target.protocol !== 'https:' && !(target.protocol === 'http:' && isLocalAiHost(target.hostname))) {
    return sendJson(res, 400, { error: 'AI 服务地址需使用 https（本机地址除外）' })
  }
  if (!isLocalAiHost(target.hostname) && !AI_HOSTS.includes(target.hostname)) {
    return sendJson(res, 403, { error: 'AI 服务地址不在白名单内' })
  }

  const imageCount = JSON.stringify(messages).match(/data:image\//g)?.length ?? 0
  if (imageCount > 6) return sendJson(res, 400, { error: '一次最多识别 6 张图片' })

  const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`
  // 部分上游（如智谱视觉模型）硬性限制 max_tokens 在 [1,1024]，超出会直接报参数非法
  const wantTokens = Number(body?.maxTokens)
  const maxTokens = Number.isFinite(wantTokens)
    ? Math.min(1024, Math.max(1, Math.round(wantTokens)))
    : 1024
  let upstream: Response
  try {
    upstream = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({ model, messages, temperature: 0.1, max_tokens: maxTokens, stream: false }),
      signal: AbortSignal.timeout(90000),
    })
  } catch {
    return sendJson(res, 502, { error: '连接 AI 服务失败，请检查网络或服务地址' })
  }

  const text = await upstream.text()
  let data: any = null
  try {
    data = JSON.parse(text)
  } catch {
    data = null
  }
  if (!upstream.ok) {
    const detail = data?.error?.message || data?.message || text.slice(0, 300) || `HTTP ${upstream.status}`
    return sendJson(res, upstream.status, { error: detail })
  }

  const content = data?.choices?.[0]?.message?.content
  const out = Array.isArray(content)
    ? content.map((part: any) => (typeof part?.text === 'string' ? part.text : '')).join('')
    : content
  if (typeof out !== 'string' || !out.trim()) {
    return sendJson(res, 502, { error: 'AI 返回内容为空' })
  }
  return sendJson(res, 200, { content: out })
}

async function fetchJson(url: string, referer?: string): Promise<any> {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, ...(referer ? { Referer: referer } : {}) },
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

const POS_ABBR: Record<string, string> = {
  noun: 'n.',
  verb: 'v.',
  adjective: 'adj.',
  adverb: 'adv.',
  pronoun: 'pron.',
  preposition: 'prep.',
  conjunction: 'conj.',
  interjection: 'int.',
  numeral: 'num.',
  determiner: 'det.',
  article: 'art.',
  exclamation: 'int.',
  auxiliary: 'aux.',
}
const posAbbr = (s: unknown) => POS_ABBR[String(s)] ?? ''

function parseSenses(trs: any[]): Sense[] {
  const senses: Sense[] = []
  for (const item of trs) {
    for (const trWrap of arr<any>(item?.tr)) {
      for (const line of arr<any>(trWrap?.l?.i)) {
        if (typeof line !== 'string') continue
        const m = /^([a-zA-Z]+\.)\s*(.*)$/.exec(line)
        const pos = m?.[1] ?? ''
        const body = m?.[2] ?? line
        const means = body
          .split(/[；;]/)
          .map((s) => s.trim())
          .filter(Boolean)
        if (means.length) senses.push({ pos, means })
      }
    }
  }
  return senses
}

function phraseWords(phrs: any[]): RelatedWord[] {
  const out: RelatedWord[] = []
  for (const item of phrs) {
    const p = item?.phr
    if (!p) continue
    const hw = arr<any>(p.headword)[0]
    const w = cleanText(hw?.l?.i)
    if (!w) continue
    const tr = arr<any>(p.trs)
      .map((t) => cleanText(t?.tr?.l?.i))
      .filter(Boolean)
      .join('；')
    out.push(tr ? { w, note: tr } : { w })
  }
  return out
}

function synonymWords(synos: any[]): RelatedWord[] {
  const out: RelatedWord[] = []
  for (const item of synos) {
    const s = item?.syno ?? item
    if (!s) continue
    const pos = cleanText(s.pos)
    const tran = cleanText(s.tran)
    for (const ws of arr<any>(s.ws)) {
      const w = cleanText(ws?.w)
      if (w) out.push({ w, note: [pos, tran].filter(Boolean).join(' ') || undefined })
    }
  }
  return out
}

function rootWords(rels: any[]): RelatedWord[] {
  const out: RelatedWord[] = []
  for (const item of rels) {
    const rel = item?.rel
    if (!rel) continue
    const pos = cleanText(rel.pos)
    for (const w of arr<any>(rel.words)) {
      const word = cleanText(w?.word)
      if (word) out.push({ w: word, note: [pos, cleanText(w?.tran)].filter(Boolean).join(' ') || undefined })
    }
  }
  return out
}

function lookupCandidates(q: string): string[] {
  const out = [q]
  const cleaned = q
    .replace(/[（(][^）)]*[）)]/g, ' ')
    .replace(/[\/|]/g, ' ')
    .replace(/\b(?:sb|sth)\b\.?/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (cleaned && cleaned !== q && /[a-z]/.test(cleaned)) out.push(cleaned)
  return out
}

async function youdaoLookup(q: string): Promise<DictResult | null> {  const j = await fetchJson(`${DICT_URL}?q=${encodeURIComponent(q)}`, 'https://dict.youdao.com/')
  const ecWord = arr<any>(j?.ec?.word)[0]
  if (!ecWord) return null

  const senses = parseSenses(arr<any>(ecWord.trs))
  const examples: Example[] = arr<any>(j?.blng_sents_part?.['sentence-pair'])
    .slice(0, 3)
    .map((p) => ({ en: cleanText(p?.sentence), zh: cleanText(p?.['sentence-translation']) }))
    .filter((e) => e.en)

  const related: RelatedGroup[] = []
  const phrases = phraseWords(arr<any>(j?.phrs?.phrs))
  if (phrases.length) related.push({ label: '短语', words: phrases.slice(0, 8) })
  const syns = synonymWords(arr<any>(j?.syno?.synos))
  if (syns.length) related.push({ label: '同近义词', words: syns.slice(0, 10) })
  const roots = rootWords(arr<any>(j?.rel_word?.rels))
  if (roots.length) related.push({ label: '同根词', words: roots.slice(0, 8) })

  if (!senses.length) return null

  const simpleWord = arr<any>(j?.simple?.word)[0]
  const encode = encodeURIComponent(q)
  return {
    word: q,
    phoneticUk: cleanText(ecWord.ukphone) || cleanText(simpleWord?.ukphone) || undefined,
    phoneticUs: cleanText(ecWord.usphone) || cleanText(simpleWord?.usphone) || undefined,
    audioUkUrl: `https://dict.youdao.com/dictvoice?audio=${encode}&type=1`,
    audioUsUrl: `https://dict.youdao.com/dictvoice?audio=${encode}&type=2`,
    senses,
    examples,
    related,
    source: 'youdao',
  }
}

async function tatoebaLookup(q: string): Promise<Example[]> {
  const j = await fetchJson(
    `https://tatoeba.org/en/api_v0/search?from=eng&query=${encodeURIComponent(q)}&to=cmn&page=1`,
  )
  const out: Example[] = []
  for (const r of arr<any>(j?.results)) {
    const zh = arr<any>(r?.translations)
      .flat()
      .find((t) => t?.lang === 'cmn' || t?.lang === 'zh')
    if (typeof r?.text === 'string' && typeof zh?.text === 'string') {
      out.push({ en: r.text, zh: zh.text })
    }
    if (out.length >= 2) break
  }
  return out
}

async function openDictLookup(q: string): Promise<DictResult | null> {
  const j = await fetchJson(
    `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(q)}`,
    'https://dictionaryapi.dev/',
  )
  const entry = arr<any>(j)[0]
  if (!entry) return null

  const phonetics = arr<any>(entry.phonetics)
  const uk = phonetics.find((p) => typeof p?.audio === 'string' && p.audio.includes('-uk'))
  const us = phonetics.find((p) => typeof p?.audio === 'string' && p.audio.includes('-us'))
  const fallbackPhonetic = cleanText(entry.phonetic) || cleanText(phonetics.find((p) => p?.text)?.text)

  const senses: Sense[] = arr<any>(entry.meanings)
    .map((m) => ({
      pos: posAbbr(m?.partOfSpeech),
      means: arr<any>(m?.definitions)
        .slice(0, 4)
        .map((d) => cleanText(d?.definition))
        .filter(Boolean),
    }))
    .filter((s) => s.means.length)

  let examples: Example[] = arr<any>(entry.meanings)
    .flatMap((m) => arr<any>(m?.definitions))
    .map((d) => cleanText(d?.example))
    .filter(Boolean)
    .slice(0, 3)
    .map((en) => ({ en }))
  if (!examples.length) {
    try {
      examples = await tatoebaLookup(q)
    } catch {
      examples = []
    }
  }

  const related: RelatedGroup[] = []
  const syns = [...new Set(arr<any>(entry.meanings).flatMap((m) => arr<any>(m?.synonyms)).filter(Boolean))]
  const ants = [...new Set(arr<any>(entry.meanings).flatMap((m) => arr<any>(m?.antonyms)).filter(Boolean))]
  if (syns.length) related.push({ label: '同义词', words: syns.slice(0, 8).map((w) => ({ w: String(w) })) })
  if (ants.length) related.push({ label: '反义词', words: ants.slice(0, 8).map((w) => ({ w: String(w) })) })

  if (!senses.length) return null
  return {
    word: q,
    phoneticUk: cleanText(uk?.text) || fallbackPhonetic || undefined,
    phoneticUs: cleanText(us?.text) || fallbackPhonetic || undefined,
    audioUkUrl: typeof uk?.audio === 'string' && uk.audio ? uk.audio : undefined,
    audioUsUrl: typeof us?.audio === 'string' && us.audio ? us.audio : undefined,
    senses,
    examples,
    related,
    source: examples.some((e) => e.zh) ? 'dictionaryapi+tatoeba' : 'dictionaryapi',
  }
}

function icibaSenses(paraphrase: string): Sense[] {
  const senses: Sense[] = []
  for (const part of paraphrase.split(/[;；]/)) {
    const text = part.trim()
    if (!text) continue
    const m = text.match(/^([a-z]{1,5})\.\s*(.+)$/i)
    const pos = m && /^(n|v|vt|vi|adj|adv|prep|pron|conj|num|art|int|aux|abbr|pl)$/i.test(m[1])
    const body = pos ? m![2] : text
    const means = body.split(/[,，]/).map((s) => s.trim()).filter(Boolean)
    if (!means.length) continue
    if (pos) {
      senses.push({ pos: `${m![1].toLowerCase()}.`, means })
    } else {
      const last = senses[senses.length - 1]
      if (last) last.means.push(...means)
      else senses.push({ pos: '', means })
    }
  }
  return senses
}

async function icibaLookup(q: string): Promise<DictResult | null> {
  const j = await fetchJson(
    `https://dict.iciba.com/dictionary/word/suggestion?word=${encodeURIComponent(q)}&nums=5`,
    'https://www.iciba.com/',
  )
  if (Number(j?.status) !== 1) return null
  const items = arr<any>(j?.message)
  const hit =
    items.find((m) => cleanText(m?.key).toLowerCase() === q.toLowerCase()) ??
    items.find((m) => cleanText(m?.key).toLowerCase().replace(/\s+/g, ' ') === q.toLowerCase())
  if (!hit) return null
  const senses = icibaSenses(cleanText(hit.paraphrase))
  if (!senses.length) return null

  const encode = encodeURIComponent(q)
  return {
    word: q,
    audioUkUrl: `https://dict.youdao.com/dictvoice?audio=${encode}&type=1`,
    audioUsUrl: `https://dict.youdao.com/dictvoice?audio=${encode}&type=2`,
    senses,
    examples: [],
    related: [],
    source: 'iciba（金山词霸）',
  }
}

async function mymemoryLookup(q: string): Promise<DictResult | null> {
  const j = await fetchJson(
    `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=en%7Czh-CN`,
  )
  if (Number(j?.responseStatus) !== 200) return null
  const tr = cleanText(j?.responseData?.translatedText)
  if (!tr || tr.length > 120) return null
  if (/^MYMEMORY WARNING/i.test(tr) || /^NO QUERY/i.test(tr) || /^PLEASE SELECT/i.test(tr)) return null
  if (tr.toLowerCase() === q.toLowerCase()) return null

  const encode = encodeURIComponent(q)
  return {
    word: q,
    audioUkUrl: `https://dict.youdao.com/dictvoice?audio=${encode}&type=1`,
    audioUsUrl: `https://dict.youdao.com/dictvoice?audio=${encode}&type=2`,
    senses: [{ pos: '', means: [tr] }],
    examples: [],
    related: [],
    source: '机器翻译（MyMemory）',
  }
}

export function freeDictProxy(): Plugin {
  return {
    name: 'free-dict-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        if (!url.pathname.startsWith('/api/')) return next()
        try {
          if (url.pathname === '/api/health') {
            return sendJson(res, 200, { ok: true, dict: 'youdao', audio: true })
          }

          if (url.pathname === '/api/dict') {
            const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
            if (!q) return sendJson(res, 400, { error: '缺少单词参数' })
            const hit = cache.get(q)
            if (hit && Date.now() - hit.t < CACHE_TTL) return sendJson(res, 200, hit.data)

            let data: DictResult | null = null
            const candidates = lookupCandidates(q)
            for (const cand of candidates) {
              try {
                data = await youdaoLookup(cand)
              } catch {
                data = null
              }
              if (data) break
            }
            if (!data) {
              for (const cand of candidates) {
                try {
                  data = await openDictLookup(cand)
                } catch {
                  data = null
                }
                if (data) break
              }
            }
            if (!data) {
              for (const cand of candidates) {
                try {
                  data = await icibaLookup(cand)
                } catch {
                  data = null
                }
                if (data) break
              }
            }
            if (!data) {
              for (const cand of candidates) {
                try {
                  data = await mymemoryLookup(cand)
                } catch {
                  data = null
                }
                if (data) break
              }
            }
            if (!data) return sendJson(res, 404, { error: '未找到该单词' })
            data.word = q

            cache.set(q, { t: Date.now(), data })
            if (cache.size > CACHE_MAX) {
              const oldest = cache.keys().next().value
              if (oldest) cache.delete(oldest)
            }
            return sendJson(res, 200, data)
          }

          if (url.pathname === '/api/audio') {
            const target = url.searchParams.get('url') ?? ''
            let targetUrl: URL
            try {
              targetUrl = new URL(target)
            } catch {
              return sendJson(res, 400, { error: '音频地址无效' })
            }
            if (targetUrl.protocol !== 'https:') return sendJson(res, 400, { error: '仅支持 https 音频' })
            const allowed = AUDIO_HOSTS.some(
              (h) => targetUrl.hostname === h || targetUrl.hostname.endsWith(`.${h}`),
            )
            if (!allowed) return sendJson(res, 403, { error: '音频来源不在白名单' })

            const upstream = await fetch(targetUrl, {
              headers: { 'User-Agent': UA, Referer: 'https://dict.youdao.com/' },
              signal: AbortSignal.timeout(20000),
            })
            if (!upstream.ok) return sendJson(res, 502, { error: '音频获取失败' })
            const buf = await upstream.arrayBuffer()
            if (buf.byteLength > 5 * 1024 * 1024) return sendJson(res, 413, { error: '音频过大' })
            res.statusCode = 200
            res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'audio/mpeg')
            res.setHeader('Cache-Control', 'public, max-age=604800')
            res.end(Buffer.from(buf))
            return
          }

          if (url.pathname === '/api/tts') {
            const text = (url.searchParams.get('text') ?? '').replace(/\s+/g, ' ').trim()
            if (!text) return sendJson(res, 400, { error: '缺少朗读文本' })
            if (text.length > TTS_MAX_CHARS) {
              return sendJson(res, 400, { error: `单次朗读文本不能超过 ${TTS_MAX_CHARS} 字符` })
            }
            const voice = url.searchParams.get('voice') ?? ''
            if (!TTS_VOICES.has(voice)) return sendJson(res, 400, { error: '不支持的朗读音色' })
            const wantRate = Number(url.searchParams.get('rate'))
            const rate = Number.isFinite(wantRate)
              ? Math.min(1.5, Math.max(0.5, Math.round(wantRate * 100) / 100))
              : 1
            try {
              const buf = await edgeTts(text, voice, rate)
              res.statusCode = 200
              res.setHeader('Content-Type', 'audio/mpeg')
              res.setHeader('Content-Length', String(buf.length))
              res.setHeader('Cache-Control', 'public, max-age=604800')
              res.end(buf)
            } catch (e) {
              return sendJson(res, 502, {
                error: `语音合成失败：${e instanceof Error ? e.message : '未知错误'}`,
              })
            }
            return
          }

          if (url.pathname === '/api/ai') {
            if (req.method !== 'POST') return sendJson(res, 405, { error: '仅支持 POST' })
            return await aiCompletion(req, res)
          }

          return sendJson(res, 404, { error: '接口不存在' })
        } catch (err) {
          return sendJson(res, 500, { error: err instanceof Error ? err.message : '代理出错' })
        }
      })
    },
  }
}
