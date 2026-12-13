import type { On } from 'claude-code'
import { expect, mock, test, type Engine } from 'claude-code/testing'

import { drawChart, type Palette, type Segment } from '../hooks/chart'
import { LANGS, WORDS, pluralRu, pluralTwo } from '../hooks/i18n'
import { crumbsOf, mapOf, widthOf, type Mapped } from '../hooks/map'

// Her three languages: English unless the person picks another, by the
// command or the settings' button, and kept across sessions; every word in
// all three, and every one of them within her band's widths.

const NOW = new Date(2026, 11, 12, 15, 0).getTime()
const WIDE = { columns: 200, rows: 50 }
// Her band's widths, as register.tsx lays it out.
const TEXT_COLUMNS = 50
const STATS_COLUMNS = 66
const SHOUT_COLUMNS = 48
const NAME_COLUMNS = 9
const MAP_COLUMNS = 40
const PALETTE: Palette = { spent: 'S', without: 'W', gap: 'G', axis: 'A', text: 'T' }

// The engine beneath her; `described` gathers the command's line at each start,
// `kept` is her store, held here so that a test can read what she keeps.
function engine(on: On, entries: Record<string, unknown> = {}): { described: string[]; kept: Map<string, unknown> } {
  const w = { described: [] as string[], kept: new Map(Object.entries(entries)) }

  mock.clock(on, { now: NOW })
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
  on('command.register', (_, e) => {
    w.described.push(e.description)

    return { value: { command: 'token-chan' } } as never
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { context: { tokens: 20_000 }, rateLimits: [], startedAt: NOW } }) as never)
  on('fs.read', () => {
    throw new Error('no ledger')
  })
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }) as never)

  return w
}

async function start($: Engine): Promise<void> {
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
}

const say = async ($: Engine, args: string): Promise<string> =>
  String((await $.command.run({ command: 'token-chan', args } as never))?.text ?? '')

const band = ($: Engine, surface: 'terminal' | 'desktop' = 'terminal') =>
  $.ui.mount({
    plugin: 'token-chan',
    component: 'AbovePrompt',
    surface,
    viewport: WIDE,
    props: { hasSurvey: false },
  } as never)

const faceOf = async (ui: Awaited<ReturnType<typeof band>>, key: string): Promise<string> =>
  (await ui.find({ type: 'Button', key }))?.text ?? ''

test('by default she speaks English: a tip, its menu, the hint, the way and the command', async ($, on) => {
  const w = engine(on)

  await start($)
  expect(w.described[0] ?? '').toContain('Token-chan: show a token-saving tip')
  expect(await say($, '')).toBe('Token-chan is here, nya~ ♡')

  const ui = await band($)

  expect((await ui.find({ type: 'Text', text: /Token-chan ♡ new task — new session/ }))?.text).toContain('new session')
  expect(await faceOf(ui, 'stats')).toContain('≡ Statistics →')
  expect(await faceOf(ui, 'settings')).toContain('⚙ Settings →')
  expect(await faceOf(ui, 'hide')).toContain('✕ Hide')
  expect(await faceOf(ui, 'tip')).toContain('Tip →')
  expect((await ui.find({ type: 'Text', text: /↑ digits 1–4 in an empty prompt/ }))?.text).toContain('digits')
  expect((await ui.find({ type: 'Text', text: /── ♡ tip of the day/ }))?.text).toContain('──')

  // The digits never move, whatever the language.
  expect((await ui.findAll({ type: 'Button' })).slice(0, 3).map(one => [one.key, one.props.hotkey])).toEqual([
    ['stats', '1'],
    ['settings', '2'],
    ['hide', '3'],
  ])

  // The way and the map in English too.
  await ui.press({ key: 'stats' })
  expect((await ui.find({ type: 'Text', text: /menu › statistics: how many days\?/ }))?.text).toContain('──')
  expect((await ui.find({ type: 'Text', text: /≡ Statistics ◀/ }))?.text).toContain('├')
  expect(await faceOf(ui, 'saved')).toContain('♡ Saved')
  await ui.unmount()

  // Off the terminal her call stands still: «Senpai!».
  const desk = await band($, 'desktop')

  expect((await desk.find({ type: 'Text', text: /^ Senpai! / }))?.text).toContain('Senpai!')
  await desk.unmount()
})

test('her heavy-session warning in English carries «⇣ Compact» and «♡ Agent»', async ($, on) => {
  engine(on)
  await start($)
  await say($, 'big')

  const ui = await band($)

  expect((await ui.find({ type: 'Text', text: /Token-chan ♡ session got heavy: ~20k/ }))?.text).toContain('heavy')
  expect(await faceOf(ui, 'compact')).toContain('⇣ Compact')
  expect(await faceOf(ui, 'agent')).toContain('♡ Agent')
  expect(await faceOf(ui, 'mute')).toContain("It's needed, hush")
  expect((await ui.find({ type: 'Button', key: 'compact' }))?.props.hotkey).toBe('4')
  await ui.unmount()
})

test('/token-chan lang es switches to Spanish and keeps it; without a language she says which she speaks', async ($, on) => {
  const { kept } = engine(on)

  await start($)
  await say($, '')

  expect(await say($, 'lang')).toBe(
    'Token-chan: I speak English now. Choices: /token-chan lang en (English), ru (русский), es (español)',
  )
  expect(await say($, 'lang de')).toContain('I speak English now')

  // Nothing kept until she is asked; then the choice is kept.
  expect(kept.has('lang')).toBe(false)
  expect(await say($, 'lang ES')).toBe('Token-chan: ¡listo, ahora hablo español! ♡')
  expect(kept.get('lang')).toBe('es')

  // The menu follows at once; what she says next is in Spanish.
  const ui = await band($)

  expect(await faceOf(ui, 'stats')).toContain('≡ Estadísticas →')
  expect(await faceOf(ui, 'hide')).toContain('✕ Cerrar')

  await say($, '')
  expect((await ui.find({ type: 'Text', text: /Token-chan ♡ compacta la charla larga/ }))?.text).toContain('charla')
  expect((await ui.find({ type: 'Text', text: /── ♡ consejo del día/ }))?.text).toContain('──')
  expect(await say($, 'lang')).toContain('ahora hablo español')
  expect(await say($, 'hide')).toBe('Token-chan se escondió (=^-^=)ノ')
  await ui.unmount()
})

test('a new session with Spanish kept in the store speaks Spanish from the start', async ($, on) => {
  const w = engine(on, { lang: 'es' })

  await start($)
  expect(w.described[0] ?? '').toContain('Token-chan: muestra un consejo para ahorrar tokens')
  expect(await say($, '')).toBe('Token-chan está aquí, nya~ ♡')

  const ui = await band($)

  expect((await ui.find({ type: 'Text', text: /Token-chan ♡ tarea nueva — sesión nueva/ }))?.text).toContain('sesión')
  expect(await faceOf(ui, 'settings')).toContain('⚙ Ajustes →')
  expect((await ui.find({ type: 'Text', text: /↑ números 1–4 con la entrada vacía/ }))?.text).toContain('números')

  await say($, 'stale')
  expect((await ui.find({ type: 'Text', text: /me dormí, la caché se enfrió \(pausa 2 h 15 min\)/ }))?.text).toContain(
    'caché',
  )
  expect(await faceOf(ui, 'compact')).toContain('⇣ Compactar')

  await ui.press({ key: 'stats' })
  expect((await ui.find({ type: 'Text', text: /menú › estadísticas: ¿cuántos días\?/ }))?.text).toContain('──')
  expect(await faceOf(ui, 'days-7')).toContain('7 días')
  await ui.unmount()
})

test('the settings button cycles the language en → ru → es, kept in the store', async ($, on) => {
  const { kept } = engine(on)

  await start($)
  await say($, '')

  const ui = await band($)

  await ui.press({ key: 'settings' })
  expect(await faceOf(ui, 'lang')).toContain('Language: EN')
  // After the five older settings, before «← Back».
  expect((await ui.find({ type: 'Button', key: 'lang' }))?.props.hotkey).toBe('6')
  expect((await ui.find({ type: 'Button', key: 'back' }))?.props.hotkey).toBe('7')

  await ui.press({ key: 'lang' })
  expect(await faceOf(ui, 'lang')).toContain('Язык: RU')
  expect(await faceOf(ui, 'map')).toContain('Карта: да')
  expect(kept.get('lang')).toBe('ru')
  expect((await ui.find({ type: 'Text', text: /меню › настройки/ }))?.text).toContain('──')

  await ui.press({ key: 'lang' })
  expect(await faceOf(ui, 'lang')).toContain('Idioma: ES')
  expect(await faceOf(ui, 'map')).toContain('Mapa: sí')
  expect(kept.get('lang')).toBe('es')

  await ui.press({ key: 'lang' })
  expect(await faceOf(ui, 'lang')).toContain('Language: EN')
  expect(kept.get('lang')).toBe('en')
  await ui.unmount()
})

// Calls an entry that is a function with sample figures; what it gives must
// be words.
const SAMPLE_ARGS = [7, 3, 2, 9] as const

function holes(path: string, reference: unknown, other: unknown): string[] {
  if (typeof reference === 'string') {
    return typeof other === 'string' && other.trim() !== '' ? [] : [path]
  }

  if (typeof reference === 'function') {
    if (typeof other !== 'function') {
      return [path]
    }

    const given: unknown = (other as (...args: unknown[]) => unknown)(...SAMPLE_ARGS)
    const words = Array.isArray(given) ? given : [given]

    return words.length > 0 && words.every(one => typeof one === 'string' && one.trim() !== '') ? [] : [`${path}()`]
  }

  if (Array.isArray(reference)) {
    if (!Array.isArray(other) || other.length !== reference.length) {
      return [`${path} (length)`]
    }

    return reference.flatMap((one, at) => holes(`${path}[${at}]`, one, other[at]))
  }

  if (reference !== null && typeof reference === 'object') {
    if (other === null || typeof other !== 'object') {
      return [path]
    }

    const keys = new Set([...Object.keys(reference), ...Object.keys(other)])

    return [...keys].flatMap(key =>
      holes(path === '' ? key : `${path}.${key}`, (reference as Record<string, unknown>)[key], (other as Record<string, unknown>)[key]),
    )
  }

  return []
}

test('every entry of the dictionary is there and has words, in all three languages', () => {
  for (const lang of LANGS) {
    expect(holes('', WORDS.en, WORDS[lang])).toEqual([])
    // And the other way round: none is English's alone.
    expect(holes('', WORDS[lang], WORDS.en)).toEqual([])
    expect(WORDS[lang].code).toBe(lang)
  }

  // The plural helpers: Russian has three forms, English and Spanish two.
  expect([1, 2, 5, 11, 21, 22, 25, 112].map(count => pluralRu(count, 'сжатие', 'сжатия', 'сжатий'))).toEqual([
    'сжатие',
    'сжатия',
    'сжатий',
    'сжатий',
    'сжатие',
    'сжатия',
    'сжатий',
    'сжатий',
  ])
  expect([0, 1, 2].map(count => pluralTwo(count, 'day', 'days'))).toEqual(['days', 'day', 'days'])
  expect(WORDS.en.savedSome('0.97', WORDS.en.kilo(256), 1)).toBe('≈ $0.97 · 256k tokens — 1 compaction of mine, estimate')
  expect(WORDS.es.savedSome('0.97', WORDS.es.kilo(256), 2)).toBe('≈ $0.97 · 256 mil tokens — 2 compactaciones mías, estimado')
  expect(WORDS.ru.savedSome('0.97', WORDS.ru.kilo(256), 1)).toBe('≈ $0.97 · 256 тыс. токенов — 1 сжатие Токен-тян, оценка')
  expect([WORDS.en.days(1), WORDS.es.days(1), WORDS.ru.days(1)]).toEqual(['1 day', '1 día', '1 дн.'])
})

const text = (row: readonly Segment[]): string => row.map(one => one.text).join('')

// Thirty days that look real, then a year of large figures.
function days(count: number, spent: number, saved: number): { days: string[]; spent: number[]; saved: number[] } {
  const all = Array.from({ length: count }, (_, at) => {
    const date = new Date(2026, 0, 1 + at)

    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  })

  return { days: all, spent: all.map((_, at) => spent + (at % 7)), saved: all.map((_, at) => (at < count / 2 ? 0 : saved)) }
}

test('in every language the map, the way, the chart, the row names, her calls and her tips fit', () => {
  const places = ['home', 'stats', 'session', 'days', 'saved', 'settings'] as const
  const flat = (row: readonly Mapped[]): string => row.map(one => one.text).join('')

  for (const lang of LANGS) {
    const w = WORDS[lang]

    // The map: narrow enough, each place marked once.
    for (const here of places) {
      const rows = mapOf(here, lang)

      expect(widthOf(rows)).toBeLessThan(MAP_COLUMNS)
      expect(rows.filter(row => flat(row).endsWith(' ◀')).length).toBe(1)

      // The rule above her message: its words and the line's start.
      const crumbs = crumbsOf(here, { period: 365 }, lang)

      expect(`── ♡ ${crumbs ?? ''} `.length <= TEXT_COLUMNS).toBe(true)
    }

    // The chart and its legend within the statistics' width, and its quiet lines.
    for (const chart of [days(30, 4, 1.5), days(365, 9_000, 600)]) {
      for (const line of drawChart(chart, { columns: STATS_COLUMNS, rows: 8 }, PALETTE, lang).map(text)) {
        expect(line.length <= STATS_COLUMNS).toBe(true)
      }
    }

    expect(w.chart.missing.length <= STATS_COLUMNS).toBe(true)
    expect(w.chart.empty(365).length <= STATS_COLUMNS).toBe(true)

    // The statistics' row names.
    for (const name of Object.values(w.rows)) {
      expect(name.length <= NAME_COLUMNS).toBe(true)
    }

    // Her call: the call word, then the shout, on one plate.
    for (const tail of [...Object.values(w.shouts).flat(), w.fallbackShout, w.wokeShout]) {
      expect(` ${w.call} ${tail} `.length <= SHOUT_COLUMNS).toBe(true)
    }

    expect(w.callStretched.length <= SHOUT_COLUMNS).toBe(true)

    // Her tips: the title beside her name, each line within the message.
    for (const one of w.tips) {
      expect(`${w.name} ♡ ${one.title}`.length <= TEXT_COLUMNS).toBe(true)

      for (const line of one.lines) {
        expect(line.length <= TEXT_COLUMNS).toBe(true)
      }
    }
  }
})
