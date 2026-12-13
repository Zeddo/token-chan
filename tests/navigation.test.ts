import type { On } from 'claude-code'
import { expect, mock, test, type Engine } from 'claude-code/testing'

import { crumbsOf, mapOf, placeOf, widthOf, type Mapped } from '../hooks/map'

// The menu's navigation: the same three buttons keep their digits on every
// message, the rule above names the way to where the person is, and the map
// beside the band marks it while the menu is walked, where the window has
// room, unless the settings turn it off.

const NOW = new Date(2026, 11, 12, 15, 0).getTime()
const WIDE = { columns: 200, rows: 50 }
const NARROW = { columns: 100, rows: 40 }

// She speaks Russian here, as these tests were written in it.
function engine(on: On, entries: Record<string, unknown> = {}): void {
  mock.clock(on, { now: NOW })
  mock.store(on, { lang: 'ru', ...entries })
  on('command.register', () => ({ value: { command: 'token-chan' } }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { context: { tokens: 20_000 }, rateLimits: [], startedAt: NOW } }) as never)
  // No journals here: the ledger cannot be read, and the scan does nothing.
  on('fs.read', () => {
    throw new Error('no ledger')
  })
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }) as never)
}

async function begin($: Engine, args = ''): Promise<void> {
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  await $.command.run({ command: 'token-chan', args } as never)
}

const band = ($: Engine, viewport = WIDE) =>
  $.ui.mount({
    plugin: 'token-chan',
    component: 'AbovePrompt',
    surface: 'terminal',
    viewport,
    props: { hasSurvey: false },
  } as never)

const flat = (row: readonly Mapped[]): string => row.map(one => one.text).join('')

test('on every message the same three come first: 1 Статистика, 2 Настройки, 3 Скрыть', async ($, on) => {
  engine(on)
  await begin($)

  const ui = await band($)
  const first = async () =>
    (await ui.findAll({ type: 'Button' })).slice(0, 3).map(one => [one.key, one.props.hotkey])

  // A daily tip.
  expect(await first()).toEqual([
    ['stats', '1'],
    ['settings', '2'],
    ['hide', '3'],
  ])

  // The heavy-session warning, which brings its own buttons after them.
  await $.command.run({ command: 'token-chan', args: 'big' } as never)
  expect(await first()).toEqual([
    ['stats', '1'],
    ['settings', '2'],
    ['hide', '3'],
  ])
  expect((await ui.find({ type: 'Button', key: 'compact' }))?.props.hotkey).toBe('4')
  await ui.unmount()
})

test('the map marks where the person is while the menu is walked, and not on her message', async ($, on) => {
  engine(on)
  await begin($)

  const ui = await band($)

  // Her message: the map stays away.
  expect(await ui.find({ type: 'Text', text: /♡ меню/ })).toBe(undefined)

  await ui.press({ key: 'stats' })
  expect((await ui.find({ type: 'Text', text: /≡ Статистика ◀/ }))?.text).toContain('├')
  expect((await ui.find({ type: 'Text', text: /меню › статистика: за сколько\?/ }))?.text).toContain('──')

  await ui.press({ key: 'saved' })
  expect((await ui.find({ type: 'Text', text: /♡ Экономия ◀/ }))?.text).toContain('└')
  expect(await ui.find({ type: 'Text', text: /≡ Статистика ◀/ })).toBe(undefined)
  expect((await ui.find({ type: 'Text', text: /меню › статистика › экономия/ }))?.text).toContain('──')

  // «← Назад» from a statistic goes one step up, to the statistics' choice.
  await ui.press({ key: 'back' })
  expect((await ui.find({ type: 'Text', text: /≡ Статистика ◀/ }))?.text).toContain('├')

  // And from there home: her tip again, the map gone.
  await ui.press({ key: 'back' })
  expect(await ui.find({ type: 'Text', text: /♡ меню/ })).toBe(undefined)
  expect(await ui.find({ type: 'Text', text: /♡ Экономия ◀|статистика › экономия/ })).toBe(undefined)
  expect((await ui.find({ type: 'Button', key: 'stats' }))?.props.hotkey).toBe('1')
  await ui.unmount()
})

test('a statistic opened by a command has no message behind it: «← Назад» from the choice closes her', async ($, on) => {
  engine(on)
  await begin($, 'saved')

  const ui = await band($)

  await ui.press({ key: 'back' })
  expect((await ui.find({ type: 'Text', text: /≡ Статистика ◀/ }))?.text).toContain('├')

  await ui.press({ key: 'back' })
  expect(await ui.find({ type: 'Button' })).toBe(undefined)
  await ui.unmount()
})

test('a narrow window keeps the band whole: no map, the rule still names the way', async ($, on) => {
  engine(on)
  await begin($)

  const ui = await band($, NARROW)

  await ui.press({ key: 'stats' })
  expect(await ui.find({ type: 'Text', text: /≡ Статистика ◀/ })).toBe(undefined)
  expect((await ui.find({ type: 'Text', text: /меню › статистика: за сколько\?/ }))?.text).toContain('──')
  await ui.unmount()
})

test('the settings turn the map off', async ($, on) => {
  engine(on)
  await begin($)

  const ui = await band($)

  await ui.press({ key: 'settings' })
  expect((await ui.find({ type: 'Text', text: /☼ Настройки ◀/ }))?.text).toContain('├')
  expect((await ui.find({ type: 'Button', key: 'map' }))?.text).toContain('Карта: да')

  await ui.press({ key: 'map' })
  expect(await ui.find({ type: 'Text', text: /☼ Настройки ◀/ })).toBe(undefined)
  expect((await ui.find({ type: 'Button', key: 'map' }))?.text).toContain('Карта: нет')
  await ui.unmount()
})

test('a map turned off in an earlier session stays off', async ($, on) => {
  engine(on, { map: false })
  await begin($)

  const ui = await band($)

  await ui.press({ key: 'stats' })
  expect(await ui.find({ type: 'Text', text: /≡ Статистика ◀/ })).toBe(undefined)
  await ui.unmount()
})

test('each place is marked once, the way to it lit, and the map is narrow enough', () => {
  const places = ['home', 'stats', 'session', 'days', 'saved', 'settings'] as const

  for (const here of places) {
    const rows = mapOf(here, 'ru')
    const marked = rows.filter(row => flat(row).endsWith(' ◀'))

    expect(marked.length).toBe(1)
    expect(widthOf(rows)).toBeLessThan(40)
  }

  // On «♡ Экономия» the root and «Статистика» are the way there.
  const way = mapOf('saved', 'ru')
    .flat()
    .filter(one => one.tone === 'way')
    .map(one => one.text)

  expect(way).toEqual(['♡ меню', '≡ Статистика'])

  expect(placeOf('main', { isStats: true, period: 14 })).toBe('days')
  expect(placeOf('main', { isStats: true })).toBe('session')
  expect(placeOf('main', {})).toBe('home')
  expect(placeOf('period', { isStats: true, period: 14 })).toBe('stats')
  expect(crumbsOf('days', { period: 14 }, 'ru')).toBe('меню › статистика › 14 дн.')
  expect(crumbsOf('home', {})).toBe(undefined)
})
