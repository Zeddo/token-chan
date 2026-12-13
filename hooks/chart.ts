import type { Chart, Lang } from '../types'
import { DEFAULT_LANG, wordsOf } from './i18n'
import { cellsOf, padStartCells } from './width'

// The «♡ Экономия» chart: what would have been spent without the counted
// compactions and what was spent, as running totals by day, drawn in braille. A cell of the
// U+2800 block holds 2 × 4 dots, so 59 × 8 cells give 118 × 32 dots: fine
// enough for a line, and plain text, so every surface that draws text draws
// it. Nothing here reaches the engine: figures and a language come in, rows
// of text go out.

// A run of text in one colour; `dim` draws it in the quiet voice.
export type Segment = { text: string; color: string; dim?: true }

// The colours by part: the line of what was spent (it wins a cell both lines
// cross), the line of what would have been, the dots of the gap between them
// (what compacting saved), the axis, and the words.
export type Palette = { spent: string; without: string; gap: string; axis: string; text: string }

// A size in character cells.
export type Area = { columns: number; rows: number }

const BLANK = 0x2800
// The bit of each dot of a braille cell, by its column (0, 1) and row (0 to
// 3): Unicode numbers the left column's dots 1, 2, 3, 7 and the right's 4, 5,
// 6, 8, the last two added under the first six.
const DOT = [
  [0x01, 0x02, 0x04, 0x40],
  [0x08, 0x10, 0x20, 0x80],
] as const
// The gap is stippled one dot in four, staggered, so that it reads as a light
// fill and never as a third line.
const isStipple = (x: number, y: number): boolean => (x % 2 === 0 ? y % 4 === 1 : y % 4 === 3)
// The legend's mark for the gap: one whole cell of that stipple.
export const GAP_MARK = String.fromCharCode(BLANK | 0x02 | 0x80)
// The legend's mark for a line.
const LINE_MARK = '━'
const ZERO = '$0'
const SPACING = '  '

// Dollars, short: whole ones from a hundred, cents below.
export const money = (usd: number): string => {
  const size = Math.abs(usd)

  return `${usd < 0 ? '−' : ''}$${size >= 100 ? Math.round(size) : size.toFixed(2)}`
}

// The running total: each day's figure added to all before it.
export const running = (values: readonly number[]): number[] => {
  let sum = 0

  return values.map(value => (sum += Number.isFinite(value) ? value : 0))
}

// The stored chart, every field read with a fallback: a note an older
// version kept, or one cut short, still draws or is left out whole.
export const asChart = (raw: unknown): Chart | undefined => {
  if (raw === null || typeof raw !== 'object') {
    return undefined
  }

  const kept = raw as Record<string, unknown>
  const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
  const count = Math.min(list(kept.days).length, list(kept.spent).length, list(kept.saved).length)
  const numbers = (value: unknown): number[] =>
    list(value)
      .slice(0, count)
      .map(one => Number(one) || 0)

  return {
    days: list(kept.days).slice(0, count).map(String),
    spent: numbers(kept.spent),
    saved: numbers(kept.saved),
    ...(kept.isSpentMissing === true ? { isSpentMissing: true as const } : {}),
  }
}

// One layer of dots: the bits of each cell, and in each column of dots the
// highest and lowest dot set, which is where the gap between lines starts.
type Layer = { bits: number[]; top: number[]; bottom: number[] }

const layer = (columns: number, rows: number): Layer => ({
  bits: new Array<number>(columns * rows).fill(0),
  top: new Array<number>(columns * 2).fill(Number.POSITIVE_INFINITY),
  bottom: new Array<number>(columns * 2).fill(Number.NEGATIVE_INFINITY),
})

const dot = (into: Layer, columns: number, x: number, y: number): void => {
  const at = (y >> 2) * columns + (x >> 1)

  into.bits[at] = (into.bits[at] ?? 0) | (DOT[x & 1 ? 1 : 0][y & 3] ?? 0)
  into.top[x] = Math.min(into.top[x] ?? y, y)
  into.bottom[x] = Math.max(into.bottom[x] ?? y, y)
}

// A straight run of dots from one point to the next (Bresenham's line): each
// step moves at most one dot across and one down, so the line never breaks.
const stroke = (into: Layer, columns: number, from: readonly [number, number], to: readonly [number, number]): void => {
  let [x, y] = from
  const [toX, toY] = to
  const across = Math.abs(toX - x)
  const down = -Math.abs(toY - y)
  const stepX = x < toX ? 1 : -1
  const stepY = y < toY ? 1 : -1
  let error = across + down

  for (;;) {
    dot(into, columns, x, y)

    if (x === toX && y === toY) {
      return
    }

    const twice = 2 * error

    if (twice >= down) {
      error += down
      x += stepX
    }

    if (twice <= across) {
      error += across
      y += stepY
    }
  }
}

// Adds a cell's text to the row, joining runs of one colour; an empty cell
// joins whatever run it follows, as its colour does not show.
const append = (row: Segment[], text: string, color: string, isDim: boolean): void => {
  const last = row.at(-1)

  if (last !== undefined && (text === ' ' || (last.color === color && (last.dim === true) === isDim))) {
    last.text += text

    return
  }

  row.push(isDim ? { text, color, dim: true } : { text, color })
}

// The plot alone: two series of one point a day, the first day at the left
// edge and the last at the right, from 0 at the bottom to the larger series'
// peak at the top; values below 0 are drawn at 0. Rows of exactly `area`
// cells; none when there is nothing above 0 to draw.
export function plot(spent: readonly number[], without: readonly number[], area: Area, palette: Palette): Segment[][] {
  const count = Math.min(spent.length, without.length)
  const columns = Math.max(1, Math.floor(area.columns))
  const rows = Math.max(1, Math.floor(area.rows))
  const wide = columns * 2
  const high = rows * 4
  const clean = (value: number | undefined): number =>
    value !== undefined && Number.isFinite(value) ? Math.max(0, value) : 0
  let peak = 0

  for (let at = 0; at < count; at += 1) {
    peak = Math.max(peak, clean(spent[at]), clean(without[at]))
  }

  if (count === 0 || !(peak > 0)) {
    return []
  }

  const yOf = (value: number | undefined): number => high - 1 - Math.round((clean(value) / peak) * (high - 1))
  // One day alone is drawn as a level line across the plot.
  const points = (series: readonly number[]): [number, number][] =>
    count === 1
      ? [
          [0, yOf(series[0])],
          [wide - 1, yOf(series[0])],
        ]
      : Array.from({ length: count }, (_, at) => [Math.round((at * (wide - 1)) / (count - 1)), yOf(series[at])])
  const drawn = (series: readonly number[]): Layer => {
    const into = layer(columns, rows)
    const all = points(series)

    for (let at = 1; at < all.length; at += 1) {
      stroke(into, columns, all[at - 1] ?? [0, 0], all[at] ?? [0, 0])
    }

    return into
  }
  const lineSpent = drawn(spent)
  const lineWithout = drawn(without)
  const gap = layer(columns, rows)

  // Between the two lines, column by column, whichever is above.
  for (let x = 0; x < wide; x += 1) {
    const isWithoutAbove = (lineWithout.top[x] ?? 0) <= (lineSpent.top[x] ?? 0)
    const upper = isWithoutAbove ? lineWithout : lineSpent
    const lower = isWithoutAbove ? lineSpent : lineWithout

    for (let y = (upper.bottom[x] ?? high) + 1; y < (lower.top[x] ?? 0); y += 1) {
      if (isStipple(x, y)) {
        dot(gap, columns, x, y)
      }
    }
  }

  const drawing: Segment[][] = []

  for (let row = 0; row < rows; row += 1) {
    const cells: Segment[] = []

    for (let column = 0; column < columns; column += 1) {
      const at = row * columns + column
      const ofSpent = lineSpent.bits[at] ?? 0
      const ofWithout = lineWithout.bits[at] ?? 0
      const ofGap = gap.bits[at] ?? 0
      // A line's cell shows the line's dots alone: stipple beside a line
      // would only make it look frayed.
      const isLine = (ofSpent | ofWithout) !== 0
      const bits = isLine ? ofSpent | ofWithout : ofGap

      append(
        cells,
        bits === 0 ? ' ' : String.fromCharCode(BLANK | bits),
        ofSpent !== 0 ? palette.spent : ofWithout !== 0 ? palette.without : bits !== 0 ? palette.gap : palette.text,
        !isLine && bits !== 0,
      )
    }

    drawing.push(cells)
  }

  return drawing
}

const dayLabel = (day: string | undefined): string =>
  day === undefined || day.length < 10 ? '' : `${day.slice(8, 10)}.${day.slice(5, 7)}`

// A row's cells: the legend's words may be Japanese or Chinese, two a
// character (width.ts).
const widthOf = (row: readonly Segment[]): number => row.reduce((sum, one) => sum + cellsOf(one.text), 0)

// The whole chart: the plot with its top and bottom in dollars on the left,
// the first and last dates under it, and the legend, which also says what
// the gap comes to. One quiet line in its place when there is nothing to
// draw, or when the spending could not be read.
export function drawChart(chart: Chart, area: Area, palette: Palette, lang: Lang = DEFAULT_LANG): Segment[][] {
  const words = wordsOf(lang).chart
  const quiet = (text: string): Segment[][] => [[{ text, color: palette.text, dim: true }]]
  const count = Math.min(chart.days.length, chart.spent.length, chart.saved.length)

  if (chart.isSpentMissing === true) {
    return quiet(words.missing)
  }

  const spentDaily = chart.spent.slice(0, count)
  const savedDaily = chart.saved.slice(0, count)
  const spent = running(spentDaily)
  const without = running(spentDaily.map((usd, at) => usd + (savedDaily[at] ?? 0)))
  const peak = Math.max(0, ...spent, ...without)

  if (count === 0 || !(peak > 0)) {
    return quiet(words.empty(count))
  }

  const highest = money(peak)
  const labelWidth = Math.max(cellsOf(highest), cellsOf(ZERO))
  // The labels, a space, the axis: the plot starts after them.
  const lead = labelWidth + 2
  const room = Math.max(1, area.columns - lead)
  const plotted = plot(spent, without, { columns: room, rows: area.rows }, palette)
  const last = plotted.length - 1
  const rows: Segment[][] = plotted.map((cells, at) => [
    { text: `${padStartCells(at === 0 ? highest : at === last ? ZERO : '', labelWidth)} `, color: palette.text, dim: true },
    { text: at === 0 || at === last ? '┤' : '│', color: palette.axis, dim: true },
    ...cells,
  ])

  // Under the plot: its first and last day, and between them what it counts.
  const first = dayLabel(chart.days[0])
  const end = count > 1 ? dayLabel(chart.days[count - 1]) : ''
  const counted = words.counted(count)
  const countedWidth = cellsOf(counted)
  const free = room - cellsOf(first) - cellsOf(end)
  const left = Math.floor((free - countedWidth) / 2)
  const dates =
    free >= countedWidth + 2
      ? first + ' '.repeat(left) + counted + ' '.repeat(free - countedWidth - left) + end
      : first + ' '.repeat(Math.max(1, free)) + end

  rows.push([{ text: ' '.repeat(lead) + dates, color: palette.text, dim: true }])

  // The legend in the lines' order from the top: the marks carry the
  // colours, the words keep the text's own.
  const spentTotal = spent.at(-1) ?? 0
  const withoutTotal = without.at(-1) ?? 0
  const savedTotal = running(savedDaily).at(-1) ?? 0
  const keys: Segment[][] = [
    [
      { text: `${LINE_MARK} `, color: palette.without },
      { text: words.without(money(withoutTotal)), color: palette.text },
    ],
    [
      { text: `${LINE_MARK} `, color: palette.spent },
      { text: words.with(money(spentTotal)), color: palette.text },
    ],
    [
      { text: `${GAP_MARK} `, color: palette.gap, dim: true },
      { text: words.saved(money(savedTotal)), color: palette.text },
    ],
  ]
  const joined = (parts: Segment[][], indent: number): Segment[] => [
    ...(indent > 0 ? [{ text: ' '.repeat(indent), color: palette.text }] : []),
    ...parts.flatMap((part, at) => (at === 0 ? part : [{ text: SPACING, color: palette.text }, ...part])),
  ]
  // One row if it fits, else the two lines on one and the gap under them;
  // under the plot where there is room, else from the left edge.
  const lines = widthOf(joined(keys, 0)) <= area.columns ? [keys] : [keys.slice(0, 2), keys.slice(2)]
  const indent = lines.every(parts => lead + widthOf(joined(parts, 0)) <= area.columns) ? lead : 0

  rows.push(...lines.map(parts => joined(parts, indent)))

  return rows
}
