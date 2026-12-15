import { localProxyAvailable } from './api'
import { useSettings } from './settings'

export type Accent = 'uk' | 'us'

/** Edge 朗读（Azure Neural 音色）可选音色 */
export const EDGE_VOICES: Record<Accent, { id: string; label: string }[]> = {
  us: [
    { id: 'en-US-AriaNeural', label: 'Aria · 女声 · 自然' },
    { id: 'en-US-JennyNeural', label: 'Jenny · 女声 · 清晰' },
    { id: 'en-US-AvaNeural', label: 'Ava · 女声 · 对话' },
    { id: 'en-US-GuyNeural', label: 'Guy · 男声' },
    { id: 'en-US-AndrewNeural', label: 'Andrew · 男声 · 对话' },
  ],
  uk: [
    { id: 'en-GB-SoniaNeural', label: 'Sonia · 女声' },
    { id: 'en-GB-HollieNeural', label: 'Hollie · 女声 · 自然' },
    { id: 'en-GB-RyanNeural', label: 'Ryan · 男声' },
    { id: 'en-GB-OliverNeural', label: 'Oliver · 男声' },
  ],
}

export function edgeVoiceId(type: Accent): string {
  const st = useSettings.getState()
  const want = type === 'uk' ? st.edgeVoiceUk : st.edgeVoiceUs
  const list = EDGE_VOICES[type]
  return list.some((v) => v.id === want) ? want : list[0].id
}

/** Edge 自然语音：由本地代理 /api/tts 合成，返回 mp3 地址 */
export function edgeAudioUrl(text: string, type: Accent, rate?: number): string {
  const p = new URLSearchParams({ text, voice: edgeVoiceId(type) })
  if (typeof rate === 'number' && Math.abs(rate - 1) > 0.02) p.set('rate', String(rate))
  return `/api/tts?${p.toString()}`
}

/** 有道词典发音：只对有词典词条的单词/短语有效，长句会返回 500 */
export function remoteAudioUrl(text: string, type: Accent): string {
  return `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(text)}&type=${type === 'uk' ? 1 : 2}`
}

/** 百度在线朗读：支持长句/整段，en 与 uk 是两套不同音色 */
export function baiduAudioUrl(text: string, type: Accent): string {
  const lang = type === 'uk' ? 'uk' : 'en'
  return `https://fanyi.baidu.com/gettts?lan=${lang}&text=${encodeURIComponent(text)}&spd=3&source=web`
}

const US_HINT = /google us english|microsoft (aria|jenny|guy|zira|david|mark|ana|michelle|eric)|samantha|alex|ava|allison|aaron/i
const UK_HINT = /google uk english|microsoft (hazel|george|susan|ryan|sonia|libby|maisie|thomas|oliver)|daniel|kate|serena|stephanie/i

let cache: SpeechSynthesisVoice[] = []
let loading: Promise<SpeechSynthesisVoice[]> | null = null

function supported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
}

function normLang(lang: string): string {
  return lang.toLowerCase().replace('_', '-')
}

/** 同步取当前已知语音（可能为空数组，Chromium 需要异步加载） */
export function voicesNow(): SpeechSynthesisVoice[] {
  if (!supported()) return cache
  try {
    const list = window.speechSynthesis.getVoices()
    if (list.length) cache = list
  } catch {
    /* ignore */
  }
  return cache
}

/** 等待语音列表加载完成 */
export function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!supported()) return Promise.resolve([])
  const list = voicesNow()
  if (list.length) return Promise.resolve(list)
  if (loading) return loading
  loading = new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      resolve(voicesNow())
    }
    try {
      window.speechSynthesis.addEventListener('voiceschanged', finish, { once: true })
    } catch {
      /* ignore */
    }
    setTimeout(finish, 1500)
  }).then((v) => {
    loading = null
    return v
  })
  return loading
}

export function englishVoices(): SpeechSynthesisVoice[] {
  return voicesNow().filter((v) => /^en/i.test(normLang(v.lang)))
}

function rank(list: SpeechSynthesisVoice[], accent: Accent): SpeechSynthesisVoice[] {
  const hint = accent === 'uk' ? UK_HINT : US_HINT
  return [...list].sort((a, b) => {
    const sa = (hint.test(a.name) ? 2 : 0) + (a.localService ? 1 : 0)
    const sb = (hint.test(b.name) ? 2 : 0) + (b.localService ? 1 : 0)
    return sb - sa
  })
}

/**
 * 选一个具体语音。
 * 优先级：用户指定 > 同口音语音 > 任意英语语音（另一口音也比中文好）。
 * 机器上没有英语语音时返回 undefined，此时只能退回系统默认语音。
 */
export function pickVoice(accent: Accent, preferredName?: string): SpeechSynthesisVoice | undefined {
  const all = voicesNow()
  if (preferredName) {
    const hit = all.find((v) => v.name === preferredName)
    if (hit) return hit
  }
  const want = accent === 'uk' ? 'en-gb' : 'en-us'
  const exact = all.filter((v) => normLang(v.lang) === want)
  if (exact.length) return rank(exact, accent)[0]
  const en = all.filter((v) => /^en/i.test(normLang(v.lang)))
  if (en.length) return rank(en, accent)[0]
  return undefined
}

export interface VoiceDiagnostics {
  total: number
  english: string[]
  hasUs: boolean
  hasUk: boolean
}

export function voiceDiagnostics(): VoiceDiagnostics {
  const all = voicesNow()
  const english = all.filter((v) => /^en/i.test(normLang(v.lang)))
  return {
    total: all.length,
    english: english.map((v) => `${v.name} (${v.lang})`),
    hasUs: all.some((v) => normLang(v.lang) === 'en-us'),
    hasUk: all.some((v) => normLang(v.lang) === 'en-gb'),
  }
}

function splitSentences(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  return clean.match(/[^.!?;]+[.!?;]*\s*/g)?.map((s) => s.trim()).filter(Boolean) ?? [clean]
}

/** 在线朗读分段（单次请求控制在 400 字符内） */
function chunkForOnline(text: string): string[] {
  const out: string[] = []
  let buf = ''
  for (const s of splitSentences(text)) {
    if ((buf + ' ' + s).trim().length > 400 && buf) {
      out.push(buf.trim())
      buf = s
    } else {
      buf = `${buf} ${s}`.trim()
    }
  }
  if (buf) out.push(buf)
  return out.length ? out : [text.trim()]
}

interface PlayHandle {
  cancel: () => void
  started: Promise<boolean>
}

/** 依次播放一组音频地址；首个音频未在 timeout 内起播则判定失败 */
function playUrls(urls: string[], opts: { onend?: () => void; timeoutMs?: number }): PlayHandle {
  const audio = new Audio()
  audio.preload = 'auto'
  let index = 0
  let started = false
  let cancelled = false
  let resolveStart: (ok: boolean) => void = () => {}

  const startedP = new Promise<boolean>((resolve) => {
    resolveStart = resolve
  })

  const guard = setTimeout(() => {
    if (started || cancelled) return
    cancelled = true
    audio.pause()
    resolveStart(false)
  }, opts.timeoutMs ?? 2500)

  const next = () => {
    if (cancelled) return
    if (index >= urls.length) {
      opts.onend?.()
      return
    }
    audio.src = urls[index++]
    const p = audio.play()
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        if (!started) {
          clearTimeout(guard)
          cancelled = true
          resolveStart(false)
        } else if (!cancelled) {
          next()
        }
      })
    }
  }

  audio.addEventListener('playing', () => {
    if (started) return
    started = true
    clearTimeout(guard)
    resolveStart(true)
  })
  audio.addEventListener('ended', next)
  audio.addEventListener('error', () => {
    if (!started) {
      clearTimeout(guard)
      cancelled = true
      resolveStart(false)
    } else if (!cancelled) {
      next()
    }
  })

  next()

  return {
    cancel: () => {
      cancelled = true
      clearTimeout(guard)
      audio.pause()
      audio.src = ''
    },
    started: startedP,
  }
}

let activeStop: (() => void) | null = null

export interface SpeakOptions {
  rate?: number
  voiceName?: string
  onend?: () => void
  /** 只用系统语音，跳过在线朗读（用于音色试听） */
  systemOnly?: boolean
}

function speakSystem(text: string, type: Accent, opts: SpeakOptions): () => void {
  if (!supported()) {
    opts.onend?.()
    return () => {}
  }
  const synth = window.speechSynthesis
  synth.cancel()
  const prefVoice =
    opts.voiceName || (type === 'uk' ? useSettings.getState().voiceUk : useSettings.getState().voiceUs)
  const voice = pickVoice(type, prefVoice)
  const chunks = splitSentences(text)
  let cancelled = false

  const cancel = () => {
    cancelled = true
    synth.cancel()
  }

  const speakAt = (i: number) => {
    if (cancelled) return
    if (i >= chunks.length) {
      opts.onend?.()
      return
    }
    const u = new SpeechSynthesisUtterance(chunks[i])
    if (voice) u.voice = voice
    u.lang = voice ? voice.lang : type === 'uk' ? 'en-GB' : 'en-US'
    if (typeof opts.rate === 'number') u.rate = opts.rate
    u.onend = () => speakAt(i + 1)
    u.onerror = () => speakAt(i + 1)
    synth.speak(u)
  }

  speakAt(0)
  return cancel
}

/**
 * 统一朗读入口，依次尝试：
 * 1) 短词先用有道词典音（发音最准，英美区分明显）
 * 2) 百度在线朗读（支持整段，en/uk 两套音色）
 * 3) 系统语音（离线兜底）
 * 返回取消函数，可立即中断。
 */
export function speakText(text: string, type: Accent, opts: SpeakOptions = {}): () => void {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) {
    opts.onend?.()
    return () => {}
  }

  activeStop?.()
  let cancelled = false
  let online: PlayHandle | null = null
  let systemStop: (() => void) | null = null

  const stop = () => {
    cancelled = true
    online?.cancel()
    systemStop?.()
  }
  activeStop = stop

  const done = () => {
    if (activeStop === stop) activeStop = null
    if (!cancelled) opts.onend?.()
  }

  // 手机 App / 线上网页没有 /api/tts 本地代理：直接同步起播百度在线朗读。
  // 必须同步调用 audio.play()，否则 WebView 会以“非用户手势”拦截自动播放。
  if (!opts.systemOnly && !localProxyAvailable()) {
    const chunks = chunkForOnline(clean)
    online = playUrls(
      chunks.map((c) => baiduAudioUrl(c, type)),
      { onend: done, timeoutMs: 9000 },
    )
    void online.started.then((ok) => {
      if (ok || cancelled) return
      online?.cancel()
      online = null
      if (cancelled) return
      systemStop = speakSystem(clean, type, { ...opts, onend: done })
    })
    return stop
  }

  const run = async () => {
    if (!opts.systemOnly) {
      const attempts: { urls: string[]; timeoutMs: number }[] = []
      const chunks = chunkForOnline(clean)
      // 优先 Edge 自然语音（音质最好），失败再退回有道 / 百度 / 系统语音
      attempts.push({ urls: chunks.map((c) => edgeAudioUrl(c, type, opts.rate)), timeoutMs: 6000 })
      if (clean.length <= 40) attempts.push({ urls: [remoteAudioUrl(clean, type)], timeoutMs: 2500 })
      attempts.push({ urls: chunks.map((c) => baiduAudioUrl(c, type)), timeoutMs: 6000 })

      for (const attempt of attempts) {
        if (cancelled) return
        online = playUrls(attempt.urls, { onend: done, timeoutMs: attempt.timeoutMs })
        const ok = await online.started
        if (ok) return
        if (cancelled) return
      }
    }
    if (cancelled) return
    systemStop = speakSystem(clean, type, { ...opts, onend: done })
  }

  if (opts.systemOnly) {
    systemStop = speakSystem(clean, type, { ...opts, onend: done })
    return stop
  }
  void run()
  return stop
}

/** 有道发音，返回是否成功开始播放 */
export function playRemoteAudio(text: string, type: Accent, timeoutMs = 2500): Promise<boolean> {
  const t = text.trim()
  if (!t || typeof Audio === 'undefined') return Promise.resolve(false)
  const handle = playUrls([remoteAudioUrl(t, type)], { timeoutMs })
  const result = handle.started
  void result.then((ok) => {
    if (!ok) handle.cancel()
  })
  return result
}
