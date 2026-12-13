import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { asChart, drawChart, plot, running, type Palette, type Segment } from '../hooks/chart'

// «♡ Экономия»'s chart: the braille plot on its own, then drawn above the
// note's table on each surface, then filled by `/token-chan chart`.

// Colours by name, so a test can tell which part drew a cell.
const PALETTE: Palette = { spent: 'S', without: 'W', gap: 'G', axis: 'A', text: 'T' }
const BLANK = 0x2800
// The bit of each dot of a braille cell: [column, row, bit].
const DOTS: [number, number, number][] = [
  [0, 0, 0x01],
  [0, 1, 0x02],
  [0, 2, 0x04],
  [1, 0, 0x08],
  [1, 1, 0x10],
  [1, 2, 0x20],
  [0, 3, 0x40],
  [1, 3, 0x80],
]

const text = (row: readonly Segment[]): string => row.map(one => one.text).join('')

// The dots the rows light, as x, y and the colour of their cell.
function dotsOf(rows: readonly Segment[][]): { x: number; y: number; color: string }[] {
  const dots: { x: number; y: number; color: string }[] = []

  rows.forEach((row, r) => {
    let column = 0

    for (const one of row) {
      for (const char of one.text) {
        const bits = char.charCodeAt(0) - BLANK

        if (bits > 0 && bits <= 0xff) {
          for (const [dx, dy, bit] of DOTS) {
            if ((bits & bit) !== 0) {
              dots.push({ x: column * 2 + dx, y: r * 4 + dy, color: one.color })
            }
          }
        }

        column += 1
      }
    }
  })

  return dots
}

// A day's figures that look like real ones, the same on every run. To look
// at the chart: console.log(drawChart(sample(), …).map(text).join('\n')).
function sample(): { days: string[]; spent: number[]; saved: number[] } {
  let seed = 42
  const random = (): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648

    return seed / 2147483648
  }
  const days = Array.from({ length: 30 }, (_, at) => {
    const date = new Date(2026, 10, 13 + at)

    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  })

  // $3–15 a day spent; she starts saving $0–2 a day in the middle of it.
  return {
    days,
    spent: days.map(() => Math.round((3 + 12 * random()) * 100) / 100),
    saved: days.map((_, at) => (at < 15 ? 0 : Math.round(2 * random() * 100) / 100)),
  }
}

test('plot: rising totals fill exactly the asked rows and columns', () => {
  const spent = running([3, 5, 8, 2, 9, 4, 7, 6, 10, 3])
  const without = running([3, 5, 8, 3, 10, 5, 9, 7, 11, 5])
  const rows = plot(spent, without, { columns: 40, rows: 6 }, PALETTE)

  expect(rows.length).toBe(6)

  for (const row of rows) {
    expect(text(row).length).toBe(40)
  }

  // The last day sits at the right edge, at the top: the larger total.
  const dots = dotsOf(rows)

  expect(dots.some(one => one.x === 79 && one.y === 0)).toBe(true)
  // The first day at the left edge.
  expect(dots.some(one => one.x === 0)).toBe(true)
})

test('plot: the line never breaks, not even on a sudden jump', () => {
  // Both series the same: one line, every dot of it the spending's colour.
  for (const series of [running([1, 2, 3, 4, 5, 6, 7, 8]), [0, 0, 0, 50, 50, 51, 100, 100]]) {
    const rows = plot(series, series, { columns: 30, rows: 5 }, PALETTE)
    const dots = dotsOf(rows)
    const byColumn = new Map<number, number[]>()

    for (const one of dots) {
      byColumn.set(one.x, [...(byColumn.get(one.x) ?? []), one.y])
    }

    // Every column of dots has some, and each touches the one before it.
    for (let x = 0; x < 60; x += 1) {
      const here = byColumn.get(x) ?? []

      expect(here.length > 0).toBe(true)

      if (x > 0) {
        const before = byColumn.get(x - 1) ?? []

        expect(here.some(y => before.some(was => Math.abs(was - y) <= 1))).toBe(true)
      }
    }

    // Where the lines share a cell, the spending wins.
    expect(dots.every(one => one.color === 'S')).toBe(true)
  }
})

test('plot: the gap between the lines is stippled, dim, and stays between them', () => {
  const spent = running([5, 5, 5, 5, 5, 5])
  const without = running([10, 10, 10, 10, 10, 10])
  const rows = plot(spent, without, { columns: 30, rows: 8 }, PALETTE)
  const dots = dotsOf(rows)
  const gap = dots.filter(one => one.color === 'G')

  expect(gap.length > 0).toBe(true)
  expect(rows.flat().filter(one => one.color === 'G').every(one => one.dim === true)).toBe(true)

  for (const one of gap) {
    const column = dots.filter(other => other.x === one.x && other.color !== 'G').map(other => other.y)

    expect(one.y > Math.min(...column) && one.y < Math.max(...column)).toBe(true)
  }
})

test('plot and chart: nothing to draw is said in one line, never an empty grid', () => {
  expect(plot([], [], { columns: 20, rows: 4 }, PALETTE).length).toBe(0)
  expect(plot([0, 0, 0], [0, 0, 0], { columns: 20, rows: 4 }, PALETTE).length).toBe(0)

  const empty = drawChart({ days: ['2026-12-11', '2026-12-12'], spent: [0, 0], saved: [0, 0] }, { columns: 66, rows: 8 }, PALETTE, 'ru')

  expect(empty.length).toBe(1)
  expect(text(empty[0] ?? [])).toContain('пока нечего рисовать')

  const none = drawChart({ days: [], spent: [], saved: [] }, { columns: 66, rows: 8 }, PALETTE, 'ru')

  expect(text(none[0] ?? [])).toBe('пока нечего рисовать: ни трат, ни экономии')

  // No ledger: she says why rather than draw a spending of zero.
  const missing = drawChart(
    { days: ['2026-12-12'], spent: [0], saved: [1], isSpentMissing: true },
    { columns: 66, rows: 8 },
    PALETTE,
    'ru',
  )

  expect(missing.length).toBe(1)
  expect(text(missing[0] ?? [])).toContain('python')
})

test('chart: dollars on the axis, the dates under it, the legend, all within 66 columns', () => {
  const rows = drawChart(sample(), { columns: 66, rows: 8 }, PALETTE, 'ru')
  const lines = rows.map(text)
  const all = sample()
  const spent = running(all.spent).at(-1) ?? 0
  const saved = running(all.saved).at(-1) ?? 0

  // 8 rows of dots, the dates, and the legend on one row or two.
  expect(rows.length >= 10 && rows.length <= 11).toBe(true)

  for (const line of lines) {
    expect(line.length <= 66).toBe(true)
  }

  expect(lines[0] ?? '').toContain(`$${Math.round(spent + saved)} ┤`)
  expect(lines[7] ?? '').toContain('$0 ┤')
  expect(lines[8] ?? '').toContain('13.11')
  expect(lines[8] ?? '').toContain('12.12')
  expect(lines[8] ?? '').toContain('нарастающим итогом за 30 дн.')

  const legend = lines.slice(9).join(' ')

  expect(legend).toContain(`без сжатий ≈ $${Math.round(spent + saved)}`)
  expect(legend).toContain(`потрачено ≈ $${Math.round(spent)}`)
  expect(legend).toContain(`экономия ≈ $${saved.toFixed(2)}`)
  // The marks carry the series' colours; the words keep the text's.
  expect(rows.slice(9).flat().some(one => one.color === 'W' && one.text.startsWith('━'))).toBe(true)
  expect(rows.slice(9).flat().some(one => one.color === 'S' && one.text.startsWith('━'))).toBe(true)
  expect(rows.slice(9).flat().every(one => !/сжатий|потрачено/.test(one.text) || one.color === 'T')).toBe(true)
})

test('asChart: a stored chart is read with fallbacks', () => {
  expect(asChart(undefined)).toBe(undefined)
  expect(asChart('junk')).toBe(undefined)

  const cut = asChart({ days: ['2026-12-11', '2026-12-12'], spent: [1, 'x'], saved: [2] })

  expect(cut?.days.length).toBe(1)
  expect(cut?.spent).toEqual([1])
  expect(cut?.saved).toEqual([2])
})

// The engine beneath her, as far as the drawing and the command need it. She
// speaks Russian here, as these tests were written in it.
function engine(on: On, now: number, entries: Record<string, unknown> = {}): { notes: unknown[] } {
  const w = { notes: [] as unknown[] }

  mock.clock(on, { now })
  mock.store(on, { lang: 'ru', ...entries })
  on('command.register', () => ({ value: { command: 'token-chan' } }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { context: { tokens: 20_000 }, rateLimits: [], startedAt: now } }) as never)
  on('state.set', (_, e, next) => {
    if (e.key === 'note') {
      w.notes.push(e.value)
    }

    return next(e)
  })

  return w
}

const NOW = new Date(2026, 11, 12, 15, 0).getTime()
const SAVINGS_NOTE = {
  mood: 'daily',
  anim: 'sparks',
  tag: 'экономия',
  title: 'Токен-тян ♡ сжатия сэкономили ≈ $15.12',
  lines: ['30 дней: ≈ $15.12'],
  table: [
    ['30 дней', '≈ $15.12 · 1.2 млн токенов — 4 сжатия, оценка'],
    ['Вывод', 'сжатие до остывания кэша — так дешевле'],
    ['', 'по ценам API, это оценка, не счёт'],
  ],
  isStats: true,
  chart: sample(),
  shout: 'Я всё посчитала!',
  shoutId: 1,
}

const seeded = (on: On, kept: unknown) =>
  on('state.get', (_, e, next) =>
    e.key === 'note' ? ({ value: { value: kept, version: 1 } } as never) : next(e),
  )

test('«♡ Экономия» draws its chart above the table, on the terminal, the desktop and VS Code', async ($, on) => {
  engine(on, NOW)
  seeded(on, SAVINGS_NOTE)
  // The session loads her language from the store.
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)

  for (const surface of ['terminal', 'desktop', 'vscode'] as const) {
    const ui = await $.ui.mount({
      plugin: 'token-chan',
      component: 'AbovePrompt',
      surface,
      props: { hasSurvey: false },
    } as never)

    expect((await ui.find({ type: 'Text', text: /без сжатий ≈ \$/ }))?.text).toContain('без сжатий')
    expect((await ui.find({ type: 'Text', text: /^экономия ≈ \$/ }))?.text).toContain('экономия')
    expect((await ui.find({ type: 'Text', text: /сжатия сэкономили ≈ \$15\.12/ }))?.text).toContain('сэкономили')
    expect((await ui.find({ type: 'Text', text: /нарастающим итогом/ }))?.text).toContain('за 30 дн.')
    // The table is still there under it.
    expect((await ui.find({ type: 'Text', text: /30 дней/ }))?.text).toContain('30 дней')
    await ui.unmount()
  }
})

test('a phone keeps the table alone; an older note without a chart draws as before', async ($, on) => {
  engine(on, NOW)

  let kept: unknown = SAVINGS_NOTE

  on('state.get', (_, e, next) => (e.key === 'note' ? ({ value: { value: kept, version: 1 } } as never) : next(e)))

  const phone = await $.ui.mount({
    plugin: 'token-chan',
    component: 'AbovePrompt',
    surface: 'mobile',
    props: { hasSurvey: false },
  } as never)

  expect(await phone.find({ type: 'Text', text: /без сжатий/ })).toBe(undefined)
  expect((await phone.find({ type: 'Text', text: /30 дней/ }))?.text).toContain('30 дней')
  await phone.unmount()

  const { chart: _dropped, ...older } = SAVINGS_NOTE

  kept = older

  const ui = await $.ui.mount({
    plugin: 'token-chan',
    component: 'AbovePrompt',
    surface: 'terminal',
    props: { hasSurvey: false },
  } as never)

  expect(await ui.find({ type: 'Text', text: /без сжатий/ })).toBe(undefined)
  expect((await ui.find({ type: 'Text', text: /30 дней/ }))?.text).toContain('30 дней')
  await ui.unmount()
})

type Charted = { title?: string; chart?: { days: string[]; spent: number[]; saved: number[] } } | null

// What her figures were before the scan: the ledger knows nothing of today;
// the scan then adds today's spending.
function journals(on: On): { scans: string[][] } {
  let ledger: { firstDay: string; days: Record<string, { usd: number }> } = {
    firstDay: '2026-11-01',
    days: { '2026-12-10': { usd: 12 }, '2026-12-11': { usd: 8 } },
  }
  const scans: string[][] = []

  on('fs.read', () => ({ value: JSON.stringify(ledger) }) as never)
  on('process.run', (_, e) => {
    scans.push([...e.argv])
    ledger = { ...ledger, days: { ...ledger.days, '2026-12-12': { usd: 5 } } }

    return { value: { exitCode: 0, stdout: '', stderr: '' } } as never
  })

  return { scans }
}

const SAVED_DAYS = {
  savedDays: { '2026-12-10': { usd: 1.5, tokens: 300_000, count: 1 }, '2026-12-12': { usd: 0.5, tokens: 90_000, count: 1 } },
}

test('/token-chan chart 14: fourteen days of the ledger and her savings, at once', async ($, on) => {
  const w = engine(on, NOW, SAVED_DAYS)
  const { scans } = journals(on)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  await $.command.run({ command: 'token-chan', args: 'chart 14' } as never)

  const first = (w.notes.find(one => (one as Charted)?.chart !== undefined) as Charted)?.chart

  expect(scans.length).toBe(1)
  expect(scans[0]?.[1] ?? '').toContain('tools/scan.py')
  expect(first?.days.length).toBe(14)
  expect(first?.days.at(-1)).toBe('2026-12-12')
  expect(first?.spent.slice(-3)).toEqual([12, 8, 0])
  expect(first?.saved.slice(-3)).toEqual([1.5, 0, 0.5])
})

test('«♡ Экономия» pressed: the chart is redrawn in place once the journals are scanned', async ($, on) => {
  const w = engine(on, NOW, SAVED_DAYS)

  journals(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  await $.command.run({ command: 'token-chan', args: 'stats' } as never)

  const ui = await $.ui.mount({
    plugin: 'token-chan',
    component: 'AbovePrompt',
    surface: 'terminal',
    props: { hasSurvey: false },
  } as never)

  // Back from the session's statistics → «♡ Экономия», as the person presses them.
  await ui.press({ key: 'back' })
  await ui.press({ key: 'saved' })

  const charted = w.notes.filter(one => (one as Charted)?.chart !== undefined) as Charted[]

  expect(charted[0]?.chart?.spent.slice(-3)).toEqual([12, 8, 0])
  expect(charted.at(-1)?.chart?.spent.slice(-3)).toEqual([12, 8, 5])
  expect(charted.at(-1)?.chart?.days.length).toBe(30)
  // The same note, redrawn: her call is not shouted again.
  expect(charted.at(-1)?.title ?? '').toContain('сжатия сэкономили ≈ $2.00')
  expect((charted.at(-1) as { shoutId?: number } | null)?.shoutId).toBe(
    (charted[0] as { shoutId?: number } | null)?.shoutId,
  )
  expect((await ui.find({ type: 'Text', text: /потрачено ≈ \$25\.00/ }))?.text).toContain('потрачено')
  await ui.unmount()
})
