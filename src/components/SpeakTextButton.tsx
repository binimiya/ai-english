import { Volume2 } from 'lucide-react'
import { speakText } from '../lib/pronounce'

export function SpeakTextButton({
  text,
  accent = 'us',
  label = '朗读例句',
  className,
}: {
  text: string
  accent?: 'uk' | 'us'
  label?: string
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        speakText(text, accent)
      }}
      title={label}
      aria-label={label}
      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-stone-400 transition hover:bg-white hover:text-indigo-500 ${className ?? ''}`}
    >
      <Volume2 size={14} />
    </button>
  )
}
