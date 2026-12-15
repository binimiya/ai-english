import type { DictResult } from '../types'

export const NEED_DEV = '这个线上地址不支持查词：请在电脑上运行 npm run dev，用 http://localhost:5173 打开后再导入'

export async function lookupWord(word: string): Promise<DictResult> {
  let res: Response
  try {
    res = await fetch(`/api/dict?q=${encodeURIComponent(word)}`)
  } catch {
    throw new Error('网络中断：查词需要电脑端保持 npm run dev 运行')
  }
  const type = res.headers.get('content-type') ?? ''
  if (!type.includes('json')) throw new Error(NEED_DEV)
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    if (body?.code === 'sites_gateway_route_not_found' || body?.message === 'route not found') {
      throw new Error(NEED_DEV)
    }
    throw new Error(body?.error || `查询失败（${res.status}）`)
  }
  if (!body || typeof body.word !== 'string') throw new Error('查询结果异常，请稍后重试')
  return body as DictResult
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
