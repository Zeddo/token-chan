import type { Note, Page, Place } from '../types'

// The menu's map: drawn to the right of her band while the person walks the
// menu, it shows every page as a branch of one tree, marks where they are with
// «◀», lights the way there in her colour and leaves the rest quiet. Plain
// text, so every surface that draws text draws it. Nothing here reaches the
// engine: a place comes in, rows of text go out.

// Blank cells between the band and the map.
export const MAP_GAP = 3

// How a run of the map is drawn: where the person is, the way to it, another
// page, or the tree's own lines.
export type Tone = 'here' | 'way' | 'rest' | 'line'
export type Mapped = { text: string; tone: Tone }

type Branch = { text: string; place?: Place; isLine?: true }

const TREE: Branch[][] = [
  [{ text: '♡ меню', place: 'home' }],
  [{ text: '├ ', isLine: true }, { text: '≡ Статистика', place: 'stats' }],
  [
    { text: '│ ├ ', isLine: true },
    { text: 'Сессия', place: 'session' },
    { text: ' · ', isLine: true },
    { text: '7 · 14 · 30 дн.', place: 'days' },
  ],
  [{ text: '│ └ ', isLine: true }, { text: '♡ Сэкономила', place: 'saved' }],
  [{ text: '├ ', isLine: true }, { text: '⚙ Настройки', place: 'settings' }],
  [{ text: '│ └ ', isLine: true }, { text: 'скин · вид · лента · ворчу · карта' }],
  [{ text: '└ ', isLine: true }, { text: 'совет · сжать · агент · скрыть' }],
]

// The pages above each page: the way the map lights up to it.
const WAY: Record<Place, readonly Place[]> = {
  home: [],
  stats: ['home'],
  settings: ['home'],
  session: ['home', 'stats'],
  days: ['home', 'stats'],
  saved: ['home', 'stats'],
}

// Where the person is: the page they turned to, else the note shown. Of the
// statistics, the savings carry a chart and the days' a span.
export const placeOf = (page: Page, shown: Pick<Note, 'isStats' | 'period' | 'chart'>): Place =>
  page === 'settings'
    ? 'settings'
    : page === 'period'
      ? 'stats'
      : shown.isStats !== true
        ? 'home'
        : shown.chart !== undefined
          ? 'saved'
          : shown.period !== undefined
            ? 'days'
            : 'session'

// The map's rows for a place, each as its runs and their tones.
export const mapOf = (here: Place): Mapped[][] =>
  TREE.map(row => {
    const drawn = row.map(
      (one): Mapped => ({
        text: one.text,
        tone:
          one.isLine === true
            ? 'line'
            : one.place === here
              ? 'here'
              : one.place !== undefined && WAY[here].includes(one.place)
                ? 'way'
                : 'rest',
      }),
    )

    return row.some(one => one.place === here) ? [...drawn, { text: ' ◀', tone: 'here' as const }] : drawn
  })

// How many cells across the map's widest row takes.
export const widthOf = (rows: readonly Mapped[][]): number =>
  Math.max(0, ...rows.map(row => row.reduce((sum, one) => sum + [...one.text].length, 0)))

// The words in the rule above her message: the way to where the person is, or
// none on her message itself, which keeps its own word.
export const crumbsOf = (here: Place, shown: Pick<Note, 'period'>): string | undefined =>
  here === 'home'
    ? undefined
    : here === 'settings'
      ? 'меню › настройки'
      : here === 'stats'
        ? 'меню › статистика: за сколько?'
        : `меню › статистика › ${
            here === 'saved' ? 'сэкономила' : here === 'days' ? `${shown.period ?? ''} дн.` : 'сессия'
          }`
