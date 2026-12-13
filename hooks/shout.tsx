import type { ClientModule } from 'claude-code'

import { fitCells } from './width'

// Token-chan's call, the line above what she says. It runs in from the right
// stretched into a shout, «С-е-е-е-е-м-п-а-а-а-а-й!», stops at its place, snaps
// back to «Семпай!», and the rest of her greeting is typed out after it.
// Everything is measured in cells (width.ts): a Japanese or Chinese call takes
// two a character, and nothing is drawn past the line's width.

// `main` and `ink` are the skin's plate and its letters; pink when absent.
// `call` and `stretched` are the call in her language; English when absent.
type Props = { tail: string; main?: string; ink?: string; call?: string; stretched?: string }
type State = { tick: number }

const FRAME_MS = 60
// The line's width in cells; register.tsx seats the Client at this size.
const WIDTH = 48
const SHOUT = ' S-e-e-e-e-n-p-a-a-a-a-i! '
const CALL = 'Senpai!'
// Cells the shout moves each frame, and frames it then stands still.
const RUN_STEP = 3
const RUN_TICKS = Math.ceil(WIDTH / RUN_STEP)
const HOLD_TICKS = 8
// Letters of the greeting typed each frame.
const TYPE_STEP = 2
const PINK = '#ff7fc4'
const INK = '#3a0d26'

const Shout: ClientModule<Props, State> = (props, surface) => {
  const { Text } = surface.elements
  const tail = props.tail ?? ''
  const plate = props.main ?? PINK
  const ink = props.ink ?? INK
  const call = props.call ?? CALL
  const shout = props.stretched ?? SHOUT
  // Typed by whole characters, never half of a pair of code units.
  const letters = Array.from(tail)
  const typedFrom = RUN_TICKS + HOLD_TICKS
  const lastTick = typedFrom + Math.ceil(letters.length / TYPE_STEP)

  if (surface.state === undefined) {
    // With less motion asked for she says it at once.
    let tick = surface.isMotionReduced ? lastTick : 0

    const stop = surface.every(FRAME_MS, () => {
      if (tick >= lastTick) {
        stop()

        return
      }

      tick += 1
      surface.setState({ tick })
    })

    surface.setState({ tick })
  }

  const tick = surface.state?.tick ?? 0

  if (tick < typedFrom) {
    const left = Math.max(0, WIDTH - tick * RUN_STEP)

    return (
      <Text>
        <Text>{' '.repeat(left)}</Text>
        <Text bold color={ink} backgroundColor={plate}>
          {fitCells(shout, WIDTH - left)}
        </Text>
      </Text>
    )
  }

  const typed = letters.slice(0, (tick - typedFrom) * TYPE_STEP).join('')

  return (
    <Text bold color={ink} backgroundColor={plate}>
      {fitCells(typed === '' ? ` ${call} ` : ` ${call} ${typed} `, WIDTH)}
    </Text>
  )
}

export default Shout
