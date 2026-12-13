import type { On } from 'claude-code'
import { expect, mock, test, type Engine, type Mounted } from 'claude-code/testing'

import { MAP_GAP, mapOf, widthOf } from '../hooks/map'
import { FULL, MINI, REFERENCE_SHAPE, canvasOf, stretchOf, styleFor, terminalOf, type Marks } from '../hooks/terminal'
import { cellsOf } from '../hooks/width'

// The terminal she is drawn in. She picks her drawing by it: six dots a cell
// where it draws sextants, half blocks elsewhere, unless the person has
// chosen; and she keeps her proportions whatever the shape of its cells, from
// the cell size the engine is told, or the terminal's own default.

const NOW = new Date(2026, 11, 12, 15, 0).getTime()
const WIDE = { columns: 200, rows: 50 }

// What each terminal really set on Windows 11 (`set` dumped inside each),
// less what every one of them inherits from the system.
const SEEN: Record<string, Marks> = {
  wezterm: { TERM_PROGRAM: 'WezTerm', TERM: 'xterm-256color', WEZTERM_PANE: '0' },
  'windows-terminal': { WT_SESSION: '73227123-c49d-43f7-89cf-677cfae6da56' },
  alacritty: { TERM: 'xterm-256color', ALACRITTY_LOG: 'C:\\Users\\me\\AppData\\Local\\Temp\\Alacritty-21088.log' },
  vscode: { TERM_PROGRAM: 'vscode' },
  tabby: { TERM_PROGRAM: 'Tabby', TERM: 'xterm-256color' },
  conhost: {},
}

// The engine beneath her, with the environment the terminal leaves and the
// cell size it reports, if any; `kept` is her store.
function engine(
  on: On,
  marks: Marks,
  options: { entries?: Record<string, unknown>; cell?: { width: number; height: number } } = {},
): { kept: Map<string, unknown> } {
  const w = { kept: new Map<string, unknown>(Object.entries({ lang: 'en', ...options.entries })) }
  const variables: Record<string, string> = {}

  for (const [name, value] of Object.entries(marks)) {
    if (typeof value === 'string') {
      variables[name] = value
    }
  }

  mock.clock(on, { now: NOW })
  mock.env(on, variables)
  on('store.get', (_, e) => ({ value: w.kept.get(e.key) }) as never)
  on('store.set', (_, e) => {
    w.kept.set(e.key, e.value)

    return { value: undefined } as never
  })
  on('store.delete', (_, e) => {
    w.kept.delete(e.key)

    return { value: undefined } as never
  })
  on('store.keys', () => ({ value: [...w.kept.keys()] }) as never)
  on('command.register', () => ({ value: { command: 'token-chan' } }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { context: { tokens: 20_000 }, rateLimits: [], startedAt: NOW } }) as never)
  on('fs.read', () => {
    throw new Error('no ledger')
  })
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }) as never)

  const cell = options.cell

  if (cell !== undefined) {
    on('state.get', { plugin: 'engine', key: 'cellPixels' }, () => ({ value: { value: cell, version: 1 } }) as never)
  }

  return w
}

async function begin($: Engine, args = ''): Promise<void> {
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  await $.command.run({ command: 'token-chan', args } as never)
}

const say = async ($: Engine, args: string): Promise<string> =>
  String((await $.command.run({ command: 'token-chan', args } as never))?.text ?? '')

type Drawing = Mounted<'terminal', 'AbovePrompt'>

// Two figures equal but for rounding.
const isNear = (one: unknown, other: number): boolean => typeof one === 'number' && Math.abs(one - other) < 1e-9

const band = ($: Engine, viewport = WIDE) =>
  $.ui.mount({
    plugin: 'token-chan',
    component: 'AbovePrompt',
    surface: 'terminal',
    viewport,
    props: { hasSurvey: false },
  } as never) as Promise<Drawing>

// Her picture's Client as the band seats it: its props and its size.
async function picture(ui: Drawing): Promise<{ style: unknown; stretch: unknown; width: unknown; height: unknown }> {
  const client = (await ui.find({ type: 'Client', key: 'neko' })) ?? (await ui.find({ type: 'Client', key: 'neko-mini' }))
  const props = (client?.props.props ?? {}) as Record<string, unknown>

  return { style: props.style, stretch: props.stretch, width: client?.props.width, height: client?.props.height }
}

// A drawn element, as `ui.drawn()` gives it.
type Drawn = { type?: string; props?: Record<string, unknown>; children?: unknown[] }

const textOf = (node: unknown): string =>
  typeof node === 'string' || typeof node === 'number'
    ? String(node)
    : node !== null && typeof node === 'object'
      ? ((node as Drawn).children ?? []).map(textOf).join('')
      : ''

// The cells across a drawn element: a Client its width, a Text its widest
// line, a row Box its children side by side, a column Box its widest child.
function across(node: unknown): number {
  if (typeof node === 'string') {
    return cellsOf(node)
  }

  if (node === null || typeof node !== 'object') {
    return 0
  }

  const { type, props = {}, children = [] } = node as Drawn

  if (typeof props.width === 'number') {
    return props.width
  }

  if (type === 'Text') {
    return Math.max(0, ...textOf(node).split('\n').map(cellsOf))
  }

  const sizes = children.map(across)

  return props.flexDirection === 'column' ? Math.max(0, ...sizes) : sizes.reduce((sum, one) => sum + one, 0)
}

test('each terminal is told by the marks it really leaves, the inherited ones last', () => {
  expect(terminalOf(SEEN.wezterm ?? {})).toBe('wezterm')
  expect(terminalOf(SEEN['windows-terminal'] ?? {})).toBe('windows-terminal')
  expect(terminalOf(SEEN.alacritty ?? {})).toBe('alacritty')
  expect(terminalOf(SEEN.tabby ?? {})).toBe('tabby')
  expect(terminalOf(SEEN.conhost ?? {})).toBe('unknown')
  // Elsewhere: kitty, Ghostty, foot, Alacritty on Linux.
  expect(terminalOf({ TERM: 'xterm-kitty', KITTY_WINDOW_ID: '1' })).toBe('kitty')
  expect(terminalOf({ TERM_PROGRAM: 'ghostty', TERM: 'xterm-ghostty' })).toBe('ghostty')
  expect(terminalOf({ TERM: 'foot' })).toBe('foot')
  expect(terminalOf({ TERM: 'foot-extra' })).toBe('foot')
  expect(terminalOf(SEEN.vscode ?? {})).toBe('vscode')
  expect(terminalOf({ TERM: 'alacritty', ALACRITTY_WINDOW_ID: '94371842' })).toBe('alacritty')
  // Started from a Windows Terminal tab, a terminal inherits WT_SESSION: its
  // own marks win.
  expect(terminalOf({ WT_SESSION: 'x', TERM_PROGRAM: 'WezTerm', WEZTERM_PANE: '0' })).toBe('wezterm')
  expect(terminalOf({ WT_SESSION: 'x', TERM_PROGRAM: 'vscode' })).toBe('vscode')
  expect(terminalOf({ WT_SESSION: 'x', TERM_PROGRAM: 'Tabby' })).toBe('tabby')
  expect(terminalOf({ WT_SESSION: 'x', ALACRITTY_LOG: 'a.log' })).toBe('alacritty')
  // tmux writes over TERM_PROGRAM; the outer terminal's marks remain.
  expect(terminalOf({ TERM_PROGRAM: 'tmux', TERM: 'tmux-256color', WEZTERM_PANE: '3' })).toBe('wezterm')

  // Six dots a cell where the terminal draws sextants, half blocks elsewhere.
  for (const one of ['wezterm', 'windows-terminal', 'alacritty', 'kitty', 'ghostty', 'foot'] as const) {
    expect([one, styleFor(one)]).toEqual([one, 'fine'])
  }

  // VS Code draws sextants but darkens those of two close colours: her face
  // comes out striped there, and half blocks do not.
  for (const one of ['vscode', 'tabby', 'unknown'] as const) {
    expect([one, styleFor(one)]).toEqual([one, 'blocks'])
  }
})

// One test a terminal, each in a fresh engine: what she draws in it.
for (const [name, style] of [
  ['wezterm', 'fine'],
  ['windows-terminal', 'fine'],
  ['alacritty', 'fine'],
  ['vscode', 'blocks'],
  ['tabby', 'blocks'],
  ['conhost', 'blocks'],
] as const) {
  test(`with no choice of the person, in ${name} she draws in ${style === 'fine' ? 'fine dots' : 'half blocks'}`, async ($, on) => {
    engine(on, SEEN[name] ?? {})
    await begin($)

    const ui = await band($)

    expect((await picture(ui)).style).toBe(style)
    await ui.unmount()
  })
}

test('a style the person chose wins over the terminal, an older version\'s too; `auto` hands it back', async ($, on) => {
  // `fine` kept by an earlier version, in a console that draws no sextants:
  // it was kept on the person's word, so it stays.
  const w = engine(on, SEEN.conhost ?? {}, { entries: { style: 'fine' } })

  await begin($)

  const ui = await band($)

  expect((await picture(ui)).style).toBe('fine')

  // Back to automatic: the kept choice is forgotten, the terminal's is drawn.
  expect(await say($, 'auto')).toBe('Token-chan: I pick my drawing by the terminal again: half cells')
  expect(w.kept.has('style')).toBe(false)
  expect((await picture(ui)).style).toBe('blocks')

  // A choice again: kept, and drawn.
  expect(await say($, 'fine')).toContain('/token-chan auto')
  expect(w.kept.get('style')).toBe('fine')
  expect((await picture(ui)).style).toBe('fine')
  await ui.unmount()
})

test('`blocks` chosen in Windows Terminal stays in a new session', async ($, on) => {
  engine(on, SEEN['windows-terminal'] ?? {}, { entries: { style: 'blocks' } })
  await begin($)

  const ui = await band($)

  expect((await picture(ui)).style).toBe('blocks')
  await ui.unmount()
})

test('the stretch: from the reported cell first, else the terminal\'s default shape, else none', () => {
  // WezTerm's own cells are the reference.
  expect(stretchOf({ width: 13, height: 31 }, 'unknown')).toBe(1)
  expect(stretchOf(undefined, 'wezterm')).toBe(1)
  // Within a few percent of it she is drawn as made.
  expect(stretchOf({ width: 13, height: 30 }, 'unknown')).toBe(1)
  // Windows Terminal's and Alacritty's shorter cells, reported or not.
  expect(isNear(stretchOf({ width: 12, height: 23 }, 'unknown'), REFERENCE_SHAPE / (23 / 12))).toBe(true)
  expect(isNear(stretchOf(undefined, 'windows-terminal'), REFERENCE_SHAPE / (23 / 12))).toBe(true)
  expect(isNear(stretchOf(undefined, 'alacritty'), REFERENCE_SHAPE / (21 / 10))).toBe(true)
  // What the terminal reports wins over the default.
  expect(stretchOf({ width: 13, height: 31 }, 'windows-terminal')).toBe(1)
  // A terminal she has no measure of, and a size past belief: as always.
  expect(stretchOf(undefined, 'unknown')).toBe(1)
  expect(stretchOf(undefined, 'tabby')).toBe(1)
  expect(stretchOf({ width: 0, height: 20 }, 'unknown')).toBe(1)
  expect(stretchOf({ width: 30, height: 10 }, 'unknown')).toBe(1)
})

test('her canvas keeps her proportions on any cells, never wider than at the reference', () => {
  // At the reference, the canvas she always had.
  expect(canvasOf(1, 'full')).toEqual({ columns: 26, rows: 8, scaleX: 1, scaleY: 1, left: 0, top: 0 })
  expect(canvasOf(1, 'mini')).toEqual({ columns: 14, rows: 5, scaleX: 1, scaleY: 1, left: 0, top: 0 })

  // Windows Terminal's cells: ten rows; Alacritty's: nine.
  expect([canvasOf(stretchOf(undefined, 'windows-terminal'), 'full').columns, canvasOf(stretchOf(undefined, 'windows-terminal'), 'full').rows]).toEqual([26, 10])
  expect([canvasOf(stretchOf(undefined, 'alacritty'), 'full').columns, canvasOf(stretchOf(undefined, 'alacritty'), 'full').rows]).toEqual([26, 9])

  for (let shape = 1.6; shape <= 3.2; shape += 0.05) {
    const stretch = stretchOf({ width: 100, height: 100 * shape }, 'unknown')

    for (const size of ['full', 'mini'] as const) {
      const base = size === 'mini' ? MINI : FULL
      const canvas = canvasOf(stretch, size)
      const where = `${size} at ${shape.toFixed(2)}`
      // The picture as drawn here, in cells, and then in pixels.
      const wide = base.columns * canvas.scaleX
      const tall = base.rows * canvas.scaleY

      // Within the canvas, never wider than the reference's.
      expect([where, canvas.columns <= base.columns]).toEqual([where, true])
      expect([where, canvas.left >= 0 && canvas.left + wide <= canvas.columns + 1e-9]).toEqual([where, true])
      expect([where, canvas.top >= -1e-9 && canvas.top + tall <= canvas.rows + 1e-9]).toEqual([where, true])
      // Her proportions on screen, width over height in pixels, are the
      // reference's (near it she is drawn as made, a few percent off at most).
      const drawn = wide / (tall * shape)
      const reference = base.columns / (base.rows * REFERENCE_SHAPE)

      expect([where, Math.abs(drawn / reference - 1) < (stretch === 1 ? 0.05 : 1e-9)]).toEqual([where, true])

      // And she fills it: no more than a cell left blank either way.
      expect([where, canvas.columns - wide <= 1 && canvas.rows - tall <= 1]).toEqual([where, true])
    }
  }
})

test('on Windows Terminal\'s shorter cells she is seated taller, and draws exactly her canvas', async ($, on) => {
  engine(on, SEEN['windows-terminal'] ?? {})
  await begin($)

  const ui = await band($)
  const seated = await picture(ui)

  expect([seated.width, seated.height]).toEqual([26, 10])
  expect(isNear(seated.stretch, REFERENCE_SHAPE / (23 / 12))).toBe(true)

  // Every row of her picture, and her breath under it, as wide as her seat.
  const drawn = (await ui.drawn({ in: 'neko' })) as Drawn
  const rows = (drawn.children ?? []).filter(one => one !== null && typeof one === 'object')

  expect(rows.length).toBe(10)

  for (const row of rows) {
    expect(cellsOf(textOf(row))).toBe(26)
  }

  expect((await ui.find({ type: 'Client', key: 'sigh' }))?.props.width).toBe(26)
  await ui.unmount()
})

test('a reported cell size is followed, and the band and map are measured with her seat', { timeoutMs: 15_000 }, async ($, on) => {
  // 11.4 × 23 pixels: nine rows, and so twenty-five columns keep her shape.
  engine(on, SEEN['windows-terminal'] ?? {}, { cell: { width: 11.4, height: 23 } })
  await begin($)

  const ui = await band($)
  const seated = await picture(ui)

  expect([seated.width, seated.height]).toEqual([25, 9])

  const drawn = (await ui.drawn({ in: 'neko' })) as Drawn
  const rows = (drawn.children ?? []).filter(one => one !== null && typeof one === 'object')

  expect(rows.length).toBe(9)

  for (const row of rows) {
    expect(cellsOf(textOf(row))).toBe(25)
  }

  await ui.press({ key: 'stats' })

  // The band: her margin, her picture, the gap and her column; then the map.
  const layout = async (viewport: { columns: number; rows: number }) => {
    const one = await band($, viewport)
    const root = (await one.drawn()) as Drawn
    const parts = (root.children ?? []).filter(part => part !== null && typeof part === 'object')
    const sum = (some: unknown[]): number => some.reduce<number>((total, part) => total + across(part), 0)
    const seen = { band: sum(parts.slice(0, 4)), map: sum(parts.slice(4)), isMapped: (await one.find({ type: 'Text', text: / ◀$/ })) !== undefined }

    await one.unmount()

    return seen
  }
  const roomy = await layout({ columns: 400, rows: 50 })

  expect(roomy.isMapped).toBe(true)
  expect(roomy.map).toBe(MAP_GAP + widthOf(mapOf('stats', 'en')))

  // Where band and map just fit the map shows; a column less, it stays away.
  const fit = roomy.band + roomy.map

  expect((await layout({ columns: fit, rows: 50 })).isMapped).toBe(true)
  expect((await layout({ columns: fit - 1, rows: 50 })).isMapped).toBe(false)
  await ui.unmount()
})

test('with no cell size and a terminal she has no measure of, she is drawn as she always was', async ($, on) => {
  engine(on, SEEN.conhost ?? {})
  await begin($)

  const ui = await band($)

  expect(await picture(ui)).toEqual({ style: 'blocks', stretch: 1, width: 26, height: 8 })

  await say($, 'mini')
  expect(await picture(ui)).toEqual({ style: 'blocks', stretch: 1, width: 14, height: 5 })
  await ui.unmount()
})
