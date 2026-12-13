import type { ClientModule } from 'claude-code'

import { cellsOf, fitCells } from './width'

// What Token-chan breathes out under her picture: a kaomoji for how full she
// is, and a short Japanese phrase in a bubble that is typed, stands, fades
// and is gone before the next one.

type Props = { fat?: number; color?: string }
type State = { tick: number }

const FRAME_MS = 120
// The row's width in cells; register.tsx seats the Client at this size. The
// phrases take two cells a character (width.ts), and the bubble is cut to
// what is left beside her face.
const WIDTH = 26
// Frames: a letter typed each, then it stands, fades, and the row is empty.
const HOLD_TICKS = 22
const FADE_TICKS = 6
const GONE_TICKS = 8

// By how full she is, from slim to stuffed: her face, and what she says.
const STAGES: { upTo: number; face: string; says: string[] }[] = [
  { upTo: 0.25, face: '(=^･ω･^=)', says: ['元気！', 'いい感じ♪', 'すっきり〜'] },
  { upTo: 0.5, face: '(=^‥^=)', says: ['ちょっと満腹…', 'おやつまだ？', 'ふぅ…'] },
  { upTo: 0.8, face: '(=´ω｀=)', says: ['お腹いっぱい…', 'ねむい…', '重いよ…'] },
  { upTo: 2, face: '(=×ω×=)', says: ['もう無理…', '食べすぎた…', '先輩、助けて…', '圧縮して…'] },
]

const Sigh: ClientModule<Props, State> = (props, surface) => {
  const { Text } = surface.elements

  if (surface.state === undefined) {
    let tick = 0

    surface.every(FRAME_MS, () => {
      if (surface.isMotionReduced) {
        return
      }

      tick += 1
      surface.setState({ tick })
    })
    surface.setState({ tick })
  }

  const fat = Math.max(0, Math.min(1, Number(props.fat) || 0))
  const stage = STAGES.find(one => fat < one.upTo) ?? STAGES[0]
  const says = stage?.says ?? []
  const face = stage?.face ?? ''
  const color = props.color ?? '#ffd0ea'
  const tick = surface.state?.tick ?? 0
  // Every phrase takes the same count of frames, so the turn is a division.
  const longest = Math.max(1, ...says.map(one => one.length))
  const lap = longest + HOLD_TICKS + FADE_TICKS + GONE_TICKS
  const said = says[Math.floor(tick / lap) % Math.max(1, says.length)] ?? ''
  const within = tick % lap
  const isFading = within >= longest + HOLD_TICKS
  const isGone = within >= longest + HOLD_TICKS + FADE_TICKS
  const typed = surface.isMotionReduced ? said : said.slice(0, within + 1)
  const breath = ` ${face} `

  return (
    <Text>
      <Text color={color}>{breath}</Text>
      {!isGone && (
        <Text dimColor={isFading} color={color}>
          {fitCells(`ｏO ${typed}`, WIDTH - cellsOf(breath))}
        </Text>
      )}
    </Text>
  )
}

export default Sigh
