export interface Sense {
  pos: string
  means: string[]
}

export interface Example {
  en: string
  zh?: string
}

export interface RelatedWord {
  w: string
  note?: string
}

export interface RelatedGroup {
  label: string
  words: RelatedWord[]
}

export interface SrsState {
  ease: number
  interval: number
  reps: number
  lapses: number
  due: number
  lastReview?: number
  /** 艾宾浩斯阶梯档位：0=新词，1..6 分别对应 1/2/4/7/15/30 天，7=已掌握 */
  step?: number
}

/** 背诵阶段：选定范围后锁定，直到结束 */
export interface StudyPlan {
  id?: number
  uid?: string
  name: string
  deckIds: number[]
  dailyNew: number
  endMode: 'finish' | 'manual'
  status: 'active' | 'ended'
  startedAt: number
  endedAt?: number
  /** 每日新词配额：最近一次学习日期与当天已投放数 */
  lastSessionDate?: string
  newToday?: number
  deleted?: 0 | 1
}

/** 共享单词条目（简化，便于上传/下载） */
export interface SharedWordItem {
  word: string
  phonetic?: string
  pos?: string
  meaning: string
  note?: string
}

/** 共享单词集里的一个分类组，下载后成为独立词库 */
export interface SharedWordGroup {
  name: string
  words: SharedWordItem[]
}

/** 共享作文条目 */
export interface SharedEssayItem {
  title: string
  content: string
  translation?: string
  note?: string
}

/** 用户上传的集合 / 站主审核后的公开合集 */
export interface SharedPack {
  id?: number
  uid?: string
  userId?: string
  authorEmail?: string
  kind: 'words' | 'essays'
  name: string
  description?: string
  groups: SharedWordGroup[]
  essays: SharedEssayItem[]
  status: 'pending' | 'approved' | 'rejected'
  reviewerNote?: string
  createdAt: number
  updatedAt: number
  publishedAt?: number
  deleted?: 0 | 1
}

export interface Word {
  id?: number
  uid?: string
  word: string
  phoneticUk?: string
  phoneticUs?: string
  audioUkUrl?: string
  audioUsUrl?: string
  audioUk?: Blob
  audioUs?: Blob
  senses: Sense[]
  examples: Example[]
  related: RelatedGroup[]
  note?: string
  tags: string[]
  deckIds: number[]
  starred?: boolean
  source?: string
  createdAt: number
  updatedAt: number
  srs: SrsState
  deleted?: 0 | 1
}

export interface Deck {
  id?: number
  uid?: string
  name: string
  color?: string
  createdAt: number
  updatedAt?: number
  deleted?: 0 | 1
}

export interface ReviewLog {
  id?: number
  wordId: number
  grade: 0 | 1 | 2
  t: number
  mode: 'self' | 'spell' | 'new'
}

export interface DictResult {
  word: string
  phoneticUk?: string
  phoneticUs?: string
  audioUkUrl?: string
  audioUsUrl?: string
  senses: Sense[]
  examples: Example[]
  related: RelatedGroup[]
  source: string
}

export interface EssayPhrase {
  w: string
  zh?: string
}

export interface EssayPattern {
  en: string
  zh?: string
  note?: string
  usage?: string
  category?: string
  position?: string
  level?: string
  grammar?: string
  slots?: number
  risk?: string
}

export interface Essay {
  id?: number
  uid?: string
  title: string
  content: string
  translation?: string
  note?: string
  phrases: EssayPhrase[]
  patterns?: EssayPattern[]
  createdAt: number
  updatedAt: number
  deleted?: 0 | 1
}
