import type { ClientModule } from 'claude-code'

import { cellsOf, fitCells, windowCells } from './width'

// Token-chan's message, one row high. `v` (vertical): her lines come one at a
// time, each typed out, held, then replaced by the next. `h` (horizontal): the
// lines run as one loop from right to left. Widths are cells (width.ts): a
// Japanese or Chinese character takes two, and none is ever cut in half.

// `main` and `pale` are the skin's colours; pink when absent.
type Props = { lines: string[]; mode: 'v' | 'h'; main?: string; pale?: string }
type State = { tick: number }

const FRAME_MS = 80
// The row's width in cells; register.tsx seats the Client at this size.
const WIDTH = 50
// Vertical: letters typed each frame, and frames one line stays in all.
const TYPE_STEP = 3
const LINE_TICKS = 44
// Horizontal: frames per cell moved, and frames it stands before it starts.
const RUN_EVERY = 2
const RUN_HOLD_TICKS = 25
const GAP = '   ✦   '
const Ticker: ClientModule<Props, State> = (props, surface) => {
  const { Text } = surface.elements
  const PALE = props.pale ?? '#ffd0ea'
  const PINK = props.main ?? '#ff7fc4'
  const lines = (props.lines ?? []).filter(line => line !== '')
  // With less motion asked for the lines change whole, never run.
  const mode = surface.isMotionReduced ? 'v' : (props.mode ?? 'v')

  if (surface.state === undefined) {
    let tick = 0

    surface.every(FRAME_MS, () => {
      tick += 1
      surface.setState({ tick })
    })
    surface.setState({ tick })
  }

  const tick = surface.state?.tick ?? 0

  if (lines.length === 0) {
    return <Text> </Text>
  }

  if (mode === 'h') {
    const loop = lines.join(GAP) + GAP

    // A message that fits stands still.
    if (cellsOf(lines.join(GAP)) <= WIDTH) {
      return <Text color={PALE}>{lines.join(GAP)}</Text>
    }

    // It moves a cell a step, so a wide character slides in by halves.
    const at = Math.floor(Math.max(0, tick - RUN_HOLD_TICKS) / RUN_EVERY) % cellsOf(loop)

    return <Text color={PALE}>{windowCells(loop + loop + loop, at, WIDTH)}</Text>
  }

  const turn = Math.floor(tick / LINE_TICKS)
  // A single line is typed once and stays.
  const isOnly = lines.length === 1
  const at = isOnly ? 0 : turn % lines.length
  const line = lines[at] ?? ''
  const within = isOnly ? tick : tick % LINE_TICKS
  // Typed by whole characters, never half of a pair of code units.
  const typed = surface.isMotionReduced ? line : Array.from(line).slice(0, within * TYPE_STEP).join('')
  const mark = isOnly ? '' : ` ${at + 1}/${lines.length}`

  return (
    <Text>
      <Text color={PALE}>{fitCells(typed, WIDTH - cellsOf(mark))}</Text>
      {typed.length >= line.length && (
        <Text dimColor color={PINK}>
          {mark}
        </Text>
      )}
    </Text>
  )
}

export default Ticker
