import { db, newSrsState } from '../db'
import type { Deck, Word } from '../types'
import { remoteAudioUrl } from './pronounce'

interface CompactSense {
  p: string
  m: string[]
}

export interface CetEntry {
  w: string
  s: CompactSense[]
  us?: string
  uk?: string
  c?: number
}

export interface CetSeedResult {
  added: number
  updated: number
  core: number
}

function normalizePhone(v?: string): string | undefined {
  const p = v?.trim()
  return p || undefined
}

export async function seedCet(level: 4 | 6): Promise<CetSeedResult> {
  const list: CetEntry[] =
    level === 4
      ? ((await import('../assets/cet4.json')).default as CetEntry[])
      : ((await import('../assets/cet6.json')).default as CetEntry[])
  const now = Date.now()
  const tag = level === 4 ? '四级' : '六级'

  return db.transaction('rw', [db.decks, db.words], async () => {
    const ensureDeck = async (name: string): Promise<number> => {
      const existing = (await db.decks.where('name').equals(name).toArray())[0]
      if (existing) {
        if (existing.deleted) await db.decks.update(existing.id!, { deleted: 0, updatedAt: now })
        return existing.id!
      }
      return db.decks.add({ name, createdAt: now } as Deck)
    }

    const allDeck = await ensureDeck(`${tag}词汇`)
    const coreDeck = await ensureDeck(`${tag}重点`)

    const existingByWord = new Map<string, Word>()
    for (const w of await db.words.toArray()) existingByWord.set(w.word.toLowerCase(), w)

    const toAdd: Word[] = []
    const toPut: Word[] = []
    let core = 0

    for (const e of list) {
      const word = e.w.trim().toLowerCase()
      if (!word || !e.s.length) continue
      const deckIds = e.c ? [allDeck, coreDeck] : [allDeck]
      const tags = e.c ? [tag, '重点'] : [tag]
      if (e.c) core++

      const existing = existingByWord.get(word)
      if (existing) {
        const mergedDecks = [...new Set([...(existing.deckIds ?? []), ...deckIds])]
        const mergedTags = [...new Set([...(existing.tags ?? []), ...tags])]
        const changed =
          mergedDecks.length !== (existing.deckIds ?? []).length ||
          mergedTags.length !== (existing.tags ?? []).length ||
          Boolean(existing.deleted)
        if (changed) {
          const next: Word = {
            ...existing,
            deckIds: mergedDecks,
            tags: mergedTags,
            deleted: 0,
            updatedAt: now,
          }
          toPut.push(next)
          existingByWord.set(word, next)
        }
        continue
      }

      const entry: Word = {
        word,
        phoneticUs: normalizePhone(e.us),
        phoneticUk: normalizePhone(e.uk),
        audioUsUrl: remoteAudioUrl(word, 'us'),
        audioUkUrl: remoteAudioUrl(word, 'uk'),
        senses: e.s.map((x) => ({ pos: x.p, means: x.m })),
        examples: [],
        related: [],
        tags,
        deckIds,
        source: `CET-${level}（ECDICT）`,
        createdAt: now,
        updatedAt: now,
        srs: newSrsState(),
      }
      toAdd.push(entry)
      existingByWord.set(word, entry)
    }

    if (toAdd.length) await db.words.bulkAdd(toAdd)
    if (toPut.length) await db.words.bulkPut(toPut)
    return { added: toAdd.length, updated: toPut.length, core }
  })
}
