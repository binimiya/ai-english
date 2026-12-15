import { db, newSrsState } from '../db'
import type { Word } from '../types'

const DAY = 24 * 60 * 60 * 1000

interface DemoSeed {
  word: string
  phoneticUs: string
  phoneticUk: string
  senses: { pos: string; means: string[] }[]
  examples: { en: string; zh: string }[]
  related: { label: string; words: { w: string; note?: string }[] }[]
  dueInDays?: number
  reps?: number
}

const seeds: DemoSeed[] = [
  {
    word: 'abandon',
    phoneticUs: 'əˈbændən',
    phoneticUk: 'əˈbændən',
    senses: [
      { pos: 'v.', means: ['抛弃，遗弃', '中止，放弃（信念、计划）', '陷入，沉湎于'] },
      { pos: 'n.', means: ['放任，放纵'] },
    ],
    examples: [
      { en: 'The storm got worse and worse. Finally, I was obliged to abandon the car.', zh: '暴风雨越来越猛烈，最终我被迫弃车。' },
      { en: 'She abandoned herself to grief.', zh: '她任凭自己沉浸在悲痛之中。' },
    ],
    related: [
      { label: '短语', words: [{ w: 'with abandon', note: '恣意地，放纵地' }, { w: 'abandon ship', note: '弃船' }] },
      { label: '同根词', words: [{ w: 'abandoned', note: 'adj. 被抛弃的' }, { w: 'abandonment', note: 'n. 抛弃；放弃' }] },
    ],
    dueInDays: -1,
    reps: 3,
  },
  {
    word: 'ability',
    phoneticUs: 'əˈbɪləti',
    phoneticUk: 'əˈbɪləti',
    senses: [{ pos: 'n.', means: ['能力，才能', '本领，技能'] }],
    examples: [
      { en: 'He has the ability to solve complex problems.', zh: '他有解决复杂问题的能力。' },
      { en: 'Never underestimate her ability to adapt.', zh: '永远不要低估她的适应能力。' },
    ],
    related: [
      { label: '同近义词', words: [{ w: 'capability', note: 'n. 能力' }, { w: 'competence', note: 'n. 胜任能力' }] },
      { label: '短语', words: [{ w: 'to the best of one’s ability', note: '尽某人最大努力' }] },
    ],
    dueInDays: -2,
    reps: 2,
  },
  {
    word: 'absorb',
    phoneticUs: 'əbˈzɔːrb',
    phoneticUk: 'əbˈzɔːb',
    senses: [{ pos: 'v.', means: ['吸收（液体、光、热）', '理解，掌握', '使全神贯注'] }],
    examples: [
      { en: 'Plants absorb carbon dioxide from the air.', zh: '植物从空气中吸收二氧化碳。' },
      { en: 'She was completely absorbed in her work.', zh: '她完全专注于工作。' },
    ],
    related: [{ label: '同根词', words: [{ w: 'absorption', note: 'n. 吸收；专注' }, { w: 'absorbing', note: 'adj. 引人入胜的' }] }],
    reps: 0,
  },
  {
    word: 'campus',
    phoneticUs: 'ˈkæmpəs',
    phoneticUk: 'ˈkæmpəs',
    senses: [{ pos: 'n.', means: ['（大学）校园', '校区'] }],
    examples: [
      { en: 'Most first-year students live on campus.', zh: '大多数一年级学生住在校内。' },
      { en: 'The new library is the heart of the campus.', zh: '新图书馆是校园的中心。' },
    ],
    related: [{ label: '短语', words: [{ w: 'on campus', note: '在校园内' }, { w: 'off campus', note: '在校外' }] }],
    reps: 0,
  },
  {
    word: 'delicate',
    phoneticUs: 'ˈdelɪkət',
    phoneticUk: 'ˈdelɪkət',
    senses: [{ pos: 'adj.', means: ['精致的，精美的', '微妙的，需要谨慎处理的', '脆弱的，易碎的'] }],
    examples: [
      { en: 'The negotiations are at a delicate stage.', zh: '谈判正处于微妙的阶段。' },
      { en: 'She wore a delicate silver necklace.', zh: '她戴着一条精致的银项链。' },
    ],
    related: [{ label: '同近义词', words: [{ w: 'fragile', note: 'adj. 脆弱的' }, { w: 'subtle', note: 'adj. 微妙的' }] }],
    reps: 0,
  },
  {
    word: 'thrive',
    phoneticUs: 'θraɪv',
    phoneticUk: 'θraɪv',
    senses: [{ pos: 'v.', means: ['茁壮成长，繁茂', '兴旺，繁荣'] }],
    examples: [
      { en: 'These plants thrive in warm, humid climates.', zh: '这些植物在温暖潮湿的气候中茁壮成长。' },
      { en: 'Small businesses thrive when regulations are simple.', zh: '监管简单时小企业就会兴旺。' },
    ],
    related: [{ label: '同根词', words: [{ w: 'thriving', note: 'adj. 兴旺的' }] }],
    reps: 0,
  },
  {
    word: 'vivid',
    phoneticUs: 'ˈvɪvɪd',
    phoneticUk: 'ˈvɪvɪd',
    senses: [{ pos: 'adj.', means: ['生动的，栩栩如生的', '（颜色）鲜艳的'] }],
    examples: [
      { en: 'I have a vivid memory of that summer.', zh: '我对那个夏天有清晰的记忆。' },
      { en: 'The painting is full of vivid colors.', zh: '这幅画充满了鲜艳的色彩。' },
    ],
    related: [{ label: '同根词', words: [{ w: 'vividly', note: 'adv. 生动地' }, { w: 'vividness', note: 'n. 生动' }] }],
    reps: 0,
  },
  {
    word: 'reluctant',
    phoneticUs: 'rɪˈlʌktənt',
    phoneticUk: 'rɪˈlʌktənt',
    senses: [{ pos: 'adj.', means: ['不情愿的，勉强的'] }],
    examples: [
      { en: 'He was reluctant to admit his mistake.', zh: '他不情愿承认自己的错误。' },
    ],
    related: [{ label: '同根词', words: [{ w: 'reluctance', note: 'n. 不情愿' }, { w: 'reluctantly', note: 'adv. 勉强地' }] }],
    reps: 0,
  },
]

export async function seedDemo(): Promise<number> {
  const now = Date.now()
  let deck = (await db.decks.where('name').equals('演示词库').toArray()).find((d) => !d.deleted)
  if (!deck) {
    const id = await db.decks.add({ name: '演示词库', createdAt: now })
    deck = { id, name: '演示词库', createdAt: now }
  }

  let added = 0
  for (const seed of seeds) {
    const exists = await db.words.where('word').equals(seed.word).first()
    if (exists) continue
    const base = newSrsState()
    const reps = seed.reps ?? 0
    const srs = {
      ...base,
      reps,
      interval: reps > 0 ? 3 : 0,
      due: seed.dueInDays != null ? now + seed.dueInDays * DAY : now,
      lastReview: reps > 0 ? now - 3 * DAY : undefined,
    }
    const audio = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(seed.word)}`
    const word: Word = {
      word: seed.word,
      phoneticUk: seed.phoneticUk,
      phoneticUs: seed.phoneticUs,
      audioUkUrl: `${audio}&type=1`,
      audioUsUrl: `${audio}&type=2`,
      senses: seed.senses,
      examples: seed.examples,
      related: seed.related,
      tags: ['演示'],
      deckIds: [deck.id!],
      source: 'demo',
      createdAt: now,
      updatedAt: now,
      srs,
    }
    await db.words.add(word)
    added += 1
  }
  return added
}
