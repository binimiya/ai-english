import fs from 'node:fs/promises'
import path from 'node:path'
import JSZip from 'jszip'

export async function unzipToDir(zipPath, destDir) {
  const data = await fs.readFile(zipPath)
  const zip = await JSZip.loadAsync(data)
  const root = path.resolve(destDir)
  await fs.mkdir(root, { recursive: true })
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue
    const rel = name.replace(/\\/g, '/')
    if (rel.startsWith('/') || rel.includes('..') || /^[a-zA-Z]:/.test(rel)) {
      throw new Error('更新包包含非法路径: ' + name)
    }
    const target = path.resolve(path.join(root, rel))
    if (target !== root && !target.startsWith(root + path.sep)) {
      throw new Error('更新包包含非法路径: ' + name)
    }
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(target, await entry.async('nodebuffer'))
  }
}
