import Dexie, { type Table } from 'dexie'
import type { Deck, Essay, ReviewLog, SharedPack, SrsState, StudyPlan, Word } from './types'
import { positionCategory } from './lib/patternCategory'

export class VocabDB extends Dexie {
  words!: Table<Word, number>
  decks!: Table<Deck, number>
  reviews!: Table<ReviewLog, number>
  essays!: Table<Essay, number>
  plans!: Table<StudyPlan, number>
  packs!: Table<SharedPack, number>

  constructor() {
    super('vocab-camera')
    this.version(1).stores({
      words: '++id, &word, *deckIds, *tags, srs.due, createdAt',
      decks: '++id, name, createdAt',
      reviews: '++id, wordId, t',
    })
    this.version(2)
      .stores({
        words: '++id, &uid, &word, *deckIds, *tags, srs.due, createdAt',
        decks: '++id, &uid, name, createdAt',
        reviews: '++id, wordId, t',
      })
      .upgrade(async (tx) => {
        const now = Date.now()
        await tx
          .table('words')
          .toCollection()
          .modify((w: Word) => {
            w.uid ??= crypto.randomUUID()
            w.updatedAt ??= w.createdAt ?? now
            w.deleted ??= 0
          })
        await tx
          .table('decks')
          .toCollection()
          .modify((d: Deck) => {
            d.uid ??= crypto.randomUUID()
            d.updatedAt ??= d.createdAt ?? now
            d.deleted ??= 0
          })
      })

    this.version(3).stores({
      words: '++id, &uid, &word, *deckIds, *tags, srs.due, createdAt',
      decks: '++id, &uid, name, createdAt',
      reviews: '++id, wordId, t',
      essays: '++id, &uid, createdAt',
    })

    this.version(4)
      .stores({
        words: '++id, &uid, &word, *deckIds, *tags, srs.due, createdAt',
        decks: '++id, &uid, name, createdAt',
        reviews: '++id, wordId, t',
        essays: '++id, &uid, createdAt',
      })
      .upgrade(async (tx) => {
        // 一次性清除旧标准提取的万能句，避免与新版挖槽标准混用
        await tx
          .table('essays')
          .toCollection()
          .modify((e: Essay) => {
            e.patterns = []
            e.updatedAt = Date.now()
          })
      })

    this.version(5)
      .stores({
        words: '++id, &uid, &word, *deckIds, *tags, srs.due, createdAt',
        decks: '++id, &uid, name, createdAt',
        reviews: '++id, wordId, t',
        essays: '++id, &uid, createdAt',
      })
      .upgrade(async (tx) => {
        // 万能句改为《万能句子总库》分类：按旧位置代码补齐 category
        await tx
          .table('essays')
          .toCollection()
          .modify((e: Essay) => {
            let changed = false
            e.patterns = (e.patterns ?? []).map((p) => {
              if (p.category) return p
              const category = positionCategory(p.position)
              if (!category) return p
              changed = true
              return { ...p, category }
            })
            if (changed) e.updatedAt = Date.now()
          })
      })

    this.version(6).stores({
      words: '++id, &uid, &word, *deckIds, *tags, srs.due, createdAt',
      decks: '++id, &uid, name, createdAt',
      reviews: '++id, wordId, t',
      essays: '++id, &uid, createdAt',
      plans: '++id, &uid, status, createdAt',
      packs: '++id, &uid, status, kind, createdAt',
    })

    this.words.hook('creating', (_pk, obj: Word) => {
      obj.uid ??= crypto.randomUUID()
      obj.updatedAt ??= obj.createdAt ?? Date.now()
      obj.deleted ??= 0
    })
    this.decks.hook('creating', (_pk, obj: Deck) => {
      obj.uid ??= crypto.randomUUID()
      obj.updatedAt ??= obj.createdAt ?? Date.now()
      obj.deleted ??= 0
    })
    this.essays.hook('creating', (_pk, obj: Essay) => {
      obj.uid ??= crypto.randomUUID()
      obj.updatedAt ??= obj.createdAt ?? Date.now()
      obj.deleted ??= 0
      obj.phrases ??= []
    })
    this.plans.hook('creating', (_pk, obj: StudyPlan) => {
      obj.uid ??= crypto.randomUUID()
      obj.deleted ??= 0
    })
    this.packs.hook('creating', (_pk, obj: SharedPack) => {
      obj.uid ??= crypto.randomUUID()
      obj.deleted ??= 0
    })
  }
}

export const db = new VocabDB()

export function newSrsState(): SrsState {
  return { ease: 2.5, interval: 0, reps: 0, lapses: 0, due: Date.now(), step: 0 }
}

export async function findWord(word: string): Promise<Word | undefined> {
  return db.words.where('word').equals(word.trim().toLowerCase()).first()
}

export async function deckNameMap(): Promise<Map<number, string>> {
  const decks = await db.decks.filter((d) => !d.deleted).toArray()
  return new Map(decks.map((d) => [d.id!, d.name]))
}

export async function activeDecks(): Promise<Deck[]> {
  return db.decks.filter((d) => !d.deleted).toArray()
}

export async function softDeleteWords(ids: number[]): Promise<void> {
  const now = Date.now()
  await db.transaction('rw', db.words, async () => {
    for (const id of ids) await db.words.update(id, { deleted: 1, updatedAt: now })
  })
}
