// 将当前版本同步到 GitHub：提交源码 -> 打 tag -> 创建 Release 并上传安装包
// 网络受限、ssh/网页被墙时也能用（全部走 api.github.com + uploads.github.com）
// Token 来源：环境变量 GITHUB_TOKEN / GH_TOKEN，否则读取本机 git credential（github.com）
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fs.realpathSync(fileURLToPath(import.meta.url))), '..')

function git(args, opts = {}) {
  const res = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts })
  if (res.error) throw res.error
  return res
}

function getToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN.trim()
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN.trim()
  const res = spawnSync('git', ['credential', 'fill'], {
    cwd: root,
    input: 'protocol=https\nhost=github.com\n\n',
    encoding: 'utf8',
  })
  if (res.status === 0) {
    const line = (res.stdout || '').split(/\r?\n/).find((l) => l.startsWith('password='))
    if (line) return line.slice('password='.length).trim()
  }
  return ''
}

function getRepo() {
  if (process.env.GITHUB_REPO) return process.env.GITHUB_REPO
  const res = git(['remote', 'get-url', 'origin'])
  const url = (res.stdout || '').trim()
  const m = url.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?$/i)
  if (!m) throw new Error(`无法从 origin 解析 GitHub 仓库: ${url || '(空)'}`)
  return `${m[1]}/${m[2]}`
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function request(token, method, url, { body, headers = {}, raw = false, retries = 8, timeout = 60000 } = {}) {
  let last
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const isForm = typeof FormData !== 'undefined' && body instanceof FormData
      const res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'ai-english-release',
          ...(body && !raw && !isForm ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body: body === undefined ? undefined : raw || isForm ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
      })
      const text = await res.text()
      let data = text
      try {
        data = text ? JSON.parse(text) : {}
      } catch {
        // 非 JSON（如 502 页面）保留文本
      }
      if ((res.status >= 500 || res.status === 429) && attempt < retries - 1) {
        last = { status: res.status, data }
        await sleep(2000 + attempt * 2000)
        continue
      }
      return { status: res.status, data }
    } catch (err) {
      last = { status: 0, data: String(err?.message || err) }
      if (attempt < retries - 1) await sleep(2000 + attempt * 2000)
    }
  }
  return last
}

function commitLocal(version, notes) {
  const add = git(['add', '-A'])
  if (add.status !== 0) throw new Error(`git add 失败: ${add.stderr}`)
  const diff = git(['diff', '--cached', '--quiet'])
  if (diff.status === 0) return false
  const msg = `release: v${version}${notes ? ` - ${notes.replace(/\s+/g, ' ').slice(0, 160)}` : ''}`
  const commit = git(['commit', '-m', msg])
  if (commit.status !== 0) throw new Error(`git commit 失败: ${commit.stderr || commit.stdout}`)
  return true
}

function indexEntries() {
  const res = git(['ls-files', '-s', '-z'])
  if (res.status !== 0) throw new Error(`读取文件列表失败: ${res.stderr}`)
  const entries = []
  for (const item of res.stdout.split('\0')) {
    if (!item) continue
    const m = item.match(/^(\d{6})\s+([0-9a-f]{40})\s+\d\t(.+)$/s)
    if (!m) continue
    entries.push({ mode: m[1], sha: m[2], path: m[3] })
  }
  return entries
}

function blobOf(sha) {
  const res = spawnSync('git', ['cat-file', 'blob', sha], { cwd: root, maxBuffer: 64 * 1024 * 1024 })
  if (res.status !== 0) throw new Error(`读取 blob ${sha} 失败: ${res.stderr?.toString()}`)
  return res.stdout
}

async function syncCommit(token, api, version, notes) {
  const committed = commitLocal(version, notes)
  if (committed) console.log(`  · 已生成本地提交: ${git(['log', '-1', '--oneline']).stdout.trim()}`)
  else console.log('  · 源码无变化，沿用当前 HEAD')

  const local = indexEntries()
  const localTree = git(['rev-parse', 'HEAD^{tree}']).stdout.trim()

  // 远端 main 当前状态（空仓库时可能不存在）
  let remoteHead = ''
  let remoteTreeSha = ''
  let remoteTree = new Map()
  const ref = await request(token, 'GET', `${api}/git/ref/heads/main`)
  if (ref.status === 200) {
    remoteHead = ref.data.object.sha
    // 先取远端 HEAD 的树 sha，与本地完全一致时无需重复提交
    const info = await request(token, 'GET', `${api}/git/commits/${remoteHead}`)
    if (info.status === 200) remoteTreeSha = info.data.tree?.sha || ''
    if (remoteTreeSha === localTree) {
      console.log('  · GitHub 源码已是最新，无需提交')
      return remoteHead
    }
    // 递归树用于判断哪些 blob 远端已有（已有 sha 可直接在新 tree 中引用）
    const tree = await request(token, 'GET', `${api}/git/trees/main?recursive=1`)
    if (tree.status === 200) {
      for (const e of tree.data.tree || []) if (e.type === 'blob') remoteTree.set(e.sha, true)
    }
  } else if (ref.status !== 404) {
    throw new Error(`读取远端分支失败 (${ref.status}): ${JSON.stringify(ref.data).slice(0, 200)}`)
  }

  // 上传缺失的 blob（远端已有的 blob sha 可直接引用）
  const missing = new Map()
  for (const e of local) if (!remoteTree.has(e.sha)) missing.set(e.sha, true)
  console.log(`  · 需上传新文件内容 ${missing.size} 个（共 ${local.length} 个文件）`)
  let done = 0
  for (const sha of missing.keys()) {
    const buf = blobOf(sha)
    const res = await request(token, 'POST', `${api}/git/blobs`, {
      body: { content: buf.toString('base64'), encoding: 'base64' },
    })
    if (res.status !== 201 && res.status !== 200) {
      throw new Error(`上传 blob ${sha.slice(0, 7)} 失败 (${res.status}): ${JSON.stringify(res.data).slice(0, 200)}`)
    }
    done++
    if (done % 20 === 0) console.log(`    ...${done}/${missing.size}`)
  }

  const treeRes = await request(token, 'POST', `${api}/git/trees`, {
    body: {
      tree: local.map((e) => ({ path: e.path, mode: e.mode, type: 'blob', sha: e.sha })),
    },
  })
  if (treeRes.status !== 201 && treeRes.status !== 200) {
    throw new Error(`创建 tree 失败 (${treeRes.status}): ${JSON.stringify(treeRes.data).slice(0, 300)}`)
  }
  const treeSha = treeRes.data.sha
  const message = `release: v${version}${notes ? ` - ${notes.replace(/\s+/g, ' ').slice(0, 160)}` : ''}`
  const commitRes = await request(token, 'POST', `${api}/git/commits`, {
    body: { message, tree: treeSha, parents: remoteHead ? [remoteHead] : [] },
  })
  if (commitRes.status !== 201 && commitRes.status !== 200) {
    throw new Error(`创建 commit 失败 (${commitRes.status}): ${JSON.stringify(commitRes.data).slice(0, 300)}`)
  }
  const sha = commitRes.data.sha
  if (remoteHead) {
    const up = await request(token, 'PATCH', `${api}/git/refs/heads/main`, { body: { sha, force: true } })
    if (up.status !== 200) throw new Error(`更新 main 失败 (${up.status}): ${JSON.stringify(up.data).slice(0, 200)}`)
  } else {
    const up = await request(token, 'POST', `${api}/git/refs`, { body: { ref: 'refs/heads/main', sha } })
    if (up.status !== 201) throw new Error(`创建 main 失败 (${up.status}): ${JSON.stringify(up.data).slice(0, 200)}`)
  }
  console.log(`  · 已推送到 GitHub main: ${sha.slice(0, 7)}`)
  return sha
}

async function ensureTag(token, api, tag, sha) {
  const get = await request(token, 'GET', `${api}/git/ref/tags/${tag}`)
  if (get.status === 200) {
    if (get.data.object?.sha === sha) return
    const up = await request(token, 'PATCH', `${api}/git/refs/tags/${tag}`, { body: { sha, force: true } })
    if (up.status !== 200) throw new Error(`更新 tag ${tag} 失败 (${up.status})`)
    return
  }
  const res = await request(token, 'POST', `${api}/git/refs`, { body: { ref: `refs/tags/${tag}`, sha } })
  if (res.status !== 201 && res.status !== 422) {
    throw new Error(`创建 tag ${tag} 失败 (${res.status}): ${JSON.stringify(res.data).slice(0, 200)}`)
  }
}

function releaseBody({ version, versionCode, notes, downloads = [] }) {
  const lines = []
  lines.push(notes || `v${version} 更新`)
  lines.push('')
  lines.push('### 本次更新说明')
  lines.push(notes ? `- ${notes}` : `- v${version}`)
  lines.push('')
  if (downloads.length) {
    lines.push('### 下载')
    for (const d of downloads) lines.push(`- ${d.label}: [${d.name}](${d.url})`)
    lines.push('')
  }
  lines.push('### 版本信息')
  lines.push(`- 版本: v${version}（Android versionCode ${versionCode}）`)
  lines.push('- 客户端启动后会自动检测更新；也可以在上方下载安装包手动覆盖安装，数据保留。')
  lines.push('')
  lines.push('> 源码自动同步自本地发布流程。')
  return lines.join('\n')
}

async function ensureRelease(token, api, uploadsBase, repo, { version, versionCode, notes, assets }) {
  const tag = `v${version}`
  const body = releaseBody({ version, versionCode, notes, downloads: [] })
  const existing = await request(token, 'GET', `${api}/releases/tags/${tag}`)
  let release
  if (existing.status === 200) {
    const upd = await request(token, 'PATCH', `${api}/releases/${existing.data.id}`, {
      body: { name: `v${version}`, body, draft: false, prerelease: false },
    })
    if (upd.status !== 200) throw new Error(`更新 Release 失败 (${upd.status}): ${JSON.stringify(upd.data).slice(0, 200)}`)
    release = upd.data
    console.log(`  · 更新已有 Release ${tag}: ${release.html_url}`)
  } else if (existing.status === 404) {
    const created = await request(token, 'POST', `${api}/releases`, {
      body: { tag_name: tag, name: `v${version}`, body, draft: false, prerelease: false },
    })
    if (created.status !== 201) throw new Error(`创建 Release 失败 (${created.status}): ${JSON.stringify(created.data).slice(0, 300)}`)
    release = created.data
    console.log(`  · 创建 Release ${tag}: ${release.html_url}`)
  } else {
    throw new Error(`查询 Release 失败 (${existing.status}): ${JSON.stringify(existing.data).slice(0, 200)}`)
  }

  // 上传附件（同名资产先删除再重新上传，保证是最新构建）
  for (const asset of assets || []) {
    if (!asset?.buffer?.length) continue
    const cur = await request(token, 'GET', `${api}/releases/${release.id}/assets?per_page=100`)
    if (cur.status === 200) {
      for (const a of cur.data || []) {
        if (a.name === asset.name) {
          await request(token, 'DELETE', `${api}/releases/assets/${a.id}`)
        }
      }
    }
    const url = `${uploadsBase}/repos/${repo}/releases/${release.id}/assets?name=${encodeURIComponent(asset.name)}`
    // 附件上传：直接 POST 原始字节流（Content-Type 用真实类型），实测可用
    const up = await request(token, 'POST', url, {
      body: asset.buffer,
      raw: true,
      headers: {
        'Content-Type': asset.contentType || 'application/octet-stream',
        'Content-Length': String(asset.buffer.length),
      },
      timeout: 180000,
    })
    if (up.status !== 201) {
      throw new Error(`上传附件 ${asset.name} 失败 (${up.status}): ${JSON.stringify(up.data).slice(0, 200)}`)
    }
    console.log(`  · 已上传附件 ${asset.name}（${(asset.buffer.length / 1024 / 1024).toFixed(1)} MB）`)
  }

  // 回写下载链接到 Release 说明
  const assetsRes = await request(token, 'GET', `${api}/releases/${release.id}/assets?per_page=100`)
  const downloads = (assetsRes.status === 200 ? assetsRes.data || [] : []).map((a) => ({
    label: a.name.endsWith('.apk') ? '安卓安装包' : '电脑端增量包',
    name: a.name,
    url: a.browser_download_url,
  }))
  if (downloads.length) {
    const finalBody = releaseBody({ version, versionCode, notes, downloads })
    const upd = await request(token, 'PATCH', `${api}/releases/${release.id}`, { body: { body: finalBody } })
    if (upd.status === 200) release = upd.data
  }
  return release
}


// ===== README 规则（自 v1.0.5 起）=====
// v1.0.5 的 README 完整介绍软件功能（同时保留一份 README-v1.0.5.md 作为历史参考）；
// v1.0.5 之后的每个新版本，README.md 只写本版本更新内容，并引导去软件内「设置 → 使用说明」
// 或 v1.0.5 版本 README 查看详细功能。
const FEATURE_README = 'README-v1.0.5.md'

function cmpVer(a, b) {
  const pa = String(a).split('.').map((n) => Number.parseInt(n, 10) || 0)
  const pb = String(b).split('.').map((n) => Number.parseInt(n, 10) || 0)
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1
  }
  return 0
}

function syncReadme(version, notes, repo) {
  const readmePath = path.join(root, 'README.md')
  const featurePath = path.join(root, FEATURE_README)
  // 兜底：若历史快照缺失，用当前功能版 README 固化一份
  if (!fs.existsSync(featurePath) && fs.existsSync(readmePath)) {
    fs.copyFileSync(readmePath, featurePath)
  }
  if (cmpVer(version, '1.0.5') <= 0) return
  const date = new Date().toISOString().slice(0, 10)
  const body = [
    `# ai英语 v${version} 更新`,
    '',
    '> 本版本 README 只提供更新内容。软件功能详细介绍请查看软件内「设置 → 使用说明」，',
    `> 或查看 v1.0.5 版本 README：[${FEATURE_README}](./${FEATURE_README})（https://github.com/${repo}/blob/v1.0.5/README.md）。`,
    '',
    '## 更新内容',
    '',
    notes ? notes : '本版本为常规更新。',
    '',
    '## 版本信息',
    '',
    `- 版本：v${version}`,
    `- 发布日期：${date}`,
    `- 功能说明：软件内「设置 → 使用说明」/ v1.0.5 版本 README`,
    '',
  ].join('\n')
  const old = fs.existsSync(readmePath) ? fs.readFileSync(readmePath, 'utf8') : ''
  if (old !== body) {
    fs.writeFileSync(readmePath, body, 'utf8')
    console.log(`  · 已按规则生成 v${version} 更新版 README.md（功能说明指向 v1.0.5 README 与软件内介绍）`)
  }
}

export async function syncGithubRelease({ version, versionCode, notes = '', assets = [], repo: repoArg } = {}) {
  const token = getToken()
  if (!token) throw new Error('未找到 GitHub 凭证：请设置 GITHUB_TOKEN 或先执行 git credential approve（github.com）')
  const repo = repoArg || getRepo()
  const [owner, name] = repo.split('/')
  const api = `https://api.github.com/repos/${owner}/${name}`
  const uploadsBase = `https://uploads.github.com`

  // 确认仓库可访问
  const info = await request(token, 'GET', `https://api.github.com/repos/${owner}/${name}`)
  if (info.status !== 200) throw new Error(`GitHub 仓库 ${repo} 不可访问 (${info.status}): ${info.data?.message || ''}`)

  console.log(`  · 仓库 ${repo}，版本 v${version}`)
  syncReadme(version, notes, repo)
  const sha = await syncCommit(token, api, version, notes)
  await ensureTag(token, api, `v${version}`, sha)
  console.log(`  · Tag v${version} -> ${sha.slice(0, 7)}`)
  const release = await ensureRelease(token, api, uploadsBase, repo, { version, versionCode, notes, assets })
  return { repo, commit: sha, tag: `v${version}`, releaseUrl: release.html_url }
}

// 自动模式用：从「版本更新.txt」的待更新区提取本次更新说明
function notesFromPending() {
  try {
    const txt = fs.readFileSync(path.join(root, '版本更新.txt'), 'utf8')
    const block = txt.split('【待更新内容】')[1]
    if (!block) return ''
    const lines = block
      .split(/\r?\n/)
      .slice(1)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('（') && !l.startsWith('---') && !/^[-=]+$/.test(l))
      .map((l) => l.replace(/^\d+[.、．)]\s*/, ''))
    return lines.join('；')
  } catch {
    return ''
  }
}

function newestMtimeMs(paths) {
  let newest = 0
  const walk = (p) => {
    if (!fs.existsSync(p)) return
    const st = fs.statSync(p)
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(p)) {
        if (name === 'node_modules' || name === 'build' || name.startsWith('.')) continue
        walk(path.join(p, name))
      }
    } else if (st.mtimeMs > newest) newest = st.mtimeMs
  }
  for (const p of paths) walk(path.join(root, p))
  return newest
}

// 独立运行：
//   node scripts/github-release.mjs "更新说明"   → 立即提交当前版本
//   node scripts/github-release.mjs --auto       → 自动检测待发布的新版本，满足条件才上传（供定时自动任务调用）
if (process.argv[1] && path.resolve(fs.realpathSync(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  const version = pkg.version
  const [maj = 1, min = 0, patch = 0] = version.split('.').map((n) => Number.parseInt(n, 10) || 0)
  const versionCode = maj * 10000 + min * 100 + patch
  const args = process.argv.slice(2)
  const auto = args.includes('--auto')
  const tag = `v${version}`
  const apkPath = path.join(root, 'release', `ai英语-安卓版-${version}.apk`)

  let notes = auto ? '' : args.filter((a) => a !== '--auto').join(' ').trim()
  const assets = []
  let token = ''
  let repo = ''
  try {
    token = getToken()
    repo = getRepo()
  } catch (err) {
    console.error('GitHub 发布失败:', err?.message || err)
    process.exit(1)
  }

  if (auto) {
    if (!token) {
      console.error('GitHub 自动发布失败: 未找到 GitHub 凭证（GITHUB_TOKEN 或 git credential）')
      process.exit(1)
    }
    // 1) 该版本是否已发布成 GitHub Release
    const ex = await request(token, 'GET', `https://api.github.com/repos/${repo}/releases/tags/${tag}`)
    if (ex.status === 200) {
      console.log(`[auto] ${tag} 已发布到 GitHub（${ex.data.html_url}），无需操作`)
      process.exit(0)
    }
    // 2) 新版本安装包是否已构建完成
    if (!fs.existsSync(apkPath)) {
      console.log(`[auto] 当前版本 ${version} 尚未生成安卓安装包 release/ai英语-安卓版-${version}.apk，等待打包完成后再自动发布`)
      process.exit(0)
    }
    // 3) 源码是否比安装包新（说明还在改代码，等重新打包）
    const apkMtime = fs.statSync(apkPath).mtimeMs
    const srcMtime = newestMtimeMs(['src', 'server', 'index.html', 'package.json', 'vite.config.ts', 'capacitor.config.json'])
    if (srcMtime > apkMtime) {
      console.log(`[auto] 源码有比 ${tag} 安装包更新的改动，等待重新打包 APK 后再自动发布`)
      process.exit(0)
    }
    const noteFile = path.join(root, 'release', `notes-${version}.txt`)
    if (fs.existsSync(noteFile)) notes = fs.readFileSync(noteFile, 'utf8').trim()
    if (!notes) notes = notesFromPending()
    if (!notes) notes = `v${version} 更新`
    console.log(`[auto] 检测到新版本 ${tag} 已打包完成，开始自动发布到 GitHub`)
  }

  if (fs.existsSync(apkPath)) {
    assets.push({ name: `aiEnglish-android-${version}.apk`, buffer: fs.readFileSync(apkPath), contentType: 'application/vnd.android.package-archive' })
  }
  const zipPath = path.join(root, 'public', 'updates', `aiEnglish-desktop-${version}.zip`)
  if (fs.existsSync(zipPath)) {
    assets.push({ name: `aiEnglish-desktop-${version}.zip`, buffer: fs.readFileSync(zipPath), contentType: 'application/zip' })
  }
  try {
    const out = await syncGithubRelease({ version, versionCode, notes, assets, repo })
    console.log('')
    console.log(`GitHub 发布完成: ${out.releaseUrl}`)
  } catch (err) {
    console.error('GitHub 发布失败:', err?.message || err)
    process.exit(1)
  }
}
