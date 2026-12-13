import type { Note, View } from '../types'
import type { Words } from './i18n'
import { cellsOf, fitCells, padStartCells } from './width'

// The journals' statistics beside the days' money: what the tools put into
// the chat, what the skills did, how the sessions went. Each page sums the
// last days of the ledger tools/scan.py writes (data/ledger.json), today
// included, and lays its figures out as rows within the statistics' 66
// cells: a name, then the figures, in columns where they are a table. Pure:
// the ledger and the clock come in, a note goes out; nothing here reaches the
// engine. A ledger from before these pages has none of their figures: then
// the page says there is nothing yet.

export const VIEWS: readonly View[] = ['tools', 'skills', 'sessions']
export const isView = (word: unknown): word is View => VIEWS.includes(word as View)

// One name's figures summed over days: a tool's [calls, errors, characters
// of its results], a skill's [runs, steps under it, dollars under it], a
// model's [requests, dollars, output tokens], a helper's [calls, tokens,
// dollars].
type Tally = Record<string, number[]>

// A day of the ledger. Every field is read with a fallback: an older scan
// wrote only the first ones.
export type LedgerDay = {
  input?: number
  output?: number
  cacheRead?: number
  cacheWrite?: number
  usd?: number
  rewarms?: number
  wasteTokens?: number
  wasteUsd?: number
  sessions?: number
  // The person's own messages, the main conversation's requests, and what
  // those requests read (input, cache read and written).
  turns?: number
  steps?: number
  mainContext?: number
  // The helpers' (subagents') requests: dollars and tokens.
  subUsd?: number
  subTokens?: number
  compactAuto?: number
  compactIdle?: number
  compactManual?: number
  compactSaved?: number
  // The pauses, in minutes, before each time a cold cache was written again.
  rewarmGaps?: number[]
  models?: Tally
  tools?: Tally
  skills?: Tally
  agents?: Tally
  // The sessions of the day, as short keys that only tell them apart.
  ids?: string[]
}

export type Ledger = {
  version?: number
  firstDay?: string
  days?: Record<string, LedgerDay>
  water?: { mlPer1kOutputTokens?: number | null }
  // The skills Claude Code lists at the start of each session: how many, the
  // listing's size in characters, their names.
  skillListing?: { count?: number; chars?: number; names?: string[] } | null
}

type Row = [string, string, boolean?]

const K = 1000
const MILLION = K * K
export const DAY_MS = 24 * 60 * 60 * K
// A tool's result is in the journal as text, its tokens are not: characters
// over this many make tokens, an estimate, so each such figure wears «~».
export const CHARS_PER_TOKEN = 3.5
// The pages' span unless the command asks for another.
export const VIEW_DAYS = 30
// The names' column of the tools' and skills' tables: a longer name is cut,
// with «…». Their names are identifiers and are never translated.
export const NAME_CELLS = 12
// How many tools and skills are named before the rest are summed as one.
const TOP_TOOLS = 6
const TOP_SKILLS = 5
// The tables' columns, right-aligned, in cells.
const TOOL_COLUMNS = [6, 11, 8]
const SKILL_COLUMNS = [6, 9, 9]
// A tool that fails this often over at least this many calls is worth a look.
const FAILING = 0.1
const FAILING_CALLS = 20
// The ledger's own name for the tools past its top forty of a day.
const REST = 'other'

export const dayOf = (at: number): string => {
  const date = new Date(at)
  const two = (value: number): string => String(value).padStart(2, '0')

  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

// How many days back the journals reach, today included; at least one.
export const reach = (ledger: Ledger, now: number): number => {
  const first = Date.parse(`${ledger.firstDay ?? dayOf(now)}T00:00:00`)

  return Math.max(1, Math.floor((now - (Number.isNaN(first) ? now : first)) / DAY_MS) + 1)
}

// Tokens in her language's units: billions, millions or thousands.
export const amount = (w: Words, tokens: number): string =>
  tokens >= K * MILLION
    ? w.giga((tokens / (K * MILLION)).toFixed(1))
    : tokens >= MILLION
      ? w.mega((tokens / MILLION).toFixed(1))
      : w.kilo(Math.round(tokens / K))

// The span a page sums: as asked, within what the journals reach.
const spanOf = (ledger: Ledger, asked: number, now: number): number =>
  Math.max(1, Math.min(reach(ledger, now), Math.round(asked)))

// The days of a span, the newest first; `skip` days back first (the span
// before it, for the trend).
const windowOf = (ledger: Ledger, days: number, now: number, skip = 0): LedgerDay[] =>
  Array.from({ length: days }, (_, back) => ledger.days?.[dayOf(now - (skip + back) * DAY_MS)]).filter(
    (day): day is LedgerDay => day !== undefined,
  )

const total = (days: readonly LedgerDay[], key: keyof LedgerDay): number =>
  days.reduce((sum, day) => sum + (Number(day[key]) || 0), 0)

const plus = (a: readonly number[], b: readonly number[]): number[] =>
  Array.from({ length: Math.max(a.length, b.length) }, (_, at) => (a[at] ?? 0) + (Number(b[at]) || 0))

// One field's figures over the days, by the name `nameOf` gives each.
const tally = (days: readonly LedgerDay[], key: 'tools' | 'skills' | 'models' | 'agents', nameOf = (name: string) => name): Tally => {
  const sums: Tally = {}

  for (const day of days) {
    for (const [name, figures] of Object.entries(day[key] ?? {})) {
      const one = nameOf(name)

      sums[one] = plus(sums[one] ?? [], Array.isArray(figures) ? figures : [])
    }
  }

  return sums
}

// Whether any day of the span was counted by a scan that writes this field.
const counts = (days: readonly LedgerDay[], key: keyof LedgerDay): boolean => days.some(day => day[key] !== undefined)

// A name cut to its column, «…» where it was cut.
export const fitName = (name: string, cells = NAME_CELLS): string =>
  cellsOf(name) <= cells ? name : `${fitCells(name, cells - 1)}…`

// A tool as the page names it: an MCP server's tools as the server, without
// the prefix of claude.ai's own connectors.
export const toolOf = (name: string): string =>
  name.startsWith('mcp__') ? (name.split('__')[1] ?? name).replace(/^claude_ai_/, '') || name : name

// A skill without its plugin's name: `anthropic-skills:docs` is `docs`.
export const skillOf = (name: string): string => name.slice(name.lastIndexOf(':') + 1) || name

// A model's id, short: no `claude-`, no date or version after it.
export const modelOf = (id: string): string =>
  id
    .replace(/^claude-/, '')
    .replace(/-\d{8}.*$/, '')
    .replace(/-v\d.*$/, '')
    .replace(/\[.*$/, '')

const percentOf = (part: number, whole: number): number => (whole > 0 ? (part / whole) * 100 : 0)

// A share as the pages write it: a tenth below ten, whole above.
const percent = (part: number, whole: number): string => {
  const value = percentOf(part, whole)

  return `${value > 0 && value < 10 ? value.toFixed(1) : Math.round(value)}%`
}

// A change as the trend writes it: with its sign.
const signed = (value: number, unit = ''): string => `${value > 0 ? '+' : ''}${Math.round(value)}${unit}`

const columns = (parts: readonly string[], widths: readonly number[]): string =>
  parts.map((part, at) => padStartCells(part, widths[at] ?? 0)).join('')

const linesOf = (table: readonly Row[]): string[] => table.map(([name, text]) => (name === '' ? text : `${name}: ${text}`))

// A page with nothing to show: no such figures in the ledger for the span.
const nothing = (w: Words, view: View, days: number): Note => ({
  mood: 'daily',
  anim: 'paws',
  title: `${w.name} ♡ ${w.pages.nothingTitle}`,
  lines: [w.pages.nothing],
  table: [[w.rows.verdict, w.pages.nothing]],
  isStats: true,
  period: days,
  view,
})

// «Tools»: what each tool put into the chat, by its results' size, with its
// calls and how often it failed; the rest summed, then all of them.
export const toolsNote = (w: Words, ledger: Ledger, asked = VIEW_DAYS, now = Date.now()): Note => {
  const days = spanOf(ledger, asked, now)
  const span = windowOf(ledger, days, now)
  const tools = tally(span, 'tools', toolOf)
  const all = Object.values(tools).reduce(plus, [0, 0, 0])

  if (!counts(span, 'tools') || !((all[0] ?? 0) > 0)) {
    return nothing(w, 'tools', days)
  }

  const ranked = Object.entries(tools)
    .filter(([name]) => name !== REST)
    .sort((a, b) => (b[1][2] ?? 0) - (a[1][2] ?? 0) || (b[1][0] ?? 0) - (a[1][0] ?? 0))
  const named = ranked.slice(0, TOP_TOOLS)
  const rest = [...ranked.slice(TOP_TOOLS).map(([, one]) => one), tools[REST] ?? []].reduce(plus, [0, 0, 0])
  const isFailing = (one: readonly number[]): boolean =>
    (one[0] ?? 0) >= FAILING_CALLS && (one[1] ?? 0) / (one[0] ?? 1) >= FAILING
  const cells = (one: readonly number[]): string =>
    columns(
      [String(one[0] ?? 0), `~${amount(w, (one[2] ?? 0) / CHARS_PER_TOKEN)}`, percent(one[1] ?? 0, one[0] ?? 0)],
      TOOL_COLUMNS,
    )
  const top = named[0]?.[0] ?? ''
  const failing = named.find(([, one]) => isFailing(one))
  const verdict =
    top === 'Read'
      ? w.pages.toolsRead
      : ['Grep', 'Glob', 'ToolSearch', 'LS'].includes(top)
        ? w.pages.toolsSearch
        : ['WebFetch', 'WebSearch'].includes(top)
          ? w.pages.toolsWeb
          : ['Bash', 'PowerShell'].includes(top)
            ? w.pages.toolsShell
            : w.pages.toolsOther(fitName(top))
  const table: Row[] = [
    [w.pages.tool, columns([w.pages.calls, w.pages.inChat, w.pages.errors], TOOL_COLUMNS)],
    ...named.map(([name, one]): Row => [fitName(name), cells(one), isFailing(one)]),
    ...((rest[0] ?? 0) > 0 ? [[w.pages.other, cells(rest)] as Row] : []),
    [w.pages.all, cells(all)],
    [w.rows.verdict, verdict],
    ...(failing === undefined
      ? []
      : [['', w.pages.toolsErrors(fitName(failing[0]), percent(failing[1][1] ?? 0, failing[1][0] ?? 0))] as Row]),
    ['', w.pages.toolsHow],
  ]

  return {
    mood: 'daily',
    anim: failing === undefined ? 'sparks' : 'squish',
    title: `${w.name} ♡ ${w.pages.toolsTitle(days, amount(w, (all[2] ?? 0) / CHARS_PER_TOKEN))}`,
    lines: linesOf(table),
    table,
    isStats: true,
    isTable: true,
    period: days,
    view: 'tools',
  }
}

// «Skills»: each skill's runs, and the work done while it was on (steps and
// dollars); the skills Claude Code lists at every start, and how many of them
// never ran in the span.
export const skillsNote = (w: Words, ledger: Ledger, asked = VIEW_DAYS, now = Date.now()): Note => {
  const days = spanOf(ledger, asked, now)
  const span = windowOf(ledger, days, now)

  if (!counts(span, 'skills')) {
    return nothing(w, 'skills', days)
  }

  const skills = tally(span, 'skills', skillOf)
  const ran = (name: string): boolean => ((skills[name]?.[0] ?? 0) + (skills[name]?.[1] ?? 0)) > 0
  const ranked = Object.entries(skills)
    .filter(([name]) => ran(name))
    .sort((a, b) => (b[1][2] ?? 0) - (a[1][2] ?? 0) || (b[1][0] ?? 0) - (a[1][0] ?? 0) || (b[1][1] ?? 0) - (a[1][1] ?? 0))
  const named = ranked.slice(0, TOP_SKILLS)
  const rest = ranked.slice(TOP_SKILLS).map(([, one]) => one).reduce(plus, [0, 0, 0])
  const cells = (one: readonly number[]): string =>
    columns([String(one[0] ?? 0), String(one[1] ?? 0), (one[2] ?? 0).toFixed(2)], SKILL_COLUMNS)
  const listing = ledger.skillListing ?? undefined
  const listed = [...new Set((listing?.names ?? []).filter(name => typeof name === 'string').map(skillOf))]
  const unused = listed.filter(name => !ran(name))
  const count = Number(listing?.count) || listed.length
  const table: Row[] = [
    ...(named.length === 0
      ? []
      : [
          [w.pages.skill, columns([w.pages.runs, w.pages.steps, w.pages.usd], SKILL_COLUMNS)] as Row,
          ...named.map(([name, one]): Row => [fitName(name), cells(one)]),
          ...((rest[0] ?? 0) + (rest[1] ?? 0) > 0 ? [[w.pages.other, cells(rest)] as Row] : []),
        ]),
    ...(listing === undefined || count === 0
      ? []
      : [[w.pages.listing, w.pages.listingValue(count, amount(w, (Number(listing.chars) || 0) / CHARS_PER_TOKEN))] as Row]),
    ...(listed.length === 0 ? [] : [[w.pages.unused, w.pages.unusedValue(unused.length, listed.length, days), unused.length * 2 > listed.length] as Row]),
    [w.rows.verdict, named.length === 0 ? w.pages.skillsNone : unused.length > 0 ? w.pages.skillsUnused : w.pages.skillsGood],
    ['', w.pages.skillsHow],
  ]

  return {
    mood: 'daily',
    anim: unused.length > 0 ? 'squish' : 'sparks',
    title: `${w.name} ♡ ${w.pages.skillsTitle(days, ranked.length)}`,
    lines: linesOf(table),
    table,
    isStats: true,
    isTable: true,
    period: days,
    view: 'skills',
  }
}

// «All sessions»: how the span's sessions went, one figure a row: what they
// cost, how much was read cheaply from the cache and per message, the steps,
// the cold caches written again, the compactions, the helpers' share, the
// models', and the change from the span before.
export const sessionsNote = (w: Words, ledger: Ledger, asked = VIEW_DAYS, now = Date.now()): Note => {
  const days = spanOf(ledger, asked, now)
  const span = windowOf(ledger, days, now)

  if (!counts(span, 'steps')) {
    return nothing(w, 'sessions', days)
  }

  const sum = (key: keyof LedgerDay): number => total(span, key)
  const usd = sum('usd')
  const turns = sum('turns')
  const steps = sum('steps')
  const read = sum('input') + sum('cacheRead') + sum('cacheWrite')
  const ids = new Set(span.flatMap(day => day.ids ?? []))
  const sessions = ids.size > 0 ? ids.size : sum('sessions')
  const rewarms = sum('rewarms')
  const waste = sum('wasteUsd')
  const gaps = span.flatMap(day => day.rewarmGaps ?? []).sort((a, b) => a - b)
  const pause = Math.round(gaps[Math.floor(gaps.length / 2)] ?? 0)
  const squeezed = [sum('compactAuto'), sum('compactIdle'), sum('compactManual')] as const
  const helpers = tally(span, 'agents')
  const calls = Object.values(helpers).reduce((all, one) => all + (one[0] ?? 0), 0)
  const busiest = Object.entries(helpers).sort((a, b) => (b[1][0] ?? 0) - (a[1][0] ?? 0) || (b[1][2] ?? 0) - (a[1][2] ?? 0))[0]
  const helped = percentOf(sum('subUsd'), usd)
  const wasted = percentOf(waste, usd)
  const perMessage = turns > 0 ? sum('mainContext') / turns : 0
  const models = Object.entries(tally(span, 'models', modelOf))
    .sort((a, b) => (b[1][1] ?? 0) - (a[1][1] ?? 0))
    .slice(0, 3)
    .filter(([, one]) => (one[1] ?? 0) > 0)
  const before = reach(ledger, now) >= days * 2 ? windowOf(ledger, days, now, days) : []
  const usdBefore = total(before, 'usd')
  const table: Row[] = [
    [w.rows.sessions, w.pages.sessionsValue(sessions, Math.round(usd), Math.round(usd / days))],
    [w.rows.cache, w.pages.cacheValue(Math.round(percentOf(sum('cacheRead'), read)), turns > 0 ? amount(w, perMessage) : undefined)],
    [w.rows.steps, turns > 0 ? w.pages.stepsValue((steps / turns).toFixed(1), turns) : w.pages.stepsOnly(steps)],
    [
      w.rows.rewarms,
      rewarms === 0 ? w.pages.rewarmsNone : w.pages.rewarmsValue(rewarms, Math.round(waste), w.hm(Math.floor(pause / 60), pause % 60)),
      wasted >= 5,
    ],
    [
      w.rows.compacts,
      squeezed.every(one => one === 0)
        ? w.pages.compactsNone
        : w.pages.compactsValue(squeezed[0], squeezed[1], squeezed[2], amount(w, sum('compactSaved'))),
    ],
    [
      w.rows.helpers,
      sum('subUsd') > 0 ? w.pages.helpersValue(Math.round(helped), calls, fitName(busiest?.[0] ?? '?', 16)) : w.pages.helpersNone,
      helped >= 50,
    ],
    ...(models.length === 0
      ? []
      : [[w.rows.models, models.map(([name, one]) => `${fitName(name, 14)} ${percent(one[1] ?? 0, usd)}`).join(' · ')] as Row]),
    [
      w.rows.trend,
      before.length === 0 || usdBefore <= 0
        ? w.pages.trendNone
        : w.pages.trendValue(days, signed(percentOf(usd - usdBefore, usdBefore), '%'), signed(rewarms - total(before, 'rewarms'))),
    ],
    [
      w.rows.verdict,
      helped >= 50
        ? w.pages.sessionsHelpers
        : wasted >= 5
          ? w.pages.sessionsRewarms
          : perMessage >= MILLION
            ? w.pages.sessionsHeavy
            : w.pages.sessionsGood,
    ],
    ['', w.pages.sessionsHow],
  ]

  return {
    mood: 'daily',
    anim: helped >= 50 || wasted >= 5 ? 'squish' : 'sparks',
    title: `${w.name} ♡ ${w.pages.sessionsTitle(days, Math.round(usd))}`,
    lines: linesOf(table),
    table,
    isStats: true,
    period: days,
    view: 'sessions',
  }
}

// A page by its name.
export const viewNote = (view: View, w: Words, ledger: Ledger, asked = VIEW_DAYS, now = Date.now()): Note =>
  view === 'tools' ? toolsNote(w, ledger, asked, now) : view === 'skills' ? skillsNote(w, ledger, asked, now) : sessionsNote(w, ledger, asked, now)
