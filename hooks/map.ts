import type { Lang, Note } from '../types'
import { DEFAULT_LANG, wordsOf, type Words } from './i18n'

// Her menu: one tree, drawn in place of her message while the person walks
// it. Its branches open one at a time, as an accordion: only the branch the
// cursor is in stands open, the others are folded. A leaf is a setting that
// steps in place, a page of statistics, or an act. A new page is one leaf
// here, its words in i18n.ts, what it shows in pages.ts and its press in
// register.tsx. Nothing here
// reaches the engine: a cursor comes in; rows, moves and the way's words go out.

export type Node = { id: string; kids?: readonly Node[] }

// The tree, in the order it is drawn and walked.
export const MENU: readonly Node[] = [
  {
    id: 'stats',
    kids: [
      { id: 'session' },
      { id: 'days-7' },
      { id: 'days-14' },
      { id: 'days-30' },
      { id: 'saved' },
      { id: 'tools' },
      { id: 'skills' },
      { id: 'sessions' },
    ],
  },
  {
    id: 'settings',
    kids: [{ id: 'skin' }, { id: 'size' }, { id: 'ticker' }, { id: 'limit' }, { id: 'lang' }, { id: 'warm' }],
  },
  { id: 'hide' },
]

// Where the menu opens before the person has walked it: its first node.
export const FIRST = MENU[0]?.id ?? 'stats'

// A node, the branch it hangs from (none on the top row), and its row of
// siblings with its place among them.
type Seat = { node: Node; parent?: Node; row: readonly Node[]; at: number }

const seatOf = (id: string, row: readonly Node[] = MENU, parent?: Node): Seat | undefined => {
  for (const [at, node] of row.entries()) {
    if (node.id === id) {
      return parent === undefined ? { node, row, at } : { node, parent, row, at }
    }

    const deeper = node.kids === undefined ? undefined : seatOf(id, node.kids, node)

    if (deeper !== undefined) {
      return deeper
    }
  }

  return undefined
}

// Whether a word names a node: a cursor kept by an older version may not.
export const isNode = (id: unknown): id is string => typeof id === 'string' && seatOf(id) !== undefined

export const isBranch = (id: string): boolean => (seatOf(id)?.node.kids?.length ?? 0) > 0

export const parentOf = (id: string): string | undefined => seatOf(id)?.parent?.id

// The branches above a node, the top one first: the way the line above the
// map names, and the branches that stand open while the cursor is there.
export const wayTo = (id: string): string[] => {
  const parent = parentOf(id)

  return parent === undefined ? [] : [...wayTo(parent), parent]
}

// What the person asks of the menu, by a key or by its part of the map's
// last row: ↑, ↓, Enter, and Esc or ←.
export type Move = 'up' | 'down' | 'open' | 'back'

// ↑ and ↓: the next node of the cursor's own row, up or down; at either end
// it stays. The rest of the tree is reached through its branch.
export const stepOf = (cursor: string, by: 1 | -1): string => {
  const seat = seatOf(cursor)

  return seat?.row[Math.max(0, Math.min(seat.row.length - 1, seat.at + by))]?.id ?? FIRST
}

// Enter on a folded branch: into it, onto its first leaf.
export const openOf = (branch: string): string => seatOf(branch)?.node.kids?.[0]?.id ?? branch

// Esc and ←: up to the branch the cursor is in, which folds; from the top
// row, out of the menu (undefined).
export const upOf = (cursor: string): string | undefined => parentOf(cursor)

// One row of the map: its node, how deep (0 the top row), whether it is a
// branch and stands open, whether the cursor is on it, and on the first or
// last row of a window over a long branch, that more is hidden beyond it.
export type Row = {
  id: string
  depth: number
  isBranch: boolean
  isOpen: boolean
  isHere: boolean
  more?: 'above' | 'below'
}

// The map's rows for a cursor, within `budget` rows where it can: the top row
// whole, the open branch's leaves in a window around the cursor where they are
// more than the rows left, at least two. The window keeps the cursor near its
// middle, so each step down past the middle scrolls it by one.
export const rowsOf = (cursor: string, budget: number): Row[] => {
  const open = wayTo(cursor)
  const draw = (row: readonly Node[], depth: number): Row[] =>
    row.flatMap(node => {
      const isOpen = open.includes(node.id)
      const drawn: Row = {
        id: node.id,
        depth,
        isBranch: (node.kids?.length ?? 0) > 0,
        isOpen,
        isHere: node.id === cursor,
      }

      return isOpen ? [drawn, ...draw(node.kids ?? [], depth + 1)] : [drawn]
    })
  const rows = draw(MENU, 0)
  const seat = seatOf(cursor)

  if (rows.length <= budget || seat?.parent === undefined) {
    return rows
  }

  const siblings = seat.row.length
  const room = Math.max(2, budget - (rows.length - siblings))

  if (siblings <= room) {
    return rows
  }

  const first = rows.findIndex(row => row.id === seat.row[0]?.id)
  const start = Math.max(0, Math.min(siblings - room, seat.at - Math.floor(room / 2)))
  const shown = rows.slice(first + start, first + start + room).map((row, at): Row => {
    const isFirst = at === 0 && start > 0
    const isLast = at === room - 1 && start + room < siblings

    return isFirst ? { ...row, more: 'above' } : isLast ? { ...row, more: 'below' } : row
  })

  return [...rows.slice(0, first), ...shown, ...rows.slice(first + siblings)]
}

// The leaf a statistic is the page of: the tools', skills' and sessions'
// pages say which they are, «♡ Saved» carries a chart, the days' statistic a
// span (any span: `/token-chan days 45` too), the session's none of these.
// None for a message of hers that is not a statistic.
export const pageOf = (shown: Pick<Note, 'isStats' | 'period' | 'chart' | 'view'>): string | undefined =>
  shown.isStats !== true
    ? undefined
    : shown.view !== undefined
      ? shown.view
      : shown.chart !== undefined
        ? 'saved'
        : shown.period !== undefined
          ? `days-${shown.period}`
          : 'session'

// One step of the way in words: a branch, or a page of statistics.
const crumbOf = (id: string, w: Words): string => {
  const days = /^days-(\d+)$/.exec(id)?.[1]

  return days !== undefined
    ? w.days(Number(days))
    : id === 'stats'
      ? w.crumbs.stats
      : id === 'settings'
        ? w.crumbs.settings
        : id === 'saved'
          ? w.crumbs.saved
          : id === 'session'
            ? w.crumbs.session
            : id === 'tools' || id === 'skills' || id === 'sessions'
              ? w.crumbs[id]
              : id
}

// The words of the line above the map or a page: the menu, then each step
// down (`menu › settings`, `menu › statistics › 30 days`).
export const crumbsOf = (steps: readonly string[], lang: Lang = DEFAULT_LANG): string => {
  const w = wordsOf(lang)

  return [w.crumbs.menu, ...steps.map(one => crumbOf(one, w))].join(' › ')
}

// The steps to a page of statistics: its branch, then the page.
export const stepsToPage = (page: string): string[] => [...(isNode(page) ? wayTo(page) : ['stats']), page]
