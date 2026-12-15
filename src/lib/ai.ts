import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { localProxyAvailable } from './api'
import { takeEntry } from './parse'
import { ensureAiConfig } from './aiSync'
import { coerceCategory } from './patternCategory'
import { aiConfigured, type AiConfig } from './settings'
import type { DictResult, EssayPattern, EssayPhrase } from '../types'

export interface AiProgress {
  msg: string
  progress: number
}

const SYSTEM_PROMPT = [
  '你是单词表识别助手。用户会给你一张课本或单词表的照片，以及一句筛选要求。',
  '请只找出符合要求的英文单词或短语：颜色、加粗、方框、圈选、高亮等视觉特征都要按用户要求判断。',
  '规则：',
  '1. 只输出图片中真实出现的英文单词或短语，每条 1-6 个英文单词，保留原拼写并转小写；',
  '2. sb.、sth.、e.g. 这类缩写各算 1 个词，/、() 等符号原样保留且不占词数；',
  '3. 忽略序号、词性缩写、中文释义、音标、例句、页码；',
  '4. 不要臆造图片里没有的词；没有符合要求的就返回空数组；',
  '5. 只输出 JSON，格式为 {"words":["abandon","take off"]}，不要输出解释或代码块标记。',
].join('\n')

function userText(instruction: string): string {
  return `筛选要求：${instruction || '识别图片中所有英文单词'}\n请按上述格式输出 JSON。`
}

const DEFINE_PROMPT = [
  '你是英汉词典。用户会给你一个英文单词或短语，请给出中文释义。',
  '只输出 JSON，格式：',
  '{"phoneticUs":"","phoneticUk":"","senses":[{"pos":"v.","means":["中文释义"]}],"examples":[{"en":"英文例句","zh":"中文翻译"}]}',
  '要求：释义准确简洁，最多 3 条释义、2 条例句；没有音标就留空字符串；不要输出解释或代码块标记。',
].join('\n')

export async function aiDefine(word: string): Promise<DictResult> {
  const ai = await ensureAiConfig()
  if (!aiConfigured(ai)) throw new Error('请先到「设置 → AI 识别」填写免费的 API Key')
  const result = await requestAi(ai, [
    { role: 'system', content: DEFINE_PROMPT },
    { role: 'user', content: `单词或短语：${word}` },
  ])
  if (!result.ok) throw new Error(result.error || 'AI 识别失败')

  const raw = (result.content ?? '').replace(/```json/gi, '').replace(/```/g, '').trim()
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('AI 返回格式不正确')
  let obj: Record<string, unknown>
  try {
    obj = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>
  } catch {
    throw new Error('AI 返回格式不正确')
  }

  const senses = Array.isArray(obj.senses)
    ? obj.senses
        .map((s) => {
          const o = (s ?? {}) as Record<string, unknown>
          const means = Array.isArray(o.means) ? o.means.map((m) => String(m).trim()).filter(Boolean) : []
          return { pos: typeof o.pos === 'string' ? o.pos.trim() : '', means }
        })
        .filter((s) => s.means.length)
        .slice(0, 3)
    : []
  if (!senses.length) throw new Error('AI 没有给出释义')

  const examples = Array.isArray(obj.examples)
    ? obj.examples
        .map((e) => {
          const o = (e ?? {}) as Record<string, unknown>
          const en = typeof o.en === 'string' ? o.en.trim() : ''
          const zh = typeof o.zh === 'string' ? o.zh.trim() : ''
          return zh ? { en, zh } : { en }
        })
        .filter((e) => e.en)
        .slice(0, 2)
    : []

  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
  return {
    word,
    phoneticUs: text(obj.phoneticUs),
    phoneticUk: text(obj.phoneticUk),
    senses,
    examples,
    related: [],
    source: 'AI',
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('图片读取失败'))
    reader.readAsDataURL(blob)
  })
}

function parseWords(raw: string): string[] {
  const text = raw.replace(/```json/gi, '').replace(/```/g, '').trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      const obj = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown> | unknown[]
      const arr = Array.isArray(obj) ? obj : obj.words
      if (Array.isArray(arr)) return arr.map((w) => String(w))
    } catch {
      /* fall through to line parsing */
    }
  }
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s\d.)\-*"',[\]]+/, '').replace(/[\s*"',\]]+$/, ''))
    .filter(Boolean)
}

export function normalizeAiWords(list: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of list) {
    const entry = takeEntry(String(raw))
    if (!entry || entry.count > 6) continue
    if (seen.has(entry.word)) continue
    seen.add(entry.word)
    out.push(entry.word)
  }
  return out
}

function friendlyError(status: number, detail: unknown): string {
  const d = typeof detail === 'string' ? detail.trim() : ''
  if (status === 401 || status === 403) return 'API Key 无效或无权限，请到设置页检查'
  if (status === 429) return '免费额度或请求频率超限，请稍后再试'
  if (status === 404) return '模型或服务地址不存在，请检查设置中的服务地址和模型名'
  if (/model/i.test(d) && /(not|invalid|不存在)/i.test(d)) return `模型不可用：${d.slice(0, 120)}`
  return d ? d.slice(0, 180) : `AI 识别失败（HTTP ${status}）`
}

interface AiCallResult {
  ok: boolean
  status: number
  content?: string
  error?: string
}

/** 统一 AI 请求：电脑端走本地 /api/ai 代理；手机 App / 线上网页直连模型接口（App 内走原生 HTTP 不受跨域限制） */
async function requestAi(ai: AiConfig, messages: unknown[], maxTokens?: number): Promise<AiCallResult> {
  const payload = {
    baseUrl: ai.baseUrl,
    model: ai.model,
    apiKey: ai.apiKey,
    ...(maxTokens ? { maxTokens } : {}),
    messages,
  }
  if (localProxyAvailable()) {
    try {
      const res = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const type = res.headers.get('content-type') ?? ''
      if (type.includes('json')) {
        const data = (await res.json().catch(() => null)) as { content?: string; error?: string } | null
        if (!res.ok) return { ok: false, status: res.status, error: friendlyError(res.status, data?.error) }
        return { ok: true, status: res.status, content: data?.content ?? '' }
      }
    } catch {
      /* 本地代理不可用时尝试直连 */
    }
  }
  const url = `${ai.baseUrl.trim().replace(/\/+$/, '')}/chat/completions`
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (ai.apiKey.trim()) headers.Authorization = `Bearer ${ai.apiKey.trim()}`
  const body: Record<string, unknown> = {
    model: ai.model.trim(),
    messages,
    ...(maxTokens ? { max_tokens: maxTokens } : {}),
    ...(ai.apiKey.trim() ? {} : { trust_env: true }),
  }
  try {
    if (Capacitor.isNativePlatform()) {
      const res = await CapacitorHttp.post({
        url,
        headers,
        data: body,
        connectTimeout: 30000,
        readTimeout: 150000,
      })
      let parsed: Record<string, unknown> | null = null
      if (typeof res.data === 'string') {
        try {
          parsed = JSON.parse(res.data) as Record<string, unknown>
        } catch {
          parsed = null
        }
      } else if (res.data && typeof res.data === 'object') {
        parsed = res.data as Record<string, unknown>
      }
      const content = extractContent(parsed)
      if (res.status >= 200 && res.status < 300 && content != null) {
        return { ok: true, status: res.status, content }
      }
      return { ok: false, status: res.status, error: friendlyError(res.status, extractError(parsed)) }
    }
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) })
    const parsed = (await res.json().catch(() => null)) as Record<string, unknown> | null
    const content = extractContent(parsed)
    if (!res.ok) return { ok: false, status: res.status, error: friendlyError(res.status, extractError(parsed)) }
    return { ok: true, status: res.status, content: content ?? '' }
  } catch (e) {
    return {
      ok: false,
      status: 0,
      error: `连接 AI 服务失败：${e instanceof Error ? e.message : '网络错误'}，请检查服务地址和网络`,
    }
  }
}

function extractContent(parsed: Record<string, unknown> | null): string | null {
  if (!parsed) return null
  const choices = parsed.choices
  if (!Array.isArray(choices) || !choices.length) return null
  const msg = (choices[0] as Record<string, unknown>)?.message as Record<string, unknown> | undefined
  const content = msg?.content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part === 'object' && typeof (part as Record<string, unknown>).text === 'string' ? (part as Record<string, unknown>).text : ''))
      .join('')
  }
  return null
}

function extractError(parsed: Record<string, unknown> | null): unknown {
  if (!parsed) return ''
  const err = parsed.error
  if (typeof err === 'string') return err
  if (err && typeof err === 'object') {
    const m = (err as Record<string, unknown>).message
    if (typeof m === 'string') return m
    return JSON.stringify(err).slice(0, 180)
  }
  const msg = parsed.msg ?? parsed.message
  return typeof msg === 'string' ? msg : ''
}

async function callOnce(dataUrl: string, instruction: string, ai: AiConfig): Promise<string[]> {
  const result = await requestAi(ai, [
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: [
        { type: 'text', text: userText(instruction) },
        { type: 'image_url', image_url: { url: dataUrl } },
      ],
    },
  ])
  if (!result.ok) throw new Error(result.error || 'AI 识别失败')
  return parseWords(result.content ?? '')
}

export async function recognizeWithAi(
  images: Blob[],
  instruction: string,
  onProgress?: (p: AiProgress) => void,
): Promise<string[]> {
  const ai = await ensureAiConfig()
  if (!aiConfigured(ai)) throw new Error('请先到「设置 → AI 识别」填写免费的 API Key')
  const all: string[] = []
  for (let i = 0; i < images.length; i += 1) {
    onProgress?.({ msg: `AI 识别 ${i + 1}/${images.length}`, progress: Math.round((i / images.length) * 100) })
    const dataUrl = await blobToDataUrl(images[i])
    all.push(...(await callOnce(dataUrl, instruction, ai)))
  }
  onProgress?.({ msg: '整理识别结果', progress: 100 })
  return normalizeAiWords(all)
}

const PHRASE_PROMPT = [
  '你是英语写作老师。用户会给你一篇英语作文，请挑出 6-12 个学生可以直接套用进自己作文的词组、搭配或固定表达。',
  '硬性要求：',
  '1. 词组不能含主语，不能是完整句子或从句；不要出现 I/we/you/they/he/she/it/people/students 等主语开头的片段。',
  '2. 只收由动词、名词、介词、副词组成的搭配，可带 be 动词或必要的形容词，例如 be curious about、make a difference、take measures、in the long run、on the contrary。',
  '3. 每个条目必须是原文中逐字出现的连续英文片段（1-5 个单词，保留原拼写，不跨标点）。',
  '4. 给出简洁的中文意思。',
  '只输出 JSON：{"phrases":[{"w":"in the long run","zh":"从长远来看"}]}，不要输出解释或代码块标记。',
].join('\n')

const TRANSLATE_PROMPT = [
  '你是英语翻译老师。把用户给的英语作文译成自然、准确、适合学生对照阅读的中文。',
  '保持原文的段落划分，段落之间用一个空行分隔；不要加标题、解释或评论。',
  '直接输出中文译文正文：不要输出 JSON、不要代码块标记、不要重复英文原文、不要任何前后缀说明。',
].join('\n')

async function aiRaw(system: string, user: string, maxTokens?: number): Promise<string> {
  const ai = await ensureAiConfig()
  if (!aiConfigured(ai)) throw new Error('请先到「设置 → AI 识别」填写免费的 API Key')
  const result = await requestAi(
    ai,
    [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    maxTokens,
  )
  if (!result.ok) throw new Error(result.error || 'AI 识别失败')
  return result.content ?? ''
}

async function aiJson(system: string, user: string): Promise<Record<string, unknown>> {
  const raw = await aiRaw(system, user)
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('AI 返回格式不正确')
  try {
    return JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>
  } catch {
    throw new Error('AI 返回格式不正确')
  }
}

function groupParagraphs(text: string, limit: number): string[] {
  const paras = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
  const out: string[] = []
  let cur = ''
  for (const p of paras) {
    if (cur && cur.length + p.length + 2 > limit) {
      out.push(cur)
      cur = p
    } else {
      cur = cur ? `${cur}\n\n${p}` : p
    }
  }
  if (cur) out.push(cur)
  return out.length ? out : [text]
}

export async function aiEssayPhrases(text: string): Promise<EssayPhrase[]> {
  const lower = text.toLowerCase()
  const seen = new Set<string>()
  const out: EssayPhrase[] = []
  for (const chunk of groupParagraphs(text, 1600)) {
    const obj = await aiJson(PHRASE_PROMPT, `作文：\n${chunk}`)
    if (!Array.isArray(obj.phrases)) continue
    for (const item of obj.phrases) {
      const o = (item ?? {}) as Record<string, unknown>
      const w = typeof o.w === 'string' ? o.w.trim() : ''
      const zh = typeof o.zh === 'string' ? o.zh.trim() : ''
      if (w.length < 2 || w.length > 60) continue
      if (!lower.includes(w.toLowerCase())) continue
      const key = w.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push(zh ? { w, zh } : { w })
      if (out.length >= 18) return out
    }
  }
  return out
}

const PATTERN_PROMPT = [
  '你是四六级 / 专升本英语写作教研员。请从作文中提取 3-5 个可以直接套用进其他作文的万能句，并按《万能句子总库》的分类归组。',
  '万能句 = 语义空心 + 语法复杂 + 位置固定 + 槽位明确；具体数据、场景描写、简单句、单话题专用句不提取。',
  '分类（category 必须从中选一个）：',
  '1. 开头：引出话题或背景，如 With the rapid development of...；',
  '2. 过渡：引出下文理由或做法，如 The following reasons can account for...；',
  '3. 顺承：There is no doubt that / It is obvious that / No one can deny that / Needless to say；',
  '4. 逻辑词：First and foremost / Furthermore / Additionally / Last but not least 起头的分论点句；',
  '5. 论据：调查数据（Based on a most recent survey...）、Only in this way can we...、Though / Although 让步反驳等论证句；',
  '6. 论点：提出必要性、益处或观点，如 It is of great necessity for... to...、It is high time that...、There is an increasing number of...；',
  '7. 结尾：In a word... / If we try our utmost to... / If we spare no effort to...；',
  '8. 应用文：信件、通知、新闻专用的格式句（称呼、目的、联系方式、落款等）。',
  '挖槽规则：把具体名词、动词、数据替换成 ______，保留语法骨架；槽位最多 3 个；没有具体内容的固定句型可以 0 槽位、原样保留。',
  '每条只保留语法外壳，不得包含具体话题内容；用 3 个以上下划线表示槽位；zh 给出准确中文意思。',
  '原句有语法错误时不要静默照抄：en 输出修正后的句子，并在 risk 中写明“原句……有误，已修正为……”。',
  '每条必须完整给出：category（分类）、level（S/A/B）、grammar（语法点）、slots（实际槽位数 0-3）、risk（拼写/语法/搭配风险，没有则写“无明显风险”）、usage（适用题型）。',
  '只输出 JSON：{"patterns":[{"en":"...","zh":"...","category":"开头","level":"S","grammar":"...","slots":1,"risk":"...","usage":"..."}]}，不要输出解释或代码块标记。',
].join('\n')

export async function aiEssayPatterns(text: string): Promise<EssayPattern[]> {
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase()
  const seen = new Set<string>()
  const out: EssayPattern[] = []
  for (const chunk of groupParagraphs(text, 1600)) {
    const obj = await aiJson(PATTERN_PROMPT, `作文：\n${chunk}`)
    if (!Array.isArray(obj.patterns)) continue
    for (const item of obj.patterns) {
      const o = (item ?? {}) as Record<string, unknown>
      const en = typeof o.en === 'string' ? o.en.trim() : ''
      const zh = typeof o.zh === 'string' ? o.zh.trim() : ''
      const grammar = typeof o.grammar === 'string' ? o.grammar.trim() : ''
      const risk = typeof o.risk === 'string' ? o.risk.trim() : ''
      const usage = typeof o.usage === 'string' ? o.usage.trim() : ''
      const position = typeof o.position === 'string' ? o.position.trim().toUpperCase() : ''
      const category = coerceCategory(o.category, position)
      const level = typeof o.level === 'string' ? o.level.trim().toUpperCase() : ''
      if (en.length < 12 || en.length > 260) continue
      if (/\d/.test(en)) continue
      if (!category) continue
      if (!['S', 'A', 'B'].includes(level)) continue
      const slots = (en.match(/_{3,}/g) ?? []).length
      if (slots > 3) continue
      const key = norm(en)
      if (seen.has(key)) continue
      seen.add(key)
      out.push({
        en,
        category,
        level,
        slots,
        ...(zh ? { zh } : {}),
        ...(grammar ? { grammar } : {}),
        ...(risk ? { risk } : {}),
        ...(usage ? { usage } : {}),
      })
      if (out.length >= 10) return out
    }
  }
  return out
}

// 模型即使被要求输出纯文本，也常回 JSON；键名和值的形状都不固定，这里全部兼容
const TRANSLATE_KEYS = [
  'translation',
  'translate',
  'text',
  'content',
  'zh',
  'result',
  'output',
  'data',
  '译文',
  '翻译',
]

function pickText(v: unknown, depth = 0): string {
  if (typeof v === 'string') return v
  if (Array.isArray(v)) {
    return v
      .map((item) => pickText(item, depth + 1))
      .filter(Boolean)
      .join('\n\n')
  }
  if (v && typeof v === 'object' && depth < 3) {
    const o = v as Record<string, unknown>
    for (const k of ['paragraphs', 'paras', 'text', 'content', 'translation', 'zh']) {
      if (k in o) {
        const t = pickText(o[k], depth + 1)
        if (t.trim()) return t
      }
    }
    return Object.values(o)
      .map((item) => pickText(item, depth + 1))
      .filter(Boolean)
      .join('\n\n')
  }
  return ''
}

export function extractTranslation(raw: string): string {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim()
  if (!cleaned) return ''
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown
      let text = ''
      if (Array.isArray(parsed)) {
        text = pickText(parsed)
      } else if (parsed && typeof parsed === 'object') {
        const o = parsed as Record<string, unknown>
        for (const k of TRANSLATE_KEYS) {
          if (k in o) {
            const t = pickText(o[k])
            if (t.trim()) {
              text = t
              break
            }
          }
        }
        if (!text.trim()) text = pickText(o)
      }
      // JSON 解析成功但没取到文本：说明形状不对，返回空串让上层把原始输出打出来
      return text.trim()
    } catch {
      /* 不是合法 JSON，按纯文本兜底 */
    }
  }
  return cleaned.replace(/^\s*(译文|翻译|中文译文)\s*[:：]\s*/, '').trim()
}

export async function aiTranslateEssay(text: string): Promise<string> {
  const source = text.trim()
  if (!source) throw new Error('正文为空，无法生成译文')
  const parts: string[] = []
  let lastRaw = ''
  for (const chunk of groupParagraphs(source, 800)) {
    const raw = await aiRaw(TRANSLATE_PROMPT, `作文：\n${chunk}`, 1024)
    lastRaw = raw
    const tr = extractTranslation(raw)
    // 必须是中文，且不能是原文照抄
    if (tr && /[\u4e00-\u9fff]/.test(tr) && tr.toLowerCase() !== chunk.trim().toLowerCase()) {
      parts.push(tr)
    }
  }
  if (!parts.length) {
    const snippet = lastRaw.trim().slice(0, 150) || '空内容'
    throw new Error(`AI 没有给出译文（模型返回：${snippet}）`)
  }
  // 整篇译文按段输出；去掉完全重复的段落，避免模型偶发复读导致译文显得拼接错乱
  const seen = new Set<string>()
  const paras: string[] = []
  for (const line of parts.join('\n\n').split(/\n{2,}/)) {
    const p = line.trim()
    if (!p) continue
    const key = p.replace(/\s+/g, '')
    if (seen.has(key)) continue
    seen.add(key)
    paras.push(p)
  }
  return paragraphsToTextCompat(paras)
}

function paragraphsToTextCompat(paras: string[]): string {
  return paras.join('\n\n')
}

const CLEAN_PROMPT = [
  '你是英语作文整理助手。用户会给你一段可能夹带中文注释、中文翻译、老师批注、英文旁注、题号或页码的内容。',
  '请只保留英语作文原文，删除：中文注释与翻译、括号或方框里的说明、老师点评、题号、分数、页码等无关内容。',
  '保留原文的段落划分（段落之间空一行），保留英文标点和拼写；不要改写句子，不要总结，不要补写内容。',
  '只输出 JSON：{"content":"第一段……\\n\\n第二段……"}，不要输出解释或代码块标记。',
].join('\n')

export async function aiCleanEssay(text: string): Promise<string> {
  const parts: string[] = []
  for (const chunk of groupParagraphs(text, 1500)) {
    const obj = await aiJson(CLEAN_PROMPT, `待整理内容：\n${chunk}`)
    const content = typeof obj.content === 'string' ? obj.content.trim() : ''
    if (content) parts.push(content)
  }
  const out = parts.join('\n\n')
  if (!out) throw new Error('AI 没有提取到原文')
  return out
}
