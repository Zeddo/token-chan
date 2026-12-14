import { FULL, MINI } from './terminal'
import {
  CELL_HEIGHT,
  CELL_WIDTH,
  FAT_WIDER,
  FLOATERS,
  FLOAT_LAP,
  FLOAT_SPOTS,
  FLOOR,
  HAIR_SHADE,
  HAIR_TAG,
  HEIGHT,
  MINI_SCALE,
  PALETTE,
  PHOSPHOR_DARK,
  SCAN_ROW,
  STEPS,
  STOPS,
  WHITE,
  feed,
  hex,
  inFloater,
  mix,
  neon,
  night,
  peek,
  phosphor,
  posed,
  still,
  tagHair,
  type Anim,
  type Mood,
  type Pose,
  type RGB,
} from './picture'

// Token-chan in the desktop app: one SVG, the picture picture.ts describes cut
// into square pixels, finer than the terminal's dots. What moves in the
// terminal moves here too, but the app moves it, by CSS: she bobs, blinks,
// flicks an ear, kneads, sways her tail, her hair shimmers, and something
// floats up beside her. The hook draws her once for what she is showing.
//
// Every moving part is drawn in each of its poses, only where the poses
// differ, and the animation shows one pose at a time; the rest of her is drawn
// once. Her hair is a clip the pastel ring slides under, as the terminal's
// wave runs over it. Asked for less motion, the picture holds still.

export type PortraitProps = {
  mood: Mood
  anim?: Anim
  skin?: 'neko' | 'term' | 'sakura' | 'cyber' | 'theme'
  fat?: number
  size?: 'full' | 'mini'
}

// The picture's units in a pixel, and CSS pixels in a picture unit.
const PIXEL = 0.4
export const PORTRAIT_SCALE = 4

// One terminal frame in seconds: the timings below are the terminal's ticks.
const TICK = 0.1

type Box = { left: number; top: number; right: number; bottom: number }

// Where each moving part moves, in her figure's units (picture.ts), with a
// unit to spare: her eyes, her right ear, her paws, her tail.
const EYES: Box = { left: 7.5, top: 16.5, right: 26.5, bottom: 28 }
const EAR: Box = { left: 17, top: 0, right: 33, bottom: 13 }
const PAWS: Box = { left: 3, top: 23.5, right: 31, bottom: 36 }
const TAIL: Box = { left: 27, top: 17, right: 42, bottom: 36 }
// All of her: right of it the canvas holds only what floats up.
const FIGURE: Box = { left: 0, top: 0, right: 42, bottom: 36 }

// A number, short: what the markup is measured in.
const short = (value: number): string => String(Math.round(value * 1000) / 1000)

export const portraitSize = (size: 'full' | 'mini' = 'full'): { width: number; height: number } => {
  const base = size === 'mini' ? MINI : FULL

  return {
    width: Math.round(base.columns * CELL_WIDTH * PORTRAIT_SCALE),
    height: Math.round(base.rows * CELL_HEIGHT * PORTRAIT_SCALE),
  }
}

const draw = (props: PortraitProps): string => {
  const mood = props.mood
  const anim: Anim = props.anim ?? 'hearts'
  const skin = props.skin ?? 'neko'
  const fat = Math.max(0, Math.min(1, Number(props.fat) || 0))
  const isMini = props.size === 'mini'
  const isKneading = anim === 'knead'
  const base = isMini ? MINI : FULL
  const width = base.columns * CELL_WIDTH
  const height = base.rows * CELL_HEIGHT
  const columns = Math.round(width / PIXEL)
  const rows = Math.round(height / PIXEL)
  const unit = (value: number): number => value / PIXEL
  // Where a point of her figure lands on this canvas: the fuller she is, the
  // wider her head; the short version is smaller.
  const scale = isMini ? MINI_SCALE : 1
  const placeX = (x: number): number => (17 + (x - 17) * (1 + FAT_WIDER * fat) + 3 * fat) * scale
  const placeY = (y: number): number => y * scale

  const tint = (color: RGB, y: number): RGB =>
    skin === 'term' ? phosphor(color, y) : skin === 'cyber' ? neon(color) : skin === 'sakura' ? night(color) : color
  // A colour's key, worked out once for each colour picture.ts holds (most of
  // her is drawn in a few): one for each row of the scan lines.
  const known = new WeakMap<RGB, string[]>()
  const keyOf = (color: RGB, y: number): string => {
    const band = skin === 'term' ? Math.floor(y / SCAN_ROW) % 2 : 0
    const kept = known.get(color) ?? []
    const key = kept[band] ?? hex(tint(color, y))

    kept[band] = key
    known.set(color, kept)

    return key
  }

  // A box of her figure's units in this canvas's pixels; none, the canvas.
  const clamp = (value: number, most: number) => Math.max(0, Math.min(most, value))
  const spanOf = (box?: Box): Box =>
    box === undefined
      ? { left: 0, top: 0, right: columns, bottom: rows }
      : {
          left: clamp(Math.floor(unit(placeX(box.left))), columns),
          top: clamp(Math.floor(unit(placeY(box.top))), rows),
          right: clamp(Math.ceil(unit(placeX(box.right))), columns),
          bottom: clamp(Math.ceil(unit(placeY(box.bottom))), rows),
        }

  // The picture in one pose: a key a pixel, '' where there is nothing, `h` and
  // the shade where it is hair, the colour elsewhere. A part that moves moves
  // only within its span: there alone is it drawn again, over `under`
  // (nothing, if not given).
  const sample = (pose: Pose, span: Box, under?: string[]): string[] =>
    posed(pose, () => {
      const keys: string[] = under === undefined ? new Array<string>(columns * rows).fill('') : [...under]

      for (let row = span.top; row < span.bottom; row += 1) {
        for (let column = span.left; column < span.right; column += 1) {
          const x = (column + 0.5) * PIXEL
          const y = (row + 0.5) * PIXEL
          const color = isMini ? peek(x, y, mood, anim, 0) : still(x, y, mood, anim, 0)

          keys[row * columns + column] =
            color === null ? '' : color[0] === HAIR_TAG ? `h${color[1]}` : keyOf(color, y)
        }
      }

      return keys
    })

  const defs: string[] = []
  const styles: string[] = []
  let clips = 0

  // Her hair, a shade of it: the ring of colours, tinted, along the wave's way.
  // The terminal's wave walks the ring once in 30 units of x + 0.8y; the
  // gradient's vector, along (1, 0.8), is as long as makes that so. A skin
  // that keeps straight lines straight needs only the ring's own stops.
  const period = 30 / 1.64 / PIXEL
  const shades = new Map<string, string>()
  const ringOf = (shade: number): string => {
    const id = `w${shades.size}`
    const isLinear = skin !== 'term' && skin !== 'cyber'
    const ring = isLinear ? STOPS : PALETTE
    const count = ring.length
    const stops = Array.from({ length: count + 1 }, (_, step) => {
      const color = tint(mix(ring[step % count] ?? WHITE, HAIR_SHADE, shade), 0)

      return `<stop offset="${short(step / count)}" stop-color="${hex(color)}"/>`
    })

    defs.push(
      `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" spreadMethod="repeat" x1="0" y1="0" x2="${short(period)}" y2="${short(period * 0.8)}">${stops.join('')}</linearGradient>`,
    )

    return id
  }

  // A layer's pixels within its span, those `at` keeps: a stroke a run of one
  // colour along a row, and a clip a shade of hair with the ring sliding
  // under it.
  const paint = (keys: string[], span: Box, at?: Uint8Array, wanted = 1): string => {
    const runs = new Map<string, string[]>()
    const isIn = (index: number) => keys[index] !== '' && (at === undefined || at[index] === wanted)

    for (let row = span.top; row < span.bottom; row += 1) {
      let column = span.left

      while (column < span.right) {
        const index = row * columns + column
        const key = keys[index] ?? ''

        if (!isIn(index)) {
          column += 1
          continue
        }

        let end = column + 1

        while (end < span.right && keys[row * columns + end] === key && isIn(row * columns + end)) {
          end += 1
        }

        const length = end - column
        const isHair = key.startsWith('h')
        const part = isHair ? `M${column} ${row}h${length}v1h-${length}z` : `M${column} ${row + 0.5}h${length}`

        const known = runs.get(key)

        if (known === undefined) {
          runs.set(key, [part])
        } else {
          known.push(part)
        }

        column = end
      }
    }

    return [...runs.entries()]
      .map(([key, parts]) => {
        if (!key.startsWith('h')) {
          return `<path stroke="${key}" d="${parts.join('')}"/>`
        }

        const shade = Number(key.slice(1))
        const ring = shades.get(key) ?? ringOf(shade)
        const clip = `c${clips}`

        shades.set(key, ring)
        clips += 1

        const scan =
          skin === 'term'
            ? `<rect width="${columns}" height="${rows}" fill="url(#scan)"/>`
            : ''

        return `<clipPath id="${clip}"><path d="${parts.join('')}"/></clipPath><g clip-path="url(#${clip})"><rect class="w" fill="url(#${ring})" x="${short(-period)}" y="${short(-period * 0.8)}" width="${short(columns + period)}" height="${short(rows + period * 0.8)}"/>${scan}</g>`
      })
      .join('')
  }

  // The pose she rests in, and the parts that move away from it, each with
  // its poses and how long each is held, in ticks.
  const rest: Pose = { blink: false, flick: false, press: 0.5, sway: 0, tail: 'none' }
  const shut = 3 + Math.round(fat * fat * 16)
  // Kneading, a paw is pressed along a sine: eight steps of it, five depths.
  const pressAt = (step: number): number => Math.round((0.5 + 0.5 * Math.sin((step / 8) * 2 * Math.PI)) * 1000) / 1000
  const depths = [...new Set(Array.from({ length: 8 }, (_, step) => pressAt(step)))]
  const parts: { name: string; box: Box; poses: Pose[]; held: { pose: number; ticks: number }[] }[] = [
    {
      name: 'e',
      box: EYES,
      poses: [{ blink: false }, { blink: true }],
      held: [
        { pose: 1, ticks: shut },
        { pose: 0, ticks: 42 - shut },
      ],
    },
    {
      name: 'r',
      box: EAR,
      poses: [{ flick: false }, { flick: true }],
      held: isKneading
        ? [
            { pose: 0, ticks: 9 },
            { pose: 1, ticks: 3 },
          ]
        : [
            { pose: 0, ticks: 51 },
            { pose: 1, ticks: 4 },
          ],
    },
    ...(isKneading
      ? [
          {
            name: 'p',
            box: PAWS,
            poses: depths.map(press => ({ press })),
            held: Array.from({ length: 8 }, (_, step) => ({
              pose: depths.indexOf(pressAt(step)),
              ticks: (2 * Math.PI * 2.2) / 8,
            })),
          },
        ]
      : []),
  ]

  feed(fat)
  tagHair(true)

  try {
    const whole = spanOf(isMini ? undefined : FIGURE)
    const resting = sample(rest, whole)
    const moving = new Uint8Array(columns * rows)
    const layers: string[] = []
    // A pose that is the resting one is drawn already.
    const isResting = (pose: Pose) =>
      Object.entries(pose).every(([name, value]) => rest[name as keyof Pose] === value)

    for (const part of parts) {
      const span = spanOf(part.box)
      const looks = part.poses.map(pose => (isResting(pose) ? resting : sample({ ...rest, ...pose }, span, resting)))
      const differs = new Uint8Array(columns * rows)
      let isMoving = false

      for (let row = span.top; row < span.bottom; row += 1) {
        for (let column = span.left; column < span.right; column += 1) {
          const index = row * columns + column
          const key = resting[index]

          if (looks.some(keys => keys[index] !== key)) {
            differs[index] = 1
            moving[index] = 1
            isMoving = true
          }
        }
      }

      if (!isMoving) {
        continue
      }

      const total = part.held.reduce((sum, held) => sum + held.ticks, 0)
      const seconds = short(total * TICK)

      looks.forEach((keys, pose) => {
        const name = `${part.name}${pose}`
        const frames: string[] = []
        let at = 0
        let shown = -1

        for (const held of part.held) {
          const now = held.pose === pose ? 1 : 0

          if (now !== shown) {
            frames.push(`${short((at / total) * 100)}%{opacity:${now}}`)
            shown = now
          }

          at += held.ticks
        }

        frames.push(`100%{opacity:${shown}}`)
        styles.push(
          `.${name}{${pose === 0 ? '' : 'opacity:0;'}animation:${name} ${seconds}s step-end infinite}@keyframes ${name}{${frames.join('')}}`,
        )
        layers.push(`<g class="${name}">${paint(keys, span, differs)}</g>`)
      })
    }

    const body = paint(resting, whole, moving, 0)
    const tailSpan = spanOf(TAIL)
    const tail = paint(sample({ ...rest, tail: 'only' }, tailSpan), tailSpan)
    // Her tail sways from where it leaves her: the beads' first.
    const swing = `transform-origin:${short(unit(placeX(30.5)))}px ${short(unit(placeY(32.4)))}px`

    styles.push(
      `.w{animation:w ${short(STEPS * TICK)}s linear infinite}@keyframes w{to{transform:translate(${short(period)}px,${short(period * 0.8)}px)}}`,
      `.t{transform-box:view-box;${swing};animation:t ${short(Math.PI * 5 * TICK)}s ease-in-out infinite alternate}@keyframes t{from{transform:rotate(-12deg)}to{transform:rotate(12deg)}}`,
    )

    if (skin === 'term') {
      const band = unit(SCAN_ROW)

      defs.push(
        `<pattern id="scan" patternUnits="userSpaceOnUse" width="${columns}" height="${short(band * 2)}"><rect y="${short(band)}" width="${columns}" height="${short(band)}" fill="${hex(PHOSPHOR_DARK)}" fill-opacity=".16"/></pattern>`,
      )
    }

    let figure = `<g class="t">${tail}</g>${body}${layers.join('')}`
    let floaters = ''

    if (!isMini) {
      // She bobs, slower the fuller she is; for `squish` she presses down and
      // springs back.
      const bob = Math.PI * (7 + fat * 10) * TICK

      styles.push(
        `.b{animation:b ${short(bob)}s ease-in-out infinite alternate}@keyframes b{from{transform:translateY(${short(unit(-0.5))}px)}to{transform:translateY(${short(unit(0.5))}px)}}`,
      )

      if (anim === 'squish') {
        styles.push(
          `.s{transform-box:view-box;transform-origin:${short(unit(placeX(17)))}px ${short(unit(FLOOR))}px;animation:s ${short(Math.PI * 3 * TICK)}s ease-in-out infinite alternate}@keyframes s{to{transform:scale(1.09,.91)}}`,
        )
        figure = `<g class="s">${figure}</g>`
      }

      figure = `<g class="b">${figure}</g>`

      // Something floats up beside her, sways, and fades.
      const floater = FLOATERS[anim] ?? FLOATERS.hearts
      const lap = short(FLOAT_LAP * TICK)
      const sway = short(Math.PI * 6 * TICK)
      const isBubble = floater.kind === 'bubble'

      styles.push(
        `@keyframes f{0%{transform:translateY(${short(unit(HEIGHT + 3))}px)${isBubble ? ' scale(1)' : ''};opacity:1}35%{opacity:1}100%{transform:translateY(${short(unit(-3))}px)${isBubble ? ' scale(.5)' : ''};opacity:.22}}`,
        `@keyframes x{from{transform:translateX(${short(unit(-1.2))}px)}to{transform:translateX(${short(unit(1.2))}px)}}`,
      )

      floaters = FLOAT_SPOTS.map((spot, index) => {
        const reach = Math.ceil(unit(spot.size * 2.2))
        const color = hex(tint(floater.color, 0))
        const parts: string[] = []

        for (let row = -reach; row < reach; row += 1) {
          let column = -reach

          while (column < reach) {
            const isIn = (at: number) =>
              inFloater(floater.kind, (at + 0.5) * PIXEL, (row + 0.5) * PIXEL, 0, 0, spot.size, 0)

            if (!isIn(column)) {
              column += 1
              continue
            }

            let end = column + 1

            while (end < reach && isIn(end)) {
              end += 1
            }

            parts.push(`M${column} ${row + 0.5}h${end - column}`)
            column = end
          }
        }

        const delay = short(-spot.at * TICK)

        styles.push(
          `.f${index}{animation:f ${lap}s linear ${delay}s infinite}.x${index}{animation:x ${sway}s ease-in-out ${short(-index * 0.9)}s infinite alternate}`,
        )

        return `<g transform="translate(${short(unit(spot.x))} 0)"><g class="f${index} f"><g class="x${index}"><path stroke="${color}" d="${parts.join('')}"/></g></g></g>`
      }).join('')
    }

    styles.push('@media (prefers-reduced-motion:reduce){*{animation:none!important}.f{display:none}}')

    const size = portraitSize(props.size)

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${columns} ${short(unit(height))}" width="${size.width}" height="${size.height}" shape-rendering="crispEdges" fill="none">`,
      `<style>${styles.join('')}</style>`,
      `<defs>${defs.join('')}</defs>`,
      figure,
      floaters,
      '</svg>',
    ].join('')
  } finally {
    tagHair(false)
  }
}

// She is drawn again only when what she shows changes: the last few kept.
const KEPT = 8
const drawn = new Map<string, string>()

export const portrait = (props: PortraitProps): string => {
  const key = JSON.stringify([
    props.mood,
    props.anim ?? 'hearts',
    props.skin ?? 'neko',
    Math.round((Number(props.fat) || 0) * 20) / 20,
    props.size ?? 'full',
  ])
  const known = drawn.get(key)

  if (known !== undefined) {
    return known
  }

  const svg = draw({ ...props, fat: Math.round((Number(props.fat) || 0) * 20) / 20 })

  drawn.set(key, svg)

  if (drawn.size > KEPT) {
    drawn.delete(drawn.keys().next().value ?? key)
  }

  return svg
}
