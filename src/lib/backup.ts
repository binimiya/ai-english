import { db } from '../db'
import type { Essay, ReviewLog, Word } from '../types'

type SerializedWord = Omit<Word, 'audioUk' | 'audioUs'> & { audioUk?: string; audioUs?: string }

interface BackupPayload {
  version: 1
  exportedAt: number
  decks: { id: number; name: string }[]
  words: SerializedWord[]
  reviews: { word: string; grade: 0 | 1 | 2; t: number; mode: 'self' | 'spell' | 'new' }[]
  essays?: Essay[]
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob | undefined> {
  try {
    const res = await fetch(dataUrl)
    return await res.blob()
  } catch {
    return undefined
  }
}

export async function exportBackup(): Promise<BackupPayload> {
  const [decks, words, logs, essays] = await Promise.all([
    db.decks.filter((d) => !d.deleted).toArray(),
    db.words.filter((w) => !w.deleted).toArray(),
    db.reviews.toArray(),
    db.essays.filter((e) => !e.deleted).toArray(),
  ])
  const wordById = new Map(words.map((w) => [w.id!, w]))
  const serialized: SerializedWord[] = []
  for (const w of words) {
    const { audioUk, audioUs, ...rest } = w
    serialized.push({
      ...rest,
      audioUk: audioUk ? await blobToDataUrl(audioUk) : undefined,
      audioUs: audioUs ? await blobToDataUrl(audioUs) : undefined,
    })
  }
  return {
    version: 1,
    exportedAt: Date.now(),
    decks: decks.map((d) => ({ id: d.id!, name: d.name })),
    words: serialized,
    reviews: logs
      .map((l) => {
        const w = wordById.get(l.wordId)
        return w ? { word: w.word, grade: l.grade, t: l.t, mode: l.mode } : null
      })
      .filter((x): x is NonNullable<typeof x> => !!x),
    essays,
  }
}

export interface ImportStats {
  decks: number
  words: number
  skipped: number
  reviews: number
  essays: number
}

export async function importBackup(file: File): Promise<ImportStats> {
  const payload = JSON.parse(await file.text()) as BackupPayload
  if (!payload || payload.version !== 1 || !Array.isArray(payload.words)) {
    throw new Error('备份文件格式不正确')
  }

  const stats: ImportStats = { decks: 0, words: 0, skipped: 0, reviews: 0, essays: 0 }
  const deckMap = new Map<number, number>()

  for (const d of payload.decks ?? []) {
    let local = (await db.decks.where('name').equals(d.name).toArray()).find((x) => !x.deleted)
    if (!local) {
      const id = await db.decks.add({ name: d.name, createdAt: Date.now() })
      local = { id, name: d.name, createdAt: Date.now() }
      stats.decks += 1
    }
    deckMap.set(d.id, local.id!)
  }

  const wordMap = new Map<string, number>()
  for (const sw of payload.words) {
    const incoming: Word = {
      ...sw,
      audioUk: sw.audioUk ? await dataUrlToBlob(sw.audioUk) : undefined,
      audioUs: sw.audioUs ? await dataUrlToBlob(sw.audioUs) : undefined,
      deckIds: (sw.deckIds ?? []).map((id) => deckMap.get(id)).filter((id): id is number => id != null),
      deleted: 0,
    }
    const existing = await db.words.where('word').equals(incoming.word).first()
    if (existing && existing.updatedAt >= incoming.updatedAt) {
      wordMap.set(incoming.word, existing.id!)
      stats.skipped += 1
      continue
    }
    if (existing) {
      await db.words.update(existing.id!, { ...incoming, id: existing.id })
      wordMap.set(incoming.word, existing.id!)
    } else {
      const rest: Word = { ...incoming }
      delete rest.id
      const id = await db.words.add(rest)
      wordMap.set(incoming.word, id)
    }
    stats.words += 1
  }

  const logs: ReviewLog[] = []
  for (const r of payload.reviews ?? []) {
    const wordId = wordMap.get(r.word)
    if (wordId != null) logs.push({ wordId, grade: r.grade, t: r.t, mode: r.mode })
  }
  if (logs.length) {
    await db.reviews.bulkAdd(logs)
    stats.reviews = logs.length
  }

  for (const incoming of payload.essays ?? []) {
    const essay: Essay = {
      ...incoming,
      phrases: Array.isArray(incoming.phrases) ? incoming.phrases : [],
      deleted: 0,
    }
    delete essay.id
    const existing = essay.uid ? await db.essays.where('uid').equals(essay.uid).first() : undefined
    if (existing && existing.updatedAt >= essay.updatedAt) continue
    if (existing) await db.essays.update(existing.id!, { ...essay, id: existing.id })
    else await db.essays.add(essay)
    stats.essays += 1
  }

  return stats
}
