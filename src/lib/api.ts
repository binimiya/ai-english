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

export async function checkLocalApi(): Promise<boolean> {
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
  if (cap?.isNativePlatform?.()) return false
  try {
    const res = await fetch('/api/health', { signal: AbortSignal.timeout(4000) })
    return res.ok
  } catch {
    return false
  }
}
