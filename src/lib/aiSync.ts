import { supabase } from './cloud'
import { aiConfigured, useSettings, type AiConfig } from './settings'

interface CloudAi {
  baseUrl: string
  model: string
  apiKey: string
  updatedAt: number
}

const META_KEY = 'aiConfig'

let suppressUntil = 0
let lastPushedKey = ''
let timer: number | null = null
let watching = false
let inflight: Promise<void> | null = null

function readCloud(raw: unknown): CloudAi | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const baseUrl = typeof o.baseUrl === 'string' ? o.baseUrl.trim() : ''
  const model = typeof o.model === 'string' ? o.model.trim() : ''
  const apiKey = typeof o.apiKey === 'string' ? o.apiKey.trim() : ''
  const updatedAt = typeof o.updatedAt === 'number' ? o.updatedAt : 0
  if (!baseUrl && !model && !apiKey) return null
  return {
    baseUrl: baseUrl || useSettings.getState().ai.baseUrl,
    model: model || useSettings.getState().ai.model,
    apiKey,
    updatedAt,
  }
}

function applyCloud(cfg: CloudAi) {
  suppressUntil = Date.now() + 3000
  useSettings.setState({
    ai: { baseUrl: cfg.baseUrl, model: cfg.model, apiKey: cfg.apiKey },
    aiUpdatedAt: cfg.updatedAt,
    aiFromCloud: true,
  })
}

async function remoteConfig(): Promise<CloudAi | null> {
  const sb = supabase()
  if (!sb) return null
  const { data: sess } = await sb.auth.getSession()
  if (!sess.session) return null
  let meta = (sess.session.user.user_metadata ?? {}) as Record<string, unknown>
  try {
    const { data: userData } = await sb.auth.getUser()
    if (userData.user) meta = (userData.user.user_metadata ?? {}) as Record<string, unknown>
  } catch {
    /* 离线时用本地会话里的元数据兜底 */
  }
  return readCloud(meta[META_KEY])
}

async function writeCloud(cfg: CloudAi): Promise<boolean> {
  const sb = supabase()
  if (!sb) return false
  const { error } = await sb.auth.updateUser({ data: { [META_KEY]: cfg } })
  if (error) return false
  lastPushedKey = `${cfg.baseUrl}|${cfg.model}|${cfg.apiKey}`
  return true
}

async function runSync(): Promise<void> {
  const local = useSettings.getState()
  const localAi = local.ai
  let localTs = local.aiUpdatedAt ?? 0
  const remote = await remoteConfig()
  const remoteUsable = Boolean(remote && (remote.apiKey || remote.baseUrl))
  // 旧版本留下的本机配置没有时间戳：云端已有配置时以云端为准，否则把本机配置推上去
  if (remoteUsable && (localTs === 0 || (remote as CloudAi).updatedAt > localTs)) {
    applyCloud(remote as CloudAi)
    return
  }
  if (!localTs && (localAi.apiKey.trim() || localAi.baseUrl !== '')) {
    localTs = Date.now()
    useSettings.setState({ aiUpdatedAt: localTs })
  }
  // 本地已配置（或曾经手动改过）+ 没有更新的云端配置 → 推送到账号
  if (localTs > 0 && (aiConfigured(localAi) || localAi.apiKey.trim())) {
    if (!remoteUsable || (remote as CloudAi).updatedAt <= localTs) {
      await writeCloud({
        baseUrl: localAi.baseUrl,
        model: localAi.model,
        apiKey: localAi.apiKey,
        updatedAt: localTs,
      })
    }
  }
}

/** 拉取并合并 AI 配置：云端更新则覆盖本地，本地更新则推到云端 */
export function syncAiConfig(): Promise<void> {
  if (!inflight) {
    inflight = runSync().finally(() => {
      inflight = null
    })
  }
  return inflight
}

/** 本地刚改过 AI 配置时调用：防抖后与云端对齐（本地最新则推送） */
export function schedulePushAiConfig() {
  if (Date.now() < suppressUntil) return
  if (timer != null) window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    timer = null
    const local = useSettings.getState()
    const key = `${local.ai.baseUrl}|${local.ai.model}|${local.ai.apiKey}`
    if (key === lastPushedKey) return
    void syncAiConfig().then(async () => {
      const now = useSettings.getState()
      const nowKey = `${now.ai.baseUrl}|${now.ai.model}|${now.ai.apiKey}`
      if (nowKey !== lastPushedKey && nowKey === key) await syncAiConfig()
    })
  }, 1000)
}

/** 在 App 启动时调用一次：监听本机 AI 配置变化并自动推送到云端 */
export function watchAiConfig() {
  if (watching) return
  watching = true
  useSettings.subscribe((state, prev) => {
    if (state.ai === prev.ai) return
    schedulePushAiConfig()
  })
}

/** 使用 AI 前调用：本机还没配置时先从云端拉一次 */
export async function ensureAiConfig(): Promise<AiConfig> {
  const ai = useSettings.getState().ai
  if (aiConfigured(ai)) return ai
  try {
    await syncAiConfig()
  } catch {
    /* 离线时忽略 */
  }
  return useSettings.getState().ai
}
