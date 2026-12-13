import type { Lang, Note, Page, Place } from '../types'
import { DEFAULT_LANG, wordsOf } from './i18n'
import { cellsOf } from './width'

// The menu's map: drawn to the right of her band while the person walks the
// menu, it shows every page as a branch of one tree, marks where they are with
// «◀», lights the way there in her colour and leaves the rest quiet. Plain
// text, so every surface that draws text draws it. Nothing here reaches the
// engine: a place and a language come in, rows of text go out.

// Blank cells between the band and the map.
export const MAP_GAP = 3

// How a run of the map is drawn: where the person is, the way to it, another
// page, or the tree's own lines.
export type Tone = 'here' | 'way' | 'rest' | 'line'
export type Mapped = { text: string; tone: Tone }

type Branch = { text: string; place?: Place; isLine?: true }

// The tree in a language's words; the settings end in the language's own row
// and the cache's (pings or compaction while the person is away).
const treeOf = (lang: Lang): Branch[][] => {
  const { map } = wordsOf(lang)

  return [
    [{ text: map.root, place: 'home' }],
    [{ text: '├ ', isLine: true }, { text: map.stats, place: 'stats' }],
    [
      { text: '│ ├ ', isLine: true },
      { text: map.session, place: 'session' },
      { text: ' · ', isLine: true },
      { text: map.days, place: 'days' },
    ],
    [{ text: '│ └ ', isLine: true }, { text: map.saved, place: 'saved' }],
    [{ text: '├ ', isLine: true }, { text: map.settings, place: 'settings' }],
    [{ text: '│ ├ ', isLine: true }, { text: map.settingsList }],
    [{ text: '│ └ ', isLine: true }, { text: map.language }, { text: ' · ', isLine: true }, { text: map.cache }],
    [{ text: '└ ', isLine: true }, { text: map.actions }],
  ]
}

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
export const mapOf = (here: Place, lang: Lang = DEFAULT_LANG): Mapped[][] =>
  treeOf(lang).map(row => {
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

// How many cells across the map's widest row takes: a Japanese or Chinese
// character two (width.ts).
export const widthOf = (rows: readonly Mapped[][]): number =>
  Math.max(0, ...rows.map(row => row.reduce((sum, one) => sum + cellsOf(one.text), 0)))

// The words in the rule above her message: the way to where the person is, or
// none on her message itself, which keeps its own word.
export const crumbsOf = (here: Place, shown: Pick<Note, 'period'>, lang: Lang = DEFAULT_LANG): string | undefined => {
  const w = wordsOf(lang)
  const { crumbs } = w

  return here === 'home'
    ? undefined
    : here === 'settings'
      ? `${crumbs.menu} › ${crumbs.settings}`
      : here === 'stats'
        ? `${crumbs.menu} › ${crumbs.stats}: ${crumbs.ask}`
        : `${crumbs.menu} › ${crumbs.stats} › ${
            here === 'saved' ? crumbs.saved : here === 'days' ? w.days(shown.period) : crumbs.session
          }`
}
