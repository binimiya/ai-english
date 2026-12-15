import { Pause, Play, Repeat, SkipBack, SkipForward, Square, Volume2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { EssayPhrase } from '../types'
import { localProxyAvailable } from '../lib/api'
import { buildSpeechUnits } from '../lib/essaySpeech'
import { splitWithPhrases, toParagraphs } from '../lib/essay'
import { baiduAudioUrl, edgeAudioUrl } from '../lib/pronounce'
import { Card } from './ui'

type PlayMode = 'full' | 'para' | null

interface ReaderState {
  playing: boolean
  index: number
  mode: PlayMode
  time: number
  duration: number
  err: string
}

const INITIAL: ReaderState = { playing: false, index: -1, mode: null, time: 0, duration: 0, err: '' }

const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2]

/**
 * 作文朗读：逐句播放，支持「阅读全篇」、逐段朗读、进度条拖动到任意一句反复试听。
 * 电脑端走本地 Edge 自然语音代理；手机 App / 线上网页直接播放百度在线朗读。
 */
export function EssayReader({
  content,
  phrases,
  accent,
  onPhrase,
}: {
  content: string
  phrases: EssayPhrase[]
  accent: 'us' | 'uk'
  onPhrase: (phrase: { w: string; zh?: string }) => void
}) {
  const paragraphs = useMemo(() => toParagraphs(content), [content])
  const { units, paraStart, paraEnd } = useMemo(() => buildSpeechUnits(paragraphs), [paragraphs])

  const [rs, setRs] = useState<ReaderState>(INITIAL)
  const [rate, setRate] = useState(1)
  const rateRef = useRef(1)

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const prefetchRef = useRef<HTMLAudioElement | null>(null)
  const idxRef = useRef(-1)
  const modeRef = useRef<PlayMode>(null)
  const stopAtRef = useRef(-1)
  const activeRef = useRef(false)
  const useBaiduRef = useRef(false)
  const currentUrlRef = useRef('')
  const handlersRef = useRef<{ ended: () => void; error: () => void }>({ ended: () => {}, error: () => {} })

  const ensureAudio = () => {
    if (audioRef.current) return audioRef.current
    const a = new Audio()
    a.preload = 'auto'
    a.addEventListener('ended', () => handlersRef.current.ended())
    a.addEventListener('error', () => handlersRef.current.error())
    a.addEventListener('timeupdate', () => {
      if (!activeRef.current) return
      setRs((s) => (s.index === idxRef.current ? { ...s, time: a.currentTime } : s))
    })
    a.addEventListener('playing', () => {
      const d = Number.isFinite(a.duration) ? a.duration : 0
      try {
        a.playbackRate = rateRef.current
      } catch {
        /* ignore */
      }
      setRs((s) => ({ ...s, playing: true, duration: d || s.duration }))
    })
    a.addEventListener('loadedmetadata', () => {
      const d = Number.isFinite(a.duration) ? a.duration : 0
      try {
        a.playbackRate = rateRef.current
      } catch {
        /* ignore */
      }
      setRs((s) => ({ ...s, duration: d }))
    })
    audioRef.current = a
    return a
  }

  const prefetch = (i: number, useBaidu: boolean) => {
    prefetchRef.current = null
    const u = units[i]
    if (!u) return
    try {
      const p = new Audio()
      p.preload = 'auto'
      p.src = useBaidu ? baiduAudioUrl(u.text, accent) : edgeAudioUrl(u.text, accent, 0.95)
      prefetchRef.current = p
    } catch {
      /* ignore */
    }
  }

  const playUnit = (i: number, opts: { mode?: PlayMode; stopAt?: number; baidu?: boolean } = {}) => {
    const u = units[i]
    if (!u) return
    const a = ensureAudio()
    const mode: PlayMode = opts.mode ?? modeRef.current ?? 'full'
    modeRef.current = mode
    if (typeof opts.stopAt === 'number') stopAtRef.current = opts.stopAt
    else if (mode === 'full') stopAtRef.current = units.length - 1
    const useBaidu = opts.baidu ?? !localProxyAvailable()
    useBaiduRef.current = useBaidu
    idxRef.current = i
    activeRef.current = true
    const url = useBaidu ? baiduAudioUrl(u.text, accent) : edgeAudioUrl(u.text, accent, 0.95)
    try {
      a.pause()
    } catch {
      /* ignore */
    }
    a.src = url
    currentUrlRef.current = a.src
    try {
      a.playbackRate = rateRef.current
    } catch {
      /* ignore */
    }
    setRs({ playing: true, index: i, mode, time: 0, duration: 0, err: '' })
    try {
      a.currentTime = 0
    } catch {
      /* ignore */
    }
    const p = a.play()
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        /* 被新的播放请求打断时忽略 */
      })
    }
    prefetch(i + 1, useBaidu)
  }

  const pause = () => {
    try {
      audioRef.current?.pause()
    } catch {
      /* ignore */
    }
    setRs((s) => ({ ...s, playing: false }))
  }

  const resume = () => {
    const a = audioRef.current
    if (!a || idxRef.current < 0) return
    activeRef.current = true
    setRs((s) => ({ ...s, playing: true, err: '' }))
    const p = a.play()
    if (p && typeof p.catch === 'function') p.catch(() => {})
  }

  const stopAll = () => {
    activeRef.current = false
    idxRef.current = -1
    modeRef.current = null
    stopAtRef.current = -1
    currentUrlRef.current = ''
    const a = audioRef.current
    if (a) {
      try {
        a.pause()
        a.removeAttribute('src')
        a.load()
      } catch {
        /* ignore */
      }
    }
    prefetchRef.current = null
    setRs(INITIAL)
  }

  const finishCurrent = () => {
    activeRef.current = false
    const a = audioRef.current
    const d = a && Number.isFinite(a.duration) ? a.duration : 0
    setRs((s) => ({ ...s, playing: false, time: d || s.time, duration: d || s.duration }))
  }

  const handleEnded = () => {
    const i = idxRef.current
    if (!activeRef.current || i < 0) return
    if (modeRef.current === 'para') {
      if (i >= stopAtRef.current) {
        finishCurrent()
        return
      }
    } else if (i + 1 >= units.length) {
      finishCurrent()
      return
    }
    playUnit(i + 1, { mode: modeRef.current })
  }

  const handleError = () => {
    const a = audioRef.current
    if (!activeRef.current || !a || !a.error) return
    if (a.error.code === 1) return // 被主动中止
    if (!useBaiduRef.current) {
      // 本地 Edge 语音失败（例如代理未启动）→ 退回百度在线朗读
      playUnit(idxRef.current, { baidu: true })
      return
    }
    activeRef.current = false
    setRs((s) => ({ ...s, playing: false, err: '朗读加载失败，请检查网络后重试' }))
  }

  handlersRef.current = { ended: handleEnded, error: handleError }

  useEffect(() => {
    return () => {
      activeRef.current = false
      const a = audioRef.current
      if (a) {
        try {
          a.pause()
          a.removeAttribute('src')
          a.load()
        } catch {
          /* ignore */
        }
      }
      prefetchRef.current = null
    }
  }, [])

  // 文章内容或口音变化时停止当前朗读
  useEffect(() => {
    stopAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units, accent])

  const total = units.length
  const idx = rs.index
  const activeUnit = idx >= 0 ? units[idx] : undefined
  const activePara = rs.mode === 'para' && activeUnit ? activeUnit.para : null
  const rawProgress = idx >= 0 ? idx + (rs.duration > 0 ? Math.min(1, rs.time / rs.duration) : 0) : 0
  const progress = Math.min(total, Math.max(0, rawProgress))

  const seekTo = (i: number) => {
    if (!total) return
    const target = Math.max(0, Math.min(total - 1, i))
    const mode: PlayMode = modeRef.current ?? 'full'
    let stopAt = total - 1
    if (mode === 'para') {
      const p = units[target]?.para ?? 0
      stopAt = paraEnd[p] ?? total - 1
    }
    playUnit(target, { mode, stopAt })
  }

  const toggleFull = () => {
    if (!total) return
    if (rs.playing && modeRef.current === 'full') {
      pause()
      return
    }
    if (!rs.playing && activeRef.current && modeRef.current === 'full' && idxRef.current >= 0) {
      resume()
      return
    }
    playUnit(0, { mode: 'full', stopAt: total - 1 })
  }

  const togglePara = (pi: number) => {
    const start = paraStart[pi]
    const end = paraEnd[pi]
    if (start === undefined || end === undefined || end < start) return
    if (rs.mode === 'para' && activeUnit?.para === pi) {
      if (rs.playing) {
        stopAll()
        return
      }
      if (activeRef.current) {
        resume()
        return
      }
    }
    playUnit(start, { mode: 'para', stopAt: end })
  }

  const stepUnit = (delta: number) => {
    if (!total) return
    const cur = idxRef.current < 0 ? (delta > 0 ? -1 : 0) : idxRef.current
    seekTo(Math.max(0, Math.min(total - 1, cur + delta)))
  }

  const replayCurrent = () => {
    if (idxRef.current >= 0) seekTo(idxRef.current)
  }

  const changeRate = (next: number) => {
    rateRef.current = next
    setRate(next)
    const a = audioRef.current
    if (a) {
      try {
        a.playbackRate = next
      } catch {
        /* ignore */
      }
    }
  }

  const cycleRate = () => {
    const i = RATES.indexOf(rateRef.current)
    changeRate(RATES[(i + 1) % RATES.length])
  }

  const fullLabel = rs.playing && rs.mode === 'full'
    ? '暂停'
    : !rs.playing && rs.mode === 'full' && activeRef.current && idx >= 0
      ? '继续'
      : '阅读全篇'

  return (
    <>
      <Card className="p-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleFull}
            disabled={!total}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-xs font-semibold text-white active:scale-[0.98] disabled:opacity-40"
          >
            {rs.playing && rs.mode === 'full' ? <Pause size={15} /> : <Play size={15} />}
            {fullLabel}
          </button>
          <button
            type="button"
            onClick={() => stepUnit(-1)}
            disabled={!total}
            aria-label="上一句"
            title="上一句"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-stone-200 bg-white text-stone-500 disabled:opacity-40"
          >
            <SkipBack size={16} />
          </button>
          <button
            type="button"
            onClick={replayCurrent}
            disabled={!total || idx < 0}
            aria-label="重听本句"
            title="重听本句"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-stone-200 bg-white text-stone-500 disabled:opacity-40"
          >
            <Repeat size={16} />
          </button>
          <button
            type="button"
            onClick={() => stepUnit(1)}
            disabled={!total}
            aria-label="下一句"
            title="下一句"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-stone-200 bg-white text-stone-500 disabled:opacity-40"
          >
            <SkipForward size={16} />
          </button>
          <button
            type="button"
            onClick={cycleRate}
            aria-label="切换朗读倍速"
            title="切换朗读倍速"
            className="flex h-10 min-w-10 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-white px-1.5 text-[11px] font-semibold text-stone-600 active:scale-[0.98]"
          >
            {rate}x
          </button>
          <span className="ml-auto hidden shrink-0 text-[11px] text-stone-400 sm:inline">
            {total ? (idx >= 0 ? `第 ${idx + 1} / ${total} 句` : `共 ${total} 句`) : '暂无可朗读内容'}
          </span>
        </div>

        <div className="mt-3">
          <Scrubber value={progress} max={total} onSeek={(v) => seekTo(Math.floor(v))} />
          <div className="mt-1 flex items-center justify-between text-[10px] text-stone-400">
            <span>拖动进度条跳到任意一句 · 倍速 {rate}x</span>
            <span>{total ? Math.round((progress / total) * 100) : 0}%</span>
          </div>
        </div>

        {activeUnit ? (
          <p className="mt-2 line-clamp-2 rounded-lg bg-stone-50 px-2.5 py-1.5 text-xs leading-5 text-stone-500">
            {activeUnit.text}
          </p>
        ) : (
          <p className="mt-2 text-[11px] leading-5 text-stone-400">
            点「阅读全篇」连续朗读整篇；也可以拖动进度条或点「上一句 / 重听本句 / 下一句」反复试听某一句。
          </p>
        )}
        {rs.err ? <p className="mt-1 text-xs text-red-500">{rs.err}</p> : null}
      </Card>

      <Card className="p-5">
        {paragraphs.map((p, i) => (
          <div key={i} className={i ? 'mt-5' : ''}>
            <div className="mb-1 flex justify-end">
              <button
                type="button"
                onClick={() => togglePara(i)}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                  activePara === i
                    ? 'border-indigo-200 bg-indigo-50 text-indigo-600'
                    : 'border-stone-200 bg-white text-stone-400 hover:bg-stone-50'
                }`}
              >
                {activePara === i && rs.playing ? <Square size={11} /> : <Volume2 size={12} />}
                {activePara === i && rs.playing ? '停止' : `朗读第 ${i + 1} 段`}
              </button>
            </div>
            <p className="whitespace-pre-line text-[15px] leading-7 text-stone-700">
              {splitWithPhrases(p, phrases).map((seg, j) =>
                seg.phrase ? (
                  <button
                    key={j}
                    onClick={() => onPhrase({ w: seg.phrase!, zh: seg.zh })}
                    className="rounded bg-indigo-50 px-0.5 font-medium text-indigo-700 underline decoration-indigo-300 decoration-dotted underline-offset-2"
                    title="查看含义和发音"
                  >
                    {seg.text}
                  </button>
                ) : (
                  <span key={j}>{seg.text}</span>
                ),
              )}
            </p>
          </div>
        ))}
      </Card>
    </>
  )
}

function Scrubber({ value, max, onSeek }: { value: number; max: number; onSeek: (v: number) => void }) {
  const [drag, setDrag] = useState<number | null>(null)
  const dragging = useRef(false)
  const shown = drag ?? value
  const upper = Math.max(1, max)
  return (
    <input
      type="range"
      min={0}
      max={upper}
      step={0.01}
      value={Math.min(upper, Math.max(0, shown))}
      disabled={max <= 0}
      aria-label="朗读进度"
      className="h-1.5 w-full cursor-pointer accent-indigo-600 disabled:opacity-40"
      onPointerDown={() => {
        dragging.current = true
        setDrag(value)
      }}
      onChange={(e) => {
        const v = Number(e.target.value)
        if (dragging.current) setDrag(v)
        else onSeek(v)
      }}
      onPointerUp={(e) => {
        if (!dragging.current) return
        dragging.current = false
        const v = Number(e.currentTarget.value)
        setDrag(null)
        onSeek(v)
      }}
      onPointerCancel={() => {
        dragging.current = false
        setDrag(null)
      }}
      onBlur={() => {
        dragging.current = false
        setDrag(null)
      }}
    />
  )
}
