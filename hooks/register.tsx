import { atom, read, update } from 'claude-code'
import type {
  EngineInterface,
  Register,
  SessionCompacted,
  SessionCompactResult,
  SessionUsage,
  TurnUsage,
} from 'claude-code'

import type { Anim, Chart, Lang, Mood, Note, Saved, Size, Skin, Slept, Style, Ticker, View } from '../types'
import { asChart, drawChart } from './chart'
import { DEFAULT_LANG, LANGS, isLang, isVerdict, wordsOf, type Words } from './i18n'
import {
  FIRST,
  crumbsOf,
  isBranch,
  isNode,
  openOf,
  pageOf,
  rowsOf,
  stepOf,
  stepsToPage,
  upOf,
  wayTo,
  type Move,
  type Row as MapRow,
} from './map'
import { DAY_MS, VIEW_DAYS, amount, dayOf, isView, reach, viewNote, type Ledger } from './pages'
import { portrait, portraitSize } from './portrait'
import { canvasOf, stretchOf, styleFor, terminalOf, type Terminal } from './terminal'
import { cellOf, cellsOf, fitCells, padEndCells } from './width'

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
// Claude Code compacts a long conversation itself while the person is away
// (its idle compaction), shortly before the one-hour cache expires: from this
// size, unless CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS names another, never below
// the least it takes. Below that size she still does it herself.
const IDLE_COMPACT_TOKENS = 200 * K
const IDLE_COMPACT_LEAST_TOKENS = 100 * K
// An `auto` compaction that comes this long after the conversation's last
// request, with no turn running or asked for, is Claude Code's while the
// person is away; the one at its threshold comes inside a turn.
const AWAY_MS = 30 * MINUTE
// Where she leaves it to Claude Code she still watches: if by this long
// before the cache's end no compaction came (its own did not fire), she makes
// it herself. While another compaction runs then, she looks again this soon.
const LATE_MS = MINUTE
const LATE_RETRY_MS = 15 * K
// Before this version Claude Code compacts while the person is away only with
// its feature flags fetched; where the fetch is skipped (no telemetry, no
// nonessential traffic, a cloud provider) she does not count on it.
const FLAGS_FREE_VERSION = [2, 1, 314]
// Keeping the cache warm in place of compacting (`/token-chan warm`, off
// unless the person turns it on, as each ping is a paid request): while they
// are away on the one-hour cache with a conversation worth keeping, she sends
// the conversation a ping this long before the cache would go cold. Claude
// Code's own compaction comes about six minutes before the end, and a ping is
// a request that starts its wait again, so she comes well before it. Kept
// from Claude answering, an agent at work or a question waiting, the ping is
// tried again until this long before the end, and no later.
const PING_BEFORE_COLD_MS = 12 * MINUTE
const PING_LATEST_MS = 8 * MINUTE
// At most this many pings in a row; after the last, the pause is compacted as
// it would have been without them.
const MOST_PINGS = 3
// A press of «Сжать» while Claude answers waits for the turn's end and this.
const AFTER_TURN_MS = 2 * K
const BIG_REPEAT_MS = 45 * MINUTE
// «Так надо, молчи»: the heavy-session word is put off this far, past any
// session's end; the session's state, and the mute with it, ends with it.
const MUTED_MS = 365 * 24 * 60 * MINUTE
const MODEL_NOTE_REPEAT_MS = 30 * MINUTE
const TTL_MS = { '5m': 5 * MINUTE, '1h': 60 * MINUTE }
const DAY_KEY = 'cheatDay'
const PINK = '#ff7fc4'
const PALE = '#ffd0ea'
// The title is a plate: this ink on a pink ground.
const TITLE_INK = '#3a0d26'

const MODEL_NOTE = (k: number): string =>
  `Token-chan: the context is ~${k}k tokens and is re-read on every step. ` +
  'Delegate heavy reading (logs, large files, wide searches) to subagents, ' +
  'never read large files whole, batch tool calls. If the work is routine or ' +
  'recurring, suggest a cheaper model or a dedicated agent or bot to the owner.'

// What a press of «Сделать агента» asks Claude for is the person's prompt, so
// it is in her language: `agentPrompt` in i18n.ts.

// What every compaction's summary is told to keep, whoever starts it: the
// person's /compact (after their own words), Claude Code at its threshold or
// while the person is away (the summary it writes ahead of time included), or
// she herself.
const KEEP =
  'Token-chan asks the summary to keep: every decision the owner made and why; ' +
  'the absolute paths of files created or changed; open tasks and the very next step; ' +
  'what the owner asked to remember, to avoid or to confirm first; exact figures, ids, ' +
  'URLs and commands that worked. Drop tool output that was read but not used.'

// Her ping: a turn of the main conversation, so the API reads the cached
// conversation at the cheap price and the cache lives on for another hour.
// The model reads it framed as her message; it is asked for the shortest
// answer, so the ping adds a few dozen tokens to the conversation.
const PING =
  'Token-chan is keeping the prompt cache warm while the owner is away. ' +
  'There is no task: reply with the single word "ok" and use no tools.'

// A note an earlier version stored outlives a reload: the drawing reads every
// field of it with a fallback.
const note = atom({ plugin: 'token-chan', key: 'note' } as const, null)
const style = atom({ plugin: 'token-chan', key: 'style' } as const, 'fine')
// Kept in the session's state, so that a reload does not make her repeat it.
const bigAt = atom({ plugin: 'token-chan', key: 'bigAt' } as const, 0)
const ticker = atom({ plugin: 'token-chan', key: 'ticker' } as const, 'v')
const skin = atom({ plugin: 'token-chan', key: 'skin' } as const, 'neko')
const size = atom({ plugin: 'token-chan', key: 'size' } as const, 'full')
// Whether her band shows her menu, in place of her message; and the node of
// the menu the cursor is on, where it opens again.
const page = atom({ plugin: 'token-chan', key: 'page' } as const, 'main')
const cursor = atom({ plugin: 'token-chan', key: 'cursor' } as const, '')
// How her message runs outlives the session under this key of the store, and
// so do her skin and her size under theirs.
const TICKER_KEY = 'ticker'
const SKIN_KEY = 'skin'
const SIZE_KEY = 'size'
// The language she speaks, kept under this key: English unless the person
// picks Russian, Spanish, Japanese or Chinese (`/token-chan lang ja`, or the
// settings).
const lang = atom({ plugin: 'token-chan', key: 'lang' } as const, DEFAULT_LANG)
const LANG_KEY = 'lang'
// Her words in the language she speaks now.
const wordsNow = async ($: EngineInterface): Promise<Words> => wordsOf(await read($, lang))
// Her triggers, in thousands of tokens; the person may move them.
const bigK = atom({ plugin: 'token-chan', key: 'bigK' } as const, BIG_TOKENS / K)
const staleK = atom({ plugin: 'token-chan', key: 'staleK' } as const, STALE_TOKENS / K)
const BIG_KEY = 'bigK'
const STALE_KEY = 'staleK'
// Her own compaction before the cache goes cold: on unless the person says
// `/token-chan nocompact` in this session. What was done while the person
// was away, hers or Claude Code's, is kept to tell.
const autoCompact = atom({ plugin: 'token-chan', key: 'autoCompact' } as const, true)
const slept = atom({ plugin: 'token-chan', key: 'slept' } as const, null)
// Pings in place of compacting while the person is away: off unless they turn
// it on (`/token-chan warm`, or the settings); kept under this key.
const keepWarm = atom({ plugin: 'token-chan', key: 'keepWarm' } as const, false)
const WARM_KEY = 'warm'
// What the counted compactions saved, hers and Claude Code's while the person
// is away: this session's in its state, every day's in the store under this
// key, as a record by calendar day.
const NO_SAVING: Saved = { usd: 0, tokens: 0, count: 0 }
const savedSession = atom({ plugin: 'token-chan', key: 'savedSession' } as const, NO_SAVING)
const SAVED_KEY = 'savedDays'
// What the settings' digit steps the heavy-session trigger through.
const BIG_STEPS = [100, 150, 250]
// The steps by name, so that nobody has to think in thousands of tokens.
const strictness = (w: Words, big: number): string =>
  big <= 100
    ? w.strictness.strict
    : big <= 150
      ? w.strictness.normal
      : big <= 250
        ? w.strictness.soft
        : w.strictness.custom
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
// Their names are in i18n.ts, by language.
const SKINS: Record<Skin, { main: string; pale: string; ink: string }> = {
  neko: { main: PINK, pale: PALE, ink: TITLE_INK },
  term: { main: '#35ff6b', pale: '#9dffb5', ink: '#03200c' },
  sakura: { main: '#f4a7c8', pale: '#c9d2f5', ink: '#141a33' },
  cyber: { main: '#ff2bd6', pale: '#27f5ff', ink: '#0a0320' },
  // Theme keys: they follow the person's own Claude Code theme.
  theme: { main: 'claude', pale: 'text', ink: 'inverseText' },
}
// The order the settings' digit walks the skins in.
const SKIN_ORDER: Skin[] = ['neko', 'sakura', 'cyber', 'term', 'theme']
const isSkin = (word: unknown): word is Skin => SKIN_ORDER.includes(word as Skin)
// The message's width in cells, as ticker.tsx lays it out, and the rules'.
const TEXT_COLUMNS = 50
// She leaves by herself after this long, counting the last seconds aloud.
const SHOWN_MS = 15 * K
// The session's figures take longer to read.
const STATS_SHOWN_MS = 60 * K
// The statistics are drawn wider, and their names take this many cells.
const STATS_COLUMNS = 66
const NAME_COLUMNS = 9
// «♡ Экономия»'s chart: this many days unless `/token-chan chart 14` says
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
// The call's width in cells, as shout.tsx lays it out: the call word, a space
// and the greeting, counted in cells (width.ts), so a Japanese greeting has
// half the characters of an English one. What she calls out after «Семпай!»,
// one at random by the kind of note, is `shouts` in i18n.ts, with
// `fallbackShout` for a kind without any.
const SHOUT_COLUMNS = 48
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

// Words to read. Japanese and Chinese put no spaces between words: there two
// wide characters (width.ts) count as one word, about as long to read.
const wordsIn = (text: string): number => {
  let wide = 0
  const spaced = Array.from(text, char => {
    if (cellOf(char.codePointAt(0) ?? 0) !== 2) {
      return char
    }

    wide += 1

    return ' '
  }).join('')

  return spaced.split(/\s+/).filter(word => word !== '').length + wide / 2
}

const staysFor = (shown: Note): number => {
  const words = wordsIn([shown.title, ...shown.lines].join(' '))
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
  // Each step in the language she speaks when it comes.
  const steps: { fat: number; note: () => Promise<Note> | Note }[] = [
    { fat: 0, note: () => nextTip($) },
    { fat: 0.35, note: () => nextTip($) },
    { fat: 0.65, note: () => nextTip($) },
    { fat: 1, note: async () => big(await wordsNow($), 260, 26) },
    { fat: 1, note: async () => stale(await wordsNow($), 200, 135 * MINUTE) },
    {
      fat: 0,
      note: async () => {
        const w = await wordsNow($)

        return knead(w, w.tourEndTitle, w.tourEndLines)
      },
    },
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

  // The note is said in the language she speaks now, unless it already says
  // which (a note kept from before a reload); her call is picked in it.
  const said: Lang = shown.lang ?? (await read($, lang))
  const her = wordsOf(said)
  const calls =
    her.shouts[shown.isStats === true ? 'stats' : shown.anim === 'knead' ? 'knead' : shown.mood] ??
    her.shouts.daily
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
    lang: said,
    fat,
    // A note may bring a call of its own; the rest get one at random.
    shout: shown.shout ?? calls[Math.floor(Math.random() * calls.length)] ?? her.fallbackShout,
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

// The style outlives the session under this key of the store, once the
// person has chosen one; without it she draws as suits the terminal.
const STYLE_KEY = 'style'
// The size of the terminal's cells in pixels, where the terminal says it.
const CELL_PIXELS = { plugin: 'engine', key: 'cellPixels' } as const

// The terminal she is drawn in, from the marks it leaves in the environment:
// read once a load, as they do not change while she runs. A variable that
// cannot be read counts as unset.
let drawnIn: Terminal | undefined

async function terminalHere($: EngineInterface): Promise<Terminal> {
  if (drawnIn !== undefined) {
    return drawnIn
  }

  const unset = (): undefined => undefined

  drawnIn = terminalOf({
    TERM_PROGRAM: await $.env.get('TERM_PROGRAM').catch(unset),
    TERM: await $.env.get('TERM').catch(unset),
    WT_SESSION: await $.env.get('WT_SESSION').catch(unset),
    WEZTERM_PANE: await $.env.get('WEZTERM_PANE').catch(unset),
    ALACRITTY_LOG: await $.env.get('ALACRITTY_LOG').catch(unset),
    ALACRITTY_WINDOW_ID: await $.env.get('ALACRITTY_WINDOW_ID').catch(unset),
    KITTY_WINDOW_ID: await $.env.get('KITTY_WINDOW_ID').catch(unset),
    GHOSTTY_RESOURCES_DIR: await $.env.get('GHOSTTY_RESOURCES_DIR').catch(unset),
  })

  return drawnIn
}

// How she is drawn: as the person chose (`fine` or `blocks`, kept in the
// store; an earlier version kept one there only on such a word, so a kept one
// is still the person's), else as the terminal draws best.
async function styleHere($: EngineInterface): Promise<Style> {
  const kept = await $.store.get(STYLE_KEY)

  return kept === 'fine' || kept === 'blocks' ? kept : styleFor(await terminalHere($))
}

// Her tips, one at a time and in turn, each with an animation of its own;
// their words are `tips` in i18n.ts, in this order.
const TIP_ANIMS: Anim[] = ['hearts', 'squish', 'sleep', 'paws', 'sparks', 'kittens']
// Which tip comes next, kept across sessions.
const TIP_KEY = 'tipAt'

const tip = (w: Words, at: number): Note => {
  const place = ((at % TIP_ANIMS.length) + TIP_ANIMS.length) % TIP_ANIMS.length
  const one = w.tips[place] ?? w.tips[0]

  return {
    mood: 'daily',
    anim: TIP_ANIMS[place] ?? 'hearts',
    title: `${w.name} ♡ ${one?.title ?? ''}`,
    lines: one?.lines ?? [],
  }
}

// Neko mimi mode: her thanks for a thing done well, paws up and kneading.
const knead = (w: Words, title: string, lines: string[]): Note => ({
  mood: 'daily',
  anim: 'knead',
  title: `${w.name} ♡ ${title}`,
  lines,
})

// The next tip in turn, in the language she speaks; the place is kept in the
// store.
async function nextTip($: EngineInterface): Promise<Note> {
  const at = Number((await $.store.get(TIP_KEY)) ?? 0) || 0

  await $.store.set(TIP_KEY, (at + 1) % TIP_ANIMS.length)

  return tip(await wordsNow($), at)
}

const big = (w: Words, k: number, percent: number | undefined): Note => ({
  mood: 'big',
  anim: 'alarm',
  title: `${w.name} ♡ ${w.bigTitle(k, percent)}`,
  lines: [w.bigReread, w.nextStep],
})

const stale = (w: Words, k: number, idleMs: number | undefined): Note => {
  const minutes = idleMs === undefined ? 0 : Math.floor(idleMs / MINUTE)
  const pause = idleMs === undefined ? '' : w.stalePause(Math.floor(minutes / 60), minutes % 60)

  return {
    mood: 'stale',
    anim: 'sleep',
    title: `${w.name} ♡ ${w.staleTitle(pause)}`,
    lines: [w.staleRewrite(k), w.nextStep],
  }
}

// What she tells the person back from a pause: the conversation was
// compacted while they were away, by her or by Claude Code, and how much
// smaller it is. Claude Code says in the transcript that it did; she adds
// the sizes and that its saving is counted with hers. Her pings before it,
// if she sent any, close the note: what they cost.
const woke = (w: Words, away: Slept, pinged?: Pinged): Note => {
  const before = Math.round(away.before / K)
  const after = away.after === undefined ? undefined : Math.round(away.after / K)
  const pings = pinged === undefined ? [] : [w.wokePings(pinged.count, pinged.usd.toFixed(2))]

  if (away.by === 'claude') {
    return {
      mood: 'daily',
      anim: 'squish',
      tag: w.idleTag,
      shout: w.idleShout,
      title: `${w.name} ♡ ${w.idleTitle}`,
      lines: [w.wokeWas(before, after), w.idleCounted(w.buttons.saved.face), ...pings],
    }
  }

  return {
    mood: 'daily',
    anim: 'squish',
    tag: w.wokeTag,
    shout: w.wokeShout,
    title: `${w.name} ♡ ${w.wokeTitle}`,
    lines: [w.wokeWas(before, after), w.wokeWarm, w.wokeOff, ...pings],
  }
}

// Her pings while the person was away, as she tells of them: how many, and
// what they cost in dollars.
type Pinged = { count: number; usd: number }

// Back to a cache her pings kept warm: what they cost, what writing the
// conversation again would have cost, and what came of it. `counted`: the
// cache would have gone cold, the difference is in «♡ Экономия»; `moot`: it
// would have lived anyway; `lost`: it went cold all the same.
const warmed = (w: Words, pinged: Pinged, rewrite: number | undefined, came: 'counted' | 'moot' | 'lost'): Note => ({
  mood: 'daily',
  anim: 'hearts',
  tag: w.warmTag,
  shout: w.warmShout,
  title: `${w.name} ♡ ${w.warmTitle}`,
  lines: [
    w.warmPings(pinged.count, pinged.usd.toFixed(2)),
    ...(rewrite === undefined ? [] : [w.warmRewrite(rewrite.toFixed(2))]),
    came === 'counted' ? w.warmCounted(w.buttons.saved.face) : came === 'moot' ? w.warmMoot : w.warmLost,
  ],
})

// The session's figures and one piece of advice drawn from them. Her mood
// follows the figures, so a heavy session brings the agent offer with it.
const stats = (w: Words, usage: SessionUsage, now: number, limits: Limits, saved: Saved = NO_SAVING): Note => {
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
      w.rows.context,
      w.contextValue(k, percent === undefined ? undefined : Math.round(percent)),
      tokens >= BIG_TOKENS,
    ],
    [
      w.rows.session,
      w.sessionValue(
        Math.floor(minutes / 60),
        minutes % 60,
        usage.cost === undefined ? undefined : usage.cost.usd.toFixed(2),
      ),
    ],
  ]
  const warmFor =
    cache?.expiresAt === undefined ? 0 : Math.max(0, Math.floor((cache.expiresAt - now) / MINUTE))

  if (cache !== undefined) {
    table.push([w.rows.cache, isCold ? w.cacheCold : w.cacheWarm(warmFor), isCold])
  }

  table.push([w.rows.savings, savedLine(w, saved)])

  if (fiveHour !== undefined || sevenDay !== undefined) {
    table.push([
      w.rows.limits,
      [
        fiveHour === undefined ? '' : w.limitFiveHours(Math.round(fiveHour)),
        sevenDay === undefined ? '' : w.limitSevenDays(Math.round(sevenDay)),
      ]
        .filter(word => word !== '')
        .join(' · '),
      (fiveHour ?? 0) >= 80 || (sevenDay ?? 0) >= 80,
    ])
  }

  let mood: Mood = 'daily'
  let anim: Anim = 'sparks'
  let verdict = w.okVerdict
  let advice = w.okAdvice
  // What the menu's «сделать сейчас» runs; none when all is well.
  let act: Note['act']
  const COMPACT = { command: 'compact', face: '/compact' }

  if (isCold && tokens >= STALE_TOKENS) {
    mood = 'stale'
    anim = 'sleep'
    verdict = w.coldVerdict
    advice = w.compactAdvice
    act = COMPACT
  } else if (tokens >= BIG_TOKENS) {
    mood = 'big'
    anim = 'alarm'
    verdict = w.bigVerdict
    advice = w.compactAdvice
    act = COMPACT
  } else if ((fiveHour ?? 0) >= 80) {
    verdict = w.limitVerdict
    advice = w.limitAdvice
    act = { command: 'model', args: 'sonnet', face: '/model sonnet' }
  } else if (tokens >= MODEL_NOTE_TOKENS) {
    verdict = w.heavyVerdict
    advice = w.heavyAdvice
    act = COMPACT
  }

  return {
    mood,
    anim,
    title: `${w.name} ♡ ${verdict}`,
    // Off the terminal the lines stand in the table's place, in its order.
    lines: [...table.map(([name, text]) => `${name}: ${text}`), `${w.rows.verdict}: ${advice}`],
    // The figures, and under them what she makes of them.
    table:
      act?.command === 'compact'
        ? [
            ...table,
            [w.rows.verdict, advice],
            // A compaction drops detail: what matters is saved first.
            ['', w.compactLoses],
          ]
        : [...table, [w.rows.verdict, advice]],
    isStats: true,
    ...(act === undefined ? {} : { act }),
  }
}

// What the counted compactions saved, in one row's words: the figure, then
// after « — » what it is. Counted are hers and Claude Code's while the person
// is away, and her pings that kept the cache warm. The count's word («сжатие»,
// «сжатия», «сжатий») is i18n.ts's plural.
const savedLine = (w: Words, saved: Saved): string =>
  saved.count === 0 && !saved.pings
    ? w.savedNone
    : w.savedSome(saved.usd.toFixed(2), amount(w, saved.tokens), saved.count, saved.pings ?? 0)

// The pings' count is written only where there are some, so a record of
// compactions alone reads as it always did.
const plus = (a: Saved, b: Saved): Saved => {
  const pings = (a.pings ?? 0) + (b.pings ?? 0)

  return {
    usd: a.usd + b.usd,
    tokens: a.tokens + b.tokens,
    count: a.count + b.count,
    ...(pings === 0 ? {} : { pings }),
  }
}

// The store's record by day, every field read with a fallback.
const asDays = (raw: unknown): Record<string, Saved> => {
  const days: Record<string, Saved> = {}

  if (raw !== null && typeof raw === 'object') {
    for (const [day, one] of Object.entries(raw as Record<string, Partial<Saved>>)) {
      const pings = Number(one?.pings) || 0

      days[day] = {
        usd: Number(one?.usd) || 0,
        tokens: Number(one?.tokens) || 0,
        count: Number(one?.count) || 0,
        ...(pings === 0 ? {} : { pings }),
      }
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

// «♡ Экономия»: what compacting before the cache went cold saved, hers and
// Claude Code's, by span, and how it is counted; with a chart, it is drawn
// above the table.
const savingsNote = (w: Words, days: Record<string, Saved>, session: Saved, now: number, chart?: Chart): Note => {
  const all = Object.values(days).reduce(plus, NO_SAVING)
  const table: Row[] = [
    [w.rows.session, savedLine(w, session)],
    [w.rows.today, savedLine(w, lastDays(days, 1, now))],
    [w.rows.week, savedLine(w, lastDays(days, 7, now))],
    [w.rows.month, savedLine(w, lastDays(days, 30, now))],
    [w.rows.total, savedLine(w, all)],
    [w.rows.verdict, all.count > 0 ? w.savingsSome : all.pings ? w.savingsWarm : w.savingsNone],
    ['', w.savingsWhose],
    ['', w.savingsHow],
    ['', w.savingsPrices],
  ]

  return {
    mood: 'daily',
    anim: 'sparks',
    tag: w.savingsTag,
    title: `${w.name} ♡ ${w.savingsTitle(all.usd.toFixed(2))}`,
    lines: table.map(([name, text]) => (name === '' ? text : `${name}: ${text}`)),
    table,
    isStats: true,
    ...(chart === undefined ? {} : { chart }),
  }
}

// The last `asked` days as one table: what was spent, what of it for nothing
// (a cold cache written again), and what she makes of it.
const periodNote = (w: Words, ledger: Ledger, asked: number, now: number, saved: Record<string, Saved> = {}): Note => {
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
    [w.rows.tokens, w.tokensValue(amount(w, all), amount(w, sum.cacheRead))],
    ['', w.tokensSplit(amount(w, sum.cacheWrite), amount(w, sum.input), amount(w, sum.output))],
    [w.rows.money, w.moneyValue(sum.usd.toFixed(2))],
    [
      w.rows.wasted,
      sum.rewarms === 0
        ? w.wastedNone
        : w.wastedSome(sum.wasteUsd.toFixed(2), amount(w, sum.wasteTokens), sum.rewarms),
      sum.rewarms > 0,
    ],
  ]
  const water = ledger.water?.mlPer1kOutputTokens

  if (typeof water === 'number' && water > 0) {
    const litres = ((sum.output / K) * water) / K

    table.push([w.rows.water, w.waterValue(String(litres < 10 ? litres.toFixed(1) : Math.round(litres)))])
  }

  table.push([w.rows.savings, savedLine(w, lastDays(saved, days, now))])

  table.push([w.rows.verdict, sum.rewarms === 0 ? w.periodGood : w.periodAdvice])

  return {
    mood: 'daily',
    anim: sum.rewarms === 0 ? 'sparks' : 'squish',
    title: `${w.name} ♡ ${w.periodTitle(days, sum.usd.toFixed(2), sum.wasteUsd.toFixed(2))}`,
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
// ledger says was spent each day, and what the counted compactions saved. The
// days step by the calendar, not by 24 hours, so a change of the clocks
// neither repeats nor skips one; a day missing from either record counts 0.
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

// «♡ Экономия», from the menu, `/token-chan saved` or `/token-chan chart`:
// what is owed is kept first, so the figures include the last requests. The
// note shows at once, its chart's spending as the last scan of the journals
// left it; then the journals are scanned again, as for the days' statistics,
// and the chart is redrawn in place if the note is still shown.
async function showSavings($: EngineInterface, span = CHART_DAYS): Promise<void> {
  try {
    await keep($)

    const days = asDays(await $.store.get(SAVED_KEY))
    const now = await $.clock.now()
    const chart = chartOf(await ledgerIfAny($), days, now, span)

    await show($, savingsNote(await wordsNow($), days, await read($, savedSession), now, chart))
  } catch (error) {
    const w = await wordsNow($)

    await show($, {
      mood: 'daily',
      anim: 'alarm',
      title: `${w.name} ♡ ${w.savingsFailed}`,
      lines: [fitCells(String(error), TEXT_COLUMNS * 2)],
    })

    return
  }

  void freshChart($, shownCount, span)
}

// The scan for «♡ Экономия»'s chart, which can take a minute the first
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
// too): the longest name the model's id starts with, else the fallback. A
// cloud's prefix before `claude-` (`us.anthropic.`) is passed over.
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
  const bare = model === undefined || !model.includes('claude-') ? model : model.slice(model.indexOf('claude-'))
  const named = Object.keys(models)
    .filter(id => bare?.startsWith(id) === true)
    .sort((a, b) => b.length - a.length)[0]
  const id = named ?? prices?.fallback

  return id === undefined ? undefined : models[id]
}

// Statistics of several days: the journals are scanned again (fast when little
// changed), then the ledger is read. A scan that fails leaves the last ledger.
async function showPeriod($: EngineInterface, days: number): Promise<void> {
  const w = await wordsNow($)

  await show($, {
    mood: 'daily',
    anim: 'paws',
    title: `${w.name} ♡ ${w.periodCounting(days)}`,
    lines: w.periodCountingLines,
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

  // After the scan, in the language she speaks then.
  const after = await wordsNow($)

  try {
    const ledger = await readLedger($)

    await show($, periodNote(after, ledger, days, await $.clock.now(), asDays(await $.store.get(SAVED_KEY))))
  } catch (error) {
    await show($, {
      mood: 'daily',
      anim: 'alarm',
      title: `${after.name} ♡ ${after.periodFailed}`,
      lines: [after.periodNeeds, fitCells(String(error), TEXT_COLUMNS)],
    })
  }
}

// One of the journals' pages beside the days' money («Инструменты»,
// «Навыки», «Все сессии»), over the last `days` days: counted as the days'
// statistics are, the journals scanned again first (fast when little
// changed). A scan that fails leaves the last ledger; a ledger from before
// these pages makes a page that says there is nothing yet.
async function showView($: EngineInterface, view: View, days: number): Promise<void> {
  const w = await wordsNow($)

  await show($, {
    mood: 'daily',
    anim: 'paws',
    title: `${w.name} ♡ ${w.periodCounting(days)}`,
    lines: w.periodCountingLines,
    // Already the page for the menu: «← Назад» leads back to its node.
    isStats: true,
    period: days,
    view,
  })

  try {
    await $.process.run(['python', `${$.plugin.root}/tools/scan.py`])
  } catch {
    // No python, or no scanner: an older ledger may still answer.
  }

  // After the scan, in the language she speaks then.
  const after = await wordsNow($)

  try {
    await show($, viewNote(view, after, await readLedger($), days, await $.clock.now()))
  } catch (error) {
    await show($, {
      mood: 'daily',
      anim: 'alarm',
      title: `${after.name} ♡ ${after.periodFailed}`,
      lines: [after.periodNeeds, fitCells(String(error), TEXT_COLUMNS)],
    })
  }
}

// The word in the rule above what she says, in the note's language.
const label = (w: Words, shown: Note): string =>
  shown.tag !== undefined
    ? shown.tag
    : shown.period !== undefined
    ? w.labelDays(shown.period)
    : shown.isStats === true
    ? w.labelSession
    : shown.anim === 'knead'
      ? w.labelKnead
      : shown.mood === 'big'
        ? w.labelBig
        : shown.mood === 'stale'
          ? w.labelStale
          : w.labelDaily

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

// Compacting while the person is away. The one-hour cache still holds the
// conversation, and reading it from there is cheap; once it goes cold, the
// next message pays for all of it again. So shortly before the cache's end
// the conversation is compacted, and on their return she tells of it.
// Claude Code does this itself for a conversation past its threshold (its
// idle compaction): there she leaves it to Claude Code, keeps her list in the
// summary and counts what it saved. Where it will not (turned off, or a
// conversation between her 100k and its threshold), she compacts three
// minutes before the cache's end herself. Where she leaves it to Claude Code,
// a late timer a minute before the end makes it if Claude Code did not. The
// five-minute cache is left alone: a pause that short is no absence, and
// Claude Code waits for none. With pings on, she first keeps the cache warm.
let warmTimer: { cancel: () => void } | undefined
let lateTimer: { cancel: () => void } | undefined
let pingTimer: { cancel: () => void } | undefined
// How many compactions of the main conversation run now, whoever's, the
// summary Claude Code writes ahead of time included: hers waits for them.
let compacting = 0
// When she last compacted the conversation while the person was away.
let awayCompactAt = 0
// Her pings in a row since the person's last prompt, and what they kept: the
// cache's end before the first (when it would have gone cold), the
// conversation's size then, what they cost so far.
let pings = 0
let warmth: { coldAt: number; tokens: number; usd: number } | undefined
// Set from her ping's submit until its turn starts; then its turn's id, until
// it ends. A ping's turn is no turn of the person's.
let isPingAsked = false
let pingTurnId: string | undefined
// When the main conversation last ended a turn, and was last compacted: one
// compaction per pause, whoever made it.
let lastTurnAt = 0
let lastCompactAt = 0
// Whether a turn of the main conversation runs now, and when the person last
// sent it a prompt: an `auto` compaction then is Claude Code's at its
// threshold, not while they are away.
let isTurnOn = false
let askedAt = 0
// Set while her own compaction runs: `away` (nobody is there to knead for) or
// `press`; unset, a compaction is someone else's.
let ownCompact: 'away' | 'press' | undefined
// Where the session runs, from its start: Claude Code compacts while the
// person is away only where a person is at the prompt, and in VS Code and the
// desktop app only with its summaries written ahead of time.
let isPersonHere = true
let firstSurface: string | null = 'terminal'
// What Claude Code's last summary written ahead of time (`precompute`) cost:
// a compaction that reuses it reports no cost of its own.
let precomputed: SessionCompacted['usage']

// What compacting while the person is away saves, an estimate at API prices,
// hers and Claude Code's alike; her «Сжать» is counted the same way. After a
// compaction, each request of the main conversation reads `after` tokens where
// it would have read `before`. The first one writes the new conversation to
// the cache, where the old one would have been read, or, past `coldAt` (when
// the old cache would have gone cold), written again whole. Her own
// compaction's price is taken off at once: she chose to spend it. Claude
// Code's is taken off with that first request, when what it brought is known:
// a session nobody comes back to books none of it, as that compaction was
// Claude Code's to make, not hers. A compaction not counted ends the count.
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
  // Claude Code's compaction's price, until the first request books it.
  cost?: Saved
}
let episode: Episode | undefined
// The count is kept in the store under the session's id as well, so that her
// module loaded again (as after a compaction or an update) goes on with it and
// never books its first request twice. Read once, at the first turn.
const EPISODES_KEY = 'episodes'
let isEpisodeRead = false
// What she booked, newest last, for the question «where did this come from»:
// each compaction she counts, and each sum added to the day.
const LOG_KEY = 'savedLog'
const LOG_LENGTH = 80
// What the sum waiting in `owed` is made of.
const owedWhy = new Set<string>()

const sessionIdOf = async ($: EngineInterface): Promise<string> => {
  try {
    return (await $.session.id()) || '?'
  } catch {
    return '?'
  }
}

// Stored episodes older than two days are dropped: no session waits so long.
const asEpisodes = (raw: unknown, now: number): Record<string, Episode & { at: number }> => {
  const kept: Record<string, Episode & { at: number }> = {}

  if (raw !== null && typeof raw === 'object') {
    for (const [id, one] of Object.entries(raw as Record<string, Episode & { at: number }>)) {
      if (one !== null && typeof one === 'object' && now - (Number(one.at) || 0) < 2 * DAY_MS) {
        kept[id] = one
      }
    }
  }

  return kept
}

async function saveEpisode($: EngineInterface): Promise<void> {
  try {
    const id = await sessionIdOf($)
    const now = await $.clock.now()
    const all = asEpisodes(await $.store.get(EPISODES_KEY), now)

    if (episode === undefined) {
      delete all[id]
    } else {
      all[id] = { ...episode, at: now }
    }

    await $.store.set(EPISODES_KEY, all)
  } catch {
    // Kept in memory all the same.
  }
}

// The episode of this session, as the store kept it, once per load.
async function loadEpisode($: EngineInterface): Promise<void> {
  if (isEpisodeRead) {
    return
  }

  isEpisodeRead = true

  if (episode !== undefined) {
    return
  }

  try {
    const kept = asEpisodes(await $.store.get(EPISODES_KEY), await $.clock.now())[await sessionIdOf($)]

    if (kept?.price !== undefined) {
      const { at: _at, ...rest } = kept

      episode = rest
    }
  } catch {
    // Nothing kept: nothing to go on with.
  }
}

async function log($: EngineInterface, entry: Record<string, unknown>): Promise<void> {
  try {
    const raw = await $.store.get(LOG_KEY)
    const list = Array.isArray(raw) ? raw.slice(-(LOG_LENGTH - 1)) : []
    const at = new Date(await $.clock.now()).toISOString()

    list.push({ at, session: (await sessionIdOf($)).slice(0, 8), ...entry })
    await $.store.set(LOG_KEY, list)
  } catch {
    // The log never stands in her count's way.
  }
}

const cents = (usd: number): number => Math.round(usd * 10_000) / 10_000
// The model of the main conversation's last request: its prices count.
let lastModel: string | undefined
// What was saved since it was last kept.
let owed: Saved = NO_SAVING
const PER_MILLION = 1_000_000
// When the engine reports no usage of its own: a summary's length, and what
// a compacted conversation weighs (system prompt, tools, summary).
const SUMMARY_GUESS = 8 * K
const AFTER_GUESS = 30 * K
// What a ping writes to the cache when the engine reports nothing: the last
// answer, her ping and the reply.
const PING_GUESS = 500

// A counted compaction is done, hers or Claude Code's while the person is
// away: the count begins, and her own price is taken off at once.
async function credit(
  $: EngineInterface,
  done: SessionCompactResult,
  before: number,
  cache: SessionUsage['promptCache'],
  by: 'away' | 'press' | 'claude',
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

  const cost: Saved = { usd: -spentUsd, tokens: -spentTokens, count: 1 }

  episode = {
    before: was,
    after,
    price,
    write: cache?.ttl === '5m' ? price.cacheWrite5m : price.cacheWrite1h,
    ...(cache?.expiresAt === undefined ? {} : { coldAt: cache.expiresAt }),
    ...(by === 'claude' ? { cost } : {}),
  }
  await log($, {
    what: 'compaction',
    by,
    before: was,
    after,
    usd: cents(-spentUsd),
    tokens: -spentTokens,
    ...(by === 'claude' ? { booked: 'with the first request after' } : {}),
  })

  if (by !== 'claude') {
    owed = plus(owed, cost)
    owedWhy.add(by)
  }

  await saveEpisode($)
  await keep($)
}

// One request of the main conversation while a compaction counts. The first
// books what the compaction brought, and Claude Code's price with it.
async function accrue($: EngineInterface): Promise<void> {
  await loadEpisode($)

  if (episode === undefined) {
    return
  }

  const { before, after, price, write } = episode
  let usd = ((before - after) * price.cacheRead) / PER_MILLION

  owedWhy.add('requests')

  if (episode.isFirstDone !== true) {
    episode.isFirstDone = true
    usd = ((episode.isCold === true ? before * write : before * price.cacheRead) - after * write) / PER_MILLION

    if (episode.cost !== undefined) {
      owed = plus(owed, episode.cost)
      owedWhy.add('claude')
      delete episode.cost
    }

    await saveEpisode($)
  }

  owed = plus(owed, { usd, tokens: before - after, count: 0 })
}

// The count ends: someone else's compaction, not hers to count.
async function endEpisode($: EngineInterface): Promise<void> {
  if (episode === undefined) {
    return
  }

  episode = undefined
  await saveEpisode($)
}

// What was saved goes into the session's figure and the day's record.
async function keep($: EngineInterface): Promise<void> {
  if (owed.count === 0 && owed.usd === 0 && owed.tokens === 0 && !owed.pings) {
    return
  }

  const add = owed
  const why = [...owedWhy]

  owed = NO_SAVING
  owedWhy.clear()
  await update($, savedSession, was => plus(was, add))

  const day = dayOf(await $.clock.now())
  const days = asDays(await $.store.get(SAVED_KEY))

  days[day] = plus(days[day] ?? NO_SAVING, add)
  await $.store.set(SAVED_KEY, days)
  await log($, { what: 'booked', day, why, usd: cents(add.usd), tokens: add.tokens, count: add.count, ...(add.pings ? { pings: add.pings } : {}) })
}
// «Сжать» pressed while Claude answers: done once the turn has ended.
let isCompactQueued = false

const isIdle = async ($: EngineInterface): Promise<boolean> =>
  (await $.session.info()).state?.status === 'idle'

// A variable that turns something on or off, read as Claude Code reads it.
const isTruthy = (value: string | undefined): boolean =>
  ['1', 'true', 'yes', 'on'].includes((value ?? '').trim().toLowerCase())
// A setting turned off; absent, it is on, as in Claude Code.
const isOff = (value: unknown): boolean => value === false || String(value).trim().toLowerCase() === 'false'

// Whether Claude Code will compact this conversation itself while the person
// is away, by its own rules: a person at the prompt; auto-compaction on (no
// DISABLE_AUTO_COMPACT or DISABLE_COMPACT, `autoCompactEnabled` not false);
// `idleCompaction` not false; in VS Code and the desktop app,
// `precomputeCompactionEnabled` not false either; the conversation at its
// threshold. The one-hour cache is the caller's to check: hers needs it too.
// When the settings cannot be read, she does not count on it.
async function claudeCompactsIdle($: EngineInterface, tokens: number): Promise<boolean> {
  try {
    if (!isPersonHere || (await isFlagless($))) {
      return false
    }

    if (isTruthy(await $.env.get('DISABLE_AUTO_COMPACT')) || isTruthy(await $.env.get('DISABLE_COMPACT'))) {
      return false
    }

    if (
      isOff(await $.settings.read({ key: 'autoCompactEnabled' })) ||
      isOff(await $.settings.read({ key: 'idleCompaction' }))
    ) {
      return false
    }

    if (
      (firstSurface === 'vscode' || firstSurface === 'desktop') &&
      isOff(await $.settings.read({ key: 'precomputeCompactionEnabled' }))
    ) {
      return false
    }

    // A positive whole number; below the least it takes, the least.
    const named = (await $.env.get('CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS'))?.trim() ?? ''
    const threshold = /^\d+$/.test(named) ? Math.max(IDLE_COMPACT_LEAST_TOKENS, Number(named)) : IDLE_COMPACT_TOKENS

    return tokens >= threshold
  } catch {
    return false
  }
}

// Whether a version, as its numbers, comes before another.
const isBefore = (parts: number[], than: number[]): boolean => {
  for (const [at, part] of than.entries()) {
    const was = parts[at] ?? 0

    if (was !== part) {
      return was < part
    }
  }

  return false
}

// A version older than the one that needs no feature flags, where the flags
// are not fetched: then Claude Code does not compact while the person is
// away. A version that cannot be read or is not spelled as a release counts
// as new, and so does any where the flags are fetched.
async function isFlagless($: EngineInterface): Promise<boolean> {
  let base: string | undefined

  try {
    base = (await $.session.version()).base
  } catch {
    return false
  }

  const parts = (base ?? '').split(/[.-]/).slice(0, 3).map(Number)

  if (parts.length < 3 || parts.some(part => !Number.isInteger(part)) || !isBefore(parts, FLAGS_FREE_VERSION)) {
    return false
  }

  // Each name is read as written: the engine allows only the names it sees.
  const skipped = [
    await $.env.get('CLAUDE_CODE_DISABLE_FEATURE_FLAGS'),
    await $.env.get('DISABLE_GROWTHBOOK'),
    await $.env.get('DISABLE_TELEMETRY'),
    await $.env.get('DO_NOT_TRACK'),
    await $.env.get('CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC'),
    await $.env.get('CLAUDE_CODE_USE_BEDROCK'),
    await $.env.get('CLAUDE_CODE_USE_VERTEX'),
    await $.env.get('CLAUDE_CODE_USE_FOUNDRY'),
    await $.env.get('CLAUDE_CODE_USE_ANTHROPIC_AWS'),
    await $.env.get('CLAUDE_CODE_USE_MANTLE'),
  ]

  return skipped.some(isTruthy)
}

// An `auto` compaction of the main conversation, about to run: Claude Code's
// while the person is away, or the one at its threshold? Away: no turn runs
// or was asked for since the last, and the last request on the one-hour cache
// was half an hour back or more. What it may save is read now, before it runs.
async function awayOf($: EngineInterface): Promise<{ tokens: number; cache: SessionUsage['promptCache'] } | undefined> {
  if (isTurnOn || askedAt > lastTurnAt) {
    return undefined
  }

  const usage = await $.session.usage()
  const cache = usage.promptCache

  if (cache?.ttl !== '1h' || cache.expiresAt === undefined) {
    return undefined
  }

  const lastRequestAt = cache.expiresAt - TTL_MS['1h']

  return (await $.clock.now()) - lastRequestAt >= AWAY_MS ? { tokens: usage.context.tokens ?? 0, cache } : undefined
}

// A timer dropped, if one is set; what is left in its place is none.
const stop = (timer: { cancel: () => void } | undefined): undefined => {
  timer?.cancel()

  return undefined
}

// Sets her timers for the cache's current end; any older ones are dropped.
// With pings on, a ping first. Then her compaction three minutes before the
// end, or, where Claude Code will compact while the person is away, the late
// one a minute before it, in case it did not.
async function arm($: EngineInterface): Promise<void> {
  warmTimer = stop(warmTimer)
  lateTimer = stop(lateTimer)
  pingTimer = stop(pingTimer)

  const isCompacting = await read($, autoCompact)
  const isWarming = await read($, keepWarm)

  if (!isCompacting && !isWarming) {
    return
  }

  const usage = await $.session.usage()
  const cache = usage.promptCache
  const tokens = usage.context.tokens ?? 0

  if (
    cache === undefined ||
    !cache.isWarm ||
    cache.ttl !== '1h' ||
    cache.expiresAt === undefined ||
    tokens < AUTO_COMPACT_TOKENS
  ) {
    return
  }

  const left = cache.expiresAt - (await $.clock.now())

  if (isWarming && isPersonHere && pings < MOST_PINGS && left > PING_BEFORE_COLD_MS) {
    pingTimer = $.clock.after(left - PING_BEFORE_COLD_MS, () => {
      void ping($)
    })
  }

  if (!isCompacting) {
    return
  }

  if (await claudeCompactsIdle($, tokens)) {
    if (left > LATE_MS) {
      lateTimer = $.clock.after(left - LATE_MS, () => {
        void late($)
      })
    }

    return
  }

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

    // Claude Code compacts it itself now (a setting may have moved): her late
    // timer stands in for this one.
    if (await claudeCompactsIdle($, tokens)) {
      await arm($)

      return
    }

    await compactAway($, tokens, cache, now)
  } catch {
    // A compaction that failed leaves the conversation as it was.
  }
}

// Where she left it to Claude Code: a minute before the cache's end and no
// compaction in this pause, so its own did not fire. She makes it, unless
// a compaction runs this moment (Claude Code's may be under way): then she
// looks again shortly, while the cache lives. One compaction per pause.
async function late($: EngineInterface): Promise<void> {
  lateTimer = undefined

  try {
    if (!(await read($, autoCompact)) || lastCompactAt > lastTurnAt) {
      return
    }

    const usage = await $.session.usage()
    const cache = usage.promptCache
    const now = await $.clock.now()

    if (cache?.expiresAt !== undefined && cache.expiresAt - now > LATE_MS + MINUTE) {
      await arm($)

      return
    }

    const tokens = usage.context.tokens ?? 0

    if (cache === undefined || !cache.isWarm || tokens < AUTO_COMPACT_TOKENS) {
      return
    }

    if (compacting > 0 || isTurnOn || !(await isIdle($))) {
      lateTimer = $.clock.after(LATE_RETRY_MS, () => {
        void late($)
      })

      return
    }

    await compactAway($, tokens, cache, now)
  } catch {
    // A compaction that failed leaves the conversation as it was.
  }
}

// Her compaction while the person is away: counted, and told of on return.
async function compactAway(
  $: EngineInterface,
  tokens: number,
  cache: SessionUsage['promptCache'],
  now: number,
): Promise<void> {
  ownCompact = 'away'

  try {
    const done = await $.session.compact({ instructions: KEEP })

    await credit($, done, tokens, cache, 'away')

    if (done.skip === undefined) {
      lastCompactAt = await $.clock.now()
      awayCompactAt = lastCompactAt

      const away: Slept = { before: done.tokensBefore ?? tokens, at: now }

      if (done.tokensAfter !== undefined) {
        away.after = done.tokensAfter
      }

      await update($, slept, () => away)
    }
  } finally {
    ownCompact = undefined
  }
}

// A ping keeps the cache warm: sent only while the person is away on the
// one-hour cache with a conversation worth keeping, nothing compacted in this
// pause, and nobody busy; if Claude answers, an agent works or a question
// waits, she tries again shortly, until it would come too close to Claude
// Code's own compaction. Every value is read again, as it may have moved.
async function ping($: EngineInterface): Promise<void> {
  pingTimer = undefined

  try {
    if (
      !(await read($, keepWarm)) ||
      !isPersonHere ||
      pings >= MOST_PINGS ||
      lastCompactAt > lastTurnAt ||
      askedAt > lastTurnAt ||
      isPingAsked ||
      pingTurnId !== undefined
    ) {
      return
    }

    const usage = await $.session.usage()
    const cache = usage.promptCache
    const now = await $.clock.now()

    if (cache?.expiresAt !== undefined && cache.expiresAt - now > PING_BEFORE_COLD_MS + MINUTE) {
      await arm($)

      return
    }

    const tokens = usage.context.tokens ?? 0

    if (
      cache === undefined ||
      !cache.isWarm ||
      cache.ttl !== '1h' ||
      cache.expiresAt === undefined ||
      tokens < AUTO_COMPACT_TOKENS
    ) {
      return
    }

    if (compacting > 0 || isTurnOn || !(await isIdle($))) {
      if (cache.expiresAt - now > PING_LATEST_MS + LATE_RETRY_MS) {
        pingTimer = $.clock.after(LATE_RETRY_MS, () => {
          void ping($)
        })
      }

      return
    }

    warmth ??= { coldAt: cache.expiresAt, tokens, usd: 0 }
    pings += 1
    isPingAsked = true

    const sent = await $.prompt.submit({ text: PING })

    if (sent.drop !== undefined) {
      unping()
    }
  } catch {
    unping()
  }
}

// A ping that did not go out: as if never sent.
function unping(): void {
  if (!isPingAsked) {
    return
  }

  isPingAsked = false
  pings = Math.max(0, pings - 1)

  if (pings === 0) {
    warmth = undefined
  }
}

// What a ping cost, as the API reported it, or a guess when it did not: the
// conversation read from the cache, the little written to it, the reply. It
// is taken off at once, so a ping nobody came back after is pure cost.
async function spendPing($: EngineInterface, used: TurnUsage | undefined): Promise<void> {
  const price = await priceOf($, used?.model ?? lastModel)
  const tokens = warmth?.tokens ?? 0
  let spentTokens = tokens + PING_GUESS
  let spentUsd = price === undefined ? 0 : (tokens * price.cacheRead + PING_GUESS * price.cacheWrite1h) / PER_MILLION

  if (used !== undefined) {
    const written = used.cache_creation_input_tokens
    // The cache's writes by lifetime where the engine says; the rest is the
    // one-hour cache's, as a ping is sent on no other.
    const short = Math.min(written, used.ephemeral_5m_input_tokens ?? 0)

    spentTokens = used.input_tokens + used.output_tokens + used.cache_read_input_tokens + written
    spentUsd =
      price === undefined
        ? 0
        : (used.input_tokens * price.input +
            used.output_tokens * price.output +
            used.cache_read_input_tokens * price.cacheRead +
            short * price.cacheWrite5m +
            (written - short) * price.cacheWrite1h) /
          PER_MILLION
  }

  owed = plus(owed, { usd: -spentUsd, tokens: -spentTokens, count: 0, pings: 1 })
  owedWhy.add('ping')

  if (warmth !== undefined) {
    warmth.usd += spentUsd
  }
}

// The person is back after her pings, and nothing was compacted: was the
// cache kept? If it would have gone cold by now and is warm, the pings saved
// writing the conversation again, less reading it: that goes to «♡ Экономия»,
// where the pings' cost already is.
async function welcomeWarm(
  $: EngineInterface,
  w: Words,
  kept: NonNullable<typeof warmth>,
  count: number,
  cache: SessionUsage['promptCache'],
  now: number,
): Promise<Note> {
  const price = await priceOf($, lastModel)
  const rewrite = price === undefined ? undefined : (kept.tokens * price.cacheWrite1h) / PER_MILLION
  const pinged = { count, usd: kept.usd }

  if (cache === undefined || !cache.isWarm) {
    return warmed(w, pinged, rewrite, 'lost')
  }

  if (now < kept.coldAt) {
    return warmed(w, pinged, rewrite, 'moot')
  }

  if (price !== undefined) {
    owed = plus(owed, { usd: (kept.tokens * (price.cacheWrite1h - price.cacheRead)) / PER_MILLION, tokens: 0, count: 0 })
    owedWhy.add('warm')
    await keep($)
  }

  return warmed(w, pinged, rewrite, 'counted')
}

// Pings and their timer end with the person's prompt, or a new session; so
// does a ping asked for whose turn never started.
function forgetPings(): void {
  pings = 0
  warmth = undefined
  isPingAsked = false
  pingTimer = stop(pingTimer)
}

// A compaction for a press of «Сжать», counted like the others.
async function pressCompact($: EngineInterface): Promise<void> {
  const usage = await $.session.usage()

  ownCompact = 'press'

  try {
    const done = await $.session.compact({ instructions: KEEP })

    await credit($, done, usage.context.tokens ?? 0, usage.promptCache, 'press')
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
    const w = await wordsNow($)

    await show($, {
      mood: 'daily',
      anim: 'alarm',
      title: `${w.name} ♡ ${w.compactFailed}`,
      lines: [fitCells(String(error), TEXT_COLUMNS * 2)],
    })
  }
}

// Pings on or off, from the command or the settings: kept, and the timers
// set again for it.
async function setWarm($: EngineInterface, isOn: boolean): Promise<void> {
  await $.store.set(WARM_KEY, isOn)
  await update($, keepWarm, () => isOn)

  try {
    await arm($)
  } catch {
    pingTimer = stop(pingTimer)
  }
}

// Her menu, walked. It is drawn in place of her message (map.ts holds its
// tree): «≡ Menu», or the digit 1 in an empty prompt, opens it at the node the
// person left it on. A click presses a node; the keys walk it. The engine hands
// a band the keyboard only when the person clicks into it or presses ctrl+x
// tab, so the keys are heard both there and at the prompt while it is empty
// (`ui.key`, in `register`); the cursor is hers, marked «◀», and where the band
// holds the keys the engine's focus ring is moved onto the same node.

// The band as the terminal last drew it: whether it showed her menu, a page
// of statistics or neither, and whether Claude was answering. The keys are
// taken only while the menu or a page is on screen.
let seen: { at: 'menu' | 'page' | 'none'; isWorking: boolean } = { at: 'none', isWorking: false }
// The band's one id, which its focus ring is asked by.
let bandId = ''

// The node the cursor is on; none yet, or one an older version kept that the
// menu no longer has, is its first node.
async function cursorNow($: EngineInterface): Promise<string> {
  const kept = await read($, cursor)

  return isNode(kept) ? kept : FIRST
}

// The band's focus ring onto an element of hers, where the band holds the
// keys; while the prompt holds them the engine says no, and «◀» alone marks
// the cursor. Nothing waits on it.
function ringTo($: EngineInterface, key: string): void {
  if (bandId !== '') {
    void $.ui.focus({ requestId: bandId, key }).catch(() => undefined)
  }
}

// The cursor onto a node, and she stays her full time again from now.
async function moveTo($: EngineInterface, id: string): Promise<void> {
  await update($, cursor, () => id)
  await touch($)
  ringTo($, id)
}

// The menu opens in place of her message, where the person left it.
async function openMenu($: EngineInterface): Promise<void> {
  await update($, page, () => 'menu' as const)
  await moveTo($, await cursorNow($))
}

// Out of the menu, back to her message. A statistic with no message of hers
// behind it (a command opened it) has none to go back to: she folds away.
async function leaveMenu($: EngineInterface): Promise<void> {
  if ((await read($, note))?.isStats === true) {
    await show($, null)

    return
  }

  await update($, page, () => 'main' as const)
  await touch($)
  ringTo($, 'menu')
}

// From a page of statistics back to the menu, the cursor on that page's node
// (a span no node has, `/token-chan days 45`, leaves it where it was), and
// her message before the page behind the menu again.
async function backToMenu($: EngineInterface): Promise<void> {
  const shown = await read($, note)
  const at = shown === null ? undefined : pageOf(shown)
  const home = homeNote

  if (home !== null) {
    await update($, note, () => home)
  }

  await update($, page, () => 'menu' as const)
  await moveTo($, at !== undefined && isNode(at) ? at : await cursorNow($))
}

// Her session's statistics, as «Session» shows them.
async function showSession($: EngineInterface): Promise<void> {
  const w = await wordsNow($)

  try {
    await show($, stats(w, await $.session.usage(), await $.clock.now(), await limitsOf($), await read($, savedSession)))
  } catch (error) {
    // A failure is said aloud, never swallowed: the press must show.
    await show($, {
      mood: 'daily',
      anim: 'alarm',
      title: `${w.name} ♡ ${w.statsFailed}`,
      lines: [fitCells(String(error), TEXT_COLUMNS * 2)],
    })
  }
}

// A setting stepped to its next value in place, by a click or Enter on its
// node: kept in the store, and the node shows the new value at once. False
// for a node that is no setting.
async function stepSetting($: EngineInterface, id: string): Promise<boolean> {
  if (id === 'skin') {
    const worn = await read($, skin)
    const to: Skin = SKIN_ORDER[(SKIN_ORDER.indexOf(worn) + 1) % SKIN_ORDER.length] ?? 'neko'

    await $.store.set(SKIN_KEY, to)
    await update($, skin, () => to)
  } else if (id === 'size') {
    const to: Size = (await read($, size)) === 'mini' ? 'full' : 'mini'

    await $.store.set(SIZE_KEY, to)
    await update($, size, () => to)
  } else if (id === 'ticker') {
    const to: Ticker = (await read($, ticker)) === 'h' ? 'v' : 'h'

    await $.store.set(TICKER_KEY, to)
    await update($, ticker, () => to)
  } else if (id === 'limit') {
    const big = await read($, bigK)
    // The next step up, and round to the first from the last.
    const to = BIG_STEPS.find(step => step > big) ?? BIG_STEPS[0] ?? big

    // The cold-cache trigger follows at about half.
    await setLimits($, to, Math.round(to / 2))
  } else if (id === 'lang') {
    // Her language, in turn: English, Russian, Spanish, Japanese, Chinese.
    // What she has said stays as said; the menu and whatever she says next
    // follow at once.
    const speaks = await read($, lang)
    const to: Lang = LANGS[(LANGS.indexOf(speaks) + 1) % LANGS.length] ?? DEFAULT_LANG

    await $.store.set(LANG_KEY, to)
    await update($, lang, () => to)
  } else if (id === 'warm') {
    // While the person is away: pings that keep the cache warm, or the
    // compaction as before.
    await setWarm($, !(await read($, keepWarm)))
  } else {
    return false
  }

  return true
}

// The span of days a node of the days' statistics names (`days-7`), else 0.
const daysIn = (id: string): number => Number(/^days-(\d+)$/.exec(id)?.[1] ?? 0)

// A node pressed, by a click or by Enter: a folded branch opens onto its first
// leaf and the open one folds; a setting steps; a page of statistics shows in
// place of the menu; «× Hide» hides her. A new page is a node in map.ts, its
// words in i18n.ts and its line here.
async function pressNode($: EngineInterface, id: string): Promise<void> {
  if (isBranch(id)) {
    await moveTo($, wayTo(await cursorNow($)).includes(id) ? id : openOf(id))

    return
  }

  if (await stepSetting($, id)) {
    await moveTo($, id)

    return
  }

  // A page or an act: the cursor stays on its node, for the way back.
  await update($, cursor, () => id)

  if (daysIn(id) > 0) {
    await showPeriod($, daysIn(id))
  } else if (id === 'session') {
    await showSession($)
  } else if (id === 'saved') {
    await showSavings($)
  } else if (isView(id)) {
    await showView($, id, VIEW_DAYS)
  } else if (id === 'hide') {
    await show($, null)
  }
}

// A key, or its part of the map's last row pressed. On the menu ↑ and ↓ walk
// the cursor's row, Enter presses its node, Esc and ← go up a level and from
// the top out of the menu; on a page of statistics Esc and ← go back to it.
async function walk($: EngineInterface, move: Move): Promise<void> {
  if ((await read($, page)) !== 'menu') {
    if (move === 'back' && (await read($, note))?.isStats === true) {
      await backToMenu($)
    }

    return
  }

  const at = await cursorNow($)

  if (move === 'open') {
    await pressNode($, at)
  } else if (move === 'back') {
    const up = upOf(at)

    await (up === undefined ? leaveMenu($) : moveTo($, up))
  } else {
    await moveTo($, stepOf(at, move === 'up' ? -1 : 1))
  }
}

// What each key does on the menu.
const MOVES: Record<string, Move> = { up: 'up', down: 'down', return: 'open', left: 'back', escape: 'back' }
// The keys walk one after another, each from where the last one left it.
let walking: Promise<void> = Promise.resolve()

export const register: Register = on => {
  let lastModelNoteAt = 0
  // A drawing that failed is not asked for again: she speaks in plain lines.
  let isFaulted = false

  on('session.start', async ($, e, next) => {
    // Whether Claude Code may compact while the person is away depends on it.
    isPersonHere = e.isInteractive
    firstSurface = e.surface

    // Her language first: the command's line is written in it.
    const keptLang = await $.store.get(LANG_KEY)

    if (isLang(keptLang)) {
      await update($, lang, () => keptLang)
    }

    await $.command.register({
      name: 'token-chan',
      description: (await wordsNow($)).description,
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

    if ((await $.store.get(WARM_KEY)) === true) {
      await update($, keepWarm, () => true)
    }

    forgetPings()
    pingTurnId = undefined

    if ((await $.store.get(TICKER_KEY)) === 'h') {
      await update($, ticker, () => 'h' as const)
    }

    const drawnAs = await styleHere($)

    await update($, style, () => drawnAs)

    const kept = await read($, note)

    if (kept !== null) {
      await show($, kept)
    }

    return next(e)
  })

  on('command.run', { command: 'token-chan' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    // Her answer is in the language she speaks; a switch answers in the new one.
    const w = await wordsNow($)

    if (arg === 'hide') {
      await show($, null)

      return { text: w.replyHide, isTextDisplayOnly: true }
    }

    if (arg === 'saved') {
      await showSavings($)

      return { text: w.replySaved, isTextDisplayOnly: true }
    }

    // `chart` or `chart 14`: «♡ Экономия», its chart over that many days.
    if (arg === 'chart' || arg.startsWith('chart ')) {
      const asked = Math.round(Number(arg.split(/\s+/)[1]))
      const span = asked >= CHART_MIN_DAYS && asked <= CHART_MAX_DAYS ? asked : CHART_DAYS

      await showSavings($, span)

      return { text: w.replyChart(span), isTextDisplayOnly: true }
    }

    // Her own compaction before the cache goes cold, for this session.
    if (arg === 'nocompact' || arg === 'autocompact') {
      const isOn = arg === 'autocompact'

      await update($, autoCompact, () => isOn)

      try {
        await arm($)
      } catch {
        // Without the figures there is no timer; the next measure sets it.
        warmTimer = stop(warmTimer)
        lateTimer = stop(lateTimer)
      }

      return {
        text: isOn ? w.replyAutoOn(AUTO_COMPACT_TOKENS / K) : w.replyAutoOff,
        isTextDisplayOnly: true,
      }
    }

    // Pings that keep the cache warm while the person is away, in place of
    // compacting; kept in the store, off unless turned on.
    if (arg === 'warm' || arg === 'nowarm') {
      await setWarm($, arg === 'warm')

      return {
        text: arg === 'warm' ? w.replyWarmOn(PING_BEFORE_COLD_MS / MINUTE, MOST_PINGS) : w.replyWarmOff,
        isTextDisplayOnly: true,
      }
    }

    if (arg === 'nyan') {
      await show($, knead(w, w.nyanTitle, w.nyanLines))

      return { text: w.replyNyan, isTextDisplayOnly: true }
    }

    // `lang ru`: the language she speaks, kept across sessions. Without one
    // she says which she speaks and which there are.
    if (arg === 'lang' || arg.startsWith('lang ')) {
      const asked = arg.split(/\s+/)[1]

      if (!isLang(asked)) {
        return { text: w.replyLangAsk, isTextDisplayOnly: true }
      }

      await $.store.set(LANG_KEY, asked)
      await update($, lang, () => asked)

      if ((await read($, note)) === null) {
        await show($, await nextTip($))
      } else {
        await touch($)
      }

      return { text: wordsOf(asked).replyLangSet, isTextDisplayOnly: true }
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
          text: w.replyLimitAsk(await read($, bigK), await read($, staleK), LIMIT_MIN_K, LIMIT_MAX_K),
          isTextDisplayOnly: true,
        }
      }

      await setLimits($, big, stale ?? (await read($, staleK)))

      return {
        text: w.replyLimitSet(big, await read($, staleK)),
        isTextDisplayOnly: true,
      }
    }

    if (arg === 'tour') {
      void tour($)

      return {
        text: w.replyTour,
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
        text: shownFat === undefined ? w.replyFatOff : w.replyFat(asked),
        isTextDisplayOnly: true,
      }
    }

    if (arg === 'agent') {
      await $.prompt.submit({ text: w.agentPrompt })

      return { text: w.replyAgent, isTextDisplayOnly: true }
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
          text: most === 0 ? w.replyDaysAsk : w.replyDaysAskMost(most),
          isTextDisplayOnly: true,
        }
      }

      void showPeriod($, asked)

      return { text: w.replyDays(asked), isTextDisplayOnly: true }
    }

    // `tools`, `skills`, `sessions`, and `tools 7`: the journals' pages,
    // over 30 days or the days asked.
    const [word, number] = arg.split(/\s+/)

    if (isView(word)) {
      const asked = Math.round(Number(number))
      const days = asked >= 1 ? asked : VIEW_DAYS

      void showView($, word, days)

      return { text: w.replyDays(days), isTextDisplayOnly: true }
    }

    if (arg === 'stats') {
      await show($, stats(w, await $.session.usage(), await $.clock.now(), await limitsOf($), await read($, savedSession)))

      return { text: w.replyStats, isTextDisplayOnly: true }
    }

    // Her menu, opened as «≡ Menu» opens it: over what she shows, or her next
    // tip, where the person left it; `settings` opens it on the settings.
    if (arg === 'menu' || arg === 'settings') {
      const shown = await read($, note)

      if (shown === null || shown.isPhoto === true) {
        await show($, await nextTip($))
      }

      if (arg === 'settings') {
        await update($, cursor, () => openOf('settings'))
      }

      await openMenu($)

      return { text: w.replyMenu, isTextDisplayOnly: true }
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

      return { text: w.replyWorn(arg), isTextDisplayOnly: true }
    }

    if (arg === 'v' || arg === 'h') {
      const runs: Ticker = arg

      await $.store.set(TICKER_KEY, runs)
      await update($, ticker, () => runs)

      if ((await read($, note)) === null) {
        await show($, await nextTip($))
      }

      return {
        text: runs === 'v' ? w.replyTickerV : w.replyTickerH,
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
        text: arg === 'fine' ? w.replyFine : w.replyBlocks,
        isTextDisplayOnly: true,
      }
    }

    // `auto`: the person's choice forgotten, she draws as suits the terminal.
    if (arg === 'auto') {
      await $.store.delete(STYLE_KEY)

      const drawnAs = await styleHere($)

      await update($, style, () => drawnAs)

      if ((await read($, note)) === null) {
        await show($, await nextTip($))
      }

      return { text: w.replyStyleAuto(drawnAs === 'fine'), isTextDisplayOnly: true }
    }

    if (arg === 'photo') {
      await update($, note, () => ({
        mood: 'daily' as const,
        anim: 'hearts' as const,
        title: `${w.name} ♡ ${w.photoTitle}`,
        lines: w.photoLines,
        isPhoto: true as const,
        lang: w.code,
      }))

      return { text: w.replyPhoto, isTextDisplayOnly: true }
    }

    const usage = await $.session.usage()
    const k = Math.round((usage.context.tokens ?? 0) / K)
    const mood = DEMOS[arg] ?? 'daily'
    const shown =
      mood === 'big'
        ? big(w, k, usage.context.percent)
        : mood === 'stale'
          ? stale(w, k, 135 * MINUTE)
          : await nextTip($)

    await show($, shown)

    return { text: w.replyHere, isTextDisplayOnly: true }
  })

  on('prompt.submit', async ($, e, next) => {
    // Her own ping goes as it is, with nothing of hers beside it.
    if (e.command !== undefined || e.isMeta === true || e.text === PING) {
      return next(e)
    }

    let context = e.context

    try {
      const now = await $.clock.now()

      // A turn is on its way: a compaction until it ends is none of an absence.
      askedAt = now

      // The person is back: her pings, if any, are told of below.
      const kept = warmth
      const count = pings

      forgetPings()

      const usage = await $.session.usage()
      const tokens = usage.context.tokens ?? 0
      const k = Math.round(tokens / K)
      const cache = usage.promptCache
      const limits = await limitsOf($)
      const w = await wordsNow($)
      let shown: Note | null = null
      const away = await read($, slept)

      if (away !== null) {
        // Back from a pause the conversation was compacted in: that comes first.
        await update($, slept, () => null)
        shown = woke(w, away, kept === undefined || count === 0 ? undefined : { count, usd: kept.usd })
      } else if (kept !== undefined && count > 0) {
        shown = await welcomeWarm($, w, kept, count, cache, now)
      } else if (cache !== undefined && !cache.isWarm && tokens >= limits.stale) {
        const idleMs =
          cache.expiresAt === undefined
            ? undefined
            : Math.max(0, now - cache.expiresAt) + TTL_MS[cache.ttl]

        shown = stale(w, Math.round((cache.recacheTokens ?? tokens) / K), idleMs)
      } else if (tokens >= limits.big && now - (await read($, bigAt)) >= BIG_REPEAT_MS) {
        await update($, bigAt, () => now)
        shown = big(w, k, usage.context.percent)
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
  // the person's own words after /compact come first. That includes the
  // summary Claude Code writes ahead of time (`precompute`), which its
  // compaction while the person is away may install later. When the main
  // conversation's compaction is done she kneads, unless nobody is there:
  // then she tells of it on their return, and Claude Code's is counted in
  // «♡ Экономия» as hers are.
  on('session.compact', async ($, e, next) => {
    const asked = e.instructions?.trim() ?? ''
    // Her own compactions bring the list already; it is never doubled.
    const instructions = asked.includes(KEEP) ? asked : asked === '' ? KEEP : `${asked}\n\n${KEEP}`
    const isMain = e.agentId === undefined
    let away: Awaited<ReturnType<typeof awayOf>> = undefined

    // Claude Code's own while the person is away: what it saves is read first.
    if (isMain && e.trigger === 'auto' && ownCompact === undefined) {
      // She compacted in this pause already, and no turn runs or was asked
      // for since: not a second time.
      if (!isTurnOn && askedAt <= lastTurnAt && awayCompactAt > lastTurnAt) {
        let words = wordsOf(DEFAULT_LANG)

        try {
          words = await wordsNow($)
        } catch {
          // Said in the default language, then.
        }

        return { skip: words.compactedAlready }
      }

      try {
        away = await awayOf($)
      } catch {
        away = undefined
      }
    }

    if (isMain) {
      compacting += 1
    }

    let done: SessionCompactResult

    try {
      done = await next(instructions === e.instructions ? e : { ...e, instructions })
    } finally {
      if (isMain) {
        compacting -= 1
      }
    }

    try {
      // A summary written ahead of time installs nothing; its cost is kept for
      // the compaction that may reuse it. A subagent's compaction is its own.
      if (done.skip === undefined && isMain && e.trigger === 'precompute') {
        precomputed = done.usage
      }

      // A compaction counted as the main conversation's must have been its
      // size: another loop's, come without its id, is no absence of the person.
      if (away !== undefined && done.skip === undefined && done.tokensBefore !== undefined && away.tokens > 0) {
        const ratio = done.tokensBefore / away.tokens

        if (ratio < 0.7 || ratio > 1.4) {
          await log($, { what: 'not counted: not the main conversation’s size', before: done.tokensBefore, main: away.tokens })
          away = undefined
        }
      }

      if (e.trigger !== 'precompute') {
        await log($, {
          what: 'compaction seen',
          trigger: e.trigger,
          loop: e.agentId ?? 'main',
          ...(ownCompact === undefined ? {} : { hers: ownCompact }),
          away: away !== undefined,
          ...(done.skip === undefined ? { before: done.tokensBefore, after: done.tokensAfter } : { skip: done.skip }),
        })
      }

      if (done.skip === undefined && e.trigger !== 'precompute' && isMain) {
        const now = await $.clock.now()

        lastCompactAt = now
        warmTimer = stop(warmTimer)
        lateTimer = stop(lateTimer)
        pingTimer = stop(pingTimer)

        // Someone else's compaction: what follows is no longer counted, unless
        // it is Claude Code's while the person is away.
        if (ownCompact === undefined) {
          await endEpisode($)
        }

        if (away !== undefined) {
          // Reused, the summary reports no cost: the one written ahead had it.
          const paid = done.usage === undefined && precomputed !== undefined ? { ...done, usage: precomputed } : done

          await credit($, paid, away.tokens, away.cache, 'claude')

          const told: Slept = { before: done.tokensBefore ?? away.tokens, at: now, by: 'claude' }

          if (done.tokensAfter !== undefined) {
            told.after = done.tokensAfter
          }

          await update($, slept, () => told)
        } else if (ownCompact !== 'away') {
          const w = await wordsNow($)

          await show($, knead(w, w.compactedTitle, w.compactedLines))
        }

        precomputed = undefined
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
      isTurnOn = false

      try {
        // Her ping's turn is no turn of the person's: its cost is counted.
        if (pingTurnId !== undefined && e.turnId === pingTurnId) {
          pingTurnId = undefined
          await spendPing($, e.usage)
        } else {
          lastTurnAt = await $.clock.now()
        }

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

  // A turn of the main conversation begins. The first after a counted
  // compaction: would the old cache have been cold?
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      isTurnOn = true

      if (isPingAsked) {
        isPingAsked = false
        pingTurnId = e.turnId
      }
    }

    if (e.agentId === undefined) {
      await loadEpisode($)
    }

    if (e.agentId === undefined && episode !== undefined && episode.isCold === undefined) {
      try {
        episode.isCold = episode.coldAt !== undefined && (await $.clock.now()) >= episode.coldAt
      } catch {
        episode.isCold = false
      }
    }

    return next(e)
  })

  // Each request of the main conversation: its model, and what is saved on it.
  // The step streams: its chunks pass through untouched.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) {
      lastModel = e.model
      await accrue($)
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

  // The keys that walk her menu while it is on screen: at the prompt while it
  // is empty, and in her band once the person has clicked into it or pressed
  // ctrl+x tab. Each hook answers at once and the walk follows, one key after
  // another, so that no key waits on her. Enter in the band stays the
  // engine's: it presses the node its ring is on, which her walk keeps on the
  // cursor's. Esc at the prompt while Claude answers stays the engine's too: it
  // stops the answer.
  const moveOf = (e: { key: string; ctrl?: true; shift?: true; meta?: true }): Move | undefined => {
    const move = MOVES[e.key]

    return move === undefined || e.ctrl === true || e.shift === true || e.meta === true
      ? undefined
      : seen.at === 'menu' || (seen.at === 'page' && move === 'back')
        ? move
        : undefined
  }

  on('ui.key', { component: 'Prompt', key: ['up', 'down', 'return', 'left', 'escape'] }, async ($, e, next) => {
    const move = moveOf(e)

    if (
      move === undefined ||
      (e.key === 'escape' && (isTurnOn || seen.isWorking)) ||
      (await $.prompt.read()).text !== ''
    ) {
      return next(e)
    }

    walking = walking.then(() => walk($, move)).catch(() => undefined)

    return {}
  })

  on('ui.key', { component: 'AbovePrompt', key: ['up', 'down', 'left', 'escape'] }, async ($, e, next) => {
    const move = moveOf(e)

    if (move === undefined) {
      return next(e)
    }

    walking = walking.then(() => walk($, move)).catch(() => undefined)

    return {}
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const shown = await read($, note)

    bandId = e.requestId

    if (shown === null || e.props.hasSurvey) {
      if (e.surface === 'terminal') {
        seen = { at: 'none', isWorking: false }
      }

      return next(e)
    }

    const drawnAs = await read($, style)
    const worn = await read($, skin)
    const look = SKINS[worn] ?? SKINS.neko
    const isMini = (await read($, size)) === 'mini'
    // Her canvas in this terminal's cells: taller where its cells are shorter
    // than the reference's, so that she keeps her proportions (terminal.ts).
    const stretch = stretchOf((await read($, CELL_PIXELS)) ?? undefined, await terminalHere($))
    const canvas = canvasOf(stretch, isMini ? 'mini' : 'full')
    // Her menu, drawn in place of her message; an older version's `settings`
    // or `period` is her message.
    const isMenu = (await read($, page)) === 'menu'
    const isStats = shown.isStats === true
    const isWarmOn = await read($, keepWarm)
    // The menu speaks the language set now (`w`); her message keeps the one it
    // was said in (`her`): its call, its rule's word, its offer, its chart.
    const speaks = await read($, lang)
    const w = wordsOf(speaks)
    const her = wordsOf(shown.lang ?? speaks)
    const { Box, Button, Image, Text } = $.ui.resolve(e)

    // What the keys may walk now, where the terminal shows the band.
    if (e.surface === 'terminal') {
      seen = {
        at: e.props.isCollapsed === true ? 'none' : isMenu ? 'menu' : isStats ? 'page' : 'none',
        isWorking: e.props.isWorking === true,
      }
    }

    // Her drawing: in the terminal's cells; in the desktop app a picture that
    // moves by itself (portrait.ts); elsewhere, and after a fault, words alone.
    const draw = () => {
      if (shown.isPhoto === true) {
        return (
          <Image
            key="photo"
            source={{ rgba: photo(), width: PHOTO_WIDTH, height: PHOTO_HEIGHT }}
            columns={24}
            rows={6}
            alt={her.photoAlt}
          />
        )
      }

      const table = $.ui.resolve(e)

      if (e.surface === 'desktop' && !isFaulted && 'Svg' in table) {
        const { Svg } = table
        const size = isMini ? 'mini' : 'full'
        const { width, height } = portraitSize(size)

        return (
          <Svg
            key={`portrait-${size}`}
            source={portrait({
              mood: shown.mood,
              anim: shown.anim ?? 'hearts',
              skin: worn,
              fat: shown.fat ?? 0,
              size,
            })}
            alt={her.portraitAlt}
            width={width}
            height={height}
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
                stretch,
              }}
              width={canvas.columns}
              height={canvas.rows}
            />
            <Client
              key="sigh"
              module="./sigh.tsx"
              props={{ fat: shown.fat ?? 0, color: look.pale }}
              width={canvas.columns}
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
            stretch,
          }}
          width={canvas.columns}
          height={canvas.rows}
        />
      )
    }
    // Her call: a plate that runs in; off the terminal it stands still.
    const call = () => {
      const tail = shown.shout ?? her.fallbackShout

      if (e.surface !== 'terminal' || isFaulted) {
        return (
          <Text bold color={look.ink} backgroundColor={look.main}>
            {` ${her.call} ${tail} `}
          </Text>
        )
      }

      const { Client } = $.ui.resolve(e)

      return (
        <Client
          key={`shout-${shown.shoutId ?? 0}`}
          module="./shout.tsx"
          props={{ tail, main: look.main, ink: look.ink, call: her.call, stretched: her.callStretched }}
          width={SHOUT_COLUMNS}
          height={1}
        />
      )
    }
    const runs = await read($, ticker)
    const bigNow = await read($, bigK)

    // Her menu, in place of her message: the way to the cursor's branch, the
    // tree with that branch open, and what the keys do. No taller than her
    // picture is drawn here: a branch longer than that scrolls in a window.
    if (isMenu) {
      const here = await cursorNow($)
      const tree = rowsOf(here, canvasOf(stretch, 'full').rows)
      // Each node's face in the menu's language: a branch with its fold, a
      // setting with its value.
      const faces: Record<string, string> = {
        stats: w.map.stats,
        settings: w.map.settings,
        session: w.buttons.session.face,
        saved: w.buttons.saved.face,
        tools: w.buttons.tools.face,
        skills: w.buttons.skills.face,
        sessions: w.buttons.sessions.face,
        hide: w.buttons.hide.face,
        skin: w.skinFace(w.skins[worn] ?? w.skins.neko),
        size: w.sizeFace(isMini),
        ticker: w.tickerFace(runs === 'h' ? '→' : '↓'),
        limit: w.limitFace(strictness(w, bigNow)),
        lang: w.langFace(speaks.toUpperCase()),
        warm: w.warmFace(isWarmOn),
      }
      // Beside the cursor, where a value says too little alone.
      const glosses: Record<string, string> = { limit: w.gloss.limit(bigNow), warm: w.gloss.warm }
      const faceOf = (row: MapRow): string =>
        row.isBranch
          ? `${faces[row.id] ?? row.id} ${row.isOpen ? '▾' : '▸'}`
          : daysIn(row.id) > 0
            ? w.daysFace(daysIn(row.id))
            : (faces[row.id] ?? row.id)
      // How a row starts: «▶» before the open branch; before a leaf, the
      // tree's line, or «↑» and «↓» where its window hides more beyond it.
      const leadOf = (row: MapRow): string =>
        row.depth === 0
          ? row.isOpen
            ? '▶ '
            : '  '
          : `${'  '.repeat(row.depth)}${row.more === 'above' ? '↑' : row.more === 'below' ? '↓' : '│'} `
      // «◀» after the cursor's node, in one column for the whole map.
      const reach = Math.max(0, ...tree.map(row => cellsOf(leadOf(row) + faceOf(row))))
      // The cells her column has beside her margin, her picture and the gap,
      // where the band says how wide it is: the way's rule fills them up to a
      // message's width, and a gloss shows only where it fits whole.
      const across = e.props.bodyColumns > 0 ? e.props.bodyColumns : (e.viewport?.columns ?? 0)
      const seat =
        shown.isPhoto === true
          ? 24
          : (e.surface === 'terminal' || e.surface === 'desktop') && !isFaulted
            ? canvas.columns
            : 0
      const room = across > 0 ? Math.min(TEXT_COLUMNS, across - 5 - seat) : TEXT_COLUMNS
      const nodes = tree.map(row => {
        const face = faceOf(row)
        const isLit = row.isHere || row.isOpen
        const glossed = glosses[row.id]
        const gloss = glossed !== undefined && reach + 3 + cellsOf(glossed) <= room ? glossed : undefined

        return (
          <Box key={`row-${row.id}`} flexDirection="row">
            <Text bold={row.isOpen} dimColor={row.depth > 0} color={look.main}>
              {leadOf(row)}
            </Text>
            <Button
              key={row.id}
              label={face}
              plain
              {...(row.isHere ? { autoFocus: true as const } : {})}
              onPress={() => pressNode($, row.id)}
            >
              <Text bold={isLit} color={isLit ? look.main : look.pale}>
                {face}
              </Text>
            </Button>
            {row.isHere && (
              <Text bold color={look.main}>
                {`${' '.repeat(reach - cellsOf(leadOf(row) + face) + 2)}◀`}
              </Text>
            )}
            {row.isHere && gloss !== undefined && (
              <Text dimColor color={look.pale}>
                {` ${gloss}`}
              </Text>
            )}
          </Box>
        )
      })
      const quiet = (text: string) => (
        <Text dimColor color={look.pale}>
          {text}
        </Text>
      )
      // A part of the last row, pressed as its key is.
      const keyPart = (key: string, move: Move, label: string, face: string) => (
        <Button key={key} label={label} plain onPress={() => walk($, move)}>
          <Text dimColor color={look.pale}>
            {face}
          </Text>
        </Button>
      )
      // The last row says what the keys do, and a click on a part of it does
      // the same: «Esc back» goes back. Off the terminal there are no such
      // keys, and «← Back» stands alone. Her last seconds, counted aloud, take
      // the terminal's row; a step on the menu brings it back.
      const last =
        e.surface !== 'terminal' ? (
          <Box flexDirection="row">
            <Button key="key-back" label={w.buttons.back.label} plain onPress={() => walk($, 'back')}>
              <Text bold color={look.ink} backgroundColor={look.pale}>
                {` ${w.buttons.back.face} `}
              </Text>
            </Button>
            {shown.hidesIn !== undefined && quiet(`  ${w.hidesIn(shown.hidesIn)}`)}
          </Box>
        ) : shown.hidesIn !== undefined ? (
          quiet(w.hidesIn(shown.hidesIn))
        ) : (
          <Box flexDirection="row">
            {keyPart('key-up', 'up', w.keys.up, '↑')}
            {quiet(' ')}
            {keyPart('key-down', 'down', w.keys.down, '↓')}
            {quiet(` ${w.keys.choose} · `)}
            {keyPart('key-open', 'open', `Enter ${w.keys.open}`, `Enter ${w.keys.open}`)}
            {quiet(' · ')}
            {keyPart('key-back', 'back', `Esc ${w.keys.back}`, `Esc ${w.keys.back}`)}
          </Box>
        )
      const way = `── ♡ ${crumbsOf(wayTo(here), speaks)} `

      return (
        <Box flexDirection="row">
          <Text>{'   '}</Text>
          {draw()}
          <Text>{'  '}</Text>
          <Box flexDirection="column">
            <Text dimColor color={look.main}>
              {way + '─'.repeat(Math.max(0, room - cellsOf(way)))}
            </Text>
            {nodes}
            {last}
          </Box>
        </Box>
      )
    }

    // A heavy session is when an agent for the routine is worth offering.
    const isOffer = shown.mood !== 'daily' || shown.anim === 'kittens'
    const said = isOffer ? [...shown.lines, her.offer] : shown.lines
    // Her message: a ticker on the terminal, the most important line first;
    // off the terminal or after a fault the lines stand still.
    const say = () => {
      if (shown.isPhoto === true || e.surface !== 'terminal' || isFaulted) {
        return said.map(line => <Text color={look.pale}>{line}</Text>)
      }

      const { Client } = $.ui.resolve(e)

      return (
        <Client
          key={`ticker-${shown.shoutId ?? 0}-${runs}-${speaks}`}
          module="./ticker.tsx"
          props={{ lines: said, mode: runs, main: look.main, pale: look.pale }}
          width={TEXT_COLUMNS}
          height={1}
        />
      )
    }
    // Her buttons, in the order of their digits: a digit typed into an empty
    // prompt presses the button it names.
    const menu: { key: string; label: string; face: string; ground: string; press: () => Promise<void> }[] = []
    const agent = {
      key: 'agent',
      label: w.buttons.agent.label,
      face: w.buttons.agent.face,
      ground: look.main,
      press: async () => {
        const now = await wordsNow($)

        await $.prompt.submit({ text: now.agentPrompt })
        await show($, knead(now, now.agentTitle, now.agentLines))
      },
    }

    // The first two never move, so neither do their digits: 1 «≡ Menu» (on a
    // page of statistics «← Back», up to the menu, the cursor where it was)
    // and 2 «× Hide». What the message or the page offers follows them.
    menu.push(
      isStats
        ? {
            key: 'back',
            label: w.buttons.back.label,
            face: w.buttons.back.face,
            ground: look.pale,
            press: () => backToMenu($),
          }
        : {
            key: 'menu',
            label: w.buttons.menu.label,
            face: w.buttons.menu.face,
            ground: look.pale,
            press: () => openMenu($),
          },
    )
    menu.push({
      key: 'hide',
      label: w.buttons.hide.label,
      face: w.buttons.hide.face,
      ground: look.pale,
      press: () => show($, null),
    })

    if (isStats && shown.act !== undefined) {
      // Her conclusion advises something: the menu is «now» or «not now».
      const act = shown.act

      menu.push({
        key: 'act',
        label: w.actLabel(act.face),
        face: w.actFace(act.face),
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
            const now = await wordsNow($)

            await show($, {
              mood: 'daily',
              anim: 'alarm',
              title: `${now.name} ♡ ${now.actFailed(act.face)}`,
              lines: [fitCells(String(error), TEXT_COLUMNS * 2)],
            })
          }
        },
      })
      menu.push({
        key: 'later',
        label: w.buttons.later.label,
        face: w.buttons.later.face,
        ground: look.pale,
        // «Not now» is heard: she waits her full pause before the next word.
        press: async () => {
          const pressedAt = await $.clock.now()

          await update($, bigAt, () => pressedAt)
          await show($, null)
        },
      })
      menu.push(agent)
    } else if (!isStats) {
      // Her warnings end in the act itself: one press compacts, now between
      // turns or as soon as Claude has answered.
      if (shown.mood === 'big' || shown.mood === 'stale') {
        menu.push({
          key: 'compact',
          label: w.buttons.compact.label,
          face: w.buttons.compact.face,
          ground: look.main,
          press: async () => {
            const now = await wordsNow($)

            try {
              await show($, {
                mood: 'daily',
                anim: 'squish',
                tag: now.compactingTag,
                title: `${now.name} ♡ ${now.compactingTitle}`,
                lines: [now.compactingLine],
              })

              if ((await compactNow($)) === 'queued') {
                await show($, {
                  mood: 'daily',
                  anim: 'paws',
                  tag: now.queuedTag,
                  title: `${now.name} ♡ ${now.queuedTitle}`,
                  lines: [now.queuedLine],
                })
              }
            } catch (error) {
              await show($, {
                mood: 'daily',
                anim: 'alarm',
                title: `${now.name} ♡ ${now.compactFailed}`,
                lines: [fitCells(String(error), TEXT_COLUMNS * 2)],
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
          label: w.buttons.tip.label,
          face: w.buttons.tip.face,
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
          label: w.buttons.mute.label,
          face: w.buttons.mute.face,
          ground: look.pale,
          press: async () => {
            const pressedAt = await $.clock.now()

            await update($, bigAt, () => pressedAt + MUTED_MS)
            await show($, null)
          },
        })
      }
    }

    // The way there in the menu's language; on her message, its own word.
    const shownPage = pageOf(shown)
    const head = `── ♡ ${shownPage === undefined ? label(her, shown) : crumbsOf(stepsToPage(shownPage), speaks)} `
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
    // On a page of statistics in the terminal, Esc and ← lead back too.
    const hinted =
      shown.hidesIn !== undefined
        ? w.hidesIn(shown.hidesIn)
        : isStats && e.surface === 'terminal'
          ? w.hintBack(menu.length)
          : w.hint(menu.length)
    const hint = (
      <Text dimColor color={look.pale}>
        {hinted}
      </Text>
    )

    // Asked for, the statistics open whole, whatever her size: every figure
    // on a row of its own, the advice parted from the rest.
    const rows = isStats ? (shown.table ?? []) : []
    const isOpen = rows.length > 0
    const wide = isOpen ? STATS_COLUMNS : TEXT_COLUMNS
    // The names' column: nine cells, or the widest name and a space where a
    // language's names are longer (Japanese «キャッシュ» takes ten, Russian
    // «Помощники» nine), so that no name touches the «│» after it.
    const nameColumns = Math.max(NAME_COLUMNS, ...rows.map(row => cellsOf(row[0] ?? '') + 1))
    const part = () => (
      <Text dimColor color={look.main}>
        {'┄'.repeat(wide)}
      </Text>
    )
    // A row: a mark that blinks red where it is worth a look, the name, the
    // figure in bold, and after it in a quiet voice what the figure means.
    // A table's figures stand in columns: every surface draws them in its
    // monospaced face, and the columns' heads, its first row, quietly.
    const isTable = shown.isTable === true
    let drawn = 0
    const figure = (row: Row) => {
      drawn += 1

      const isMarked = row[2] === true
      const [value, ...meaning] = (row[1] ?? '').split(' — ')
      const isConclusion = isVerdict(row[0])
      const at = drawn
      const isHead = isTable && at === 1
      // The mark blinks on the terminal; elsewhere it stands.
      const mark = () => {
        if (!isMarked || e.surface !== 'terminal' || isFaulted) {
          return (
            <Text bold color={RED} mono={isTable}>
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
          <Text bold={!isHead} dimColor={isHead} mono={isTable} color={isMarked ? RED : look.main}>
            {` ${padEndCells(row[0] ?? '', nameColumns)}`}
          </Text>
          <Text dimColor mono={isTable} color={look.main}>
            {'│ '}
          </Text>
          <Text
            bold={!isHead}
            dimColor={isHead}
            mono={isTable}
            color={isMarked ? RED : isConclusion ? look.main : look.pale}
          >
            {value ?? ''}
          </Text>
          {meaning.length > 0 && (
            <Text dimColor mono={isTable} color={look.pale}>
              {` — ${meaning.join(' — ')}`}
            </Text>
          )}
        </Box>
      )
    }
    // The conclusion is the row named «Вывод» (in any of her languages) and
    // whatever follows it.
    const concludedAt = rows.findIndex(row => isVerdict(row[0]))
    const figures = concludedAt < 0 ? rows : rows.slice(0, concludedAt)
    const concluded = concludedAt < 0 ? [] : rows.slice(concludedAt)
    // «♡ Экономия»'s chart, above its table. Braille dots are plain text, so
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
            her.code,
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
            {head + '─'.repeat(Math.max(0, wide - cellsOf(head)))}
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
      </Box>
    )
  })
}
