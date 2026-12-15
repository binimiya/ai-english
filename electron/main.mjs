import { app, BrowserWindow, Menu, shell, ipcMain } from 'electron'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { startLocalServer } from './server.mjs'
import { freeDictProxy } from './proxy.mjs'
import { unzipToDir } from './unzip.mjs'
import { updateBase } from './update-config.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const smoke = process.argv.includes('--smoke')
const checkOnly = process.argv.includes('--check-update')
const PORT = 51730

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function parseVersion(v) {
  const m = String(v || '').trim().match(/^v?(\d+)\.(\d+)\.(\d+)/)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0]
}

function isNewer(remote, local) {
  const a = parseVersion(remote)
  const b = parseVersion(local)
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i]
  }
  return false
}

function updatePaths() {
  const root = path.join(app.getPath('userData'), 'web-updates')
  return {
    root,
    active: path.join(root, 'active.json'),
    pending: path.join(root, 'pending.json'),
  }
}

function validPack(dir) {
  if (!dir) return false
  try {
    return (
      fs.existsSync(path.join(dir, 'dist', 'index.html')) &&
      fs.existsSync(path.join(dir, 'electron', 'proxy.mjs'))
    )
  } catch {
    return false
  }
}

function activatePendingPack() {
  const p = updatePaths()
  const pending = readJson(p.pending)
  if (pending && validPack(pending.dir)) {
    try {
      fs.mkdirSync(p.root, { recursive: true })
      fs.writeFileSync(p.active, JSON.stringify({ version: pending.version, dir: pending.dir }))
      fs.rmSync(p.pending, { force: true })
      for (const entry of fs.readdirSync(p.root, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        const dir = path.join(p.root, entry.name)
        if (path.resolve(dir) !== path.resolve(pending.dir)) {
          fs.rmSync(dir, { recursive: true, force: true })
        }
      }
    } catch {
      // keep pending for next launch if cleanup fails
    }
  }
  const active = readJson(p.active)
  if (active && validPack(active.dir) && isNewer(active.version, app.getVersion())) {
    return active
  }
  return null
}

async function resolveRuntime() {
  let webRoot = path.join(app.getAppPath(), 'dist')
  let proxy = freeDictProxy()
  let version = app.getVersion()
  const active = smoke ? null : activatePendingPack()
  if (active) {
    try {
      const mod = await import(pathToFileURL(path.join(active.dir, 'electron', 'proxy.mjs')).href)
      if (typeof mod.freeDictProxy === 'function') {
        proxy = mod.freeDictProxy()
        webRoot = path.join(active.dir, 'dist')
        version = active.version
      }
    } catch (err) {
      console.error('ignored invalid web update pack:', err)
    }
  }
  return { webRoot, proxy, version }
}

let runtimeVersion = app.getVersion()
let win = null

async function fetchLatestManifest() {
  const base = updateBase().replace(/\/+$/, '')
  const res = await fetch(`${base}/updates/latest.json?ts=${Date.now()}`, {
    headers: { accept: 'application/json', 'cache-control': 'no-cache' },
    signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) throw new Error(`更新服务暂不可用（${res.status}）`)
  const data = await res.json()
  if (!data || typeof data !== 'object' || !data.desktop) throw new Error('更新清单格式不正确')
  return data
}

async function getAvailableUpdate() {
  const manifest = await fetchLatestManifest()
  const d = manifest.desktop || {}
  if (!d.version || !d.url || !isNewer(d.version, runtimeVersion)) return null
  return {
    currentVersion: runtimeVersion,
    version: d.version,
    url: d.url,
    sha256: d.sha256 || '',
    size: Number(d.size) || 0,
    notes: typeof manifest.notes === 'string' ? manifest.notes : '',
  }
}

function sendProgress(percent) {
  if (win && !win.isDestroyed()) {
    win.webContents.send('update:progress', { percent })
    win.setProgressBar(percent >= 100 ? -1 : percent / 100)
  }
}

let downloading = null

async function downloadAndPrepare() {
  if (downloading) return downloading
  downloading = (async () => {
    const info = await getAvailableUpdate()
    if (!info) throw new Error('当前已是最新版本')
    if (!/^https:\/\//i.test(info.url)) throw new Error('更新地址不合法')
    const p = updatePaths()
    fs.mkdirSync(p.root, { recursive: true })
    const tmp = path.join(p.root, `download-${Date.now()}.zip`)
    let res
    try {
      res = await fetch(info.url, { signal: AbortSignal.timeout(10 * 60 * 1000) })
    } catch {
      throw new Error('下载更新失败，请检查网络后重试')
    }
    if (!res.ok || !res.body) throw new Error(`下载更新失败（${res.status}）`)
    const total = Number(res.headers.get('content-length')) || info.size || 0
    const hash = crypto.createHash('sha256')
    let received = 0
    let lastTick = 0
    const source = Readable.fromWeb(res.body)
    source.on('data', (chunk) => {
      received += chunk.length
      hash.update(chunk)
      const now = Date.now()
      if (now - lastTick > 300) {
        lastTick = now
        sendProgress(total ? Math.min(99, Math.round((received / total) * 100)) : 0)
      }
    })
    await pipeline(source, fs.createWriteStream(tmp))
    const digest = hash.digest('hex')
    if (info.sha256 && digest.toLowerCase() !== info.sha256.toLowerCase()) {
      fs.rmSync(tmp, { force: true })
      throw new Error('更新包校验失败，已取消更新')
    }
    const dest = path.join(p.root, info.version.replace(/[^\w.-]/g, '_'))
    fs.rmSync(dest, { recursive: true, force: true })
    try {
      await unzipToDir(tmp, dest)
    } finally {
      fs.rmSync(tmp, { force: true })
    }
    if (!validPack(dest)) throw new Error('更新包内容不完整，请稍后重试')
    fs.writeFileSync(p.pending, JSON.stringify({ version: info.version, dir: dest }))
    sendProgress(100)
    return { version: info.version }
  })().finally(() => {
    downloading = null
  })
  return downloading
}

function registerUpdater() {
  ipcMain.handle('update:info', () => ({
    currentVersion: runtimeVersion,
    appVersion: app.getVersion(),
  }))
  ipcMain.handle('update:check', () => getAvailableUpdate())
  ipcMain.handle('update:download', () => downloadAndPrepare())
  ipcMain.handle('update:restart', () => {
    app.relaunch()
    app.exit(0)
  })
  ipcMain.handle('system:open-speech-settings', async () => {
    try {
      await shell.openExternal('ms-settings:regionlanguage')
      return true
    } catch {
      return false
    }
  })
}

async function runCheckOnly() {
  const outFile = process.env.AIENGLISH_UPDATE_OUT || path.join(os.tmpdir(), 'aienglish-update.json')
  try {
    const manifest = await fetchLatestManifest()
    const desktop = manifest.desktop || {}
    const result = {
      currentVersion: app.getVersion(),
      latestVersion: desktop.version || manifest.version || '',
      updateAvailable: isNewer(desktop.version, app.getVersion()),
      manifest,
    }
    fs.writeFileSync(outFile, JSON.stringify(result, null, 2), 'utf8')
    console.log(JSON.stringify(result))
    app.exit(0)
  } catch (err) {
    const message = 'UPDATE_CHECK_FAIL: ' + (err && err.stack ? err.stack : err)
    fs.writeFileSync(outFile, message, 'utf8')
    console.error(message)
    app.exit(1)
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.focus()
  })

  async function start() {
    if (checkOnly) {
      await runCheckOnly()
      return
    }

    const runtime = await resolveRuntime()
    runtimeVersion = runtime.version
    registerUpdater()

    const { url } = await startLocalServer(runtime.webRoot, runtime.proxy, smoke ? 0 : PORT)

    if (smoke) {
      const outFile = process.env.AIENGLISH_SMOKE_OUT || path.join(os.tmpdir(), 'aienglish-smoke.json')
      try {
        const healthRes = await fetch(url + 'api/health')
        const health = await healthRes.json()
        const homeRes = await fetch(url)
        const home = await homeRes.text()
        const dictRes = await fetch(url + 'api/dict?q=hello')
        const dict = await dictRes.json()
        const spaRes = await fetch(url + 'library')
        const spa = await spaRes.text()
        const result = {
          url,
          health,
          homeOk: home.includes('id="root"'),
          spaFallbackOk: spa.includes('id="root"'),
          dictOk: Boolean(dict && dict.word === 'hello' && Array.isArray(dict.senses)),
          dictSource: dict && dict.source,
          version: app.getVersion(),
        }
        fs.writeFileSync(outFile, JSON.stringify(result, null, 2), 'utf8')
        console.log(JSON.stringify(result))
        app.exit(0)
      } catch (err) {
        fs.writeFileSync(outFile, 'SMOKE_FAIL: ' + (err && err.stack ? err.stack : err), 'utf8')
        console.error('SMOKE_FAIL', err)
        app.exit(1)
      }
      return
    }

    win = new BrowserWindow({
      width: 1180,
      height: 820,
      minWidth: 390,
      minHeight: 600,
      title: 'ai英语',
      backgroundColor: '#f6f5f1',
      icon: path.join(__dirname, 'icon.ico'),
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })

    win.webContents.setWindowOpenHandler(({ url: target }) => {
      if (/^https?:\/\//i.test(target) && !target.startsWith(url)) {
        shell.openExternal(target)
      }
      return { action: 'deny' }
    })

    win.on('closed', () => {
      win = null
    })

    await win.loadURL(url)
  }

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    return start()
  }).catch((err) => {
    console.error(err)
    app.exit(1)
  })

  app.on('window-all-closed', () => {
    app.quit()
  })
}
