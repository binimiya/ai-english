import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const version = pkg.version

function run(cmd) {
  const res = spawnSync(cmd, { cwd: root, stdio: 'inherit', shell: true })
  if (res.error) throw res.error
  if (res.status !== 0) throw new Error(`命令失败: ${cmd}`)
}

const cachedDist = process.env.AIENGLISH_ELECTRON_DIST || 'D:/work/_toolchains/electron-dist-43.3.0'
const outDir = path.join(root, 'release', `electron-build-${Date.now()}`)

run('npm run build')
run('npm run electron:prepare')
const distArg = fs.existsSync(cachedDist) ? ` -c.electronDist="${cachedDist.replace(/\\/g, '/')}"` : ''
run(`npx electron-builder --win${distArg} -c.directories.output="${outDir.replace(/\\/g, '/')}"`)

const releaseDir = path.join(root, 'release')
const copies = [
  [`aiEnglish-portable-${version}.exe`, `ai英语-电脑版-${version}.exe`],
  [`aiEnglish-setup-${version}.exe`, `ai英语-安装包-${version}.exe`],
]
for (const [from, to] of copies) {
  const src = path.join(outDir, from)
  if (!fs.existsSync(src)) throw new Error(`未生成: ${from}`)
  fs.copyFileSync(src, path.join(releaseDir, to))
  console.log(`已复制 release/${to}`)
}
console.log(`电脑端 ${version} 打包完成。`)
