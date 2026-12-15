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
let inflight: Promise<AiSyncResult> | null = null

export interface AiSyncResult {
  status: 'pulled' | 'pushed' | 'same' | 'no-session' | 'no-cloud' | 'error'
  message: string
}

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

async function remoteInfo(): Promise<{ email: string | null; cfg: CloudAi | null; error?: string }> {
  const sb = supabase()
  if (!sb) return { email: null, cfg: null, error: '云同步未配置' }
  const { data: sess } = await sb.auth.getSession()
  if (!sess.session) return { email: null, cfg: null }
  const email = sess.session.user.email ?? null
  let meta = (sess.session.user.user_metadata ?? {}) as Record<string, unknown>
  let error: string | undefined
  try {
    // 强制向服务器取最新用户信息，避免手机端拿本地旧会话里的旧 metadata
    const { data: userData, error: err } = await sb.auth.getUser()
    if (userData.user) {
      meta = (userData.user.user_metadata ?? {}) as Record<string, unknown>
    } else if (err) {
      error = err.message
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e)
  }
  if (!readCloud(meta[META_KEY]) && error) {
    // getUser 失败时尝试刷新会话再读一次
    try {
      const { data: refreshed } = await sb.auth.refreshSession()
      if (refreshed.session?.user) {
        meta = (refreshed.session.user.user_metadata ?? {}) as Record<string, unknown>
        error = undefined
      }
    } catch {
      /* ignore */
    }
  }
  return { email, cfg: readCloud(meta[META_KEY]), error }
}

async function writeCloud(cfg: CloudAi): Promise<string | null> {
  const sb = supabase()
  if (!sb) return '云同步未配置'
  const { error } = await sb.auth.updateUser({ data: { [META_KEY]: cfg } })
  if (error) return error.message
  lastPushedKey = `${cfg.baseUrl}|${cfg.model}|${cfg.apiKey}`
  return null
}

async function runSync(): Promise<AiSyncResult> {
  const local = useSettings.getState()
  const localAi = local.ai
  let localTs = local.aiUpdatedAt ?? 0
  const info = await remoteInfo()
  const remote = info.cfg
  const who = info.email ? `（${info.email}）` : ''
  if (!info.email) {
    return { status: 'no-session', message: '尚未登录云同步账号：请先在「设置 → 云同步」登录同一账号，AI 配置才能跨设备同步' }
  }
  const remoteUsable = Boolean(remote && (remote.apiKey || remote.baseUrl))
  // 旧版本留下的本机配置没有时间戳：云端已有配置时以云端为准，否则把本机配置推上去
  if (remoteUsable && (localTs === 0 || (remote as CloudAi).updatedAt > localTs)) {
    applyCloud(remote as CloudAi)
    return { status: 'pulled', message: `已检测到云端配置并同步到本机${who}` }
  }
  if (!localTs && (localAi.apiKey.trim() || localAi.baseUrl !== '')) {
    localTs = Date.now()
    useSettings.setState({ aiUpdatedAt: localTs })
  }
  // 本地已配置（或曾经手动改过）+ 没有更新的云端配置 → 推送到账号
  if (localTs > 0 && (aiConfigured(localAi) || localAi.apiKey.trim())) {
    if (!remoteUsable || (remote as CloudAi).updatedAt <= localTs) {
      const err = await writeCloud({
        baseUrl: localAi.baseUrl,
        model: localAi.model,
        apiKey: localAi.apiKey,
        updatedAt: localTs,
      })
      if (err) return { status: 'error', message: `连接云端失败：${err}` }
      return { status: 'pushed', message: `已将本机配置上传到云端${who}，另一台设备打开后会自动匹配` }
    }
    return { status: 'same', message: `云端配置已是最新${who}` }
  }
  if (!remoteUsable) {
    const extra = info.error ? `（${info.error}）` : ''
    return {
      status: 'no-cloud',
      message: `已登录${who}，但云端还没有 AI 配置${extra}。请先在电脑端或手机端填写并等待几秒，再点此检测`,
    }
  }
  return { status: 'same', message: `云端配置已是最新${who}` }
}

/** 拉取并合并 AI 配置：云端更新则覆盖本地，本地更新则推到云端 */
export function syncAiConfig(force = false): Promise<AiSyncResult> {
  if (!force && inflight) return inflight
  const p = runSync().finally(() => {
    if (inflight === p) inflight = null
  })
  inflight = p
  return p
}

/** 手动检测云端接入：强制重新读取云端并返回明确结果 */
export function checkCloudAi(): Promise<AiSyncResult> {
  return syncAiConfig(true)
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
