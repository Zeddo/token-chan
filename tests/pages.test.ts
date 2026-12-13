import type { On } from 'claude-code'
import { expect, mock, test, type Engine, type Mounted } from 'claude-code/testing'

import { LANGS, WORDS } from '../hooks/i18n'
import { crumbsOf, stepsToPage } from '../hooks/map'
import {
  DAY_MS,
  VIEWS,
  dayOf,
  fitName,
  modelOf,
  sessionsNote,
  skillOf,
  skillsNote,
  toolOf,
  toolsNote,
  viewNote,
  type Ledger,
  type LedgerDay,
} from '../hooks/pages'
import { cellsOf } from '../hooks/width'

// The journals' pages under «≡ Statistics»: «Tools», «Skills» and «All
// sessions», counted by tools/scan.py into its ledger. Here the ledger is made
// up: sixty days of every figure the scan writes, then the same with figures a
// thousand times larger, then a ledger from before these pages. The scan
// itself is Python, which the kit cannot run: `python tools/scan.py
// --self-test` checks it on a made-up journal.

const NOW = new Date(2026, 11, 12, 15, 0).getTime()
const WIDE = { columns: 200, rows: 50 }
const LIGHT = { context: { tokens: 20_000 }, rateLimits: [], startedAt: NOW }
// Her band's widths, as register.tsx lays them out: the statistics' column,
// and a row's name at least this wide (wider where a table's names are).
const STATS_COLUMNS = 66
const NAME_COLUMNS = 9

const dayBack = (back: number): string => dayOf(NOW - back * DAY_MS)

// Days that look like the owner's: Read fills the chat most, PowerShell fails
// often, two MCP servers (one with a long name), skills under two names (with
// and without their plugin's), helpers, models with a date in their id.
function ledgerOf(count: number, scale = 1): Ledger {
  const days: Record<string, LedgerDay> = {}

  for (let back = 0; back < count; back += 1) {
    const recent = back < 30

    days[dayBack(back)] = {
      input: 1000 * scale,
      output: 50_000 * scale,
      cacheRead: 9_000_000 * scale,
      cacheWrite: 300_000 * scale,
      usd: (recent ? 120 : 100) * scale,
      rewarms: back % 3 === 0 ? 2 : 0,
      wasteTokens: 50_000 * scale,
      wasteUsd: back % 3 === 0 ? 4 * scale : 0,
      sessions: 3,
      turns: 30 * scale,
      steps: 300 * scale,
      mainContext: 60_000_000 * scale * scale,
      subUsd: (recent ? 70 : 20) * scale,
      subTokens: 100_000_000 * scale,
      compactAuto: 1,
      compactIdle: back % 2,
      compactManual: back === 0 ? 1 : 0,
      compactSaved: 900_000 * scale,
      rewarmGaps: back % 3 === 0 ? [65, 300] : [],
      models: {
        'claude-opus-5-5': [100, 70 * scale, 30_000],
        'claude-fable-5-2': [50, 49 * scale, 20_000],
        'claude-haiku-4-5-20251001': [10, 1 * scale, 100],
      },
      tools: {
        Read: [300 * scale, 3, 700_000 * scale],
        Grep: [200 * scale, 1, 90_000 * scale],
        PowerShell: [100 * scale, 15 * scale, 60_000 * scale],
        WebFetch: [50, 2, 80_000 * scale],
        Edit: [150, 2, 20_000],
        mcp__claude_ai_Google_Calendar__list_events: [5, 0, 30_000],
        mcp__claude_ai_Google_Calendar__create_event: [2, 0, 1000],
        mcp__a_very_long_server_name_for_tests__tool: [3, 0, 20_000],
        Glob: [4, 0, 2000],
        other: [10, 0, 5000],
      },
      skills: {
        'anthropic-skills:deep-research': [1, 20 * scale, 5 * scale],
        'deep-research': [0, 30 * scale, 6 * scale],
        'grow-review': [back === 0 ? 1 : 0, 10, 2],
        'a-skill-with-a-very-long-name': [1, 5, 1],
        docs: [1, 1, 0.1],
        pdf: [1, 1, 0.1],
        'frontend-design:frontend-design': [1, 3, 0.5],
      },
      agents: { 'general-purpose': [10, 10_000_000, 60 * scale], Explore: [2, 1_000_000, 10 * scale] },
      ids: [`s${back}`, `s${back + 1}`, 'shared'],
    }
  }

  return {
    version: 2,
    firstDay: dayBack(count - 1),
    days,
    skillListing: {
      count: 9,
      chars: 21_000,
      names: ['deep-research', 'grow-review', 'docs', 'pdf', 'xlsx', 'pptx', 'docx', 'anthropic-skills:morning', 'claude-api'],
    },
  }
}

// What an older scan wrote: the days' money, none of these pages' figures.
const OLD: Ledger = {
  firstDay: dayBack(2),
  days: { [dayBack(0)]: { input: 10, output: 20, cacheRead: 300, cacheWrite: 40, usd: 1.5 } },
}

// A page's rows as the band lays them out: the mark, the name padded to the
// names' column (nine cells, or the widest name of the table), its rule, then
// the figures.
const widthsOf = (rows: readonly [string, string, boolean?][]): number[] => {
  const names = Math.max(NAME_COLUMNS, ...rows.map(row => cellsOf(row[0])))

  return rows.map(row => 1 + 1 + names + 2 + cellsOf(row[1]))
}

test('every page fits the statistics’ width in all five languages, light figures and heavy', () => {
  for (const lang of LANGS) {
    const w = WORDS[lang]

    for (const ledger of [ledgerOf(60), ledgerOf(60, 1000), ledgerOf(3)]) {
      for (const view of VIEWS) {
        const note = viewNote(view, w, ledger, 30, NOW)
        const rows = note.table ?? []
        const widths = widthsOf(rows)

        // Each failure names its language, page and row.
        rows.forEach((row, at) =>
          expect([lang, view, row[1], widths[at]! <= STATS_COLUMNS]).toEqual([lang, view, row[1], true]),
        )
        expect([lang, note.title, cellsOf(note.title) <= STATS_COLUMNS]).toEqual([lang, note.title, true])
        expect(note.view).toBe(view)
        expect(note.isStats).toBe(true)
      }
    }

    // The way above each page, the hint under it, the menu's faces.
    for (const view of VIEWS) {
      const way = `── ♡ ${crumbsOf(stepsToPage(view), lang)} `

      expect([lang, way, cellsOf(way) <= STATS_COLUMNS]).toEqual([lang, way, true])
      expect(cellsOf(`  │ ${w.buttons[view].face}  ◀`)).toBeLessThanOrEqual(40)
    }

    expect(cellsOf(w.hintBack(5))).toBeLessThanOrEqual(STATS_COLUMNS)
    expect(w.hintBack(2)).toContain('Esc/←')

    // The rows' names keep the statistics' rule: nine cells, Japanese and
    // Chinese a little more.
    for (const name of [w.rows.sessions, w.rows.steps, w.rows.rewarms, w.rows.compacts, w.rows.helpers, w.rows.models, w.rows.trend]) {
      expect([lang, name, cellsOf(name) <= (['ja', 'zh'].includes(lang) ? 12 : NAME_COLUMNS)]).toEqual([lang, name, true])
    }
  }
})

test('«Tools»: by what they put into the chat, MCP by server, the rest summed, a failing tool marked', () => {
  const note = toolsNote(WORDS.en, ledgerOf(60), 30, NOW)
  const table = note.table ?? []

  expect(note.title).toBe('Token-chan ♡ tools over 30 days: ~8.6M into the chat')
  expect(table[0]).toEqual(['Tool', ' calls   ~in chat  errors'])
  // By what they put into the chat; Edit's 171k ties with the long-named
  // server's, and its calls rank it first.
  expect(table.slice(1, 7).map(row => row[0])).toEqual(['Read', 'Grep', 'WebFetch', 'PowerShell', 'Google_Cale…', 'Edit'])
  // Read: 300 calls a day, 3 failed, 700k characters: 21M over 30 days, ~6M tokens.
  expect(table[1]).toEqual(['Read', '  9000      ~6.0M    1.0%', false])
  // Google Calendar's two tools are one server: 7 calls a day.
  expect(table[5]).toEqual(['Google_Cale…', '   210      ~266k      0%', false])
  // PowerShell fails 15% of the time: worth a look.
  expect(table[4]?.[2]).toBe(true)
  // The rest: the long-named server, Glob, and the ledger's own `other`.
  expect(table.find(row => row[0] === 'other')?.[1]).toBe('   510      ~231k      0%')
  expect(table.find(row => row[0] === 'All')?.[1]).toBe(' 24720      ~8.6M    2.8%')
  expect(table.find(row => row[0] === 'Verdict')?.[1]).toBe(WORDS.en.pages.toolsRead)
  expect(table.map(row => row[1])).toContain('PowerShell fails 15% of calls: paid steps')
  expect(table.at(-1)?.[1]).toBe(WORDS.en.pages.toolsHow)
  expect(note.isTable).toBe(true)

  // Names: an MCP server, a skill without its plugin, a model short.
  expect(toolOf('mcp__claude_ai_Google_Calendar__list_events')).toBe('Google_Calendar')
  expect(toolOf('mcp__ticktick__search')).toBe('ticktick')
  expect(skillOf('anthropic-skills:deep-research')).toBe('deep-research')
  expect(modelOf('claude-haiku-4-5-20251001')).toBe('haiku-4-5')
  expect(modelOf('claude-opus-4-1-v1:0')).toBe('opus-4-1')
  expect(fitName('workflow-authoring')).toBe('workflow-au…')
  expect(cellsOf(fitName('ツールの名前がとても長い'))).toBeLessThanOrEqual(12)
})

test('«Skills»: a skill under two names is one, the work under it counted, the unused listed', () => {
  const note = skillsNote(WORDS.en, ledgerOf(60), 30, NOW)
  const table = note.table ?? []

  expect(table[0]).toEqual(['Skill', '  runs    steps      ≈ $'])
  // deep-research: run as `anthropic-skills:deep-research`, worked under both names.
  expect(table[1]).toEqual(['deep-resear…', '    30     1500   330.00'])
  expect(table.slice(1, 6).map(row => row[0])).toEqual(['deep-resear…', 'grow-review', 'a-skill-wit…', 'frontend-de…', 'docs'])
  expect(table.find(row => row[0] === 'other')?.[1]).toBe('    30       30     3.00')
  expect(table.find(row => row[0] === 'Listing')?.[1]).toBe('9 skills, ~6k tokens at every start')
  // Run: deep-research, grow-review, docs, pdf; never: xlsx, pptx, docx, morning, claude-api.
  expect(table.find(row => row[0] === 'Unused')).toEqual(['Unused', '5 of 9 not run in 30 days', true])
  expect(table.find(row => row[0] === 'Verdict')?.[1]).toBe(WORDS.en.pages.skillsUnused)
  expect(note.title).toBe('Token-chan ♡ skills over 30 days: 6 used')
})

test('«All sessions»: distinct sessions, per message, the typical pause, compactions, helpers, models, the trend', () => {
  const note = sessionsNote(WORDS.en, ledgerOf(60), 30, NOW)
  const rows = Object.fromEntries((note.table ?? []).map(row => [row[0], row]))

  // Thirty days, two sessions of their own each and one shared by all.
  expect(rows.Sessions?.[1]).toBe('32 · ≈ $3600 · ≈ $120 a day')
  expect(rows.Cache?.[1]).toBe('97% read cheaply · 2.0M read per message')
  expect(rows.Steps?.[1]).toBe('10.0 per message · 900 messages')
  // Ten days with two rewarms; pauses of 65 and 300 minutes, the middle one.
  expect(rows.Rewarms?.[1]).toBe('20 · ≈ $40 · typical pause 5 h 0 min')
  expect(rows.Compacts?.[1]).toBe('30 auto, 15 idle, 1 by you · 27.0M dropped')
  // Helpers took 70 of each day's 120 dollars: worth a look.
  expect(rows.Helpers).toEqual(['Helpers', '58% of cost · 360 calls, most general-purpose', true])
  expect(rows.Models?.[1]).toBe('opus-5-5 58% · fable-5-2 41% · haiku-4-5 0.8%')
  expect(rows.Trend?.[1]).toBe('vs the 30 days before: cost +20%, rewarms 0')
  expect(rows.Verdict?.[1]).toBe(WORDS.en.pages.sessionsHelpers)

  // Three days of journals: nothing before them to compare with.
  expect(Object.fromEntries((sessionsNote(WORDS.en, ledgerOf(3), 30, NOW).table ?? []).map(row => [row[0], row[1]])).Trend).toBe(
    WORDS.en.pages.trendNone,
  )
})

test('a ledger from before these pages: each says there is nothing yet, in every language', () => {
  for (const lang of LANGS) {
    for (const view of VIEWS) {
      const note = viewNote(view, WORDS[lang], OLD, 30, NOW)

      expect(note.title).toBe(`${WORDS[lang].name} ♡ ${WORDS[lang].pages.nothingTitle}`)
      expect(note.table).toEqual([[WORDS[lang].rows.verdict, WORDS[lang].pages.nothing]])
      expect(note.view).toBe(view)
    }
  }

  // No ledger days at all.
  expect(viewNote('tools', WORDS.en, {}, 30, NOW).title).toContain(WORDS.en.pages.nothingTitle)
})

// The engine beneath her, the journals' ledger served from data/ledger.json
// and each scan counted. She speaks English unless the store says otherwise.
function engine(on: On, ledger: Ledger | undefined, entries: Record<string, unknown> = {}) {
  const w = { kept: new Map<string, unknown>(Object.entries(entries)), scans: 0 }

  mock.clock(on, { now: NOW })
  on('store.get', (_, e) => ({ value: w.kept.get(e.key) }) as never)
  on('store.set', (_, e) => {
    w.kept.set(e.key, e.value)

    return { value: undefined } as never
  })
  on('command.register', () => ({ value: { command: 'token-chan' } }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: LIGHT }) as never)
  on('fs.read', (_, e) => {
    if (ledger === undefined || !/data[\\/]ledger\.json$/.test(e.path)) {
      throw new Error('no such file')
    }

    return { value: JSON.stringify(ledger) } as never
  })
  on('process.run', () => {
    w.scans += 1

    return { value: { exitCode: 0, stdout: '', stderr: '' } } as never
  })

  return w
}

async function begin($: Engine, args = ''): Promise<void> {
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  await $.command.run({ command: 'token-chan', args } as never)
}

// Her band on the terminal, whose moving parts can be stepped on.
type Drawing = Mounted<'terminal', 'AbovePrompt'>

const band = ($: Engine): Promise<Drawing> =>
  $.ui.mount({
    plugin: 'token-chan',
    component: 'AbovePrompt',
    surface: 'terminal',
    viewport: WIDE,
    props: { hasSurvey: false },
  } as never) as Promise<Drawing>

const hereOf = async (ui: Drawing) => (await ui.findAll({ type: 'Button' })).find(one => one.props.autoFocus === true)?.key
const textFound = async (ui: Drawing, text: RegExp) => (await ui.find({ type: 'Text', text }))?.text
const press = async (ui: Drawing, ...keys: string[]) => {
  for (const key of keys) {
    await ui.press({ key })
  }
}

test('Tools, Skills and All sessions are leaves of the statistics; each opens its page, Esc goes back to it', { timeoutMs: 20_000 }, async ($, on) => {
  const kept = engine(on, ledgerOf(60))

  await begin($)

  const ui = await band($)

  await press(ui, 'menu', 'stats', 'key-down', 'key-down', 'key-down', 'key-down', 'key-down')
  expect(await hereOf(ui)).toBe('tools')
  expect((await ui.find({ type: 'Button', key: 'tools' }))?.text).toContain('Tools')

  // «Tools»: the journals counted first, then the page in place of the menu.
  await ui.press({ key: 'key-open' })
  expect(kept.scans).toBe(1)
  expect(await textFound(ui, /── ♡ menu › statistics › tools ─+/)).toBeDefined()
  expect(await textFound(ui, /tools over 30 days/)).toBeDefined()
  // Its columns in the monospaced face, the heads quiet.
  const head = await ui.find({ type: 'Text', text: /~in chat/ })

  expect(head?.props.mono).toBe(true)
  expect(head?.props.dimColor).toBe(true)
  expect(await textFound(ui, /Esc\/← back/)).toBeDefined()

  // Esc (here its part of the menu's row is gone: «← Back») and the cursor is
  // where it was; then on to the next two.
  await ui.press({ key: 'back' })
  expect(await hereOf(ui)).toBe('tools')
  await press(ui, 'key-down', 'key-open')
  expect(await textFound(ui, /── ♡ menu › statistics › skills ─+/)).toBeDefined()
  expect(await textFound(ui, /9 skills, ~6k tokens at every start/)).toBeDefined()
  await ui.press({ key: 'back' })
  expect(await hereOf(ui)).toBe('skills')
  await press(ui, 'key-down', 'key-open')
  expect(await textFound(ui, /── ♡ menu › statistics › all sessions ─+/)).toBeDefined()
  expect(await textFound(ui, /read cheaply/)).toBeDefined()
  await ui.press({ key: 'back' })
  expect(await hereOf(ui)).toBe('sessions')
  expect(kept.scans).toBe(3)
  await ui.unmount()
})

test('/token-chan tools, skills 7 and sessions open their pages; an old ledger says nothing yet', async ($, on) => {
  engine(on, ledgerOf(60))
  await begin($)

  const ui = await band($)

  expect(String((await $.command.run({ command: 'token-chan', args: 'skills 7' } as never))?.text)).toContain('7 days')
  await ui.advance(10)
  expect(await textFound(ui, /skills over 7 days/)).toBeDefined()
  await $.command.run({ command: 'token-chan', args: 'sessions' } as never)
  await ui.advance(10)
  expect(await textFound(ui, /all sessions over 30 days/)).toBeDefined()
  await ui.unmount()
})

test('an old ledger: the page says there is nothing yet, and «← Back» still leads to the menu', async ($, on) => {
  engine(on, OLD, { lang: 'ru' })
  await begin($)

  const ui = await band($)

  await $.command.run({ command: 'token-chan', args: 'tools' } as never)
  await ui.advance(10)
  expect(await textFound(ui, /пока нечего считать за эти дни/)).toBeDefined()
  expect(await textFound(ui, /── ♡ меню › статистика › инструменты ─+/)).toBeDefined()
  await ui.press({ key: 'back' })
  expect(await hereOf(ui)).toBe('tools')
  await ui.unmount()
})

test('in Japanese the tools’ page is drawn within the statistics’ width, as wide as the session’s', async ($, on) => {
  engine(on, ledgerOf(60, 1000), { lang: 'ja' })
  await begin($, 'stats')

  const ui = await band($)
  const wide = async (): Promise<number> => {
    const rows = (await ui.findAll({ type: 'Text' })).map(one => cellsOf(one.text ?? ''))

    return Math.max(...rows)
  }
  const session = await wide()

  await $.command.run({ command: 'token-chan', args: 'tools' } as never)
  await ui.advance(10)
  expect(await textFound(ui, /ツール 30日間/)).toBeDefined()
  expect(await wide()).toBeLessThanOrEqual(Math.max(session, STATS_COLUMNS))
  await ui.unmount()
})
