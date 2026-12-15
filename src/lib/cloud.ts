import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { db } from '../db'
import type {
  Deck,
  Essay,
  EssayPattern,
  EssayPhrase,
  ReviewLog,
  Sense,
  Example,
  RelatedGroup,
  SharedPack,
  SrsState,
  StudyPlan,
  Word,
} from '../types'

const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim()
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim()

export const cloudConfigured = Boolean(url && anonKey)

export const OWNER_EMAIL = '1770393665@qq.com'

export type OwnerState = 'owner' | 'guest' | 'unset' | 'unknown'

let ownerState: OwnerState | null = null
let ownerStateFor: string | null = null

function resetOwnerState() {
  ownerState = null
  ownerStateFor = null
}

let client: SupabaseClient | null = null

export function supabase(): SupabaseClient | null {
  if (!url || !anonKey) return null
  client ??= createClient(url, anonKey)
  return client
}

interface WordRow {
  uid: string
  word: string
  phonetic_uk: string | null
  phonetic_us: string | null
  audio_uk_url: string | null
  audio_us_url: string | null
  senses: Sense[] | null
  examples: Example[] | null
  related: RelatedGroup[] | null
  note: string | null
  tags: string[] | null
  deck_uids: string[] | null
  starred: boolean | null
  source: string | null
  created_at: number
  updated_at: number
  srs: SrsState
  deleted: boolean
}

interface DeckRow {
  uid: string
  name: string
  color: string | null
  created_at: number
  updated_at: number
  deleted: boolean
}

interface ReviewRow {
  id: string
  word_uid: string
  grade: 0 | 1 | 2
  mode: 'self' | 'spell' | 'new'
  t: number
}

interface EssayRow {
  uid: string
  title: string
  content: string
  translation: string | null
  note: string | null
  phrases: EssayPhrase[] | null
  patterns: EssayPattern[] | null
  created_at: number
  updated_at: number
  deleted: boolean
}

interface PlanRow {
  uid: string
  name: string
  deck_uids: string[]
  daily_new: number
  end_mode: 'finish' | 'manual'
  status: 'active' | 'ended'
  started_at: number
  ended_at: number | null
  last_session_date: string | null
  new_today: number
  deleted: boolean
}

interface PackRow {
  uid: string
  user_id: string
  author_email: string | null
  kind: 'words' | 'essays'
  name: string
  description: string | null
  groups: SharedPack['groups']
  essays: SharedPack['essays']
  status: 'pending' | 'approved' | 'rejected'
  reviewer_note: string | null
  created_at: number
  updated_at: number
  published_at: number | null
  deleted: boolean
}

export interface SyncResult {
  decks: number
  words: number
  reviews: number
  essays: number
  plans: number
  packs: number
  essaysTotal?: number
  essaysTableMissing?: boolean
  plansTableMissing?: boolean
  packsTableMissing?: boolean
}

export interface EssayRecoveryResult {
  cloudTotal: number
  cloudDeleted: number
  localTotal: number
  localDeleted: number
  restored: number
  revived: number
  contentFixed: number
  cloudFixed: number
}

function authMessage(raw: string): string {
  if (/Invalid login credentials/i.test(raw)) return '邮箱或密码不正确'
  if (/already registered/i.test(raw)) return '该邮箱已注册，请直接登录'
  if (/Email not confirmed/i.test(raw)) return '邮箱尚未验证，请先查收验证邮件'
  if (/rate limit|too many/i.test(raw)) return '尝试过于频繁，请稍后再试'
  if (/Invalid API key|apikey/i.test(raw)) return 'Supabase 配置不正确，请检查 .env'
  return raw
}

export function humanError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e)
  if (/does not exist/i.test(raw) && /relation|table/i.test(raw)) {
    return '云端数据表不存在，请先在 Supabase SQL Editor 执行 supabase/schema.sql'
  }
  if (/Could not find the table|schema cache/i.test(raw)) {
    return '云端数据表缺失或 schema 缓存未刷新：请在 Supabase SQL Editor 重新执行 supabase/schema.sql 后重试'
  }
  if (/Failed to fetch|fetch failed|NetworkError|Load failed|ERR_CONNECTION/i.test(raw)) {
    return '无法连接云端，请检查网络和 Supabase 地址配置'
  }
  if (/row-level security|permission denied for table|new row violates/i.test(raw)) {
    return '云端拒绝了本次写入：请在 Supabase SQL Editor 重新执行 supabase/owner-lock.sql（每个账号只能写自己的数据）'
  }
  return authMessage(raw)
}

export async function cloudOwnerState(force = false): Promise<OwnerState> {
  const sb = supabase()
  if (!sb) return 'unknown'
  const {
    data: { session },
  } = await sb.auth.getSession()
  if (!session) return 'unknown'
  if (!force && ownerState && ownerStateFor === session.user.id) return ownerState
  const { data, error } = await apiDb(sb).rpc('am_i_owner')
  const raw = typeof data === 'string' ? data : ''
  const byEmail: OwnerState =
    session.user.email?.trim().toLowerCase() === OWNER_EMAIL ? 'owner' : 'guest'
  const state: OwnerState =
    raw === 'owner' || raw === 'guest' ? raw : raw === 'unset' ? byEmail : 'unknown'
  ownerState = error ? byEmail : state
  ownerStateFor = session.user.id
  return ownerState
}

export async function cloudSessionEmail(): Promise<string | null> {
  const sb = supabase()
  if (!sb) return null
  const { data } = await sb.auth.getSession()
  return data.session?.user.email ?? null
}

export function subscribeAuth(cb: (email: string | null) => void): () => void {
  const sb = supabase()
  if (!sb) return () => {}
  const { data } = sb.auth.onAuthStateChange((_event, session) => {
    resetOwnerState()
    cb(session?.user.email ?? null)
  })
  return () => data.subscription.unsubscribe()
}

export async function signInCloud(email: string, password: string): Promise<void> {
  const sb = supabase()
  if (!sb) throw new Error('尚未配置云同步')
  const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password })
  if (error) throw new Error(authMessage(error.message))
  resetOwnerState()
}

export async function signUpCloud(email: string, password: string): Promise<{ needsConfirm: boolean }> {
  const sb = supabase()
  if (!sb) throw new Error('尚未配置云同步')
  const { data, error } = await sb.auth.signUp({ email: email.trim(), password })
  if (error) throw new Error(authMessage(error.message))
  return { needsConfirm: !data.session }
}

export async function signOutCloud(): Promise<void> {
  await supabase()?.auth.signOut()
  resetOwnerState()
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

// 云端历史表 decks/words/reviews 建在 public schema；后续的 essays/plans/packs/feedback
// 建在 api schema。客户端默认只查 public，查 api 表会报
// “Could not find the table 'public.essays' in the schema cache”，所以这里显式切 schema。
function apiDb(sb: SupabaseClient) {
  return sb.schema('api')
}

async function fetchAll<T>(
  sb: SupabaseClient,
  table: string,
  orderBy: string,
  inApiSchema = false,
): Promise<T[]> {
  const pageSize = 1000
  const rows: T[] = []
  const source = inApiSchema ? apiDb(sb).from(table) : sb.from(table)
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await source
      .select('*')
      .order(orderBy)
      .range(from, from + pageSize - 1)
    if (error) throw new Error(error.message)
    const page = (data ?? []) as T[]
    rows.push(...page)
    if (page.length < pageSize) break
  }
  return rows
}

function deckRow(d: Deck, userId: string) {
  return {
    uid: d.uid!,
    user_id: userId,
    name: d.name,
    color: d.color ?? null,
    created_at: d.createdAt,
    updated_at: d.updatedAt ?? d.createdAt,
    deleted: !!d.deleted,
  }
}

function wordRow(w: Word, userId: string, deckUidById: Map<number, string>) {
  return {
    uid: w.uid!,
    user_id: userId,
    word: w.word,
    phonetic_uk: w.phoneticUk ?? null,
    phonetic_us: w.phoneticUs ?? null,
    audio_uk_url: w.audioUkUrl ?? null,
    audio_us_url: w.audioUsUrl ?? null,
    senses: w.senses ?? [],
    examples: w.examples ?? [],
    related: w.related ?? [],
    note: w.note ?? null,
    tags: w.tags ?? [],
    deck_uids: (w.deckIds ?? []).map((id) => deckUidById.get(id)).filter((u): u is string => Boolean(u)),
    starred: !!w.starred,
    source: w.source ?? null,
    created_at: w.createdAt,
    updated_at: w.updatedAt,
    srs: w.srs,
    deleted: !!w.deleted,
  }
}

function rowToWord(row: WordRow, deckIdByUid: Map<string, number>): Word {
  return {
    uid: row.uid,
    word: row.word,
    phoneticUk: row.phonetic_uk ?? undefined,
    phoneticUs: row.phonetic_us ?? undefined,
    audioUkUrl: row.audio_uk_url ?? undefined,
    audioUsUrl: row.audio_us_url ?? undefined,
    senses: row.senses ?? [],
    examples: row.examples ?? [],
    related: row.related ?? [],
    note: row.note ?? undefined,
    tags: row.tags ?? [],
    deckIds: (row.deck_uids ?? []).map((u) => deckIdByUid.get(u)).filter((id): id is number => id != null),
    starred: row.starred ?? false,
    source: row.source ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    srs: row.srs,
    deleted: row.deleted ? 1 : 0,
  }
}

async function fillMissingUids(): Promise<void> {
  const words = await db.words.filter((w) => !w.uid).toArray()
  for (const w of words) await db.words.update(w.id!, { uid: crypto.randomUUID() })
  const decks = await db.decks.filter((d) => !d.uid).toArray()
  for (const d of decks) await db.decks.update(d.id!, { uid: crypto.randomUUID() })
  const essays = await db.essays.filter((e) => !e.uid).toArray()
  for (const e of essays) await db.essays.update(e.id!, { uid: crypto.randomUUID() })
  const plans = await db.plans.filter((p) => !p.uid).toArray()
  for (const p of plans) await db.plans.update(p.id!, { uid: crypto.randomUUID() })
  const packs = await db.packs.filter((p) => !p.uid).toArray()
  for (const p of packs) await db.packs.update(p.id!, { uid: crypto.randomUUID() })
}

function essayRow(e: Essay, userId: string) {
  return {
    uid: e.uid!,
    user_id: userId,
    title: e.title,
    content: e.content,
    translation: e.translation ?? null,
    note: e.note ?? null,
    phrases: e.phrases ?? [],
    patterns: e.patterns ?? [],
    created_at: e.createdAt,
    updated_at: e.updatedAt,
    deleted: !!e.deleted,
  }
}

function rowToEssay(row: EssayRow): Essay {
  return {
    uid: row.uid,
    title: row.title,
    content: row.content,
    translation: row.translation ?? undefined,
    note: row.note ?? undefined,
    phrases: row.phrases ?? [],
    patterns: row.patterns ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deleted: row.deleted ? 1 : 0,
  }
}

function planRow(p: StudyPlan, deckUidById: Map<number, string>) {
  return {
    uid: p.uid!,
    name: p.name,
    deck_uids: (p.deckIds ?? []).map((id) => deckUidById.get(id)).filter((u): u is string => Boolean(u)),
    daily_new: p.dailyNew,
    end_mode: p.endMode,
    status: p.status,
    started_at: p.startedAt,
    ended_at: p.endedAt ?? null,
    last_session_date: p.lastSessionDate ?? null,
    new_today: p.newToday ?? 0,
    deleted: !!p.deleted,
  }
}

function rowToPlan(row: PlanRow, deckIdByUid: Map<string, number>): StudyPlan {
  return {
    uid: row.uid,
    name: row.name,
    deckIds: (row.deck_uids ?? []).map((u) => deckIdByUid.get(u)).filter((id): id is number => id != null),
    dailyNew: row.daily_new,
    endMode: row.end_mode,
    status: row.status,
    startedAt: row.started_at,
    endedAt: row.ended_at ?? undefined,
    lastSessionDate: row.last_session_date ?? undefined,
    newToday: row.new_today ?? 0,
    deleted: row.deleted ? 1 : 0,
  }
}

function packRow(p: SharedPack, userId: string, email: string | null) {
  return {
    uid: p.uid!,
    user_id: p.userId ?? userId,
    author_email: p.authorEmail ?? email,
    kind: p.kind,
    name: p.name,
    description: p.description ?? null,
    groups: p.groups ?? [],
    essays: p.essays ?? [],
    status: p.status,
    reviewer_note: p.reviewerNote ?? null,
    created_at: p.createdAt,
    updated_at: p.updatedAt,
    published_at: p.publishedAt ?? null,
    deleted: !!p.deleted,
  }
}

function rowToPack(row: PackRow): SharedPack {
  return {
    uid: row.uid,
    userId: row.user_id,
    authorEmail: row.author_email ?? undefined,
    kind: row.kind,
    name: row.name,
    description: row.description ?? undefined,
    groups: row.groups ?? [],
    essays: row.essays ?? [],
    status: row.status,
    reviewerNote: row.reviewer_note ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at ?? undefined,
    deleted: row.deleted ? 1 : 0,
  }
}

async function runSync(): Promise<SyncResult> {
  const sb = supabase()
  if (!sb) throw new Error('尚未配置云同步')
  const {
    data: { session },
  } = await sb.auth.getSession()
  if (!session) throw new Error('请先登录账号')
  const userId = session.user.id
  const email = session.user.email ?? null
  const result: SyncResult = { decks: 0, words: 0, reviews: 0, essays: 0, plans: 0, packs: 0 }

  await fillMissingUids()

  // 1. 拉取云端词库，较新的覆盖本地
  const deckRows = await fetchAll<DeckRow>(sb, 'decks', 'uid')
  const localDecks = await db.decks.toArray()
  const deckByUid = new Map(localDecks.map((d) => [d.uid!, d]))
  for (const row of deckRows) {
    const local = deckByUid.get(row.uid)
    if (!local) {
      await db.decks.add({
        uid: row.uid,
        name: row.name,
        color: row.color ?? undefined,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        deleted: row.deleted ? 1 : 0,
      })
      result.decks += 1
    } else if (row.updated_at > (local.updatedAt ?? local.createdAt)) {
      await db.decks.update(local.id!, {
        name: row.name,
        color: row.color ?? undefined,
        updatedAt: row.updated_at,
        deleted: row.deleted ? 1 : 0,
      })
      result.decks += 1
    }
  }

  const decksNow = await db.decks.toArray()
  const deckIdByUid = new Map(decksNow.map((d) => [d.uid!, d.id!]))

  // 2. 拉取单词，按 updatedAt 取新
  const wordRows = await fetchAll<WordRow>(sb, 'words', 'uid')
  const localByUid = new Map(
    (await db.words.toArray()).filter((w) => w.uid).map((w) => [w.uid!, w]),
  )
  for (const row of wordRows) {
    const local = localByUid.get(row.uid)
    if (!local) {
      try {
        await db.words.add(rowToWord(row, deckIdByUid))
        result.words += 1
      } catch {
        // 本地已有同名单词（不同 uid）时跳过，避免破坏唯一索引
      }
    } else if (row.updated_at > local.updatedAt) {
      const patch = rowToWord(row, deckIdByUid)
      await db.words.update(local.id!, {
        ...patch,
        audioUk: local.audioUk,
        audioUs: local.audioUs,
      })
      result.words += 1
    }
  }

  // 3. 拉取复习记录（只追加缺失的）
  const reviewRows = await fetchAll<ReviewRow>(sb, 'reviews', 'id')
  const wordsByUid = new Map(
    (await db.words.toArray()).filter((w) => w.uid).map((w) => [w.uid!, w]),
  )
  const localReviews = await db.reviews.toArray()
  const seen = new Set(localReviews.map((r) => `${r.wordId}:${r.t}`))
  const newLogs: ReviewLog[] = []
  for (const row of reviewRows) {
    const w = wordsByUid.get(row.word_uid)
    if (!w) continue
    const key = `${w.id}:${row.t}`
    if (seen.has(key)) continue
    seen.add(key)
    newLogs.push({ wordId: w.id!, grade: row.grade, t: row.t, mode: row.mode })
  }
  if (newLogs.length) {
    await db.reviews.bulkAdd(newLogs)
    result.reviews = newLogs.length
  }

  // 4. 作文：云端较新的覆盖本地；云端还没有 essays 表时跳过，不影响单词同步
  let essaysReady = true
  try {
    const essayRows = await fetchAll<EssayRow>(sb, 'essays', 'uid', true)
    result.essaysTotal = essayRows.length
    const localEssays = await db.essays.toArray()
    const essayByUid = new Map(localEssays.map((e) => [e.uid!, e]))
    for (const row of essayRows) {
      const local = essayByUid.get(row.uid)
      if (!local) {
        await db.essays.add(rowToEssay(row))
        result.essays += 1
      } else if (row.updated_at > (local.updatedAt ?? local.createdAt)) {
        const patch = rowToEssay(row)
        await db.essays.update(local.id!, { ...patch })
        result.essays += 1
      }
    }
  } catch (e) {
    const raw = e instanceof Error ? e.message : String(e)
    if (!/does not exist|Could not find the table|schema cache/i.test(raw)) throw e
    essaysReady = false
    result.essaysTableMissing = true
  }

  // 4b. 背诵阶段：按 uid 合并；云端较新覆盖本地
  let plansReady = true
  try {
    const planRows = await fetchAll<PlanRow>(sb, 'plans', 'uid', true)
    const localPlans = await db.plans.toArray()
    const planByUid = new Map(localPlans.map((p) => [p.uid!, p]))
    for (const row of planRows) {
      const local = planByUid.get(row.uid)
      const patch = rowToPlan(row, deckIdByUid)
      if (!local) {
        await db.plans.add(patch)
        result.plans += 1
      } else if (row.started_at > local.startedAt || (row.status === 'ended' && local.status === 'active')) {
        await db.plans.put({ ...patch, id: local.id! })
        result.plans += 1
      }
    }
  } catch (e) {
    const raw = e instanceof Error ? e.message : String(e)
    if (!/does not exist|Could not find the table|schema cache/i.test(raw)) throw e
    plansReady = false
    result.plansTableMissing = true
  }

  // 4c. 共享合集：拉取全部已发布 + 自己 uploads（RLS 决定可见范围）
  let packsReady = true
  try {
    const packRows = await fetchAll<PackRow>(sb, 'packs', 'uid', true)
    const localPacks = await db.packs.toArray()
    const packByUid = new Map(localPacks.map((p) => [p.uid!, p]))
    for (const row of packRows) {
      const patch = rowToPack(row)
      const local = packByUid.get(row.uid)
      if (!local) {
        await db.packs.add(patch)
        result.packs += 1
      } else if (row.updated_at > local.updatedAt) {
        await db.packs.put({ ...patch, id: local.id! })
        result.packs += 1
      }
    }
  } catch (e) {
    const raw = e instanceof Error ? e.message : String(e)
    if (!/does not exist|Could not find the table|schema cache/i.test(raw)) throw e
    packsReady = false
    result.packsTableMissing = true
  }

  // 5. 推送本地数据（此时本地已是合并后的最新状态）
  const finalDecks = await db.decks.toArray()
  for (const batch of chunks(finalDecks.map((d) => deckRow(d, userId)), 100)) {
    const { error } = await sb.from('decks').upsert(batch, { onConflict: 'uid' })
    if (error) throw new Error(error.message)
  }

  const finalDeckUidById = new Map(finalDecks.map((d) => [d.id!, d.uid!]))
  const finalWords = await db.words.toArray()
  for (const batch of chunks(finalWords.map((w) => wordRow(w, userId, finalDeckUidById)), 100)) {
    const { error } = await sb.from('words').upsert(batch, { onConflict: 'uid' })
    if (error) throw new Error(error.message)
  }

  const wordUidById = new Map(finalWords.map((w) => [w.id!, w.uid!]))
  const reviewRowsOut = localReviews
    .map((r) => {
      const uid = wordUidById.get(r.wordId)
      if (!uid) return null
      return {
        id: `${uid}:${r.t}`,
        user_id: userId,
        word_uid: uid,
        grade: r.grade,
        mode: r.mode,
        t: r.t,
      }
    })
    .filter((r): r is NonNullable<typeof r> => r != null)
  for (const batch of chunks(reviewRowsOut, 200)) {
    const { error } = await sb.from('reviews').upsert(batch, { onConflict: 'id' })
    if (error) throw new Error(error.message)
  }

  if (essaysReady) {
    const finalEssays = await db.essays.toArray()
    for (const batch of chunks(finalEssays.map((e) => essayRow(e, userId)), 100)) {
      const { error } = await apiDb(sb).from('essays').upsert(batch, { onConflict: 'uid' })
      if (error) throw new Error(error.message)
    }
  }

  if (plansReady) {
    const finalPlans = await db.plans.filter((p) => !p.deleted).toArray()
    const allDeckUidById = new Map((await db.decks.toArray()).map((d) => [d.id!, d.uid!]))
    for (const batch of chunks(finalPlans.map((p) => planRow(p, allDeckUidById)), 100)) {
      const { error } = await apiDb(sb).from('plans').upsert(batch, { onConflict: 'uid' })
      if (error) throw new Error(error.message)
    }
  }

  if (packsReady) {
    // 只推送自己的待审/被退回投稿；已发布状态由站主 RPC 写入云端，本地只拉取
    const myPacks = await db.packs
      .filter((p) => !p.deleted && (!p.userId || p.userId === userId) && p.status !== 'approved')
      .toArray()
    for (const batch of chunks(myPacks.map((p) => packRow(p, userId, email)), 50)) {
      const { error } = await apiDb(sb).from('packs').upsert(batch, { onConflict: 'uid' })
      if (error) throw new Error(error.message)
    }
  }

  return result
}

// 作文恢复：普通同步按 uid 覆盖，遇到「本机被清空 / 被软删 / 正文被清空」时不够直观。
// 这里按云端未删除的作文逐条对照本机，能补回就补回，并把报告显示给用户。
export async function recoverEssays(): Promise<EssayRecoveryResult> {
  const sb = supabase()
  if (!sb) throw new Error('尚未配置云同步')
  const {
    data: { session },
  } = await sb.auth.getSession()
  if (!session) throw new Error('请先登录账号')
  const rows = await fetchAll<EssayRow>(sb, 'essays', 'uid', true)
  const local = await db.essays.toArray()
  const byUid = new Map(local.map((e) => [e.uid!, e]))
  const out: EssayRecoveryResult = {
    cloudTotal: rows.length,
    cloudDeleted: rows.filter((r) => r.deleted).length,
    localTotal: local.length,
    localDeleted: local.filter((e) => !!e.deleted).length,
    restored: 0,
    revived: 0,
    contentFixed: 0,
    cloudFixed: 0,
  }
  const touched: Essay[] = []
  for (const row of rows) {
    if (row.deleted) continue
    const cur = byUid.get(row.uid)
    if (!cur) {
      const essay = rowToEssay(row)
      await db.essays.add(essay)
      out.restored += 1
      touched.push(essay)
      continue
    }
    const patch: Partial<Essay> = {}
    if (cur.deleted) {
      patch.deleted = 0
      out.revived += 1
    }
    if (!cur.content?.trim() && row.content?.trim()) {
      patch.content = row.content
      out.contentFixed += 1
    }
    if (Object.keys(patch).length) {
      patch.updatedAt = Math.max(cur.updatedAt ?? cur.createdAt, row.updated_at)
      await db.essays.update(cur.id!, patch)
      touched.push({ ...cur, ...patch } as Essay)
    } else if (cur.content?.trim() && !row.content?.trim()) {
      // 云端正文是空的、本机有：把本机版本推上去，避免其他设备拉到空作文
      out.cloudFixed += 1
      touched.push(cur)
    }
  }
  if (touched.length) {
    for (const batch of chunks(touched.map((e) => essayRow(e, session.user.id)), 100)) {
      const { error } = await apiDb(sb).from('essays').upsert(batch, { onConflict: 'uid' })
      if (error) throw new Error(error.message)
    }
  }
  return out
}

/** 提交/更新共享合集。新集合先存本地再推云端；云端拒绝时保留本地待重试。 */
export async function submitPack(pack: SharedPack): Promise<void> {
  const sb = supabase()
  if (!sb) throw new Error('尚未配置云同步')
  const {
    data: { session },
  } = await sb.auth.getSession()
  if (!session) throw new Error('请先登录账号后再上传')
  if (!pack.uid) pack.uid = crypto.randomUUID()
  pack.userId = session.user.id
  pack.authorEmail = session.user.email ?? undefined
  if (!pack.id) await db.packs.add(pack)
  else await db.packs.put({ ...pack, id: pack.id })
  const { error } = await apiDb(sb)
    .from('packs')
    .upsert(packRow(pack, session.user.id, session.user.email ?? null), { onConflict: 'uid' })
  if (error) throw new Error(humanError(error.message))
}

/** 站主审核：通过或拒绝。通过时写入发布时间。 */
export async function reviewPack(pack: SharedPack, approve: boolean, note: string): Promise<void> {
  const sb = supabase()
  if (!sb) throw new Error('尚未配置云同步')
  const { error } = await apiDb(sb).rpc('review_shared_pack', {
    p_uid: pack.uid,
    p_status: approve ? 'approved' : 'rejected',
    p_note: note ?? '',
  })
  if (error) throw new Error(humanError(error.message))
  const now = Date.now()
  await db.packs.update(pack.id!, {
    status: approve ? 'approved' : 'rejected',
    reviewerNote: note ?? '',
    publishedAt: approve ? now : undefined,
    updatedAt: now,
  })
}

/** 拉取共享合集（已发布 + 自己的投稿），供共享页直接刷新 */
export async function refreshPacks(): Promise<void> {
  await syncNow()
}

let syncing: Promise<SyncResult> | null = null

export function syncNow(): Promise<SyncResult> {
  if (!syncing) {
    syncing = runSync().finally(() => {
      syncing = null
    })
  }
  return syncing
}

export async function autoSync(): Promise<void> {
  if (!cloudConfigured) return
  try {
    const email = await cloudSessionEmail()
    if (!email) return
    await syncNow()
  } catch {
    // 自动同步静默失败，保留本地数据
  }
}
