import type { On } from 'claude-code'
import { expect, mock, test, type Engine } from 'claude-code/testing'

import { FIRST, MENU, crumbsOf, openOf, pageOf, rowsOf, stepOf, stepsToPage, upOf, wayTo } from '../hooks/map'
import { cellsOf } from '../hooks/width'

// Her menu: «≡ Меню» (digit 1) opens it in place of her message, a tree whose
// branches open one at a time. The cursor walks it by the keys; a click
// presses a node. Settings step in place, statistics open as a page, and
// «← Назад» or Esc goes up. The kit has no way to press ↑, ↓, Enter or Esc at
// the prompt, so these tests press the map's last row, whose parts do what
// the keys do through the same walk (`key-up`, `key-down`, `key-open`,
// `key-back`).

const NOW = new Date(2026, 11, 12, 15, 0).getTime()
const WIDE = { columns: 200, rows: 50 }
const NARROW = { columns: 80, rows: 40 }
const LIGHT = { context: { tokens: 20_000 }, rateLimits: [], startedAt: NOW }
// A session heavy enough that its statistics advise compacting.
const HEAVY = { context: { tokens: 160_000, percent: 80 }, rateLimits: [], startedAt: NOW - 30 * 60_000 }

// She speaks Russian here, as these tests were written in it. `kept` is her
// store. Her asks to move the band's focus ring onto the cursor reach no
// band in the kit, which holds no keyboard: she goes on without them.
function engine(on: On, entries: Record<string, unknown> = {}, usage: unknown = LIGHT) {
  const w = { kept: new Map<string, unknown>(Object.entries({ lang: 'ru', ...entries })) }

  mock.clock(on, { now: NOW })
  on('store.get', (_, e) => ({ value: w.kept.get(e.key) }) as never)
  on('store.set', (_, e) => {
    w.kept.set(e.key, e.value)

    return { value: undefined } as never
  })
  on('command.register', () => ({ value: { command: 'token-chan' } }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: usage }) as never)
  // No journals here: the ledger cannot be read, and the scan does nothing.
  on('fs.read', () => {
    throw new Error('no ledger')
  })
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }) as never)

  return w
}

async function begin($: Engine, args = ''): Promise<void> {
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  await $.command.run({ command: 'token-chan', args } as never)
}

const band = ($: Engine, viewport = WIDE, surface: 'terminal' | 'desktop' | 'mobile' = 'terminal') =>
  $.ui.mount({
    plugin: 'token-chan',
    component: 'AbovePrompt',
    surface,
    viewport,
    props: { hasSurvey: false },
  } as never)

type Drawing = Awaited<ReturnType<typeof band>>

// The buttons as drawn: each key, and its digit where it has one.
const digitsOf = async (ui: Drawing) =>
  (await ui.findAll({ type: 'Button' })).map(one => [one.key, one.props.hotkey])
// The map's nodes, top to bottom (the last row's parts left out).
const nodesOf = async (ui: Drawing) =>
  (await ui.findAll({ type: 'Button' })).map(one => one.key ?? '').filter(key => !key.startsWith('key-'))
// The node the cursor is on: the one the band's ring starts on.
const hereOf = async (ui: Drawing) => (await ui.findAll({ type: 'Button' })).find(one => one.props.autoFocus === true)?.key
const faceOf = async (ui: Drawing, key: string) => (await ui.find({ type: 'Button', key }))?.text ?? ''
const has = async (ui: Drawing, text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined
const press = async (ui: Drawing, ...keys: string[]) => {
  for (const key of keys) {
    await ui.press({ key })
  }
}

// Every line of text drawn, and the cells across the band as the terminal
// lays it out: a Text its widest line, a Client its width, a row Box its
// children side by side, a column Box its widest child.
type Drawn = { type?: string; props?: Record<string, unknown>; children?: unknown[] }
const textOf = (node: unknown): string =>
  typeof node === 'string' || typeof node === 'number'
    ? String(node)
    : node !== null && typeof node === 'object'
      ? ((node as Drawn).children ?? []).map(textOf).join('')
      : ''
const linesOf = (node: unknown): string[] =>
  node === null || typeof node !== 'object'
    ? []
    : (node as Drawn).type === 'Text'
      ? textOf(node).split('\n')
      : ((node as Drawn).children ?? []).flatMap(linesOf)
const across = (node: unknown): number => {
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

test('her message: 1 «≡ Меню», 2 «× Скрыть», then her own buttons', async ($, on) => {
  engine(on)
  await begin($)

  const ui = await band($)

  // A daily tip.
  expect(await digitsOf(ui)).toEqual([
    ['menu', '1'],
    ['hide', '2'],
    ['tip', '3'],
  ])
  expect(await faceOf(ui, 'menu')).toContain('≡ Меню')
  expect(await has(ui, /↑ цифры 1–3 при пустой строке ввода/)).toBe(true)

  // The heavy-session warning brings its own after the same two.
  await $.command.run({ command: 'token-chan', args: 'big' } as never)
  expect(await digitsOf(ui)).toEqual([
    ['menu', '1'],
    ['hide', '2'],
    ['compact', '3'],
    ['agent', '4'],
    ['mute', '5'],
  ])
  await ui.unmount()
})

test('1 opens the menu in place of her message, folded, the cursor on its first node', async ($, on) => {
  engine(on)

  await begin($)

  const ui = await band($)

  await ui.press({ key: 'menu' })

  // Her message gives way: no title, no ticker, no digits; the way says where.
  expect(await has(ui, /Токен-тян ♡/)).toBe(false)
  expect((await ui.find({ type: 'Text', text: /^── ♡ меню ─+$/ }))?.text).toContain('──')
  expect(await nodesOf(ui)).toEqual(['stats', 'settings', 'hide'])
  expect(await faceOf(ui, 'stats')).toBe('≡ Статистика ▸')
  expect(await faceOf(ui, 'settings')).toBe('☼ Настройки ▸')
  expect(await hereOf(ui)).toBe('stats')
  expect((await ui.findAll({ type: 'Button' })).every(one => one.props.hotkey === undefined)).toBe(true)
  expect(await has(ui, /^ выбрать · $/)).toBe(true)
  await ui.unmount()
})

test('/token-chan menu opens it over her next tip; /token-chan settings opens it on the settings', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)

  const said = await $.command.run({ command: 'token-chan', args: 'menu' } as never)

  expect(said?.text).toBe('Токен-тян: вот моё меню ♡')

  const ui = await band($)

  expect(await hereOf(ui)).toBe('stats')

  // Out of it: the tip it was opened over.
  await ui.press({ key: 'key-back' })
  expect(await has(ui, /Токен-тян ♡/)).toBe(true)

  await $.command.run({ command: 'token-chan', args: 'settings' } as never)
  expect(await hereOf(ui)).toBe('skin')
  expect(await faceOf(ui, 'settings')).toBe('☼ Настройки ▾')
  await ui.unmount()
})

test('↓ and Enter open a branch, the accordion folds the rest, Esc goes up and out', async ($, on) => {
  engine(on)

  await begin($)

  const ui = await band($)

  await press(ui, 'menu', 'key-down')
  expect(await hereOf(ui)).toBe('settings')

  // Enter on a folded branch: into it, onto its first leaf; «▶» marks it open.
  await ui.press({ key: 'key-open' })
  expect(await hereOf(ui)).toBe('skin')
  expect(await faceOf(ui, 'settings')).toBe('☼ Настройки ▾')
  expect(await has(ui, /^▶ $/)).toBe(true)
  expect((await ui.find({ type: 'Text', text: /^── ♡ меню › настройки ─+$/ }))?.text).toContain('──')

  // A click on the other branch opens it and folds this one.
  await ui.press({ key: 'stats' })
  expect(await hereOf(ui)).toBe('session')
  expect(await faceOf(ui, 'stats')).toBe('≡ Статистика ▾')
  expect(await faceOf(ui, 'settings')).toBe('☼ Настройки ▸')
  expect(await nodesOf(ui)).toEqual(['stats', 'session', 'days-7', 'days-14', 'days-30', 'saved', 'settings', 'hide'])

  // ↑ and ↓ walk the branch and stop at its ends.
  await press(ui, 'key-up')
  expect(await hereOf(ui)).toBe('session')
  await press(ui, 'key-down', 'key-down')
  expect(await hereOf(ui)).toBe('days-14')
  expect(await faceOf(ui, 'days-14')).toBe('14 дн.')

  // Esc: up to the branch, which folds; then out of the menu, to her message.
  await ui.press({ key: 'key-back' })
  expect(await hereOf(ui)).toBe('stats')
  expect(await nodesOf(ui)).toEqual(['stats', 'settings', 'hide'])
  await ui.press({ key: 'key-back' })
  expect(await has(ui, /Токен-тян ♡/)).toBe(true)
  expect((await ui.find({ type: 'Button', key: 'menu' }))?.props.hotkey).toBe('1')

  // And opened again, it is where the person left it.
  await ui.press({ key: 'menu' })
  expect(await hereOf(ui)).toBe('stats')
  await ui.unmount()
})

test('a click on the open branch folds it; on «× Скрыть» she hides', async ($, on) => {
  engine(on)
  await begin($)

  const ui = await band($)

  await press(ui, 'menu', 'settings')
  expect(await hereOf(ui)).toBe('skin')
  await ui.press({ key: 'settings' })
  expect(await hereOf(ui)).toBe('settings')
  expect(await faceOf(ui, 'settings')).toBe('☼ Настройки ▸')

  await ui.press({ key: 'hide' })
  expect(await ui.find({ type: 'Button' })).toBe(undefined)
  await ui.unmount()
})

test('settings change in place: Enter or a click steps the value, the node shows it, the store keeps it', async ($, on) => {
  const { kept } = engine(on)

  await begin($)

  const ui = await band($)

  await press(ui, 'menu', 'settings')
  expect(await faceOf(ui, 'skin')).toBe('Скин: неко')

  // Enter on the cursor's node steps it; the menu stays, the cursor with it.
  await ui.press({ key: 'key-open' })
  expect(await faceOf(ui, 'skin')).toBe('Скин: сакура-ночь')
  expect(kept.get('skin')).toBe('sakura')
  expect(await hereOf(ui)).toBe('skin')

  // A click on another setting moves the cursor there and steps it.
  await ui.press({ key: 'ticker' })
  expect(await faceOf(ui, 'ticker')).toBe('Лента: →')
  expect(kept.get('ticker')).toBe('h')
  expect(await hereOf(ui)).toBe('ticker')

  // «Ворчу» says beside the cursor from how many tokens she warns.
  await press(ui, 'key-down')
  expect(await faceOf(ui, 'limit')).toBe('Ворчу: обычно')
  expect(await has(ui, /^ от 150 тыс\. токенов$/)).toBe(true)
  await ui.press({ key: 'key-open' })
  expect(await faceOf(ui, 'limit')).toBe('Ворчу: мягко')
  expect(await has(ui, /^ от 250 тыс\. токенов$/)).toBe(true)
  expect(kept.get('bigK')).toBe(250)

  // The language: the whole menu follows at once.
  await press(ui, 'key-down', 'key-open')
  expect(await faceOf(ui, 'lang')).toBe('Idioma: ES')
  expect((await ui.find({ type: 'Text', text: /^── ♡ menú › ajustes ─+$/ }))?.text).toContain('──')
  expect(await faceOf(ui, 'settings')).toBe('☼ Ajustes ▾')
  expect(kept.get('lang')).toBe('es')
  await ui.unmount()
})

test('a page replaces the menu with the way on top; «← Назад» brings the menu back, the cursor where it was', async ($, on) => {
  engine(on)
  await begin($)

  const ui = await band($)

  await press(ui, 'menu', 'stats', 'key-down', 'key-down', 'key-down', 'key-down')
  expect(await hereOf(ui)).toBe('saved')
  await ui.press({ key: 'key-open' })

  // «♡ Экономия»: the way to it above, its own buttons below.
  expect((await ui.find({ type: 'Text', text: /── ♡ меню › статистика › экономия/ }))?.text).toContain('──')
  expect(await nodesOf(ui)).toEqual(['back', 'hide'])
  expect(await digitsOf(ui)).toEqual([
    ['back', '1'],
    ['hide', '2'],
  ])

  await ui.press({ key: 'back' })
  expect(await hereOf(ui)).toBe('saved')
  expect((await ui.find({ type: 'Text', text: /^── ♡ меню › статистика ─+$/ }))?.text).toContain('──')

  // The session's statistics, then back, then out: her tip again.
  await press(ui, 'key-up', 'key-up', 'key-up', 'key-up', 'key-open')
  expect((await ui.find({ type: 'Text', text: /── ♡ меню › статистика › сессия/ }))?.text).toContain('──')
  await ui.press({ key: 'back' })
  expect(await hereOf(ui)).toBe('session')
  await press(ui, 'key-back', 'key-back')
  expect(await has(ui, /Токен-тян ♡/)).toBe(true)
  expect((await ui.find({ type: 'Button', key: 'menu' }))?.props.hotkey).toBe('1')
  await ui.unmount()
})

test('on a page of statistics 1 is «← Назад», 2 «× Скрыть», then her advice', async ($, on) => {
  engine(on, {}, HEAVY)
  await begin($, 'stats')

  const ui = await band($)

  expect(await digitsOf(ui)).toEqual([
    ['back', '1'],
    ['hide', '2'],
    ['act', '3'],
    ['later', '4'],
    ['agent', '5'],
  ])
  await ui.unmount()
})

test('a statistic opened by a command has no message behind it: back to the menu, then out closes her', async ($, on) => {
  engine(on)
  await begin($, 'saved')

  const ui = await band($)

  await ui.press({ key: 'back' })
  expect(await hereOf(ui)).toBe('saved')

  await ui.press({ key: 'key-back' })
  expect(await hereOf(ui)).toBe('stats')
  await ui.press({ key: 'key-back' })
  expect(await ui.find({ type: 'Button' })).toBe(undefined)
  await ui.unmount()
})

test('a branch longer than her picture is tall scrolls in a window with ↑ and ↓ marks', async ($, on) => {
  engine(on)
  await begin($)

  const ui = await band($)

  // Eight rows here: three on the top row, five for the settings' six.
  await press(ui, 'menu', 'settings')
  expect(await nodesOf(ui)).toEqual(['stats', 'settings', 'skin', 'size', 'ticker', 'limit', 'lang', 'hide'])
  expect(await has(ui, /^ {2}↓ $/)).toBe(true)
  expect(await has(ui, /^ {2}↑ $/)).toBe(false)

  // Down past the middle the window follows: the first leaf goes, the last comes.
  await press(ui, 'key-down', 'key-down', 'key-down')
  expect(await hereOf(ui)).toBe('limit')
  expect(await nodesOf(ui)).toEqual(['stats', 'settings', 'size', 'ticker', 'limit', 'lang', 'warm', 'hide'])
  expect(await has(ui, /^ {2}↑ $/)).toBe(true)
  expect(await has(ui, /^ {2}↓ $/)).toBe(false)

  await press(ui, 'key-down', 'key-down')
  expect(await hereOf(ui)).toBe('warm')
  expect(await faceOf(ui, 'warm')).toBe('Кэш: сжать')
  expect(await has(ui, /^ греть — платные пинги$/)).toBe(true)
  await ui.unmount()
})

test('a narrow window and her mini size keep the whole menu, and nothing runs past the window', async ($, on) => {
  const { kept } = engine(on)

  await begin($)

  const ui = await band($, NARROW)

  await press(ui, 'menu', 'settings', 'key-down')
  expect(across(await ui.drawn())).toBeLessThan(NARROW.columns + 1)
  expect(await hereOf(ui)).toBe('size')
  await ui.press({ key: 'key-open' })
  expect(kept.get('size')).toBe('mini')
  expect(await faceOf(ui, 'size')).toBe('Вид: мини')

  // Mini: her small picture beside the same menu, which still walks.
  expect(await ui.find({ type: 'Client', key: 'neko-mini' })).toBeDefined()
  expect(await nodesOf(ui)).toEqual(['stats', 'settings', 'skin', 'size', 'ticker', 'limit', 'lang', 'hide'])

  expect(across(await ui.drawn())).toBeLessThan(NARROW.columns + 1)

  for (const line of linesOf(await ui.drawn())) {
    expect([line, cellsOf(line) <= NARROW.columns]).toEqual([line, true])
  }

  await press(ui, 'key-back', 'key-back')
  expect(await has(ui, /Токен-тян ♡/)).toBe(true)
  await ui.unmount()
})

test('on the desktop and a phone a click walks it: «← Назад» stands in for the keys', async ($, on) => {
  engine(on)
  await begin($)

  for (const surface of ['desktop', 'mobile'] as const) {
    const ui = await band($, WIDE, surface)

    await ui.press({ key: 'menu' })
    expect(await nodesOf(ui)).toEqual(['stats', 'settings', 'hide'])
    expect(await ui.find({ type: 'Button', key: 'key-down' })).toBe(undefined)
    expect(await faceOf(ui, 'key-back')).toContain('← Назад')

    await ui.press({ key: 'settings' })

    const was = await faceOf(ui, 'skin')

    await ui.press({ key: 'skin' })
    expect([surface, (await faceOf(ui, 'skin')) === was]).toEqual([surface, false])
    await press(ui, 'key-back', 'key-back')
    expect((await ui.find({ type: 'Button', key: 'menu' }))?.props.hotkey).toBe('1')
    await ui.unmount()
  }
})

test('an older version’s page and the map’s setting are left behind', async ($, on) => {
  // Kept by the last version: the map turned off in the store, its settings
  // page open in the session's state, and a cursor on a node the menu has no
  // more. Each read as written until she writes it herself.
  const old = new Map<string, unknown>()

  engine(on, { map: false })
  on('state.get', async (_, e, next) => {
    const read = (await next(e)) as { value: { version: number } }

    return (old.has(e.key) ? { value: { ...read.value, value: old.get(e.key) } } : read) as never
  })
  on('state.set', (_, e, next) => {
    old.delete(e.key)

    return next(e)
  })
  await begin($)
  old.set('page', 'settings')
  old.set('cursor', 'map')

  const ui = await band($)

  // Her message, and the menu opens at its first node; no «Карта» anywhere.
  expect((await ui.find({ type: 'Button', key: 'menu' }))?.props.hotkey).toBe('1')
  await ui.press({ key: 'menu' })
  expect(await hereOf(ui)).toBe('stats')
  await ui.press({ key: 'settings' })
  expect(await ui.find({ type: 'Button', key: 'map' })).toBe(undefined)
  expect(await has(ui, /Карта/)).toBe(false)
  await ui.unmount()
})

test('the tree: its steps, its accordion, its window and the way in words', () => {
  expect(FIRST).toBe('stats')
  expect(MENU.map(one => one.id)).toEqual(['stats', 'settings', 'hide'])

  // ↑ and ↓ stay in the cursor's own row and stop at its ends.
  expect(stepOf('stats', -1)).toBe('stats')
  expect(stepOf('stats', 1)).toBe('settings')
  expect(stepOf('hide', 1)).toBe('hide')
  expect(stepOf('saved', 1)).toBe('tools')
  expect(stepOf('sessions', 1)).toBe('sessions')
  expect(stepOf('days-7', -1)).toBe('session')
  expect(openOf('settings')).toBe('skin')
  expect(upOf('warm')).toBe('settings')
  expect(upOf('settings')).toBe(undefined)
  expect(wayTo('days-30')).toEqual(['stats'])

  // At the top every branch is folded; inside one, only that one is open.
  expect(rowsOf('settings', 8).map(row => [row.id, row.isOpen])).toEqual([
    ['stats', false],
    ['settings', false],
    ['hide', false],
  ])
  expect(rowsOf('days-7', 8).filter(row => row.isOpen).map(row => row.id)).toEqual(['stats'])

  // Nine rows hold the settings whole; eight scroll them, the cursor kept near
  // the window's middle, a mark where more is hidden.
  expect(rowsOf('skin', 9).some(row => row.more !== undefined)).toBe(false)
  expect(rowsOf('skin', 8).map(row => `${row.id}${row.more === undefined ? '' : `:${row.more}`}`)).toEqual([
    'stats',
    'settings',
    'skin',
    'size',
    'ticker',
    'limit',
    'lang:below',
    'hide',
  ])
  expect(rowsOf('warm', 8).filter(row => row.depth === 1).map(row => row.id)).toEqual(['size', 'ticker', 'limit', 'lang', 'warm'])

  // Too few rows for anything: two leaves at least, the cursor among them.
  expect(rowsOf('lang', 3).filter(row => row.depth === 1).map(row => row.id)).toEqual(['limit', 'lang'])

  // The way's words, and the page a statistic is.
  expect(crumbsOf([], 'ru')).toBe('меню')
  expect(crumbsOf(wayTo('lang'), 'ru')).toBe('меню › настройки')
  expect(crumbsOf(stepsToPage('days-14'), 'ru')).toBe('меню › статистика › 14 дн.')
  expect(crumbsOf(stepsToPage('days-45'), 'en')).toBe('menu › statistics › 45 days')
  expect(pageOf({ isStats: true, period: 14 })).toBe('days-14')
  expect(pageOf({ isStats: true })).toBe('session')
  expect(pageOf({ isStats: true, chart: { days: [], spent: [], saved: [] } })).toBe('saved')
  // The journals' pages say which they are, over any span.
  expect(pageOf({ isStats: true, period: 7, view: 'tools' })).toBe('tools')
  expect(crumbsOf(stepsToPage('sessions'), 'ru')).toBe('меню › статистика › все сессии')
  expect(crumbsOf(stepsToPage('skills'), 'en')).toBe('menu › statistics › skills')
  expect(pageOf({})).toBe(undefined)
})
