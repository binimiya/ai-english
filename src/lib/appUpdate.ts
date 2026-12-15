import { Capacitor, registerPlugin } from '@capacitor/core'

export interface UpdateInfo {
  currentVersion?: string
  version: string
  notes?: string
  size?: number
}

export interface UpdateProgress {
  percent: number
}

interface DesktopUpdaterBridge {
  info: () => Promise<{ currentVersion: string; appVersion: string }>
  check: () => Promise<UpdateInfo | null>
  download: () => Promise<{ version: string }>
  restart: () => Promise<void>
  onProgress: (cb: (data: UpdateProgress) => void) => () => void
}

declare global {
  interface Window {
    aiEnglishUpdater?: DesktopUpdaterBridge
    aiEnglishSystem?: { openSpeechSettings: () => Promise<boolean> }
  }
}

interface NativeUpdatePlugin {
  info: () => Promise<{ versionName: string; versionCode: number }>
  check: () => Promise<UpdateInfo | null>
  downloadAndInstall: () => Promise<{ needsPermission?: boolean }>
  addListener: (
    eventName: 'progress',
    listener: (data: UpdateProgress) => void,
  ) => Promise<{ remove: () => Promise<void> }>
}

const AutoUpdate = registerPlugin<NativeUpdatePlugin>('AutoUpdate')

export function updateChannel(): 'desktop' | 'android' | null {
  if (typeof window !== 'undefined' && window.aiEnglishUpdater) return 'desktop'
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') return 'android'
  return null
}

export async function checkAppUpdate(): Promise<UpdateInfo | null> {
  const channel = updateChannel()
  if (channel === 'desktop' && window.aiEnglishUpdater) return window.aiEnglishUpdater.check()
  if (channel === 'android') return AutoUpdate.check()
  return null
}

export async function downloadAppUpdate(
  onProgress: (percent: number) => void,
  channel: 'desktop' | 'android',
): Promise<{ needsPermission?: boolean }> {
  if (channel === 'desktop' && window.aiEnglishUpdater) {
    const off = window.aiEnglishUpdater.onProgress((data) => onProgress(data.percent))
    try {
      await window.aiEnglishUpdater.download()
    } finally {
      off()
    }
    return {}
  }
  const listener = await AutoUpdate.addListener('progress', (data) => onProgress(data.percent))
  try {
    return await AutoUpdate.downloadAndInstall()
  } finally {
    await listener.remove()
  }
}

export async function restartDesktopApp(): Promise<void> {
  await window.aiEnglishUpdater?.restart()
}
