import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

await build({
  entryPoints: [path.join(root, 'server', 'proxy.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  outfile: path.join(root, 'electron', 'proxy.mjs'),
  logLevel: 'info',
  // Electron 的 ESM 模块里没有全局 require，依赖里的动态 require('util') 会直接抛错；
  // 注入 createRequire 垫片让它能正常加载 node 内置模块
  banner: {
    js: "import { createRequire as __aiCreateRequire } from 'node:module'; const require = __aiCreateRequire(import.meta.url);",
  },
})

await build({
  entryPoints: [path.join(root, 'electron', 'unzip.src.mjs')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  outfile: path.join(root, 'electron', 'unzip.mjs'),
  logLevel: 'info',
})

fs.copyFileSync(path.join(root, 'tools', 'app.ico'), path.join(root, 'electron', 'icon.ico'))
console.log('electron prepared: proxy.mjs + unzip.mjs + icon.ico')
