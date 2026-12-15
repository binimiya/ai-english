import clsx from 'clsx'
import { Volume2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { speakText } from '../lib/pronounce'
import type { Word } from '../types'

export function AudioButton({
  word,
  type = 'us',
  className,
  label,
}: {
  word: Word
  type?: 'uk' | 'us'
  className?: string
  label?: string
}) {
  const [playing, setPlaying] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const objectUrlRef = useRef<string | null>(null)

  const fallback = () => {
    setPlaying(false)
    // 没有本地音频时先走有道在线发音（英美音区分明显），失败再用系统语音
    speakText(word.word, type)
  }

  const play = async () => {
    audioRef.current?.pause()
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current)
      objectUrlRef.current = null
    }
    const blob = type === 'uk' ? word.audioUk : word.audioUs
    const remote = type === 'uk' ? word.audioUkUrl : word.audioUsUrl
    setPlaying(true)
    if (/\s/.test(word.word.trim())) {
      speakText(word.word, type, { onend: () => setPlaying(false) })
      return
    }
    try {
      if (blob) {
        const url = URL.createObjectURL(blob)
        objectUrlRef.current = url
        const audio = new Audio(url)
        audioRef.current = audio
        audio.onended = () => setPlaying(false)
        audio.onerror = fallback
        await audio.play()
        return
      }
      if (remote) {
        const audio = new Audio(remote)
        audioRef.current = audio
        audio.onended = () => setPlaying(false)
        audio.onerror = fallback
        await audio.play()
        return
      }
      fallback()
    } catch {
      fallback()
    }
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        void play()
      }}
      className={clsx(
        'inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-stone-200 bg-white px-3 text-xs font-medium text-stone-600 transition hover:bg-stone-50 active:scale-95',
        playing && 'border-indigo-200 bg-indigo-50 text-indigo-600',
        className,
      )}
      title={`播放${type === 'uk' ? '英音' : '美音'}`}
    >
      <Volume2 size={15} className={playing ? 'animate-pulse' : ''} />
      {label ?? (type === 'uk' ? '英' : '美')}
    </button>
  )
}
