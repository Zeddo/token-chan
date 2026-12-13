import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionCompactResult, SessionUsage } from 'claude-code'

import type { Anim, Chart, Mood, Note, Saved, Size, Skin, Slept, Ticker } from '../types'
import { asChart, drawChart } from './chart'
import { MAP_GAP, crumbsOf, mapOf, placeOf, widthOf } from './map'

// Token-chan: a neko girl above the prompt who says when the session is
// wasting tokens. She looks at each prompt as it is submitted, and stays until
// the next one. When the session is heavy she offers to have an agent made for
// the routine work, and a press asks Claude to do it.

const K = 1000
const MINUTE = 60 * K
// From this many tokens of context the session is worth a word.
const BIG_TOKENS = 150 * K
// A cold cache matters from this size.
const STALE_TOKENS = 80 * K
// From this size the model is told to spare the context too.
const MODEL_NOTE_TOKENS = 100 * K
// From this size she compacts the conversation herself when the person has
// gone quiet and the one-hour cache is about to go cold.
const AUTO_COMPACT_TOKENS = 100 * K
// How long before the cache's end she does it: the summary is written while
// the cache still answers, so the conversation is read at the cheap price.
const BEFORE_COLD_MS = 3 * MINUTE
// A press of «Сжать» while Claude answers waits for the turn's end and this.
const AFTER_TURN_MS = 2 * K
const BIG_REPEAT_MS = 45 * MINUTE
// «Так надо, молчи»: the heavy-session word is put off this far, past any
// session's end; the session's state, and the mute with it, ends with it.
const MUTED_MS = 365 * 24 * 60 * MINUTE
const MODEL_NOTE_REPEAT_MS = 30 * MINUTE
const TTL_MS = { '5m': 5 * MINUTE, '1h': 60 * MINUTE }
const DAY_KEY = 'cheatDay'
const NAME = 'Токен-тян'
const PINK = '#ff7fc4'
const PALE = '#ffd0ea'
// The title is a plate: this ink on a pink ground.
const TITLE_INK = '#3a0d26'

const MODEL_NOTE = (k: number): string =>
  `Token-chan: the context is ~${k}k tokens and is re-read on every step. ` +
  'Delegate heavy reading (logs, large files, wide searches) to subagents, ' +
  'never read large files whole, batch tool calls. If the work is routine or ' +
  'recurring, suggest a cheaper model or a dedicated agent or bot to the owner.'

// What a press of «Сделать агента» asks Claude for.
const AGENT_PROMPT = [
  `${NAME}: владелец нажал кнопку «Сделать агента для рутины». Сделай так:`,
  '1. Определи проект, над которым шла эта сессия (по файлам, которые ты в ней трогал).',
  '2. Запусти подагента на дешёвой модели (haiku или sonnet), чтобы не раздувать этот разговор. Пусть он просмотрит CLAUDE.md проекта и последние журналы его сессий и найдёт повторяющуюся механическую работу: одинаковые проверки, выкладку, сводки, пакетные правки, чтение логов.',
  '3. Покажи владельцу короткий список, до трёх кандидатов: что за работа, как часто она встречается, какой модели для неё хватит, какие инструменты нужны агенту.',
  '4. Спроси через меню выбора, каких агентов создать.',
  '5. Только после его выбора создай файлы агентов в ~/.claude/agents с полем model и скажи, как их вызывать.',
  'Ничего не создавай без его выбора. Если рутины не нашлось, так и скажи.',
].join('\n')

// What every compaction's summary is told to keep, whoever starts it: the
// person's /compact (after their own words), Claude Code at its threshold or
// after a pause, or she herself.
const KEEP =
  'Token-chan asks the summary to keep: every decision the owner made and why; ' +
  'the absolute paths of files created or changed; open tasks and the very next step; ' +
  'what the owner asked to remember, to avoid or to confirm first; exact figures, ids, ' +
  'URLs and commands that worked. Drop tool output that was read but not used.'

// A note an earlier version stored outlives a reload: the drawing reads every
// field of it with a fallback.
const note = atom({ plugin: 'token-chan', key: 'note' } as const, null)
const style = atom({ plugin: 'token-chan', key: 'style' } as const, 'fine')
// Kept in the session's state, so that a reload does not make her repeat it.
const bigAt = atom({ plugin: 'token-chan', key: 'bigAt' } as const, 0)
const ticker = atom({ plugin: 'token-chan', key: 'ticker' } as const, 'v')
const skin = atom({ plugin: 'token-chan', key: 'skin' } as const, 'neko')
const size = atom({ plugin: 'token-chan', key: 'size' } as const, 'full')
// Which page of the menu the digits press now.
const page = atom({ plugin: 'token-chan', key: 'page' } as const, 'main')
// How her message runs outlives the session under this key of the store, and
// so do her skin and her size under theirs.
const TICKER_KEY = 'ticker'
const SKIN_KEY = 'skin'
const SIZE_KEY = 'size'
// The menu's map, drawn to the right of the band while the person walks the
// menu: on unless they turn it off in the settings, kept under this key.
const mapOn = atom({ plugin: 'token-chan', key: 'mapOn' } as const, true)
const MAP_KEY = 'map'
// Her triggers, in thousands of tokens; the person may move them.
const bigK = atom({ plugin: 'token-chan', key: 'bigK' } as const, BIG_TOKENS / K)
const staleK = atom({ plugin: 'token-chan', key: 'staleK' } as const, STALE_TOKENS / K)
const BIG_KEY = 'bigK'
const STALE_KEY = 'staleK'
// Her own compaction before the cache goes cold: on unless the person says
// `/token-chan nocompact` in this session. What she did is kept to tell.
const autoCompact = atom({ plugin: 'token-chan', key: 'autoCompact' } as const, true)
const slept = atom({ plugin: 'token-chan', key: 'slept' } as const, null)
// What her compactions saved: this session's in its state, every day's in the
// store under this key, as a record by calendar day.
const NO_SAVING: Saved = { usd: 0, tokens: 0, count: 0 }
const savedSession = atom({ plugin: 'token-chan', key: 'savedSession' } as const, NO_SAVING)
const SAVED_KEY = 'savedDays'
// What the settings' digit steps the heavy-session trigger through.
const BIG_STEPS = [100, 150, 250]
// The steps by name, so that nobody has to think in thousands of tokens.
const strictness = (big: number): string =>
  big <= 100 ? 'строго' : big <= 150 ? 'обычно' : big <= 250 ? 'мягко' : 'своя'
const LIMIT_MIN_K = 20
const LIMIT_MAX_K = 2000

type Limits = { big: number; stale: number }
// A row of the statistics: a name, its words (the figure, then after « — »
// what it means), and whether it is worth a look.
type Row = [string, string, boolean?]
const RED = '#ff4d4d'

const limitsOf = async ($: EngineInterface): Promise<Limits> => ({
  big: (await read($, bigK)) * K,
  stale: (await read($, staleK)) * K,
})

async function setLimits($: EngineInterface, big: number, stale: number): Promise<void> {
  await $.store.set(BIG_KEY, big)
  await $.store.set(STALE_KEY, stale)
  await update($, bigK, () => big)
  await update($, staleK, () => stale)
}

// A skin's colours: the title and plates, the text, the letters on a plate.
const SKINS: Record<Skin, { name: string; main: string; pale: string; ink: string }> = {
  neko: { name: 'неко', main: PINK, pale: PALE, ink: TITLE_INK },
  term: { name: 'терминал', main: '#35ff6b', pale: '#9dffb5', ink: '#03200c' },
  sakura: { name: 'сакура-ночь', main: '#f4a7c8', pale: '#c9d2f5', ink: '#141a33' },
  cyber: { name: 'киберпанк', main: '#ff2bd6', pale: '#27f5ff', ink: '#0a0320' },
  // Theme keys: they follow the person's own Claude Code theme.
  theme: { name: 'под тему', main: 'claude', pale: 'text', ink: 'inverseText' },
}
// The order the settings' digit walks the skins in.
const SKIN_ORDER: Skin[] = ['neko', 'sakura', 'cyber', 'term', 'theme']
const isSkin = (word: unknown): word is Skin => SKIN_ORDER.includes(word as Skin)
// The short version's drawing in cells, as neko.tsx lays it out.
const MINI_ART_COLUMNS = 14
const MINI_ART_ROWS = 5
// The message's width in cells, as ticker.tsx lays it out, and the rules'.
const TEXT_COLUMNS = 50
// She leaves by herself after this long, counting the last seconds aloud.
const SHOWN_MS = 15 * K
// The session's figures take longer to read.
const STATS_SHOWN_MS = 60 * K
// The statistics are drawn wider, and their names take this many cells.
const STATS_COLUMNS = 66
const NAME_COLUMNS = 9
// «♡ Сэкономила»'s chart: this many days unless `/token-chan chart 14` says
// otherwise, and this many rows of dots above its dates and legend.
const CHART_DAYS = 30
const CHART_MIN_DAYS = 2
const CHART_MAX_DAYS = 365
const CHART_ROWS = 8
// The chart's line of what would have been spent: a neutral grey stands apart
// from every skin's main colour, for colour-blind eyes too, where the skins'
// pale tones do not; and grey reads as what did not happen.
const CHART_GREY = '#8c8c8c'
const COUNTED_SECONDS = 5
// The call's width in cells, as shout.tsx lays it out; a greeting fits in 38.
const SHOUT_COLUMNS = 48
const FALLBACK_SHOUT = 'Я могу Вам помочь!'
// What she calls out after «Семпай!», one at random by the kind of note.
const SHOUTS: Record<Mood | 'knead' | 'stats', string[]> = {
  stats: [
    'Я всё посчитала!',
    'Вот Ваша статистика!',
    'Цифры, цифры, цифры!',
    'Отчёт готов, ня!',
  ],
  daily: [
    'Просто хотела напомнить Вам…',
    'У меня для Вас совет дня!',
    'Можно Вас на минуточку?',
    'Я тут кое-что вспомнила!',
    'Маленький секретик для Вас!',
  ],
  big: [
    'У меня для Вас важное заявление!',
    'Я могу Вам помочь!',
    'Мы с Вами слишком много болтаем!',
    'Контекст растолстел, как я с рыбки!',
    'Токены утекают, спасайте!',
  ],
  stale: [
    'Вы вернулись! А кэш остыл…',
    'Пока Вас не было, я задремала…',
    'Чай остыл, и кэш тоже!',
    'С возвращением! Есть новость…',
    'Я ждала-ждала, а кэш не дождался!',
  ],
  knead: [
    'Вы такой молодец!',
    'Жамк-жамк в Вашу честь!',
    'Я Вами горжусь!',
    'Лапки одобряют!',
    'Мур-мур-мур, как хорошо!',
  ],
}
// How long a note stays, from what there is to read in it. A person reads
// about 240 words a minute in silence; she allows half that pace, as the eye
// also goes to her and to the menu, and adds time to notice her at all. A
// ticker must also show every line once (ticker.tsx holds a line 3.5 s).
// Statistics never stay under 20 seconds.
const NOTICE_MS = 4 * K
const WORD_MS = 500
const TICKER_LINE_MS = 3500
const SHOWN_MIN_MS = 10 * K
const SHOWN_MAX_MS = 35 * K
const STATS_MIN_MS = 20 * K

const staysFor = (shown: Note): number => {
  const words = [shown.title, ...shown.lines].join(' ').split(/\s+/).filter(word => word !== '').length
  const read = NOTICE_MS + words * WORD_MS

  if (shown.isStats === true) {
    return Math.max(STATS_MIN_MS, Math.min(STATS_SHOWN_MS, read))
  }

  // One line more than she has: the agent offer may join them.
  const ticked = NOTICE_MS + (shown.lines.length + 1) * TICKER_LINE_MS

  return Math.max(SHOWN_MIN_MS, Math.min(SHOWN_MAX_MS, Math.max(read, ticked)))
}

// For a show without burning tokens: how full she is drawn, 0 to 1, in place
// of the session's real size; undefined, the real size. It ends with a reload.
let shownFat: number | undefined
// Counts the tours started, so that a new one, or `fat off`, stops the old.
let tourCount = 0
const TOUR_STEP_MS = 16 * K

// Every stage of hers in turn, with made-up figures: slim, fuller, stuffed,
// the heavy-session alert, the cold-cache alert; then the real size again.
async function tour($: EngineInterface): Promise<void> {
  tourCount += 1

  const mine = tourCount
  const steps: { fat: number; note: () => Promise<Note> | Note }[] = [
    { fat: 0, note: () => nextTip($) },
    { fat: 0.35, note: () => nextTip($) },
    { fat: 0.65, note: () => nextTip($) },
    { fat: 1, note: () => big(260, 26) },
    { fat: 1, note: () => stale(200, 135 * MINUTE) },
    { fat: 0, note: () => knead('показ окончен, ня~', ['Это были все мои стадии.', 'Цифры были понарошку.']) },
  ]

  steps.forEach((step, at) => {
    void $.clock.after(at * TOUR_STEP_MS, async () => {
      if (mine !== tourCount) {
        return
      }

      shownFat = step.fat
      await show($, await step.note())

      if (at === steps.length - 1) {
        shownFat = undefined
      }
    })
  })
}

// Counts what was shown, so a timer hides only the note it was set for.
let shownCount = 0
// Her last message that was not a statistic: the menu's home, where «← Назад»
// from the statistics' choice returns. None once she has folded away.
let homeNote: Note | null = null

async function show($: EngineInterface, shown: Note | null): Promise<void> {
  shownCount += 1

  const mine = shownCount

  // A new note starts at the menu's first page.
  await update($, page, () => 'main' as const)

  if (shown === null || shown.isPhoto === true) {
    homeNote = null
    await update($, note, () => shown)

    return
  }

  const calls =
    SHOUTS[shown.isStats === true ? 'stats' : shown.anim === 'knead' ? 'knead' : shown.mood] ??
    SHOUTS.daily
  // The more of her trigger the session has eaten, the rounder she is: slim
  // to a third of it, at her roundest a third past it.
  let fat = 0

  try {
    const eaten = (await $.session.usage()).context.tokens ?? 0

    fat = Math.max(0, Math.min(1, eaten / ((await read($, bigK)) * K) - 0.35))
  } catch {
    // Without the figure she is drawn slim.
  }

  // A show (`fat`, `tour`) says how full she is in the figures' place.
  fat = shownFat ?? fat

  const called: Note = {
    ...shown,
    fat,
    // A note may bring a call of its own; the rest get one at random.
    shout: shown.shout ?? calls[Math.floor(Math.random() * calls.length)] ?? FALLBACK_SHOUT,
    shoutId: mine,
  }

  if (called.isStats !== true) {
    homeNote = called
  }

  await update($, note, () => called)

  const stays = staysFor(called)

  void $.clock.after(stays - COUNTED_SECONDS * K, () => {
    void countDown($, mine, COUNTED_SECONDS)
  })
}

// A press in the menu that leaves the note in place: she stays her full time
// again from now, and a count already begun is dropped.
async function touch($: EngineInterface): Promise<void> {
  shownCount += 1

  const mine = shownCount
  const was = await read($, note)

  if (was === null || was.isPhoto === true) {
    return
  }

  const { hidesIn: _counted, ...rest } = was

  await update($, note, () => rest)

  const stays = staysFor(was)

  void $.clock.after(stays - COUNTED_SECONDS * K, () => {
    void countDown($, mine, COUNTED_SECONDS)
  })
}

// Her last seconds, counted aloud one by one; then she folds away. A note
// shown since then has a count of its own, and this one stops.
async function countDown($: EngineInterface, mine: number, left: number): Promise<void> {
  if (mine !== shownCount) {
    return
  }

  if (left <= 0) {
    await update($, note, () => null)

    return
  }

  await update($, note, was => (was === null ? null : { ...was, hidesIn: left }))
  void $.clock.after(K, () => {
    void countDown($, mine, left - 1)
  })
}

// The style outlives the session under this key of the store.
const STYLE_KEY = 'style'
// The drawing's size in cells, as neko.tsx lays it out.
const ART_COLUMNS = 26
const ART_ROWS = 8

// Her tips, one at a time and in turn, each with an animation of its own.
const TIPS: { anim: Anim; title: string; lines: string[] }[] = [
  {
    anim: 'hearts',
    title: 'новая задача — новая сессия',
    lines: ['Закончил кусок → /clear или новая вкладка.', 'Память и вики всё помнят за нас.'],
  },
  {
    anim: 'squish',
    title: 'сожми длинный разговор',
    lines: ['Задача длинная → /compact в логической точке.', 'Меньше перечитывать на каждом шаге.'],
  },
  {
    anim: 'sleep',
    title: 'после перерыва — с чистого листа',
    lines: ['Пауза больше часа → кэш остывает.', 'Новая сессия дешевле, чем будить старую.'],
  },
  {
    anim: 'paws',
    title: 'тяжёлое чтение — подагенту',
    lines: ['Логи, большие файлы, поиск → подагент.', 'Он читает у себя и приносит только вывод.'],
  },
  {
    anim: 'sparks',
    title: 'рутине — модель попроще',
    lines: ['Пакеты правок и статей → /model sonnet.', 'Самая умная модель нужна не всегда.'],
  },
  {
    anim: 'kittens',
    title: 'повторы — своему агенту',
    lines: ['Одно и то же каждую неделю → свой агент или бот.', 'У него маленький собственный контекст.'],
  },
]
// Which tip comes next, kept across sessions.
const TIP_KEY = 'tipAt'

const tip = (at: number): Note => {
  const one = TIPS[((at % TIPS.length) + TIPS.length) % TIPS.length] ?? TIPS[0]

  return {
    mood: 'daily',
    anim: one?.anim ?? 'hearts',
    title: `${NAME} ♡ ${one?.title ?? ''}`,
    lines: one?.lines ?? [],
  }
}

// Neko mimi mode: her thanks for a thing done well, paws up and kneading.
const knead = (title: string, lines: string[]): Note => ({
  mood: 'daily',
  anim: 'knead',
  title: `${NAME} ♡ ${title}`,
  lines,
})

// The next tip in turn; the place is kept in the store.
async function nextTip($: EngineInterface): Promise<Note> {
  const at = Number((await $.store.get(TIP_KEY)) ?? 0) || 0

  await $.store.set(TIP_KEY, (at + 1) % TIPS.length)

  return tip(at)
}

const big = (k: number, percent: number | undefined): Note => ({
  mood: 'big',
  anim: 'alarm',
  title: `${NAME} ♡ сессия разрослась: ~${k} тыс.${percent === undefined ? '' : ` (${percent}% окна)`}`,
  lines: [
    'Каждый шаг Claude перечитывает всё это.',
    'Новая задача → /clear · та же → «⇣ Сжать»',
  ],
})

const stale = (k: number, idleMs: number | undefined): Note => {
  const minutes = idleMs === undefined ? 0 : Math.floor(idleMs / MINUTE)
  const pause =
    idleMs === undefined ? '' : ` (перерыв ${Math.floor(minutes / 60)} ч ${minutes % 60} мин)`

  return {
    mood: 'stale',
    anim: 'sleep',
    title: `${NAME} ♡ я уснула, кэш остыл${pause}`,
    lines: [
      `~${k} тыс. токенов запишутся заново, это дороже.`,
      'Новая задача → /clear · та же → «⇣ Сжать»',
    ],
  }
}

// What she tells the person back from a pause: she compacted the
// conversation while they were away, and how much smaller it is.
const woke = (away: Slept): Note => {
  const before = Math.round(away.before / K)
  const after = away.after === undefined ? '' : `, стало ~${Math.round(away.after / K)} тыс.`

  return {
    mood: 'daily',
    anim: 'squish',
    tag: 'сжала сама',
    shout: 'Пока Вас не было, я прибралась!',
    title: `${NAME} ♡ пока Вас не было, я сжала разговор`,
    lines: [
      `Было ~${before} тыс. токенов${after}.`,
      'Сжала, пока кэш был тёплый, — так дешевле.',
      'Не сжимать в этой вкладке: /token-chan nocompact',
    ],
  }
}

// The session's figures and one piece of advice drawn from them. Her mood
// follows the figures, so a heavy session brings the agent offer with it.
const stats = (usage: SessionUsage, now: number, limits: Limits, saved: Saved = NO_SAVING): Note => {
  const BIG_TOKENS = limits.big
  const STALE_TOKENS = limits.stale
  const tokens = usage.context.tokens ?? 0
  const k = Math.round(tokens / K)
  const percent = usage.context.percent
  const minutes = Math.max(0, Math.floor((now - usage.startedAt) / MINUTE))
  const cache = usage.promptCache
  const isCold = cache !== undefined && !cache.isWarm
  const limit = (kind: string): number | undefined =>
    usage.rateLimits.find(one => one.kind === kind)?.percentUsed
  const fiveHour = limit('five_hour')
  const sevenDay = limit('seven_day')
  // The figures as a table: a name, then what it is in plain words.
  const table: Row[] = [
    [
      'Контекст',
      `~${k} тыс. токенов${percent === undefined ? '' : ` (${Math.round(percent)}% окна)`} — Claude перечитывает их на каждом шаге`,
      tokens >= BIG_TOKENS,
    ],
    [
      'Сессия',
      `идёт ${Math.floor(minutes / 60)} ч ${minutes % 60} мин` +
        (usage.cost === undefined ? '' : ` · потрачено ≈ $${usage.cost.usd.toFixed(2)}`),
    ],
  ]
  const warmFor =
    cache?.expiresAt === undefined ? 0 : Math.max(0, Math.floor((cache.expiresAt - now) / MINUTE))

  if (cache !== undefined) {
    table.push([
      'Кэш',
      isCold
        ? 'остыл — следующий шаг запишет всё заново, это дороже'
        : `тёплый ещё ${warmFor} мин — пока тёплый, шаги дешёвые`,
      isCold,
    ])
  }

  table.push(['Экономия', savedLine(saved)])

  if (fiveHour !== undefined || sevenDay !== undefined) {
    table.push([
      'Лимиты',
      [
        fiveHour === undefined ? '' : `за 5 часов выбрано ${Math.round(fiveHour)}%`,
        sevenDay === undefined ? '' : `за 7 дней ${Math.round(sevenDay)}%`,
      ]
        .filter(word => word !== '')
        .join(' · '),
      (fiveHour ?? 0) >= 80 || (sevenDay ?? 0) >= 80,
    ])
  }

  let mood: Mood = 'daily'
  let anim: Anim = 'sparks'
  let verdict = 'всё в порядке, так держать'
  let advice = 'всё хорошо, ничего менять не надо, ня~'
  // What the menu's «сделать сейчас» runs; none when all is well.
  let act: Note['act']
  const COMPACT = { command: 'compact', face: '/compact' }

  if (isCold && tokens >= STALE_TOKENS) {
    mood = 'stale'
    anim = 'sleep'
    verdict = 'кэш остыл, будить дорого'
    advice = 'сожми разговор: /compact. Если задача новая — лучше /clear'
    act = COMPACT
  } else if (tokens >= BIG_TOKENS) {
    mood = 'big'
    anim = 'alarm'
    verdict = 'сессия разрослась'
    advice = 'сожми разговор: /compact. Если задача новая — лучше /clear'
    act = COMPACT
  } else if ((fiveHour ?? 0) >= 80) {
    verdict = 'лимит на 5 часов почти выбран'
    advice = 'перейди на модель попроще: /model sonnet'
    act = { command: 'model', args: 'sonnet', face: '/model sonnet' }
  } else if (tokens >= MODEL_NOTE_TOKENS) {
    verdict = 'сессия уже тяжёлая'
    advice = 'лучше сжать разговор сейчас: /compact'
    act = COMPACT
  }

  return {
    mood,
    anim,
    title: `${NAME} ♡ ${verdict}`,
    // Off the terminal the lines stand in the table's place, in its order.
    lines: [...table.map(([name, text]) => `${name}: ${text}`), `Вывод: ${advice}`],
    // The figures, and under them what she makes of them.
    table:
      act?.command === 'compact'
        ? [
            ...table,
            ['Вывод', advice],
            // A compaction drops detail: what matters is saved first.
            ['', 'сжатие теряет детали: важное сначала попроси записать в файл'],
          ]
        : [...table, ['Вывод', advice]],
    isStats: true,
    ...(act === undefined ? {} : { act }),
  }
}

// What her compactions saved, in one row's words: the figure, then after
// « — » what it is.
const savedLine = (saved: Saved): string =>
  saved.count === 0
    ? 'пока ноль — я ещё не сжимала разговор сама'
    : `≈ $${saved.usd.toFixed(2)} · ${amount(saved.tokens)} токенов — ${saved.count} ${compactions(saved.count)} Токен-тян, оценка`

const compactions = (count: number): string => {
  const ten = count % 10
  const hundred = count % 100

  return ten === 1 && hundred !== 11
    ? 'сжатие'
    : ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14)
      ? 'сжатия'
      : 'сжатий'
}

const plus = (a: Saved, b: Saved): Saved => ({
  usd: a.usd + b.usd,
  tokens: a.tokens + b.tokens,
  count: a.count + b.count,
})

// The store's record by day, every field read with a fallback.
const asDays = (raw: unknown): Record<string, Saved> => {
  const days: Record<string, Saved> = {}

  if (raw !== null && typeof raw === 'object') {
    for (const [day, one] of Object.entries(raw as Record<string, Partial<Saved>>)) {
      days[day] = { usd: Number(one?.usd) || 0, tokens: Number(one?.tokens) || 0, count: Number(one?.count) || 0 }
    }
  }

  return days
}

// The sum of the last `count` days, today included.
const lastDays = (days: Record<string, Saved>, count: number, now: number): Saved => {
  let sum = NO_SAVING

  for (let back = 0; back < count; back += 1) {
    sum = plus(sum, days[dayOf(now - back * DAY_MS)] ?? NO_SAVING)
  }

  return sum
}

// «♡ Сэкономила»: what her compactions saved, by span, and how it is counted;
// with a chart, it is drawn above the table.
const savingsNote = (days: Record<string, Saved>, session: Saved, now: number, chart?: Chart): Note => {
  const all = Object.values(days).reduce(plus, NO_SAVING)
  const table: Row[] = [
    ['Сессия', savedLine(session)],
    ['Сегодня', savedLine(lastDays(days, 1, now))],
    ['7 дней', savedLine(lastDays(days, 7, now))],
    ['30 дней', savedLine(lastDays(days, 30, now))],
    ['Всего', savedLine(all)],
    [
      'Вывод',
      all.count === 0
        ? 'пока не сжимала: сессии были короткие или Вы не отходили'
        : 'сжимаю, пока Вас нет, — так дешевле',
    ],
    ['', 'чего не пришлось перечитать и записать заново, минус цена сжатий'],
    ['', 'по ценам API, это оценка, не счёт'],
  ]

  return {
    mood: 'daily',
    anim: 'sparks',
    tag: 'экономия',
    title: `${NAME} ♡ я сэкономила ≈ $${all.usd.toFixed(2)}`,
    lines: table.map(([name, text]) => (name === '' ? text : `${name}: ${text}`)),
    table,
    isStats: true,
    ...(chart === undefined ? {} : { chart }),
  }
}

// The journals' ledger, as tools/scan.py writes it to data/ledger.json: sums
// by calendar day. Every field is read with a fallback.
type LedgerDay = {
  input?: number
  output?: number
  cacheRead?: number
  cacheWrite?: number
  usd?: number
  rewarms?: number
  wasteTokens?: number
  wasteUsd?: number
}
type Ledger = {
  firstDay?: string
  days?: Record<string, LedgerDay>
  water?: { mlPer1kOutputTokens?: number | null }
}

const DAY_MS = 24 * 60 * MINUTE
const MILLION = 1000 * K

const dayOf = (at: number): string => {
  const date = new Date(at)
  const two = (value: number): string => String(value).padStart(2, '0')

  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

// How many days back the journals reach, today included; at least one.
const reach = (ledger: Ledger, now: number): number => {
  const first = Date.parse(`${ledger.firstDay ?? dayOf(now)}T00:00:00`)

  return Math.max(1, Math.floor((now - (Number.isNaN(first) ? now : first)) / DAY_MS) + 1)
}

const amount = (tokens: number): string =>
  tokens >= K * MILLION
    ? `${(tokens / (K * MILLION)).toFixed(1)} млрд`
    : tokens >= MILLION
      ? `${(tokens / MILLION).toFixed(1)} млн`
      : `${Math.round(tokens / K)} тыс.`

// The last `asked` days as one table: what was spent, what of it for nothing
// (a cold cache written again), and what she makes of it.
const periodNote = (ledger: Ledger, asked: number, now: number, saved: Record<string, Saved> = {}): Note => {
  const days = Math.max(1, Math.min(reach(ledger, now), Math.round(asked)))
  const sum = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, usd: 0, rewarms: 0, wasteTokens: 0, wasteUsd: 0 }

  for (let back = 0; back < days; back += 1) {
    const day = ledger.days?.[dayOf(now - back * DAY_MS)]

    if (day !== undefined) {
      sum.input += day.input ?? 0
      sum.output += day.output ?? 0
      sum.cacheRead += day.cacheRead ?? 0
      sum.cacheWrite += day.cacheWrite ?? 0
      sum.usd += day.usd ?? 0
      sum.rewarms += day.rewarms ?? 0
      sum.wasteTokens += day.wasteTokens ?? 0
      sum.wasteUsd += day.wasteUsd ?? 0
    }
  }

  const all = sum.input + sum.output + sum.cacheRead + sum.cacheWrite
  const table: Row[] = [
    [
      'Токены',
      `${amount(all)} всего, из них перечитано из кэша ${amount(sum.cacheRead)}`,
    ],
    ['', `запись в кэш ${amount(sum.cacheWrite)} · ввод ${amount(sum.input)} · ответы ${amount(sum.output)}`],
    ['Деньги', `≈ $${sum.usd.toFixed(2)} — по ценам API, оценка, не счёт`],
    [
      'Впустую',
      sum.rewarms === 0
        ? 'кэш ни разу не остывал зря'
        : `≈ $${sum.wasteUsd.toFixed(2)} · ${amount(sum.wasteTokens)} — ${sum.rewarms} раз будили остывший кэш`,
      sum.rewarms > 0,
    ],
  ]
  const water = ledger.water?.mlPer1kOutputTokens

  if (typeof water === 'number' && water > 0) {
    const litres = ((sum.output / K) * water) / K

    table.push(['Вода', `≈ ${litres < 10 ? litres.toFixed(1) : Math.round(litres)} л — на охлаждение, очень грубо`])
  }

  table.push(['Экономия', savedLine(lastDays(saved, days, now))])

  table.push([
    'Вывод',
    sum.rewarms === 0
      ? 'умничка: перерывы не стоили лишнего'
      : 'перед перерывом дольше часа — /compact или /clear',
  ])

  return {
    mood: 'daily',
    anim: sum.rewarms === 0 ? 'sparks' : 'squish',
    title: `${NAME} ♡ за ${days} дн.: ≈ $${sum.usd.toFixed(2)}, впустую ≈ $${sum.wasteUsd.toFixed(2)}`,
    lines: table.map(([name, text]) => (name === '' ? text : `${name}: ${text}`)),
    table,
    isStats: true,
    period: days,
  }
}

async function readText($: EngineInterface, path: string): Promise<string> {
  const raw: unknown = await $.fs.read(`${$.plugin.root}/${path}`)

  return typeof raw === 'string' ? raw : String((raw as { text?: string })?.text ?? '')
}

async function readLedger($: EngineInterface): Promise<Ledger> {
  return JSON.parse(await readText($, 'data/ledger.json')) as Ledger
}

// The ledger, or none when it cannot be read: no scan has made one yet.
async function ledgerIfAny($: EngineInterface): Promise<Ledger | undefined> {
  try {
    return await readLedger($)
  } catch {
    return undefined
  }
}

// The chart of the last `span` days, today included, oldest first: what the
// ledger says was spent each day, and what her compactions saved. The days
// step by the calendar, not by 24 hours, so a change of the clocks neither
// repeats nor skips one; a day missing from either record counts 0.
const chartOf = (ledger: Ledger | undefined, saved: Record<string, Saved>, now: number, span: number): Chart => {
  const today = new Date(now)
  const days = Array.from({ length: span }, (_, at) =>
    dayOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() - (span - 1 - at)).getTime()),
  )

  return {
    days,
    spent: days.map(day => Number(ledger?.days?.[day]?.usd) || 0),
    saved: days.map(day => saved[day]?.usd ?? 0),
    ...(ledger === undefined ? { isSpentMissing: true as const } : {}),
  }
}

// «♡ Сэкономила», from the menu, `/token-chan saved` or `/token-chan chart`:
// what is owed is kept first, so the figures include the last requests. The
// note shows at once, its chart's spending as the last scan of the journals
// left it; then the journals are scanned again, as for the days' statistics,
// and the chart is redrawn in place if the note is still shown.
async function showSavings($: EngineInterface, span = CHART_DAYS): Promise<void> {
  try {
    await keep($)

    const days = asDays(await $.store.get(SAVED_KEY))
    const now = await $.clock.now()

    await show(
      $,
      savingsNote(days, await read($, savedSession), now, chartOf(await ledgerIfAny($), days, now, span)),
    )
  } catch (error) {
    await show($, {
      mood: 'daily',
      anim: 'alarm',
      title: `${NAME} ♡ экономия не посчиталась`,
      lines: [String(error).slice(0, TEXT_COLUMNS * 2)],
    })

    return
  }

  void freshChart($, shownCount, span)
}

// The scan for «♡ Сэкономила»'s chart, which can take a minute the first
// time: the note waits for no one, and a scan that fails leaves it as drawn.
async function freshChart($: EngineInterface, mine: number, span: number): Promise<void> {
  try {
    await $.process.run(['python', `${$.plugin.root}/tools/scan.py`])

    const ledger = await ledgerIfAny($)

    if (ledger === undefined) {
      return
    }

    const chart = chartOf(ledger, asDays(await $.store.get(SAVED_KEY)), await $.clock.now(), span)
    const drawn = JSON.stringify((await read($, note))?.chart)

    // Only the note this scan was for, still shown, and only if it changed.
    if (mine !== shownCount || drawn === JSON.stringify(chart)) {
      return
    }

    // In place: her call and her countdown run on undisturbed.
    await update($, note, shown => (shown === null || shown.chart === undefined ? shown : { ...shown, chart }))
  } catch {
    // No python, or no scanner: the chart keeps the last ledger's figures.
  }
}

// A model's prices per million tokens, from tools/prices.json (the scanner's
// too): the longest name the model's id starts with, else the fallback.
type Price = { input: number; output: number; cacheWrite5m: number; cacheWrite1h: number; cacheRead: number }
let prices: { models?: Record<string, Price>; fallback?: string } | undefined

async function priceOf($: EngineInterface, model: string | undefined): Promise<Price | undefined> {
  if (prices === undefined) {
    try {
      prices = JSON.parse(await readText($, 'tools/prices.json'))
    } catch {
      prices = {}
    }
  }

  const models = prices?.models ?? {}
  const named = Object.keys(models)
    .filter(id => model?.startsWith(id) === true)
    .sort((a, b) => b.length - a.length)[0]
  const id = named ?? prices?.fallback

  return id === undefined ? undefined : models[id]
}

// Statistics of several days: the journals are scanned again (fast when little
// changed), then the ledger is read. A scan that fails leaves the last ledger.
async function showPeriod($: EngineInterface, days: number): Promise<void> {
  await show($, {
    mood: 'daily',
    anim: 'paws',
    title: `${NAME} ♡ считаю журналы за ${days} дн.…`,
    lines: ['Читаю журналы сессий на этом ноутбуке.', 'В первый раз это может занять минуту.'],
    // Already the days' statistic for the menu: «← Назад» leads up from it,
    // and her message before it stays the menu's home.
    isStats: true,
    period: days,
  })

  try {
    await $.process.run(['python', `${$.plugin.root}/tools/scan.py`])
  } catch {
    // No python, or no scanner: an older ledger may still answer.
  }

  try {
    await show($, periodNote(await readLedger($), days, await $.clock.now(), asDays(await $.store.get(SAVED_KEY))))
  } catch (error) {
    await show($, {
      mood: 'daily',
      anim: 'alarm',
      title: `${NAME} ♡ журналы не посчитались`,
      lines: ['Нужен python и файл tools/scan.py в папке мода.', String(error).slice(0, TEXT_COLUMNS)],
    })
  }
}

// The word in the rule above what she says.
const label = (shown: Note): string =>
  shown.tag !== undefined
    ? shown.tag
    : shown.period !== undefined
    ? `статистика за ${shown.period} дн.`
    : shown.isStats === true
    ? 'статистика сессии'
    : shown.anim === 'knead'
      ? 'мур-мур'
      : shown.mood === 'big'
        ? 'внимание'
        : shown.mood === 'stale'
          ? 'кэш остыл'
          : 'совет дня'

const DEMOS: Record<string, Mood> = { big: 'big', stale: 'stale' }

// A test picture in true pixels (`/token-chan photo`): a soft pink ball with
// two eyes. Where the terminal cannot draw pixels its `alt` shows instead,
// which is the answer the test is after.
const PHOTO_WIDTH = 96
const PHOTO_HEIGHT = 48
let photoBytes: string | undefined

const photo = (): string => {
  if (photoBytes !== undefined) {
    return photoBytes
  }

  const bytes = new Uint8Array(PHOTO_WIDTH * PHOTO_HEIGHT * 4)

  for (let y = 0; y < PHOTO_HEIGHT; y += 1) {
    for (let x = 0; x < PHOTO_WIDTH; x += 1) {
      const far = Math.hypot(x - 48, y - 24) / 22
      const isEye = Math.hypot(x - 40, y - 20) < 3.2 || Math.hypot(x - 56, y - 20) < 3.2
      const glow = Math.max(0, 1 - far)
      const at = (y * PHOTO_WIDTH + x) * 4

      bytes[at] = isEye ? 90 : 255
      bytes[at + 1] = isEye ? 60 : Math.round(120 + 110 * glow)
      bytes[at + 2] = isEye ? 200 : Math.round(190 + 60 * glow)
      bytes[at + 3] = Math.round(255 * Math.max(0, Math.min(1, (1 - far) * 22)))
    }
  }

  const encoded = base64(bytes)

  photoBytes = encoded

  return encoded
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

// Standard padded base64, written out: the module has no Buffer.
function base64(bytes: Uint8Array): string {
  const parts: string[] = []

  for (let at = 0; at < bytes.length; at += 3) {
    const a = bytes[at] ?? 0
    const b = bytes[at + 1] ?? 0
    const c = bytes[at + 2] ?? 0
    const left = bytes.length - at

    parts.push(
      BASE64.charAt(a >> 2) +
        BASE64.charAt(((a & 3) << 4) | (b >> 4)) +
        (left > 1 ? BASE64.charAt(((b & 15) << 2) | (c >> 6)) : '=') +
        (left > 2 ? BASE64.charAt(c & 63) : '='),
    )
  }

  return parts.join('')
}

// Her own compaction. While the person is away the one-hour cache still holds
// the conversation, and reading it from there is cheap; once it goes cold, the
// next message pays for all of it again. So a few minutes before the cache's
// end she compacts the conversation herself, and tells of it on their return.
// The five-minute cache is left alone: a pause that short is no absence.
let warmTimer: { cancel: () => void } | undefined
// When the main conversation last ended a turn, and was last compacted: one
// compaction per pause, whoever made it (Claude Code compacts after a pause too).
let lastTurnAt = 0
let lastCompactAt = 0
// Set while her own compaction runs: `away` (nobody is there to knead for) or
// `press`; unset, a compaction is someone else's.
let ownCompact: 'away' | 'press' | undefined

// What her compactions save, an estimate at API prices. After hers, each
// request of the main conversation reads `after` tokens where it would have
// read `before`. The first one writes the new conversation to the cache, where
// the old one would have been read, or, past `coldAt` (when the old cache
// would have gone cold), written again whole. Her compaction's own price is
// taken off at once. Someone else's compaction ends the count.
type Episode = {
  before: number
  after: number
  price: Price
  // Per million tokens, by the cache's lifetime.
  write: number
  coldAt?: number
  // Set at the first turn after: whether the old cache would have been cold.
  isCold?: boolean
  isFirstDone?: boolean
}
let episode: Episode | undefined
// The model of the main conversation's last request: its prices count.
let lastModel: string | undefined
// What was saved since it was last kept.
let owed: Saved = NO_SAVING
const PER_MILLION = 1_000_000
// When the engine reports no usage of its own: a summary's length, and what
// a compacted conversation weighs (system prompt, tools, summary).
const SUMMARY_GUESS = 8 * K
const AFTER_GUESS = 30 * K

// Her compaction is done: its price is taken off and the count begins.
async function credit(
  $: EngineInterface,
  done: SessionCompactResult,
  before: number,
  cache: SessionUsage['promptCache'],
): Promise<void> {
  if (done.skip !== undefined) {
    return
  }

  const price = await priceOf($, lastModel)

  if (price === undefined) {
    return
  }

  const was = done.tokensBefore ?? before
  const after = done.tokensAfter ?? Math.min(was, AFTER_GUESS)
  const used = done.usage
  const spentTokens =
    used === undefined
      ? was + SUMMARY_GUESS
      : used.input_tokens + used.output_tokens + used.cache_read_input_tokens + used.cache_creation_input_tokens
  const spentUsd =
    (used === undefined
      ? was * price.cacheRead + SUMMARY_GUESS * price.output
      : used.input_tokens * price.input +
        used.output_tokens * price.output +
        used.cache_read_input_tokens * price.cacheRead +
        used.cache_creation_input_tokens * price.cacheWrite1h) / PER_MILLION

  owed = plus(owed, { usd: -spentUsd, tokens: -spentTokens, count: 1 })
  episode = {
    before: was,
    after,
    price,
    write: cache?.ttl === '5m' ? price.cacheWrite5m : price.cacheWrite1h,
    ...(cache?.expiresAt === undefined ? {} : { coldAt: cache.expiresAt }),
  }
  await keep($)
}

// One request of the main conversation while her compaction counts.
function accrue(): void {
  if (episode === undefined) {
    return
  }

  const { before, after, price, write } = episode
  let usd = ((before - after) * price.cacheRead) / PER_MILLION

  if (episode.isFirstDone !== true) {
    episode.isFirstDone = true
    usd = ((episode.isCold === true ? before * write : before * price.cacheRead) - after * write) / PER_MILLION
  }

  owed = plus(owed, { usd, tokens: before - after, count: 0 })
}

// What was saved goes into the session's figure and the day's record.
async function keep($: EngineInterface): Promise<void> {
  if (owed.count === 0 && owed.usd === 0 && owed.tokens === 0) {
    return
  }

  const add = owed

  owed = NO_SAVING
  await update($, savedSession, was => plus(was, add))

  const day = dayOf(await $.clock.now())
  const days = asDays(await $.store.get(SAVED_KEY))

  days[day] = plus(days[day] ?? NO_SAVING, add)
  await $.store.set(SAVED_KEY, days)
}
// «Сжать» pressed while Claude answers: done once the turn has ended.
let isCompactQueued = false

const isIdle = async ($: EngineInterface): Promise<boolean> =>
  (await $.session.info()).state?.status === 'idle'

// Sets her timer for the cache's current end; any older one is dropped.
async function arm($: EngineInterface): Promise<void> {
  warmTimer?.cancel()
  warmTimer = undefined

  if (!(await read($, autoCompact))) {
    return
  }

  const usage = await $.session.usage()
  const cache = usage.promptCache

  if (
    cache === undefined ||
    !cache.isWarm ||
    cache.ttl !== '1h' ||
    cache.expiresAt === undefined ||
    (usage.context.tokens ?? 0) < AUTO_COMPACT_TOKENS
  ) {
    return
  }

  const left = cache.expiresAt - (await $.clock.now())

  if (left > BEFORE_COLD_MS) {
    warmTimer = $.clock.after(left - BEFORE_COLD_MS, () => {
      void squeeze($)
    })
  }
}

// The timer's work: everything is read again, as it may have moved since.
async function squeeze($: EngineInterface): Promise<void> {
  warmTimer = undefined

  try {
    if (!(await read($, autoCompact)) || lastCompactAt > lastTurnAt) {
      return
    }

    const usage = await $.session.usage()
    const cache = usage.promptCache
    const now = await $.clock.now()

    // Something read the cache since, and it lives on: so does her wait.
    if (cache?.expiresAt !== undefined && cache.expiresAt - now > BEFORE_COLD_MS + MINUTE) {
      await arm($)

      return
    }

    const tokens = usage.context.tokens ?? 0

    // Claude answering, an agent at work or a question waiting: not now.
    if (cache === undefined || !cache.isWarm || tokens < AUTO_COMPACT_TOKENS || !(await isIdle($))) {
      return
    }

    ownCompact = 'away'

    const done = await $.session.compact({ instructions: KEEP })

    await credit($, done, tokens, cache)

    if (done.skip === undefined) {
      lastCompactAt = await $.clock.now()

      const away: Slept = { before: done.tokensBefore ?? tokens, at: now }

      if (done.tokensAfter !== undefined) {
        away.after = done.tokensAfter
      }

      await update($, slept, () => away)
    }
  } catch {
    // A compaction that failed leaves the conversation as it was.
  } finally {
    ownCompact = undefined
  }
}

// A compaction for a press of «Сжать», counted like the others.
async function pressCompact($: EngineInterface): Promise<void> {
  const usage = await $.session.usage()

  ownCompact = 'press'

  try {
    const done = await $.session.compact({ instructions: KEEP })

    await credit($, done, usage.context.tokens ?? 0, usage.promptCache)
  } finally {
    ownCompact = undefined
  }
}

// A press of «Сжать»: at once between turns, else when Claude has answered.
async function compactNow($: EngineInterface): Promise<'done' | 'queued'> {
  if (await isIdle($)) {
    isCompactQueued = false
    await pressCompact($)

    return 'done'
  }

  isCompactQueued = true

  return 'queued'
}

// The queued press, tried once the turn has closed; still busy (an agent at
// work), it waits for the next turn's end.
async function runQueued($: EngineInterface): Promise<void> {
  if (!isCompactQueued) {
    return
  }

  try {
    if (await isIdle($)) {
      isCompactQueued = false
      await pressCompact($)
    }
  } catch (error) {
    await show($, {
      mood: 'daily',
      anim: 'alarm',
      title: `${NAME} ♡ не получилось сжать, набери /compact сам`,
      lines: [String(error).slice(0, TEXT_COLUMNS * 2)],
    })
  }
}

export const register: Register = on => {
  let lastModelNoteAt = 0
  // A drawing that failed is not asked for again: she speaks in plain lines.
  let isFaulted = false

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'token-chan',
      description:
        'Токен-тян: показать памятку по экономии токенов (stats — статистика сессии; saved — сколько я сэкономила; chart, chart 14 — график: сколько ушло бы без меня и сколько ушло со мной; nocompact, autocompact — не сжимать или снова сжимать разговор самой перед остыванием кэша; hide — спрятать; mini, full — короткая или полная; neko, term — скин; v, h — бегущая строка по строчкам или лентой; big, stale — примеры; nyan — neko mimi mode; fine, blocks — стиль рисунка; photo — проверка картинок)',
    })

    const keptBig = Number(await $.store.get(BIG_KEY))
    const keptStale = Number(await $.store.get(STALE_KEY))

    if (keptBig >= LIMIT_MIN_K && keptBig <= LIMIT_MAX_K) {
      await update($, bigK, () => keptBig)
    }

    if (keptStale >= LIMIT_MIN_K && keptStale <= LIMIT_MAX_K) {
      await update($, staleK, () => keptStale)
    }

    const keptSkin = await $.store.get(SKIN_KEY)

    if (isSkin(keptSkin)) {
      await update($, skin, () => keptSkin)
    }

    if ((await $.store.get(SIZE_KEY)) === 'mini') {
      await update($, size, () => 'mini' as const)
    }

    if ((await $.store.get(MAP_KEY)) === false) {
      await update($, mapOn, () => false)
    }

    if ((await $.store.get(TICKER_KEY)) === 'h') {
      await update($, ticker, () => 'h' as const)
    }

    if ((await $.store.get(STYLE_KEY)) === 'blocks') {
      await update($, style, () => 'blocks' as const)
    }

    const kept = await read($, note)

    if (kept !== null) {
      await show($, kept)
    }

    return next(e)
  })

  on('command.run', { command: 'token-chan' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()

    if (arg === 'hide') {
      await show($, null)

      return { text: `${NAME} спряталась (=^-^=)ノ`, isTextDisplayOnly: true }
    }

    if (arg === 'saved') {
      await showSavings($)

      return { text: `${NAME}: вот сколько я сэкономила`, isTextDisplayOnly: true }
    }

    // `chart` or `chart 14`: «♡ Сэкономила», its chart over that many days.
    if (arg === 'chart' || arg.startsWith('chart ')) {
      const asked = Math.round(Number(arg.split(/\s+/)[1]))
      const span = asked >= CHART_MIN_DAYS && asked <= CHART_MAX_DAYS ? asked : CHART_DAYS

      await showSavings($, span)

      return { text: `${NAME}: рисую, сколько я сэкономила за ${span} дн.`, isTextDisplayOnly: true }
    }

    // Her own compaction before the cache goes cold, for this session.
    if (arg === 'nocompact' || arg === 'autocompact') {
      const isOn = arg === 'autocompact'

      await update($, autoCompact, () => isOn)

      if (isOn) {
        await arm($)
      } else {
        warmTimer?.cancel()
        warmTimer = undefined
      }

      return {
        text: isOn
          ? `${NAME}: если Вы уйдёте, сожму разговор сама, пока кэш тёплый (от ${AUTO_COMPACT_TOKENS / K} тыс. токенов, кэш на час)`
          : `${NAME}: в этой вкладке сама не сжимаю. Вернуть: /token-chan autocompact`,
        isTextDisplayOnly: true,
      }
    }

    if (arg === 'nyan') {
      await show($, knead('NEKO MIMI MODE, ня-ня~', ['Жамк-жамк лапками (=^･ω･^=)', 'Это тебе за бережные токены.']))

      return { text: `${NAME}: neko mimi mode!`, isTextDisplayOnly: true }
    }

    // `limit 200` or `limit 200 100`: her triggers, in thousands of tokens.
    if (arg === 'limit' || arg.startsWith('limit ')) {
      const [big, stale] = arg
        .split(/\s+/)
        .slice(1)
        .map(word => Math.round(Number(word)))
      const isFit = (k: number | undefined): k is number =>
        k !== undefined && k >= LIMIT_MIN_K && k <= LIMIT_MAX_K

      if (!isFit(big) || (stale !== undefined && !isFit(stale))) {
        return {
          text: `${NAME}: сейчас большая сессия от ${await read($, bigK)} тыс., остывший кэш от ${await read($, staleK)} тыс. Поменять: /token-chan limit 200 100 (тысячи токенов, от ${LIMIT_MIN_K} до ${LIMIT_MAX_K})`,
          isTextDisplayOnly: true,
        }
      }

      await setLimits($, big, stale ?? (await read($, staleK)))

      return {
        text: `${NAME}: запомнила — большая сессия от ${big} тыс., остывший кэш от ${await read($, staleK)} тыс.`,
        isTextDisplayOnly: true,
      }
    }

    if (arg === 'tour') {
      void tour($)

      return {
        text: `${NAME}: показываю все свои стадии, шесть шагов по 16 секунд. Цифры понарошку`,
        isTextDisplayOnly: true,
      }
    }

    // `fat 70`: drawn that full, in percent, whatever the session's size;
    // `fat off`: by the real size again.
    if (arg === 'fat' || arg.startsWith('fat ')) {
      const asked = Number(arg.split(/\s+/)[1])

      tourCount += 1
      shownFat = asked >= 0 && asked <= 100 ? asked / 100 : undefined
      await show($, await nextTip($))

      return {
        text:
          shownFat === undefined
            ? `${NAME}: снова рисуюсь по настоящему размеру сессии`
            : `${NAME}: рисуюсь сытой на ${asked}% (понарошку; вернуть: /token-chan fat off)`,
        isTextDisplayOnly: true,
      }
    }

    if (arg === 'agent') {
      await $.prompt.submit({ text: AGENT_PROMPT })

      return { text: `${NAME}: прошу Claude найти рутину для агента`, isTextDisplayOnly: true }
    }

    // `days 45`: statistics of that many days, from the journals.
    if (arg === 'days' || arg.startsWith('days ')) {
      const asked = Math.round(Number(arg.split(/\s+/)[1]))

      if (!(asked >= 1)) {
        let most = 0

        try {
          most = reach(await readLedger($), await $.clock.now())
        } catch {
          // No ledger yet: the first count makes one.
        }

        return {
          text:
            most === 0
              ? `${NAME}: напиши число дней, например /token-chan days 7`
              : `${NAME}: напиши число дней от 1 до ${most}, например /token-chan days 45`,
          isTextDisplayOnly: true,
        }
      }

      void showPeriod($, asked)

      return { text: `${NAME}: считаю за ${asked} дн.`, isTextDisplayOnly: true }
    }

    if (arg === 'stats') {
      await show($, stats(await $.session.usage(), await $.clock.now(), await limitsOf($), await read($, savedSession)))

      return { text: `${NAME}: вот статистика сессии`, isTextDisplayOnly: true }
    }

    if (isSkin(arg) || arg === 'mini' || arg === 'full') {
      if (isSkin(arg)) {
        const worn: Skin = arg

        await $.store.set(SKIN_KEY, worn)
        await update($, skin, () => worn)
      } else {
        const sized: Size = arg

        await $.store.set(SIZE_KEY, sized)
        await update($, size, () => sized)
      }

      if ((await read($, note)) === null) {
        await show($, await nextTip($))
      } else {
        await touch($)
      }

      return { text: `${NAME}: готово, теперь я «${arg}»`, isTextDisplayOnly: true }
    }

    if (arg === 'v' || arg === 'h') {
      const runs: Ticker = arg

      await $.store.set(TICKER_KEY, runs)
      await update($, ticker, () => runs)

      if ((await read($, note)) === null) {
        await show($, await nextTip($))
      }

      return {
        text:
          runs === 'v'
            ? `${NAME}: говорю по строчке, одна за другой`
            : `${NAME}: говорю бегущей лентой`,
        isTextDisplayOnly: true,
      }
    }

    if (arg === 'fine' || arg === 'blocks') {
      await $.store.set(STYLE_KEY, arg)
      await update($, style, () => arg)

      if ((await read($, note)) === null) {
        const shown = await nextTip($)

        await show($, shown)
      }

      return {
        text:
          arg === 'fine'
            ? `${NAME}: рисуюсь мелкими точками, по шесть на клетку`
            : `${NAME}: рисуюсь половинками клеток`,
        isTextDisplayOnly: true,
      }
    }

    if (arg === 'photo') {
      await update($, note, () => ({
        mood: 'daily' as const,
        anim: 'hearts' as const,
        title: `${NAME} ♡ проверка настоящих пикселей`,
        lines: [
          'Слева гладкий розовый шарик с глазами → терминал умеет картинки.',
          'Слева серый текст → не умеет, рисуем клетками.',
        ],
        isPhoto: true as const,
      }))

      return { text: `${NAME}: смотри, что слева от текста`, isTextDisplayOnly: true }
    }

    const usage = await $.session.usage()
    const k = Math.round((usage.context.tokens ?? 0) / K)
    const mood = DEMOS[arg] ?? 'daily'
    const shown =
      mood === 'big'
        ? big(k, usage.context.percent)
        : mood === 'stale'
          ? stale(k, 135 * MINUTE)
          : await nextTip($)

    await show($, shown)

    return { text: `${NAME} здесь, ня~ ♡`, isTextDisplayOnly: true }
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.command !== undefined || e.isMeta === true) {
      return next(e)
    }

    let context = e.context

    try {
      const now = await $.clock.now()
      const usage = await $.session.usage()
      const tokens = usage.context.tokens ?? 0
      const k = Math.round(tokens / K)
      const cache = usage.promptCache
      const limits = await limitsOf($)
      let shown: Note | null = null
      const away = await read($, slept)

      if (away !== null) {
        // Back from a pause she spent compacting: that comes first.
        await update($, slept, () => null)
        shown = woke(away)
      } else if (cache !== undefined && !cache.isWarm && tokens >= limits.stale) {
        const idleMs =
          cache.expiresAt === undefined
            ? undefined
            : Math.max(0, now - cache.expiresAt) + TTL_MS[cache.ttl]

        shown = stale(Math.round((cache.recacheTokens ?? tokens) / K), idleMs)
      } else if (tokens >= limits.big && now - (await read($, bigAt)) >= BIG_REPEAT_MS) {
        await update($, bigAt, () => now)
        shown = big(k, usage.context.percent)
      } else {
        const today = new Date(now).toDateString()

        if ((await $.store.get(DAY_KEY)) !== today) {
          await $.store.set(DAY_KEY, today)
          shown = await nextTip($)
        }
      }

      await show($, shown)

      if (tokens >= MODEL_NOTE_TOKENS && now - lastModelNoteAt >= MODEL_NOTE_REPEAT_MS) {
        lastModelNoteAt = now
        context = [...(context ?? []), MODEL_NOTE(k)]
      }
    } catch {
      // She never stands between the person and the prompt.
    }

    return next(context === e.context ? e : { ...e, context })
  })

  // Every compaction, whoever starts it, is told what the summary must keep;
  // the person's own words after /compact come first. When the main
  // conversation's compaction is done she kneads, unless nobody is there.
  on('session.compact', async ($, e, next) => {
    const asked = e.instructions?.trim() ?? ''
    // Her own compactions bring the list already; it is never doubled.
    const instructions = asked.includes(KEEP) ? asked : asked === '' ? KEEP : `${asked}\n\n${KEEP}`
    const done = await next(instructions === e.instructions ? e : { ...e, instructions })

    try {
      // `precompute` installs nothing; a subagent's compaction is its own.
      if (done.skip === undefined && e.trigger !== 'precompute' && e.agentId === undefined) {
        lastCompactAt = await $.clock.now()
        warmTimer?.cancel()
        warmTimer = undefined

        // Someone else's compaction: what follows is no longer hers to count.
        if (ownCompact === undefined) {
          episode = undefined
        }

        if (ownCompact !== 'away') {
          await show($, knead('умничка, сэмпай! Жамк-жамк~', ['Разговор сжат, хвост стал короче.', 'Токены сказали спасибо.']))
        }
      }
    } catch {
      // Her thanks never stand in a compaction's way.
    }

    return done
  })

  // The end of the main conversation's turn: a queued «Сжать» is done now.
  on('turn.complete', async ($, e, next) => {
    const done = await next(e)

    if (e.agentId === undefined) {
      try {
        lastTurnAt = await $.clock.now()
        await keep($)

        if (isCompactQueued) {
          // The turn is still closing: she asks again a moment later.
          void $.clock.after(AFTER_TURN_MS, () => {
            void runQueued($)
          })
        }
      } catch {
        // The answer never waits on her.
      }
    }

    return done
  })

  // The first turn after her compaction: would the old cache have been cold?
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined && episode !== undefined && episode.isCold === undefined) {
      try {
        episode.isCold = episode.coldAt !== undefined && (await $.clock.now()) >= episode.coldAt
      } catch {
        episode.isCold = false
      }
    }

    return next(e)
  })

  // Each request of the main conversation: its model, and what she saves on it.
  // The step streams: its chunks pass through untouched.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) {
      lastModel = e.model
      accrue()
    }

    return yield* next(e)
  })

  // Each request moves the cache's end, and her timer with it.
  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('promptCache') || e.changed.includes('context')) {
      try {
        await arm($)
      } catch {
        // Without the figures there is no timer; the next measure tries again.
      }
    }

    return next(e)
  })

  on('ui.fault', ($, e, next) => {
    isFaulted = true

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const shown = await read($, note)

    if (shown === null || e.props.hasSurvey) {
      return next(e)
    }

    const drawnAs = await read($, style)
    const worn = await read($, skin)
    const look = SKINS[worn] ?? SKINS.neko
    const isMini = (await read($, size)) === 'mini'
    const onPage = await read($, page)
    const isSettings = onPage === 'settings'
    const isPeriod = onPage === 'period'
    const isMapOn = await read($, mapOn)
    // Where the person is in the menu: the rule above says the way there, and
    // the map beside the band marks it.
    const here = placeOf(onPage, shown)
    const { Box, Button, Image, Text } = $.ui.resolve(e)
    // Her drawing is the terminal's; elsewhere, and after a fault, words alone.
    const draw = () => {
      if (shown.isPhoto === true) {
        return (
          <Image
            key="photo"
            source={{ rgba: photo(), width: PHOTO_WIDTH, height: PHOTO_HEIGHT }}
            columns={24}
            rows={6}
            alt="[этот терминал не рисует картинки]"
          />
        )
      }

      if (e.surface !== 'terminal' || isFaulted) {
        return null
      }

      const { Client } = $.ui.resolve(e)

      // The full version: under her picture, what she breathes out.
      if (!isMini) {
        return (
          <Box key="her" flexDirection="column">
            <Client
              key="neko"
              module="./neko.tsx"
              props={{
                mood: shown.mood,
                anim: shown.anim ?? 'hearts',
                style: drawnAs,
                skin: worn,
                size: 'full',
                fat: shown.fat ?? 0,
              }}
              width={ART_COLUMNS}
              height={ART_ROWS}
            />
            <Client
              key="sigh"
              module="./sigh.tsx"
              props={{ fat: shown.fat ?? 0, color: look.pale }}
              width={ART_COLUMNS}
              height={1}
            />
          </Box>
        )
      }

      return (
        <Client
          key={isMini ? 'neko-mini' : 'neko'}
          module="./neko.tsx"
          props={{
            mood: shown.mood,
            anim: shown.anim ?? 'hearts',
            style: drawnAs,
            skin: worn,
            size: isMini ? 'mini' : 'full',
            fat: shown.fat ?? 0,
          }}
          width={isMini ? MINI_ART_COLUMNS : ART_COLUMNS}
          height={isMini ? MINI_ART_ROWS : ART_ROWS}
        />
      )
    }
    // Her call: a plate that runs in; off the terminal it stands still.
    const call = () => {
      const tail = shown.shout ?? FALLBACK_SHOUT

      if (e.surface !== 'terminal' || isFaulted) {
        return (
          <Text bold color={look.ink} backgroundColor={look.main}>
            {` Семпай! ${tail} `}
          </Text>
        )
      }

      const { Client } = $.ui.resolve(e)

      return (
        <Client
          key={`shout-${shown.shoutId ?? 0}`}
          module="./shout.tsx"
          props={{ tail, main: look.main, ink: look.ink }}
          width={SHOUT_COLUMNS}
          height={1}
        />
      )
    }
    // A heavy session is when an agent for the routine is worth offering.
    const isOffer = shown.mood !== 'daily' || shown.anim === 'kittens'
    // A digit typed into an empty prompt presses the button it names.
    const isStats = shown.isStats === true
    const runs = await read($, ticker)
    const bigNow = await read($, bigK)
    const staleNow = await read($, staleK)
    const said = isPeriod
      ? [
          'За сколько дней показать статистику?',
          'Свои дни: /token-chan days 45',
          'Считаю по журналам сессий на этом ноутбуке.',
        ]
      : isSettings
      ? [
          'Цифра меняет настройку, я её запоминаю.',
          `Ворчу «${strictness(bigNow)}»: о размере — от ${bigNow} тыс. токенов.`,
          'Строго 100 · обычно 150 · мягко 250 тыс.',
          `Своё число: /token-chan limit ${bigNow} ${staleNow}`,
        ]
      : isOffer
        ? [...shown.lines, 'Хочешь, сделаю агента на модели попроще?']
        : shown.lines
    // Her message: a ticker on the terminal, the most important line first;
    // off the terminal or after a fault the lines stand still.
    const say = () => {
      if (shown.isPhoto === true || e.surface !== 'terminal' || isFaulted) {
        return said.map(line => <Text color={look.pale}>{line}</Text>)
      }

      const { Client } = $.ui.resolve(e)

      return (
        <Client
          key={`ticker-${shown.shoutId ?? 0}-${runs}-${isSettings ? `set-${bigNow}` : onPage}`}
          module="./ticker.tsx"
          props={{ lines: said, mode: runs, main: look.main, pale: look.pale }}
          width={TEXT_COLUMNS}
          height={1}
        />
      )
    }
    // The menu, in the order of its digits: a digit typed into an empty prompt
    // presses the button it names.
    const menu: { key: string; label: string; face: string; ground: string; press: () => Promise<void> }[] = []

    // A setting pressed: kept in the store, and she stays to show it.
    const turn = (onto: 'main' | 'settings' | 'period') => async () => {
      await update($, page, () => onto)
      await touch($)
    }

    const session = async () => {
      try {
        await show($, stats(await $.session.usage(), await $.clock.now(), await limitsOf($), await read($, savedSession)))
      } catch (error) {
        // A failure is said aloud, never swallowed: the press must show.
        await show($, {
          mood: 'daily',
          anim: 'alarm',
          title: `${NAME} ♡ статистика не посчиталась`,
          lines: [String(error).slice(0, TEXT_COLUMNS * 2)],
        })
      }
    }
    const agent = {
      key: 'agent',
      label: 'Сделать агента для рутины',
      face: '♡ Агент',
      ground: look.main,
      press: async () => {
        await $.prompt.submit({ text: AGENT_PROMPT })
        await show($, knead('ура, делаем агента! Жамк~', ['Claude ищет рутину в проекте.', 'Список придёт в чат.']))
      },
    }

    if (isPeriod) {
      // The statistics' span: this session, or days counted from the journals.
      menu.push({ key: 'session', label: 'Эта сессия', face: 'Сессия', ground: look.main, press: session })

      for (const days of [7, 14, 30]) {
        menu.push({
          key: `days-${days}`,
          label: `За ${days} дней`,
          face: `${days} дн.`,
          ground: look.pale,
          press: () => showPeriod($, days),
        })
      }

      menu.push({
        key: 'saved',
        label: 'Сколько я сэкономила',
        face: '♡ Сэкономила',
        ground: look.main,
        press: () => showSavings($),
      })
      // Up to her message the person came from. Under a statistic that is
      // the message before it; with none (the statistic came from a command,
      // or she folded away since), «Назад» closes her.
      menu.push({
        key: 'back',
        label: 'Назад',
        face: '← Назад',
        ground: look.pale,
        press: async () => {
          if (shown.isStats !== true) {
            return turn('main')()
          }

          const home = homeNote

          if (home === null) {
            return show($, null)
          }

          await update($, note, () => home)
          await update($, page, () => 'main' as const)
          await touch($)
        },
      })
    } else if (isSettings) {
      menu.push({
        key: 'skin',
        label: 'Сменить скин',
        face: `Скин: ${look.name}`,
        ground: look.pale,
        press: async () => {
          const to: Skin =
            SKIN_ORDER[(SKIN_ORDER.indexOf(worn) + 1) % SKIN_ORDER.length] ?? 'neko'

          await $.store.set(SKIN_KEY, to)
          await update($, skin, () => to)
          await touch($)
        },
      })
      menu.push({
        key: 'size',
        label: 'Сменить размер',
        face: `Вид: ${isMini ? 'мини' : 'полный'}`,
        ground: look.pale,
        press: async () => {
          const to: Size = isMini ? 'full' : 'mini'

          await $.store.set(SIZE_KEY, to)
          await update($, size, () => to)
          await touch($)
        },
      })
      menu.push({
        key: 'ticker',
        label: 'Сменить бегущую строку',
        face: `Лента: ${runs === 'h' ? '→' : '↓'}`,
        ground: look.pale,
        press: async () => {
          const to: Ticker = runs === 'h' ? 'v' : 'h'

          await $.store.set(TICKER_KEY, to)
          await update($, ticker, () => to)
          await touch($)
        },
      })
      menu.push({
        key: 'limit',
        label: 'Сменить порог большой сессии',
        face: `Ворчу: ${strictness(bigNow)}`,
        ground: look.pale,
        press: async () => {
          // The next step up, and round to the first from the last.
          const to = BIG_STEPS.find(step => step > bigNow) ?? BIG_STEPS[0] ?? bigNow

          // The cold-cache trigger follows at about half.
          await setLimits($, to, Math.round(to / 2))
          await touch($)
        },
      })
      menu.push({
        key: 'map',
        label: 'Показывать карту меню',
        face: `Карта: ${isMapOn ? 'да' : 'нет'}`,
        ground: look.pale,
        press: async () => {
          const to = !isMapOn

          await $.store.set(MAP_KEY, to)
          await update($, mapOn, () => to)
          await touch($)
        },
      })
      menu.push({
        key: 'back',
        label: 'Назад',
        face: '← Назад',
        ground: look.main,
        press: turn('main'),
      })
    } else if (isStats && shown.act !== undefined) {
      // Her conclusion advises something: the menu is «now» or «not now».
      const act = shown.act

      menu.push({
        key: 'act',
        label: `Сделать сейчас: ${act.face}`,
        face: `✓ Сделать сейчас: ${act.face}`,
        ground: look.main,
        press: async () => {
          try {
            await show($, null)
            await $.command.run(
              act.args === undefined
                ? { command: act.command }
                : { command: act.command, args: act.args },
            )
          } catch (error) {
            await show($, {
              mood: 'daily',
              anim: 'alarm',
              title: `${NAME} ♡ не получилось, набери ${act.face} сам`,
              lines: [String(error).slice(0, TEXT_COLUMNS * 2)],
            })
          }
        },
      })
      menu.push({
        key: 'later',
        label: 'Не сейчас',
        face: '✕ Не сейчас',
        ground: look.pale,
        // «Not now» is heard: she waits her full pause before the next word.
        press: async () => {
          const pressedAt = await $.clock.now()

          await update($, bigAt, () => pressedAt)
          await show($, null)
        },
      })
      menu.push(agent)
      // Up one step, to the choice of the statistics, as on every page below.
      menu.push({ key: 'back', label: 'Назад', face: '← Назад', ground: look.pale, press: turn('period') })
    } else if (isStats) {
      // A statistic with nothing to advise: back up, or away.
      menu.push({ key: 'back', label: 'Назад', face: '← Назад', ground: look.pale, press: turn('period') })
      menu.push({ key: 'hide', label: 'Скрыть', face: '✕ Скрыть', ground: look.pale, press: () => show($, null) })
    } else {
      // On every message of hers the same three come first, so their digits
      // never move: 1 statistics, 2 settings, 3 hide. What the message itself
      // offers follows them.
      menu.push({
        key: 'stats',
        label: 'Статистика',
        face: '≡ Статистика →',
        ground: look.pale,
        press: turn('period'),
      })
      menu.push({
        key: 'settings',
        label: 'Настройки',
        face: '⚙ Настройки →',
        ground: look.pale,
        press: turn('settings'),
      })
      menu.push({
        key: 'hide',
        label: 'Скрыть',
        face: '✕ Скрыть',
        ground: look.pale,
        press: () => show($, null),
      })

      // Her warnings end in the act itself: one press compacts, now between
      // turns or as soon as Claude has answered.
      if (shown.mood === 'big' || shown.mood === 'stale') {
        menu.push({
          key: 'compact',
          label: 'Сжать разговор',
          face: '⇣ Сжать',
          ground: look.main,
          press: async () => {
            try {
              await show($, {
                mood: 'daily',
                anim: 'squish',
                tag: 'сжимаю',
                title: `${NAME} ♡ сжимаю разговор…`,
                lines: ['Сводка пишется, это может занять минуту.'],
              })

              if ((await compactNow($)) === 'queued') {
                await show($, {
                  mood: 'daily',
                  anim: 'paws',
                  tag: 'сожму после ответа',
                  title: `${NAME} ♡ сожму, как только Claude допишет ответ`,
                  lines: ['Сжимать можно только между ответами.'],
                })
              }
            } catch (error) {
              await show($, {
                mood: 'daily',
                anim: 'alarm',
                title: `${NAME} ♡ не получилось сжать, набери /compact сам`,
                lines: [String(error).slice(0, TEXT_COLUMNS * 2)],
              })
            }
          },
        })
      }

      if (isOffer) {
        menu.push(agent)
      }

      if (!isOffer) {
        menu.push({
          key: 'tip',
          label: 'Следующий совет',
          face: 'Совет →',
          ground: look.pale,
          press: async () => {
            await show($, await nextTip($))
          },
        })
      }

      // She cannot know that a long session is needed: the person says so,
      // and she keeps quiet about its size until the session ends.
      if (shown.mood === 'big') {
        menu.push({
          key: 'mute',
          label: 'Сессия нужна длинная, не напоминать',
          face: 'Так надо, молчи',
          ground: look.pale,
          press: async () => {
            const pressedAt = await $.clock.now()

            await update($, bigAt, () => pressedAt + MUTED_MS)
            await show($, null)
          },
        })
      }
    }

    const head = `── ♡ ${crumbsOf(here, shown) ?? label(shown)} `
    const keys = (
      <Box flexDirection="row">
        {menu.map((one, at) => (
          <Box key={one.key} flexDirection="row">
            <Button key={one.key} label={one.label} hotkey={String(at + 1)} plain onPress={one.press}>
              <Text bold color={look.ink} backgroundColor={one.ground}>
                {` ${one.face} `}
              </Text>
            </Button>
            <Text> </Text>
          </Box>
        ))}
      </Box>
    )
    const hint = (
      <Text dimColor color={look.pale}>
        {shown.hidesIn === undefined
          ? `↑ цифры 1–${menu.length} при пустой строке ввода`
          : `сворачиваюсь через ${shown.hidesIn}…`}
      </Text>
    )

    // Asked for, the statistics open whole, whatever her size: every figure
    // on a row of its own, the advice parted from the rest.
    const rows = isStats && !isSettings && !isPeriod ? (shown.table ?? []) : []
    const isOpen = rows.length > 0
    const wide = isOpen ? STATS_COLUMNS : TEXT_COLUMNS
    const part = () => (
      <Text dimColor color={look.main}>
        {'┄'.repeat(wide)}
      </Text>
    )
    // A row: a mark that blinks red where it is worth a look, the name, the
    // figure in bold, and after it in a quiet voice what the figure means.
    let drawn = 0
    const figure = (row: Row) => {
      drawn += 1

      const isMarked = row[2] === true
      const [value, ...meaning] = (row[1] ?? '').split(' — ')
      const isConclusion = row[0] === 'Вывод'
      const at = drawn
      // The mark blinks on the terminal; elsewhere it stands.
      const mark = () => {
        if (!isMarked || e.surface !== 'terminal' || isFaulted) {
          return (
            <Text bold color={RED}>
              {isMarked ? '!' : ' '}
            </Text>
          )
        }

        const { Client } = $.ui.resolve(e)

        return (
          <Client key={`alert-${at}`} module="./alert.tsx" props={{ color: RED }} width={1} height={1} />
        )
      }

      return (
        <Box key={`row-${drawn}`} flexDirection="row">
          {mark()}
          <Text bold color={isMarked ? RED : look.main}>
            {` ${(row[0] ?? '').padEnd(NAME_COLUMNS)}`}
          </Text>
          <Text dimColor color={look.main}>
            {'│ '}
          </Text>
          <Text bold color={isMarked ? RED : isConclusion ? look.main : look.pale}>
            {value ?? ''}
          </Text>
          {meaning.length > 0 && (
            <Text dimColor color={look.pale}>
              {` — ${meaning.join(' — ')}`}
            </Text>
          )}
        </Box>
      )
    }
    // The conclusion is the row named «Вывод» and whatever follows it.
    const concludedAt = rows.findIndex(row => row[0] === 'Вывод')
    const figures = concludedAt < 0 ? rows : rows.slice(0, concludedAt)
    const concluded = concludedAt < 0 ? [] : rows.slice(concludedAt)
    // «♡ Сэкономила»'s chart, above its table. Braille dots are plain text, so
    // the terminal, the desktop and VS Code draw it alike, in their monospaced
    // face, and a window too narrow cuts each row rather than breaking it; a
    // phone has no room for its width and keeps the table alone.
    const charted = isOpen && e.surface !== 'mobile' ? asChart(shown.chart) : undefined
    const plotted =
      charted === undefined
        ? []
        : drawChart(
            charted,
            { columns: STATS_COLUMNS, rows: CHART_ROWS },
            {
              spent: look.main,
              without: worn === 'theme' ? 'inactive' : CHART_GREY,
              gap: look.pale,
              axis: look.main,
              text: look.pale,
            },
          )
    const chartRows = plotted.map((cells, at) => (
      <Text key={`chart-${at}`} mono wrap="truncate-end">
        {cells.map((cell, index) => (
          <Text key={`chart-${at}-${index}`} color={cell.color} dimColor={cell.dim === true}>
            {cell.text}
          </Text>
        ))}
      </Text>
    ))

    // The menu's map, to the right of the band, while the person walks the
    // menu (not on her message itself), in the full version only, and only
    // where the window has room for it beside everything else: never cut.
    const menuColumns = menu.reduce((sum, one) => sum + one.face.length + 3, 0)
    const bandColumns = 3 + ART_COLUMNS + 2 + Math.max(wide, menuColumns, SHOUT_COLUMNS, shown.title.length)
    const mapRows = mapOf(here)
    const isMapped =
      isMapOn &&
      here !== 'home' &&
      !(isMini && !isOpen) &&
      e.surface !== 'mobile' &&
      (e.viewport?.columns ?? 0) >= bandColumns + MAP_GAP + widthOf(mapRows)
    const mapped = isMapped
      ? (
          <Box key="map" flexDirection="column">
            <Text> </Text>
            {mapRows.map((row, at) => (
              <Text key={`map-${at}`} mono wrap="truncate-end">
                {row.map((one, index) => (
                  <Text
                    key={`map-${at}-${index}`}
                    bold={one.tone === 'here'}
                    dimColor={one.tone === 'line' || one.tone === 'rest'}
                    color={one.tone === 'rest' ? look.pale : look.main}
                  >
                    {one.text}
                  </Text>
                ))}
              </Text>
            ))}
          </Box>
        )
      : null

    // The short version: she peeks over the edge beside five rows.
    if (isMini && !isOpen) {
      return (
        <Box flexDirection="row">
          <Text>{'   '}</Text>
          {draw()}
          <Text>{'  '}</Text>
          <Box flexDirection="column">
            <Text bold color={look.main}>
              {shown.title}
            </Text>
            {part()}
            {say()}
            {part()}
            {keys}
            {shown.hidesIn !== undefined && hint}
          </Box>
        </Box>
      )
    }

    return (
      <Box flexDirection="row">
        <Text>{'   '}</Text>
        {draw()}
        <Text>{'  '}</Text>
        <Box flexDirection="column">
          {call()}
          <Text dimColor color={look.main}>
            {head + '─'.repeat(Math.max(0, wide - head.length))}
          </Text>
          <Text bold color={look.main}>
            {shown.title}
          </Text>
          {part()}
          {!isOpen && say()}
          {chartRows}
          {chartRows.length > 0 && part()}
          {figures.map(row => figure(row))}
          {isOpen && figures.length > 0 && part()}
          {concluded.map(row => figure(row))}
          <Text dimColor color={look.main}>
            {'─'.repeat(wide)}
          </Text>
          {keys}
          {hint}
        </Box>
        {mapped !== null && <Text>{' '.repeat(MAP_GAP)}</Text>}
        {mapped}
      </Box>
    )
  })
}
