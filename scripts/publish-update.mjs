import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import JSZip from 'jszip'
import { syncGithubRelease } from './github-release.mjs'

const root = path.resolve(path.dirname(fs.realpathSync(fileURLToPath(import.meta.url))), '..')
const notes = process.argv.slice(2).join(' ').trim()

function loadEnv() {
  const out = {}
  for (const name of ['.env.local', '.env']) {
    const file = path.join(root, name)
    if (!fs.existsSync(file)) continue
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
      if (m && !(m[1] in out)) out[m[1]] = m[2].replace(/^['"]|['"]$/g, '')
    }
  }
  return out
}

const env = loadEnv()
const supabaseUrl = env.VITE_SUPABASE_URL
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY
if (!supabaseUrl || !serviceKey) {
  console.error('缺少 Supabase 配置：请在 .env.local 写入 VITE_SUPABASE_URL 和 SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}
const BUCKET = 'updates'
const storageBase = `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${BUCKET}`
const sb = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const version = pkg.version
const [maj = 1, min = 0, patch = 0] = version.split('.').map((n) => Number.parseInt(n, 10) || 0)
const versionCode = maj * 10000 + min * 100 + patch

function run(cmd) {
  const res = spawnSync(cmd, { cwd: root, stdio: 'inherit', shell: true })
  if (res.error) throw res.error
  if (res.status !== 0) throw new Error(`命令失败: ${cmd}`)
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex')
}

function addDir(zip, dir, prefix, skip = new Set()) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (prefix === '' && skip.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) addDir(zip, full, rel, skip)
    else if (entry.isFile()) zip.file(rel, fs.readFileSync(full))
  }
}

async function upload(name, buf, contentType) {
  const { error } = await sb.storage.from(BUCKET).upload(name, buf, {
    upsert: true,
    contentType,
    cacheControl: 'no-cache',
  })
  if (error) throw new Error(`上传 ${name} 失败: ${error.message}`)
}

const apkName = `ai英语-安卓版-${version}.apk`
const apkPath = path.join(root, 'release', apkName)
if (!fs.existsSync(apkPath)) {
  console.error(`缺少手机安装包: release/${apkName}`)
  console.error('请先执行 npm run cap:apk（版本号来自 package.json）')
  process.exit(1)
}

console.log('[1/6] 构建网页资源')
run('npm run build')
console.log('[2/6] 准备电脑端代理')
run('npm run electron:prepare')

console.log('[3/6] 生成电脑端增量更新包')
const zip = new JSZip()
addDir(zip, path.join(root, 'dist'), 'dist', new Set(['updates']))
zip.file('electron/proxy.mjs', fs.readFileSync(path.join(root, 'electron', 'proxy.mjs')))
zip.file('version.json', JSON.stringify({ version, versionCode }, null, 2))
const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } })

const desktopFile = `aiEnglish-desktop-${version}.zip`
const androidFile = `aiEnglish-android-${version}.apk`
const apkBuffer = fs.readFileSync(apkPath)

const manifest = {
  version,
  publishedAt: new Date().toISOString(),
  notes,
  android: {
    versionCode,
    versionName: version,
    url: `${storageBase}/${encodeURIComponent(androidFile)}`,
    size: apkBuffer.length,
    sha256: sha256(apkBuffer),
  },
  desktop: {
    version,
    url: `${storageBase}/${desktopFile}`,
    size: zipBuffer.length,
    sha256: sha256(zipBuffer),
  },
}

console.log('[4/6] 上传更新包到 Supabase Storage')
await upload(desktopFile, zipBuffer, 'application/zip')
await upload(androidFile, apkBuffer, 'application/vnd.android.package-archive')
await upload('latest.json', Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'), 'application/json')

console.log('[5/6] 同步源码、打 Tag 并创建 GitHub Release')
let githubResult = null
try {
  githubResult = await syncGithubRelease({
    version,
    versionCode,
    notes,
    assets: [
      { name: androidFile, buffer: apkBuffer, contentType: 'application/vnd.android.package-archive' },
      { name: desktopFile, buffer: zipBuffer, contentType: 'application/zip' },
    ],
  })
} catch (err) {
  console.error('')
  console.error('⚠ GitHub 同步失败（Supabase 更新已生效，客户端仍可正常检查更新）:')
  console.error('  ' + (err?.message || err))
  console.error('  修复网络/凭证后可单独重跑: npm run github:release -- "更新说明"')
}

console.log('[6/6] 完成')
const kb = (n) => `${(n / 1024).toFixed(0)} KB`
console.log('')
console.log(`版本 ${version}（安卓 versionCode ${versionCode}）`)
console.log(`电脑增量包: ${storageBase}/${desktopFile} (${kb(manifest.desktop.size)})`)
console.log(`安卓安装包: ${storageBase}/${encodeURIComponent(androidFile)} (${kb(manifest.android.size)})`)
if (githubResult) {
  console.log(`GitHub Release: ${githubResult.releaseUrl}`)
  console.log(`GitHub 源码提交: ${githubResult.repo}@${githubResult.commit.slice(0, 7)}（Tag ${githubResult.tag}）`)
} else {
  console.log('GitHub: 同步失败，详见上方提示')
}
console.log('客户端下次打开即可检测到更新，无需重新部署网站。')
