import type { On } from 'claude-code'
import { expect, mock, test, type Engine, type Mounted } from 'claude-code/testing'

import { drawChart, type Palette, type Segment } from '../hooks/chart'
import { LANGS, WORDS, pluralOne, pluralRu, pluralTwo } from '../hooks/i18n'
import { MENU, crumbsOf, rowsOf, stepsToPage, wayTo, type Row as MapRow } from '../hooks/map'
import { cellsOf } from '../hooks/width'

// Her five languages: English unless the person picks another, by the
// command or the settings' button, and kept across sessions; every word in
// all five, and every one of them within her band's widths, counted in cells
// as the terminal draws them (a Japanese or Chinese character takes two).

const NOW = new Date(2026, 11, 12, 15, 0).getTime()
const MINUTE = 60_000
const WIDE = { columns: 200, rows: 50 }
// Her band's widths, as register.tsx lays it out.
const TEXT_COLUMNS = 50
const STATS_COLUMNS = 66
const SHOUT_COLUMNS = 48
const NAME_COLUMNS = 9
// Japanese names may take up to this many: the names' column widens to fit.
const NAME_MAX_COLUMNS = 12
// A row of the menu: its lead, its face, and «◀» after the widest of them.
const MAP_COLUMNS = 40
const PALETTE: Palette = { spent: 'S', without: 'W', gap: 'G', axis: 'A', text: 'T' }
const LIGHT = { context: { tokens: 20_000 }, rateLimits: [], startedAt: NOW }

// The engine beneath her; `described` gathers the command's line at each start,
// `kept` is her store, held here so that a test can read what she keeps.
function engine(
  on: On,
  entries: Record<string, unknown> = {},
  usage: unknown = LIGHT,
): { described: string[]; kept: Map<string, unknown> } {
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
  on('session.usage', () => ({ value: usage }) as never)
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
  expect(await faceOf(ui, 'menu')).toContain('≡ Menu')
  expect(await faceOf(ui, 'hide')).toContain('× Hide')
  expect(await faceOf(ui, 'tip')).toContain('Tip →')
  expect((await ui.find({ type: 'Text', text: /↑ digits 1–3 in an empty prompt/ }))?.text).toContain('digits')
  expect((await ui.find({ type: 'Text', text: /── ♡ tip of the day/ }))?.text).toContain('──')

  // The digits never move, whatever the language.
  expect((await ui.findAll({ type: 'Button' })).slice(0, 2).map(one => [one.key, one.props.hotkey])).toEqual([
    ['menu', '1'],
    ['hide', '2'],
  ])

  // The menu, its way and what its keys do, in English too.
  await ui.press({ key: 'menu' })
  await ui.press({ key: 'stats' })
  expect((await ui.find({ type: 'Text', text: /^── ♡ menu › statistics ─+$/ }))?.text).toContain('──')
  expect(await faceOf(ui, 'stats')).toBe('≡ Statistics ▾')
  expect(await faceOf(ui, 'settings')).toBe('☼ Settings ▸')
  expect(await faceOf(ui, 'saved')).toContain('♡ Saved')
  expect(await faceOf(ui, 'days-30')).toBe('30 days')
  expect(await faceOf(ui, 'key-open')).toBe('Enter open')
  expect(await faceOf(ui, 'key-back')).toBe('Esc back')
  expect((await ui.find({ type: 'Text', text: /^ choose · $/ }))?.text).toContain('choose')

  // Up and out, back to her tip.
  await ui.press({ key: 'key-back' })
  await ui.press({ key: 'key-back' })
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
  expect((await ui.find({ type: 'Button', key: 'compact' }))?.props.hotkey).toBe('3')
  await ui.unmount()
})

test('/token-chan lang es switches to Spanish and keeps it; without a language she says which she speaks', async ($, on) => {
  const { kept } = engine(on)

  await start($)
  await say($, '')

  expect(await say($, 'lang')).toBe(
    'Token-chan: I speak English now. Choices: /token-chan lang en (English), ru (русский), es (español), ja (日本語), zh (中文)',
  )
  expect(await say($, 'lang de')).toContain('I speak English now')

  // Nothing kept until she is asked; then the choice is kept.
  expect(kept.has('lang')).toBe(false)
  expect(await say($, 'lang ES')).toBe('Token-chan: ¡listo, ahora hablo español! ♡')
  expect(kept.get('lang')).toBe('es')

  // The menu follows at once; what she says next is in Spanish.
  const ui = await band($)

  expect(await faceOf(ui, 'menu')).toContain('≡ Menú')
  expect(await faceOf(ui, 'hide')).toContain('× Cerrar')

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
  expect(await faceOf(ui, 'menu')).toContain('≡ Menú')
  expect((await ui.find({ type: 'Text', text: /↑ números 1–3 con la entrada vacía/ }))?.text).toContain('números')

  await say($, 'stale')
  expect((await ui.find({ type: 'Text', text: /me dormí, la caché se enfrió \(pausa 2 h 15 min\)/ }))?.text).toContain(
    'caché',
  )
  expect(await faceOf(ui, 'compact')).toContain('⇣ Compactar')

  await ui.press({ key: 'menu' })
  await ui.press({ key: 'stats' })
  expect((await ui.find({ type: 'Text', text: /^── ♡ menú › estadísticas ─+$/ }))?.text).toContain('──')
  expect(await faceOf(ui, 'days-7')).toContain('7 días')
  await ui.unmount()
})

test('the language node cycles en → ru → es → ja → zh → en in place, kept in the store', async ($, on) => {
  const { kept } = engine(on)

  await start($)
  await say($, '')

  const ui = await band($)
  // The node keeps its place, and the menu around it follows the language.
  const seen = async () => [
    await faceOf(ui, 'lang'),
    await faceOf(ui, 'ticker'),
    await faceOf(ui, 'warm'),
    (await ui.find({ type: 'Text', text: /^── ♡ / }))?.text.replace(/ ─+$/, ''),
  ]

  // The menu, its settings, and down their branch to the language.
  await ui.press({ key: 'menu' })
  await ui.press({ key: 'settings' })

  for (let step = 0; step < 4; step += 1) {
    await ui.press({ key: 'key-down' })
  }

  expect(await seen()).toEqual(['Language: EN', 'Ticker: ↓', 'Cache: compact', '── ♡ menu › settings'])

  await ui.press({ key: 'key-open' })
  expect(await seen()).toEqual(['Язык: RU', 'Лента: ↓', 'Кэш: сжать', '── ♡ меню › настройки'])
  expect(kept.get('lang')).toBe('ru')

  await ui.press({ key: 'lang' })
  expect(await seen()).toEqual(['Idioma: ES', 'Cinta: ↓', 'Caché: compactar', '── ♡ menú › ajustes'])
  expect(kept.get('lang')).toBe('es')

  await ui.press({ key: 'key-open' })
  expect(await seen()).toEqual(['言語: JA', '流れ: ↓', 'キャッシュ: 圧縮', '── ♡ メニュー › 設定'])
  expect(kept.get('lang')).toBe('ja')

  await ui.press({ key: 'key-open' })
  expect(await seen()).toEqual(['语言: ZH', '滚动: ↓', '缓存: 压缩', '── ♡ 菜单 › 设置'])
  expect(kept.get('lang')).toBe('zh')

  await ui.press({ key: 'key-open' })
  expect(await faceOf(ui, 'lang')).toBe('Language: EN')
  expect(kept.get('lang')).toBe('en')
  expect(await faceOf(ui, 'key-down')).toBe('↓')
  await ui.unmount()
})

test('/token-chan lang ja and lang zh switch and are kept; a new session starts in the kept one', async ($, on) => {
  const { kept } = engine(on)

  await start($)
  await say($, '')

  expect(await say($, 'lang ja')).toBe('トークンちゃん：はーい、これからは日本語で話すね ♡')
  expect(kept.get('lang')).toBe('ja')

  const ui = await band($)

  expect(await faceOf(ui, 'menu')).toContain('≡ メニュー')
  expect(await faceOf(ui, 'hide')).toContain('× 隠す')
  expect(await say($, 'lang')).toContain('今は日本語で話しています')

  expect(await say($, 'lang ZH')).toBe('Token酱：好的，现在我说中文啦 ♡')
  expect(kept.get('lang')).toBe('zh')
  expect(await faceOf(ui, 'menu')).toContain('≡ 菜单')
  await say($, 'stale')
  expect((await ui.find({ type: 'Text', text: /Token酱 ♡ 我睡着了，缓存凉了（离开 2 小时 15 分钟）/ }))?.text).toContain('缓存')
  expect(await faceOf(ui, 'compact')).toContain('⇣ 压缩')
  expect(await say($, 'hide')).toBe('Token酱躲起来啦 (=^-^=)ノ')
  await ui.unmount()
})

test('a new session with Japanese kept speaks Japanese from its command line on', async ($, on) => {
  const w = engine(on, { lang: 'ja' })

  await start($)
  expect(w.described[0] ?? '').toContain('トークンちゃん：トークン節約のヒントを表示')
  expect(w.described[0] ?? '').toContain('lang en, ru, es, ja, zh')
  expect(await say($, '')).toBe('トークンちゃん、ここにいるにゃ〜 ♡')

  const ui = await band($)

  expect((await ui.find({ type: 'Text', text: /トークンちゃん ♡ 新しい作業は新しいセッションで/ }))?.text).toContain('セッション')
  expect((await ui.find({ type: 'Text', text: /↑ 入力欄が空なら数字 1–3/ }))?.text).toContain('数字')

  await ui.press({ key: 'menu' })
  await ui.press({ key: 'stats' })
  expect((await ui.find({ type: 'Text', text: /^── ♡ メニュー › 統計 ─+$/ }))?.text).toContain('──')
  expect(await faceOf(ui, 'days-7')).toContain('7日間')
  expect(await faceOf(ui, 'key-back')).toBe('Esc 戻る')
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

test('every entry of the dictionary is there and has words, in all five languages', () => {
  expect([...LANGS]).toEqual(['en', 'ru', 'es', 'ja', 'zh'])

  for (const lang of LANGS) {
    expect(holes('', WORDS.en, WORDS[lang])).toEqual([])
    // And the other way round: none is English's alone.
    expect(holes('', WORDS[lang], WORDS.en)).toEqual([])
    expect(WORDS[lang].code).toBe(lang)
  }

  // Japanese and Chinese have one form for every count.
  expect([0, 1, 2, 5].map(count => pluralOne(count, '回'))).toEqual(['回', '回', '回', '回'])
  expect(WORDS.ja.savedSome('0.97', WORDS.ja.kilo(256), 1)).toBe('≈ $0.97 · 256K トークン — 圧縮 1回、推定')
  expect(WORDS.zh.savedSome('0.97', WORDS.zh.kilo(256), 2)).toBe('≈ $0.97 · 256K token — 压缩 2 次，估算')
  expect([WORDS.ja.days(1), WORDS.ja.days(30), WORDS.zh.days(1), WORDS.zh.days(30)]).toEqual([
    '1日間',
    '30日間',
    '1 天',
    '30 天',
  ])
  expect(WORDS.ja.wastedSome('1.00', '2M', 3)).toBe('≈ $1.00 · 2M — 冷めたキャッシュを 3回起こした')
  expect(WORDS.zh.wastedSome('1.00', '2M', 1)).toBe('≈ $1.00 · 2M — 唤醒了 1 次凉掉的缓存')

  // Claude Code's own commands are never translated.
  for (const lang of ['ja', 'zh'] as const) {
    expect(WORDS[lang].nextStep).toContain('/clear')
    expect(WORDS[lang].compactAdvice).toContain('/compact')
    expect(WORDS[lang].agentPrompt).toContain('~/.claude/agents')
    expect(WORDS[lang].description).toContain('lang en, ru, es, ja, zh')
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
  expect(WORDS.en.savedSome('0.97', WORDS.en.kilo(256), 1)).toBe('≈ $0.97 · 256k tokens — 1 compaction, estimate')
  expect(WORDS.es.savedSome('0.97', WORDS.es.kilo(256), 2)).toBe('≈ $0.97 · 256 mil tokens — 2 compactaciones, estimado')
  expect(WORDS.ru.savedSome('0.97', WORDS.ru.kilo(256), 1)).toBe('≈ $0.97 · 256 тыс. токенов — 1 сжатие, оценка')

  // Her pings that kept the cache warm are named after the compactions, and
  // only where there were some; pings alone read without compactions.
  expect(WORDS.ru.savedSome('0.97', WORDS.ru.kilo(256), 1, 2)).toBe('≈ $0.97 · 256 тыс. токенов — 1 сжатие, 2 пинга, оценка')
  expect(WORDS.ru.savedSome('-0.06', WORDS.ru.kilo(-300), 0, 5)).toBe('≈ $-0.06 · -300 тыс. токенов — 5 пингов, оценка')
  expect(WORDS.en.savedSome('0.97', WORDS.en.kilo(256), 2, 1)).toBe('≈ $0.97 · 256k tokens — 2 compactions, 1 ping, estimate')
  expect(WORDS.es.savedSome('0.97', WORDS.es.kilo(256), 0, 3)).toBe('≈ $0.97 · 256 mil tokens — 3 pings, estimado')
  expect(WORDS.ja.savedSome('0.97', WORDS.ja.kilo(256), 1, 3)).toBe('≈ $0.97 · 256K トークン — 圧縮 1回、保温 3回、推定')
  expect(WORDS.zh.savedSome('0.97', WORDS.zh.kilo(256), 0, 2)).toBe('≈ $0.97 · 256K token — 保温 2 次，估算')

  // «♡ Saved» counts Claude Code's compactions while the person is away
  // too: no word of it says they are hers alone.
  for (const lang of LANGS) {
    const w = WORDS[lang]

    expect(w.savingsWhose).toContain('Claude Code')
    expect(w.idleTitle).toContain('Claude Code')
    expect(w.idleCounted(w.buttons.saved.face)).toContain(w.buttons.saved.face)
  }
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

// Every face a node of the menu can show in a language, its values all tried.
const facesOf = (w: (typeof WORDS)['en'], row: MapRow): string[] => {
  const days = /^days-(\d+)$/.exec(row.id)?.[1]

  return row.isBranch
    ? [`${row.id === 'stats' ? w.map.stats : w.map.settings} ${row.isOpen ? '▾' : '▸'}`]
    : days !== undefined
      ? [w.daysFace(Number(days))]
      : row.id === 'session'
        ? [w.buttons.session.face]
        : row.id === 'saved'
          ? [w.buttons.saved.face]
          : row.id === 'tools' || row.id === 'skills' || row.id === 'sessions'
            ? [w.buttons[row.id].face]
          : row.id === 'hide'
            ? [w.buttons.hide.face]
            : row.id === 'skin'
              ? Object.values(w.skins).map(w.skinFace)
              : row.id === 'size'
                ? [w.sizeFace(true), w.sizeFace(false)]
                : row.id === 'ticker'
                  ? [w.tickerFace('↓'), w.tickerFace('→')]
                  : row.id === 'limit'
                    ? Object.values(w.strictness).map(w.limitFace)
                    : row.id === 'lang'
                      ? LANGS.map(one => w.langFace(one.toUpperCase()))
                      : [w.warmFace(true), w.warmFace(false)]
}
// How a row of the menu starts: the open branch's mark, or a leaf's line.
const leadOf = (row: MapRow): string => (row.depth === 0 ? '▶ ' : '  │ ')
const NODES = MENU.flatMap(one => [one.id, ...(one.kids ?? []).map(kid => kid.id)])

test('in every language the menu, the way, the chart, the row names, her calls and her tips fit, in cells', () => {
  // Each failure names its language and words.
  const fits = (lang: string, words: string, most: number) => expect([lang, words, cellsOf(words) <= most]).toEqual([lang, words, true])

  for (const lang of LANGS) {
    const w = WORDS[lang]

    // The menu with the cursor on each node, every value tried: each row with
    // its lead, then «◀» two cells after the widest, narrow enough; a gloss
    // beside it within a message's width; the way above within it too.
    for (const here of NODES) {
      const rows = rowsOf(here, 8)
      const reach = Math.max(...rows.flatMap(row => facesOf(w, row).map(face => cellsOf(leadOf(row) + face))))

      expect([lang, here, reach + 3 <= MAP_COLUMNS]).toEqual([lang, here, true])
      fits(lang, `── ♡ ${crumbsOf(wayTo(here), lang)} `, TEXT_COLUMNS)

      for (const gloss of here === 'limit' ? [w.gloss.limit(250)] : here === 'warm' ? [w.gloss.warm] : []) {
        fits(lang, `${' '.repeat(reach + 3)}${gloss}`, TEXT_COLUMNS)
      }
    }

    // The way above each page of statistics, a long span too.
    for (const page of ['session', 'days-365', 'saved']) {
      fits(lang, `── ♡ ${crumbsOf(stepsToPage(page), lang)} `, TEXT_COLUMNS)
    }

    // The menu's last row: what its keys do.
    fits(lang, `↑ ↓ ${w.keys.choose} · Enter ${w.keys.open} · Esc ${w.keys.back}`, TEXT_COLUMNS)

    // The chart and its legend within the statistics' width, and its quiet lines.
    for (const chart of [days(30, 4, 1.5), days(365, 9_000, 600)]) {
      for (const line of drawChart(chart, { columns: STATS_COLUMNS, rows: 8 }, PALETTE, lang).map(text)) {
        fits(lang, line, STATS_COLUMNS)
      }
    }

    fits(lang, w.chart.missing, STATS_COLUMNS)
    fits(lang, w.chart.empty(365), STATS_COLUMNS)

    // The statistics' row names: nine cells, as before, for the three older
    // languages; Japanese widens the column a little.
    for (const name of Object.values(w.rows)) {
      fits(lang, name, ['en', 'ru', 'es'].includes(lang) ? NAME_COLUMNS : NAME_MAX_COLUMNS)
    }

    // Her call: the call word, then the shout, on one plate.
    for (const tail of [...Object.values(w.shouts).flat(), w.fallbackShout, w.wokeShout, w.idleShout]) {
      fits(lang, ` ${w.call} ${tail} `, SHOUT_COLUMNS)
    }

    fits(lang, w.callStretched, SHOUT_COLUMNS)

    // Back after Claude Code compacted while they were away: the title beside
    // her name, its lines and the rule's word within the message.
    fits(lang, `${w.name} ♡ ${w.idleTitle}`, TEXT_COLUMNS)
    fits(lang, w.wokeWas(1000, 30), TEXT_COLUMNS)
    fits(lang, w.idleCounted(w.buttons.saved.face), TEXT_COLUMNS)
    fits(lang, `── ♡ ${w.idleTag} `, TEXT_COLUMNS)

    // «♡ Saved»'s line of whose compactions it counts, on one row: the mark,
    // the names' column and its rule take their cells first. So does the
    // verdict for pings alone. How it is counted, and a row with both counts,
    // may widen the band a little, as they always have, never past the
    // statistics' width.
    const row = STATS_COLUMNS - 4 - (['en', 'ru', 'es'].includes(lang) ? NAME_COLUMNS : NAME_MAX_COLUMNS)

    fits(lang, w.savingsWhose, row)
    fits(lang, w.savingsWarm, row)
    fits(lang, w.savingsHow, STATS_COLUMNS)
    fits(lang, w.savedSome('-12.34', w.kilo(-999), 22, 3), STATS_COLUMNS)

    // Back to a cache her pings kept warm: the title, its lines, the rule's
    // word and her call; a line of the pings closes a note of compaction.
    fits(lang, `${w.name} ♡ ${w.warmTitle}`, TEXT_COLUMNS)
    fits(lang, `── ♡ ${w.warmTag} `, TEXT_COLUMNS)
    fits(lang, ` ${w.call} ${w.warmShout} `, SHOUT_COLUMNS)

    for (const line of [
      w.warmPings(3, '12.34'),
      w.warmRewrite('123.45'),
      w.warmCounted(w.buttons.saved.face),
      w.warmMoot,
      w.warmLost,
      w.wokePings(3, '12.34'),
    ]) {
      fits(lang, line, TEXT_COLUMNS)
    }

    // Her tips: the title beside her name, each line within the message.
    for (const one of w.tips) {
      fits(lang, `${w.name} ♡ ${one.title}`, TEXT_COLUMNS)

      for (const line of one.lines) {
        fits(lang, line, TEXT_COLUMNS)
      }
    }
  }
})

// A drawn element, as `ui.drawn()` gives it.
type Drawn = { type?: string; props?: Record<string, unknown>; children?: unknown[] }

const textOf = (node: unknown): string =>
  typeof node === 'string' || typeof node === 'number'
    ? String(node)
    : node !== null && typeof node === 'object'
      ? ((node as Drawn).children ?? []).map(textOf).join('')
      : ''

// The cells across a drawn element takes, as the terminal lays it out: a Text
// its widest line, an element with a width (a Client) that width, a row Box
// its children side by side, a column Box its widest child.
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

// Every line of text drawn.
const linesOf = (node: unknown): string[] =>
  node === null || typeof node !== 'object'
    ? []
    : (node as Drawn).type === 'Text'
      ? textOf(node).split('\n')
      : ((node as Drawn).children ?? []).flatMap(linesOf)

// A drawing on the terminal, whose moving parts can be stepped on.
type Drawing = Mounted<'terminal', 'AbovePrompt'>

// The band as drawn: the cells across it, and every line of its text.
async function layoutOf(ui: Drawing): Promise<{ whole: number; lines: string[] }> {
  const root = await ui.drawn()

  return { whole: across(root), lines: linesOf(root) }
}

// What each of her moving parts (her call, her message, her picture, her
// breath) draws, over its first seconds: never wider than its region.
async function misfits(ui: Drawing): Promise<string[]> {
  const found: string[] = []

  for (const ms of [0, 400, 1500, 6000]) {
    await ui.advance(ms)

    for (const one of await ui.findAll({ type: 'Client' })) {
      const width = Number(one.props.width)

      if (one.key !== undefined && width > 0) {
        const drawn = across(await ui.drawn({ in: one.key }))

        if (drawn > width) {
          found.push(`${one.key} at +${ms} ms: ${drawn} cells in ${width}`)
        }
      }
    }
  }

  return found
}

const NARROW_80 = { columns: 80, rows: 40 }
const WIDE_160 = { columns: 160, rows: 50 }
const ROOMY = { columns: 400, rows: 50 }
// A session worth every row of the statistics: heavy, a warm cache, limits, a cost.
const HEAVY = {
  context: { tokens: 160_000, percent: 80 },
  promptCache: { isWarm: true, ttl: '1h', expiresAt: NOW + 50 * MINUTE },
  rateLimits: [
    { kind: 'five_hour', percentUsed: 40 },
    { kind: 'seven_day', percentUsed: 12 },
  ],
  cost: { usd: 3.2 },
  startedAt: NOW - 80 * MINUTE,
}

// Her message, her menu on each branch and two pages of statistics, each
// drawn three times over (roomy with its moving parts stepped, at 80 and at
// 160 columns): more than the default five seconds, so it gets twenty.
for (const lang of ['ja', 'zh'] as const) {
  test(`in ${lang} nothing runs past the window on her message, her menu and its pages; digits 1–2 stay`, { timeoutMs: 20_000 }, async ($, on) => {
    engine(on, { lang }, HEAVY)
    await start($)
    await say($, '')

    const at = (viewport: { columns: number; rows: number }) =>
      $.ui.mount({
        plugin: 'token-chan',
        component: 'AbovePrompt',
        surface: 'terminal',
        viewport,
        props: { hasSurvey: false },
      } as never) as Promise<Drawing>
    // Presses, as the person makes them; what she shows stays for the next mount.
    const press = async (...keys: string[]) => {
      const ui = await at(WIDE_160)

      for (const key of keys) {
        await ui.press({ key })
      }

      await ui.unmount()
    }
    const digits = async () => {
      const ui = await at(NARROW_80)
      const first = (await ui.findAll({ type: 'Button' })).slice(0, 2).map(one => [one.key, one.props.hotkey])

      await ui.unmount()

      return first
    }
    // One place of hers: her moving parts within their regions, no line wider
    // than the window at 80 columns, and the whole band within it at 160; her
    // menu, whose way's rule fits the room it has, at 80 too.
    const check = async (place: string) => {
      const roomy = await at(ROOMY)

      expect([place, await misfits(roomy)]).toEqual([place, []])
      await roomy.unmount()

      for (const viewport of [NARROW_80, WIDE_160]) {
        const ui = await at(viewport)
        const seen = await layoutOf(ui)
        const where = `${place} at ${viewport.columns}`

        if (viewport === WIDE_160 || place.startsWith('menu')) {
          expect([where, seen.whole <= viewport.columns]).toEqual([where, true])
        }

        for (const line of seen.lines) {
          expect([where, line, cellsOf(line) <= viewport.columns]).toEqual([where, line, true])
        }

        await ui.unmount()
      }
    }

    // Her tip: 1 the menu, 2 hide, whatever the language.
    expect(await digits()).toEqual([
      ['menu', '1'],
      ['hide', '2'],
    ])
    await check('home')
    // The menu folded, then its statistics, «♡ Saved» and the session's.
    await press('menu')
    await check('menu')
    await press('stats')
    await check('menu: statistics')
    await press('key-down', 'key-down', 'key-down', 'key-down', 'key-open')
    await check('saved')
    await press('back', 'key-up', 'key-up', 'key-up', 'key-up', 'key-open')
    await check('session')
    // Back to the menu, its settings, down to the cache's with its gloss.
    await press('back', 'settings')
    await check('menu: settings')
    await press('key-down', 'key-down', 'key-down', 'key-down', 'key-down')
    await check('menu: the cache')
    await press('key-back', 'key-back')

    // Her heavy-session warning: the same two first, her own after them.
    await say($, 'big')
    expect(await digits()).toEqual([
      ['menu', '1'],
      ['hide', '2'],
    ])
    await check('home')
  })
}
