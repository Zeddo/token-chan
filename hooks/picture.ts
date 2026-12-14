import { FULL, canvasOf } from './terminal'

// Token-chan herself. She is described as smooth shapes (ellipses, triangles)
// and rasterised into terminal cells each frame, the way chafa does it: every
// cell is cut into six dots (a sextant glyph, two across and three down), each
// dot is the average of four samples of the picture, and the cell takes the two
// colours that fit its six dots best. That gives three times the dots of a
// half block, and edges that are blended instead of stepped.
//
// `style: "blocks"` falls back to two dots a cell (half blocks) for a terminal
// that draws no sextants; register.tsx picks it by the terminal unless the
// person has chosen. `stretch` keeps her proportions in a terminal whose cells
// are another shape than the reference's: she is laid out on more rows (or
// fewer), the canvas sized by terminal.ts as register.tsx seats it.
//
// What moves is the figure: she bobs, blinks, flicks an ear, and something
// floats up beside her. Her hair shimmers with rainbow-spinner's wave over a
// pastel ring.
//
// The desktop app draws her from the same shapes (portrait.ts): it holds each
// moving part in a pose of its own (`posed`) and asks which pixels are hair
// (`tagHair`), so that the app's own animation moves them.

export type Mood = 'daily' | 'big' | 'stale'
// What she does while she speaks: each tip has its own.
export type Anim =
  | 'hearts'
  | 'squish'
  | 'sleep'
  | 'paws'
  | 'sparks'
  | 'kittens'
  | 'alarm'
  | 'knead'
export type Props = {
  mood: Mood
  anim: Anim
  style: 'fine' | 'blocks'
  // `term`: the same picture in green phosphor, with scan lines.
  skin?: 'neko' | 'term' | 'sakura' | 'cyber' | 'theme'
  // How much she has eaten, 0 to 1: the fuller, the rounder and lazier.
  fat?: number
  // `mini`: she peeks over the edge, paws on the rim, in a smaller canvas.
  size?: 'full' | 'mini'
  // How many times taller in rows she is drawn than at the reference; 1, or
  // absent, draws her as she was made.
  stretch?: number
}
export type RGB = readonly [number, number, number]

// The canvas's rows at the reference, in cells (terminal.ts): what her
// picture's height is counted from.
const ROWS = FULL.rows
// The picture's own units: a cell is two wide and, being about twice as tall
// as it is wide, this many high.
export const CELL_WIDTH = 2
export const CELL_HEIGHT = 4.2
// Samples per dot, along each side.
const SAMPLES = 2

export const rgb = (hex: string): RGB => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
]

export const mix = (from: RGB, to: RGB, share: number): RGB => [
  from[0] + (to[0] - from[0]) * share,
  from[1] + (to[1] - from[1]) * share,
  from[2] + (to[2] - from[2]) * share,
]

export const hex = (color: RGB): string =>
  `#${color
    .map(value => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0'))
    .join('')}`

const SKIN = rgb('#ffe9dc')
const SKIN_SHADE = rgb('#ffd3c4')
const BLUSH = rgb('#ffb0bd')
// A cat's eyes: deep green above, bright below, a slit of a pupil.
const EYE_TOP = rgb('#0b4a2e')
const EYE_LOW = rgb('#35c97a')
const PUPIL = rgb('#06231a')
const LASH = rgb('#0b4a2e')
const NOSE = rgb('#ff7a9c')
const WHISKER = rgb('#8a4a6a')
const COLLAR = rgb('#ff3f86')
export const WHITE = rgb('#ffffff')
const MOUTH = rgb('#d6437f')
const INNER_EAR = rgb('#ffe3f1')
const BELL = rgb('#ffd866')
const SWEAT = rgb('#8fd8ff')
export const HAIR_SHADE = rgb('#c44b98')
export const FADE_TO = rgb('#3a2a3a')

// The ring her hair walks: pink, pale pink, near white, lilac, and back.
export const STEPS = 36
export const STOPS = ['#ff7fc4', '#ffa6d8', '#ffe3f1', '#e9b3ff', '#ffa6d8'].map(rgb)
export const PALETTE: RGB[] = Array.from({ length: STEPS }, (_, step) => {
  const place = (step / STEPS) * STOPS.length
  const from = Math.floor(place) % STOPS.length

  return mix(
    STOPS[from] ?? WHITE,
    STOPS[(from + 1) % STOPS.length] ?? WHITE,
    place - Math.floor(place),
  )
})

// The desktop's portrait paints the wave itself: while `tagHair` is on, hair
// answers not its colour but which shade of hair it is, as `[HAIR_TAG, shade,
// 0]`.
export const HAIR_TAG = -1
let isHairTagged = false

export const tagHair = (isOn: boolean): void => {
  isHairTagged = isOn
}

// A pose the desktop's portrait holds still: each part given stands for what
// the tick would make of it. `tail`: the tail alone, or all of her but it.
export type Pose = {
  blink?: boolean
  flick?: boolean
  press?: number
  sway?: number
  tail?: 'only' | 'none'
}
let poseNow: Pose = {}

export const posed = <T>(pose: Pose, draw: () => T): T => {
  const was = poseNow

  poseNow = pose

  try {
    return draw()
  } finally {
    poseNow = was
  }
}

// The wave: a colour sits one step further along every frame.
const hair = (x: number, y: number, tick: number, shade: number): RGB => {
  if (isHairTagged) {
    return [HAIR_TAG, shade, 0]
  }

  const phase = ((((x + y * 0.8) * 1.2 - tick) % STEPS) + STEPS) % STEPS
  const from = Math.floor(phase)
  const color = mix(
    PALETTE[from] ?? WHITE,
    PALETTE[(from + 1) % STEPS] ?? WHITE,
    phase - from,
  )

  return shade === 0 ? color : mix(color, HAIR_SHADE, shade)
}

const inEllipse = (
  x: number,
  y: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): boolean => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1

const inTriangle = (
  x: number,
  y: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): boolean => {
  const d1 = (x - bx) * (ay - by) - (ax - bx) * (y - by)
  const d2 = (x - cx) * (by - cy) - (bx - cx) * (y - cy)
  const d3 = (x - ax) * (cy - ay) - (cx - ax) * (y - ay)
  const hasNegative = d1 < 0 || d2 < 0 || d3 < 0
  const hasPositive = d1 > 0 || d2 > 0 || d3 > 0

  return !(hasNegative && hasPositive)
}

const inHeart = (x: number, y: number, cx: number, cy: number, size: number): boolean =>
  inEllipse(x, y, cx - 0.5 * size, cy - 0.3 * size, 0.58 * size, 0.58 * size) ||
  inEllipse(x, y, cx + 0.5 * size, cy - 0.3 * size, 0.58 * size, 0.58 * size) ||
  inTriangle(x, y, cx - 1.02 * size, cy, cx + 1.02 * size, cy, cx, cy + 1.15 * size)

const inDiamond = (x: number, y: number, cx: number, cy: number, size: number): boolean =>
  Math.abs(x - cx) / size + Math.abs(y - cy) / (size * 1.4) <= 1

// A stroke from a to b, `half` thick either side.
const inSegment = (
  x: number,
  y: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  half: number,
): boolean => {
  const along =
    ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)
  const t = Math.max(0, Math.min(1, along))

  return Math.hypot(x - (ax + (bx - ax) * t), y - (ay + (by - ay) * t)) <= half
}

// A paw print: a pad and three toes.
const inPaw = (x: number, y: number, cx: number, cy: number, size: number): boolean =>
  inEllipse(x, y, cx, cy + 0.35 * size, 0.75 * size, 0.6 * size) ||
  inEllipse(x, y, cx - 0.75 * size, cy - 0.45 * size, 0.33 * size, 0.38 * size) ||
  inEllipse(x, y, cx, cy - 0.75 * size, 0.33 * size, 0.38 * size) ||
  inEllipse(x, y, cx + 0.75 * size, cy - 0.45 * size, 0.33 * size, 0.38 * size)

// A kitten's head: a ball with two ears.
const inKitten = (x: number, y: number, cx: number, cy: number, size: number): boolean =>
  inEllipse(x, y, cx, cy, size, size * 0.9) ||
  inTriangle(x, y, cx - size, cy - 0.2 * size, cx - 0.85 * size, cy - 1.5 * size, cx - 0.1 * size, cy - 0.7 * size) ||
  inTriangle(x, y, cx + size, cy - 0.2 * size, cx + 0.85 * size, cy - 1.5 * size, cx + 0.1 * size, cy - 0.7 * size)

export type Kind = 'heart' | 'spark' | 'bubble' | 'paw' | 'kitten'

export const FLOATERS: Record<Anim, { color: RGB; kind: Kind }> = {
  hearts: { color: rgb('#ff5fa8'), kind: 'heart' },
  squish: { color: rgb('#ff8fc7'), kind: 'heart' },
  sleep: { color: rgb('#b9a7ff'), kind: 'bubble' },
  paws: { color: rgb('#ffb0dc'), kind: 'paw' },
  sparks: { color: rgb('#ffd24a'), kind: 'spark' },
  kittens: { color: rgb('#ff5fa8'), kind: 'heart' },
  alarm: { color: rgb('#ff6a6a'), kind: 'spark' },
  knead: { color: rgb('#ff5fa8'), kind: 'heart' },
}

const OUTLINE = rgb('#a8457a')
const PAW_FUR = rgb('#fff4f8')
const PAW_BEAN = rgb('#ff8fb3')

// One raised paw, its beans toward us: a mitten, a pad and three toes. `press`
// runs 0 to 1 as she kneads: pressed, the paw is lower and its toes spread.
const paw = (x: number, y: number, cx: number, press: number): RGB | null => {
  const cy = 28.4 + press * 2.2
  const spread = 1 + press * 0.25

  if (
    inEllipse(x, y, cx, cy + 0.6, 1.25 * spread, 0.95) ||
    inEllipse(x, y, cx - 1.55 * spread, cy - 0.8, 0.6, 0.6) ||
    inEllipse(x, y, cx, cy - 1.35, 0.6, 0.6) ||
    inEllipse(x, y, cx + 1.55 * spread, cy - 0.8, 0.6, 0.6)
  ) {
    return PAW_BEAN
  }

  if (inEllipse(x, y, cx, cy, 3.3 * spread, 2.7)) {
    return PAW_FUR
  }

  // A contour, so the paw stands off the face and the collar behind it.
  return inEllipse(x, y, cx, cy, 3.3 * spread + 0.7, 3.4) ? OUTLINE : null
}

export const inFloater = (
  kind: Kind,
  x: number,
  y: number,
  cx: number,
  cy: number,
  size: number,
  lap: number,
): boolean => {
  if (kind === 'heart') {
    return inHeart(x, y, cx, cy, size)
  }

  if (kind === 'spark') {
    return inDiamond(x, y, cx, cy, size * 0.8)
  }

  if (kind === 'paw') {
    return inPaw(x, y, cx, cy, size * 1.1)
  }

  if (kind === 'kitten') {
    return inKitten(x, y, cx, cy, size * 0.9)
  }

  return inEllipse(x, y, cx, cy, size * (1 - lap * 0.5), size * (1 - lap * 0.5))
}

export const FLOAT_LAP = 60
export const FLOAT_SPOTS = [
  { x: 43.5, size: 2.3, at: 0 },
  { x: 48.5, size: 1.7, at: 30 },
]
export const HEIGHT = ROWS * CELL_HEIGHT

// The colour of the picture at one point, or null where there is nothing.
// Layers are asked front to back; the first hit answers.
const scene = (
  x: number,
  sceneY: number,
  mood: Mood,
  anim: Anim,
  tick: number,
): RGB | null => {
  const floater = FLOATERS[anim] ?? FLOATERS.hearts

  for (const spot of FLOAT_SPOTS) {
    const lap = ((tick + spot.at) % FLOAT_LAP) / FLOAT_LAP
    const cy = HEIGHT + 3 - lap * (HEIGHT + 6)
    const cx = spot.x + Math.sin((tick + spot.at) / 6) * 1.2
    if (inFloater(floater.kind, x, sceneY, cx, cy, spot.size, lap)) {
      return mix(floater.color, FADE_TO, Math.max(0, lap - 0.35) * 1.2)
    }
  }

  // She bobs, smoothly: the blend at her edges carries the half steps. For
  // `squish` she also presses down and springs back, wider as she is lower.
  const squash = anim === 'squish' ? 0.09 * (0.5 + 0.5 * Math.sin(tick / 3)) : 0
  // Full, she bobs more slowly, and her head is wider (moved right a little,
  // so the wider head stays on the canvas).
  const bobbed = sceneY - Math.sin(tick / (7 + fatNow * 10)) * 0.5

  return girl(
    17 + (x - 3 * fatNow - 17) / ((1 + squash) * (1 + FAT_WIDER * fatNow)),
    FLOOR - (FLOOR - bobbed) / (1 - squash),
    mood,
    anim,
    tick,
  )
}

// Where she sits: the line a squish presses her against.
export const FLOOR = 33.4
// How full she is in the frame being drawn, 0 to 1, set by `frame` (or by
// `feed` for the desktop's portrait); and how much wider her head is when she
// is at her fullest.
let fatNow = 0
export const FAT_WIDER = 0.3

export const feed = (fat: number): void => {
  fatNow = Math.max(0, Math.min(1, Number(fat) || 0))
}

// Her figure as `scene` places it, held still: no bob, no squish, nothing
// floating beside her. The desktop's portrait moves those by itself.
export const still = (x: number, y: number, mood: Mood, anim: Anim, tick: number): RGB | null =>
  girl(17 + (x - 3 * fatNow - 17) / (1 + FAT_WIDER * fatNow), y, mood, anim, tick)

const girl = (x: number, y: number, mood: Mood, anim: Anim, tick: number): RGB | null => {
  if (poseNow.tail === 'only') {
    return tail(x, y, tick)
  }

  // Neko mimi mode: paws up, kneading in turn, eyes shut in a smile, the ear
  // flicking often.
  const isKneading = anim === 'knead'

  if (isKneading) {
    const press = poseNow.press ?? 0.5 + 0.5 * Math.sin(tick / 2.2)
    const front = paw(x, y, 9.6, press) ?? paw(x, y, 24.4, 1 - press)

    if (front !== null) {
      return front
    }

    // A smiling eye is an arch: an ellipse with a lower one cut out of it.
    for (const eye of [12, 22]) {
      if (inEllipse(x, y, eye, 22.6, 3.1, 2.3) && !inEllipse(x, y, eye, 23.7, 2.9, 2.1)) {
        return LASH
      }
    }
  }

  const isAsleep = mood === 'stale'
  // Full, she is sleepy: her eyes stay shut longer at every blink.
  const isBlinking = isAsleep || (poseNow.blink ?? tick % 42 < 3 + Math.round(fatNow * fatNow * 16))
  const isAlarmed = mood === 'big'
  const flick = (poseNow.flick ?? (isKneading ? tick % 12 >= 9 : tick % 55 >= 51)) ? 1.6 : 0

  if (isAlarmed && inEllipse(x, y, 27.6, 16.2, 0.9, 1.7)) {
    return SWEAT
  }

  for (const eye of isKneading ? [] : [12, 22]) {
    if (isBlinking) {
      if (inEllipse(x, y, eye, 23, 3.1, 0.75)) {
        return LASH
      }
    } else {
      // Two glints, the large one up and to the left.
      if (
        inEllipse(x, y, eye - 1.1, 20.3, 1.1, 1.1) ||
        inEllipse(x, y, eye + 1.3, 24.3, 0.55, 0.55)
      ) {
        return WHITE
      }

      const ry = isAlarmed ? 4.2 : 3.8

      // The pupil is a slit, thinner when she is startled.
      if (inEllipse(x, y, eye, 22.2, isAlarmed ? 0.55 : 1, ry * 0.72)) {
        return PUPIL
      }

      if (inEllipse(x, y, eye, 22.2, 3, ry)) {
        return mix(EYE_TOP, EYE_LOW, Math.max(0, Math.min(1, (y - (22.2 - ry)) / (ry * 2))))
      }
    }
  }

  if (inTriangle(x, y, 16, 25.1, 18, 25.1, 17, 26.3)) {
    return NOSE
  }

  // A cat's mouth, two little bows under the nose; a round one when startled.
  const isMouth = isAlarmed
    ? inEllipse(x, y, 17, 27.9, 1.2, 1.3)
    : inEllipse(x, y, 16.1, 27.3, 1, 0.55) || inEllipse(x, y, 17.9, 27.3, 1, 0.55)

  if (isMouth) {
    return MOUTH
  }

  const isWhisker =
    inSegment(x, y, 2.2, 23.8, 8.4, 25.2, 0.42) ||
    inSegment(x, y, 2.2, 28.4, 8.4, 27.2, 0.42) ||
    inSegment(x, y, 31.8, 23.8, 25.6, 25.2, 0.42) ||
    inSegment(x, y, 31.8, 28.4, 25.6, 27.2, 0.42)

  if (isWhisker) {
    return WHISKER
  }

  if (inEllipse(x, y, 8.3, 26.2, 1.9, 0.95) || inEllipse(x, y, 25.7, 26.2, 1.9, 0.95)) {
    return BLUSH
  }

  const isFringe =
    inEllipse(x, y, 17, 11.8, 12.5, 5.6) ||
    inTriangle(x, y, 7, 15, 10, 20.5, 13.5, 15.5) ||
    inTriangle(x, y, 13, 16.5, 17, 19.8, 21, 16.5) ||
    inTriangle(x, y, 20.5, 15.5, 24, 20.5, 27, 15)

  if (isFringe) {
    return hair(x, y, tick, 0)
  }

  if (inEllipse(x, y, 17, 32.3, 1.5, 1.5)) {
    return BELL
  }

  // A second chin over the collar, once she has eaten enough.
  if (fatNow > 0.3 && inEllipse(x, y, 17, 30.3, 3 + 6 * fatNow, 0.5 + 1.7 * fatNow)) {
    return SKIN_SHADE
  }

  if (inEllipse(x, y, 17, 31.3, 7.4, 1.5)) {
    return COLLAR
  }

  // Round cheeks that grow as she eats.
  if (
    fatNow > 0 &&
    (inEllipse(x, y, 8.6, 26.4, 2.2 + 3 * fatNow, 2 + 2.6 * fatNow) ||
      inEllipse(x, y, 25.4, 26.4, 2.2 + 3 * fatNow, 2 + 2.6 * fatNow))
  ) {
    return SKIN
  }

  if (inEllipse(x, y, 17, 21, 10.8, 9.3)) {
    // A little shade under the fringe and along the chin.
    return y < 19 || y > 28.6 ? SKIN_SHADE : SKIN
  }

  // The face's contour, where it meets the hair behind it.
  if (inEllipse(x, y, 17, 21, 11.35, 9.85)) {
    return OUTLINE
  }

  if (
    inTriangle(x, y, 6.6, 9.5, 8.2, 3.8, 12.6, 7) ||
    inTriangle(x, y, 27.4, 9.5, 25.8 + flick, 3.8 + flick, 21.4, 7)
  ) {
    return INNER_EAR
  }

  if (
    inTriangle(x, y, 4.5, 11, 7.5, 1.2, 15, 6.5) ||
    inTriangle(x, y, 29.5, 11, 26.5 + flick, 1.2 + flick, 19, 6.5)
  ) {
    return hair(x, y, tick, 0.12)
  }

  const isBackHair =
    inEllipse(x, y, 17, 18.5, 14.5, 12.5) ||
    inEllipse(x, y, 5.2, 26, 3.8, 7.2) ||
    inEllipse(x, y, 28.8, 26, 3.8, 7.2)

  if (isBackHair) {
    return hair(x, y, tick, 0.28)
  }

  return poseNow.tail === 'none' ? null : tail(x, y, tick)
}

// Her tail: beads along a curve that sways, the tip white.
const tail = (x: number, y: number, tick: number): RGB | null => {
  const sway = poseNow.sway ?? Math.sin(tick / 5) * 1.6

  for (let bead = 0; bead <= 8; bead += 1) {
    const t = bead / 8
    const cx = (1 - t) ** 2 * 30.5 + 2 * (1 - t) * t * (38.5 + sway) + t ** 2 * (36 + sway * 1.6)
    const cy = (1 - t) ** 2 * 32.4 + 2 * (1 - t) * t * 30.5 + t ** 2 * 20.5
    const radius = 1.7 - t * 0.5

    if (inEllipse(x, y, cx, cy, radius, radius)) {
      return bead >= 7 ? WHITE : hair(x, y, tick, 0.12)
    }
  }

  return null
}

// How much smaller she is drawn in the short version's canvas (MINI in
// terminal.ts, as register.tsx seats it).
export const MINI_SCALE = 0.66

// The short version: her head from the ears to the chin, peeking over the
// edge with both paws resting on it. Nothing floats, and she does not bob.
export const peek = (x: number, y: number, mood: Mood, anim: Anim, tick: number): RGB | null => {
  const sceneX = x / MINI_SCALE
  const sceneY = y / MINI_SCALE

  // The paws rest on the edge in front of her, not on her tail's layer.
  if (anim !== 'knead' && poseNow.tail !== 'only') {
    const rest = paw(sceneX, sceneY, 9.6, 0.2) ?? paw(sceneX, sceneY, 24.4, 0.2)

    if (rest !== null) {
      return rest
    }
  }

  return girl(17 + (sceneX - 3 * fatNow - 17) / (1 + FAT_WIDER * fatNow), sceneY, mood, anim, tick)
}

// A colour's brightness, stretched: her colours are all light, so the scale
// runs from a third up, and hair, skin and contour part into different tones.
const brightness = (color: RGB): number =>
  Math.max(0, Math.min(1, ((0.3 * color[0] + 0.59 * color[1] + 0.11 * color[2]) / 255 - 0.33) / 0.62))

// Neon: night violet through magenta to cyan, by brightness.
const NEON = ['#1d0638', '#a211c4', '#ff4fe0', '#7df9ff'].map(rgb)

export const neon = (color: RGB): RGB => {
  const place = brightness(color) ** 1.4 * (NEON.length - 1)
  const from = Math.min(NEON.length - 2, Math.floor(place))

  return mix(NEON[from] ?? WHITE, NEON[from + 1] ?? WHITE, place - from)
}

// Night: her own colours, cooled a little toward dark blue.
const NIGHT = rgb('#1b2350')
export const night = (color: RGB): RGB => mix(color, NIGHT, 0.2)

// Green phosphor: a colour keeps only its brightness, and every other row of
// dots is a little dimmer, as a tube's scan lines are.
export const PHOSPHOR_DARK = rgb('#06320f')
const PHOSPHOR_BRIGHT = rgb('#8dffa0')
export const SCAN_ROW = CELL_HEIGHT / 3

export const phosphor = (color: RGB, y: number): RGB => {
  const light = (0.3 * color[0] + 0.59 * color[1] + 0.11 * color[2]) / 255
  // Her colours are all light: the scale is stretched from a third up, so
  // hair, skin and contour part into three greens and do not run together.
  const stretched = Math.max(0, Math.min(1, (light - 0.33) / 0.62))
  const lit = mix(PHOSPHOR_DARK, PHOSPHOR_BRIGHT, stretched ** 1.8)

  return Math.floor(y / SCAN_ROW) % 2 === 1 ? mix(lit, PHOSPHOR_DARK, 0.16) : lit
}

type Dot = { color: RGB; isSolid: boolean }
type Cell = { glyph: string; color?: string; backgroundColor?: string }

const distance = (a: RGB, b: RGB): number =>
  (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2

const average = (colors: RGB[]): RGB => {
  const sum = colors.reduce<[number, number, number]>(
    (all, one) => [all[0] + one[0], all[1] + one[1], all[2] + one[2]],
    [0, 0, 0],
  )
  const count = Math.max(1, colors.length)

  return [sum[0] / count, sum[1] / count, sum[2] / count]
}

// Two dots a cell: upper half, lower half.
const HALVES = [' ', '▀', '▄', '█']

// Six dots a cell, bit n the nth dot, row by row. The sextant block of
// Unicode 13 runs in that order, less the two patterns that are plain halves.
const sextant = (mask: number): string => {
  if (mask === 0) {
    return ' '
  }

  if (mask === 63) {
    return '█'
  }

  if (mask === 21) {
    return '▌'
  }

  if (mask === 42) {
    return '▐'
  }

  return String.fromCodePoint(0x1fb00 + mask - 1 - (mask > 21 ? 1 : 0) - (mask > 42 ? 1 : 0))
}

// Colours closer than this are one colour.
const FLAT = 14 ** 2

// The cell that fits its dots best: one glyph, and at most two colours.
const fit = (dots: Dot[], glyphOf: (mask: number) => string): Cell => {
  const full = (1 << dots.length) - 1
  const solid = dots.filter(dot => dot.isSolid).map(dot => dot.color)

  if (solid.length === 0) {
    return { glyph: ' ' }
  }

  // An edge of the figure: the terminal's own background is the second colour.
  if (solid.length < dots.length) {
    const mask = dots.reduce((bits, dot, at) => (dot.isSolid ? bits | (1 << at) : bits), 0)

    return { glyph: glyphOf(mask), color: hex(average(solid)) }
  }

  let first = 0
  let second = 0
  let widest = 0

  for (let a = 0; a < solid.length; a += 1) {
    for (let b = a + 1; b < solid.length; b += 1) {
      const gap = distance(solid[a] ?? WHITE, solid[b] ?? WHITE)

      if (gap > widest) {
        widest = gap
        first = a
        second = b
      }
    }
  }

  if (widest < FLAT) {
    return { glyph: glyphOf(full), color: hex(average(solid)) }
  }

  const seedA = solid[first] ?? WHITE
  const seedB = solid[second] ?? WHITE
  const groupA: RGB[] = []
  const groupB: RGB[] = []
  let mask = 0

  solid.forEach((color, at) => {
    if (distance(color, seedA) <= distance(color, seedB)) {
      groupA.push(color)
      mask |= 1 << at
    } else {
      groupB.push(color)
    }
  })

  return {
    glyph: glyphOf(mask),
    color: hex(average(groupA)),
    backgroundColor: hex(average(groupB)),
  }
}

export const frame = (props: Props, tick: number): Cell[][] => {
  const across = props.style === 'blocks' ? 1 : 2
  const down = props.style === 'blocks' ? 2 : 3
  const glyphOf =
    props.style === 'blocks' ? (mask: number) => HALVES[mask] ?? ' ' : sextant

  const isMini = props.size === 'mini'
  // Her canvas in this terminal's cells, and where the picture sits on it: at
  // the reference the whole canvas, one cell for one cell.
  const canvas = canvasOf(Number(props.stretch) || 1, isMini ? 'mini' : 'full')
  const worn = props.skin ?? 'neko'
  const tint = (color: RGB, y: number): RGB =>
    worn === 'term'
      ? phosphor(color, y)
      : worn === 'cyber'
        ? neon(color)
        : worn === 'sakura'
          ? night(color)
          : color
  const draw = isMini ? peek : scene

  fatNow = Math.max(0, Math.min(1, Number(props.fat) || 0))

  return Array.from({ length: canvas.rows }, (_, cellY) =>
    Array.from({ length: canvas.columns }, (_, cellX) => {
      const dots: Dot[] = []

      for (let dotY = 0; dotY < down; dotY += 1) {
        for (let dotX = 0; dotX < across; dotX += 1) {
          const hits: RGB[] = []

          for (let j = 0; j < SAMPLES; j += 1) {
            for (let i = 0; i < SAMPLES; i += 1) {
              // The sample in this canvas's cells, then in the picture's units.
              const atX = cellX + (dotX + (i + 0.5) / SAMPLES) / across
              const atY = cellY + (dotY + (j + 0.5) / SAMPLES) / down
              const x = ((atX - canvas.left) / canvas.scaleX) * CELL_WIDTH
              const y = ((atY - canvas.top) / canvas.scaleY) * CELL_HEIGHT
              const color = draw(x, y, props.mood, props.anim ?? 'hearts', tick)

              // The scan lines follow the terminal's own rows of dots.
              if (color !== null) {
                hits.push(tint(color, atY * CELL_HEIGHT))
              }
            }
          }

          dots.push({
            color: average(hits),
            isSolid: hits.length * 2 >= SAMPLES * SAMPLES,
          })
        }
      }

      return fit(dots, glyphOf)
    }),
  )
}
