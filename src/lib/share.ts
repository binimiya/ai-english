import { db, newSrsState } from '../db'
import { extractFileText } from './textImport'
import type { Essay, SharedEssayItem, SharedPack, SharedWordItem, Word } from '../types'

/** 把一行文本解析为「单词 [词性] 释义」，兼容 CSV 的逗号/制表符分隔 */
export function parseWordLine(line: string): SharedWordItem | null {
  const raw = line.trim()
  if (!raw) return null
  let parts = raw.split(/[\t,，]+/).map((s) => s.trim()).filter(Boolean)
  // 纯空格分隔的「单词 释义」：只在第一段里再切一次
  if (parts.length === 1) parts = raw.split(/\s+/).filter(Boolean)
  if (parts.length < 2) return null
  let word = parts[0] ?? ''
  let rest = parts.slice(1).join(' ')
  const m = word.match(/^([A-Za-z][A-Za-z'’-]*)[（(]?([a-z]{1,5})[)）.]?$/)
  let pos = ''
  if (m) {
    word = m[1]
    pos = m[2]
    rest = `${pos}. ${rest}`.trim()
  }
  if (!word || !rest) return null
  return { word: word.toLowerCase(), pos, meaning: rest }
}

/** 从导入文件文本解析词条，逐行；空行忽略 */
export function parseWordsText(text: string): SharedWordItem[] {
  const out: SharedWordItem[] = []
  const seen = new Set<string>()
  for (const line of text.split(/\r?\n/)) {
    const item = parseWordLine(line)
    if (!item || seen.has(item.word)) continue
    seen.add(item.word)
    out.push(item)
  }
  return out
}

/** 从导入文件文本解析作文：用空行分段，第一段作标题 */
export function parseEssaysText(text: string): SharedEssayItem[] {
  const blocks = text
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean)
  if (!blocks.length) return []
  return blocks.map((block, i) => {
    const [first, ...rest] = block.split(/\r?\n/)
    const title = first.trim().slice(0, 80) || `作文 ${i + 1}`
    const content = rest.length ? rest.join('\n\n').trim() : block
    return { title, content: content || block }
  })
}

export async function readImportFile(file: File, kind: SharedPack['kind']): Promise<string> {
  const text = await extractFileText(file)
  if (!text.trim()) throw new Error('文件内容为空')
  return kind === 'words' ? text : text
}

/** 下载单词合集：每个分类组生成一个本地词库 */
export async function downloadWordPack(pack: SharedPack): Promise<{ decks: number; words: number; skipped: number }> {
  const now = Date.now()
  const result = { decks: 0, words: 0, skipped: 0 }
  await db.transaction('rw', db.decks, db.words, async () => {
    const existing = new Map((await db.words.toArray()).map((w) => [w.word.trim().toLowerCase(), w]))
    for (const group of pack.groups) {
      if (!group.words.length) continue
      const deckName = `${pack.name}·${group.name}`
      let deck = (await db.decks.where('name').equals(deckName).toArray()).find((d) => !d.deleted)
      let deckId: number
      if (deck) {
        deckId = deck.id!
      } else {
        deckId = await db.decks.add({ name: deckName, createdAt: now })
        result.decks += 1
      }
      const toAdd: Word[] = []
      for (const item of group.words) {
        const key = item.word.trim().toLowerCase()
        if (!key) continue
        const found = existing.get(key)
        if (found) {
          const deckIds = found.deckIds.includes(deckId) ? found.deckIds : [...found.deckIds, deckId]
          await db.words.update(found.id!, { deckIds, updatedAt: now })
          existing.set(key, { ...found, deckIds })
          result.skipped += 1
          continue
        }
        const word: Word = {
          word: key,
          senses: item.pos ? [{ pos: item.pos, means: [item.meaning] }] : [{ pos: '', means: [item.meaning] }],
          examples: [],
          related: [],
          note: item.note,
          tags: [pack.name, group.name],
          deckIds: [deckId],
          source: `共享:${pack.name}`,
          createdAt: now,
          updatedAt: now,
          srs: newSrsState(),
        }
        toAdd.push(word)
        existing.set(key, word)
        result.words += 1
      }
      if (toAdd.length) await db.words.bulkAdd(toAdd)
    }
  })
  return result
}

/** 下载作文合集：写入本地作文列表 */
export async function downloadEssayPack(pack: SharedPack): Promise<number> {
  const now = Date.now()
  const existing = new Set((await db.essays.toArray()).map((e) => `${e.title}::${e.content.slice(0, 60)}`))
  const toAdd: Essay[] = []
  for (const item of pack.essays) {
    const key = `${item.title}::${item.content.slice(0, 60)}`
    if (existing.has(key)) continue
    existing.add(key)
    toAdd.push({
      title: item.title,
      content: item.content,
      translation: item.translation,
      note: item.note ? `${item.note}\n来源：共享合集「${pack.name}」` : `来源：共享合集「${pack.name}」`,
      phrases: [],
      patterns: [],
      createdAt: now,
      updatedAt: now,
    })
  }
  if (toAdd.length) await db.essays.bulkAdd(toAdd)
  return toAdd.length
}

export function countPack(pack: SharedPack): number {
  return pack.kind === 'words'
    ? pack.groups.reduce((n, g) => n + g.words.length, 0)
    : pack.essays.length
}
