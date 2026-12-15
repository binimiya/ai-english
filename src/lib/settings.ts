import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export interface AiConfig {
  baseUrl: string
  model: string
  apiKey: string
}

export const DEFAULT_AI: AiConfig = {
  baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
  model: 'glm-4v-flash',
  apiKey: '',
}

export interface SettingsState {
  dailyNew: number
  accent: 'us' | 'uk'
  /** 用户手动指定的系统语音名（可为空） */
  voiceUs: string
  voiceUk: string
  /** Edge 自然语音音色（空 = 自动） */
  edgeVoiceUs: string
  edgeVoiceUk: string
  ai: AiConfig
  /** AI 配置最近一次修改时间（用于电脑/手机之间同步取新） */
  aiUpdatedAt: number
  /** 本机 AI 配置来自云端同步（另一端配置的）：设置页锁定只读 */
  aiFromCloud: boolean
  /** 本机用户刚刚手动改过配置：优先推送到云端（避免设备时钟误差） */
  aiEditedLocally: boolean
  setDailyNew: (n: number) => void
  setAccent: (a: 'us' | 'uk') => void
  setVoice: (a: 'us' | 'uk', name: string) => void
  setEdgeVoice: (a: 'us' | 'uk', id: string) => void
  setAi: (patch: Partial<AiConfig>) => void
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      dailyNew: 20,
      accent: 'us',
      voiceUs: '',
      voiceUk: '',
      edgeVoiceUs: '',
      edgeVoiceUk: '',
      ai: DEFAULT_AI,
      aiUpdatedAt: 0,
      aiFromCloud: false,
      aiEditedLocally: false,
      setDailyNew: (n) => set({ dailyNew: Math.max(0, Math.min(200, Math.round(n) || 0)) }),
      setAccent: (accent) => set({ accent }),
      setVoice: (a, name) => set(a === 'uk' ? { voiceUk: name } : { voiceUs: name }),
      setEdgeVoice: (a, id) => set(a === 'uk' ? { edgeVoiceUk: id } : { edgeVoiceUs: id }),
      setAi: (patch) =>
        set((s) => ({
          ai: { ...s.ai, ...patch },
          aiUpdatedAt: Date.now(),
          aiFromCloud: false,
          aiEditedLocally: true,
        })),
    }),
    { name: 'vocab-settings' },
  ),
)

export function aiConfigured(ai: AiConfig): boolean {
  const local = /127\.0\.0\.1|localhost/.test(ai.baseUrl)
  return Boolean(ai.apiKey.trim() || local)
}
