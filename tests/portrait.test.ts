import type { On } from 'claude-code'
import { expect, mock, test, type Engine } from 'claude-code/testing'

import { portrait, portraitSize, type PortraitProps } from '../hooks/portrait'

// Her picture in the desktop app: one SVG that moves by itself, by CSS. It
// must fit what the app takes (131072 characters), carry nothing the app
// strips, hold still for a viewer who asks for less motion, and stand where
// the terminal's cells stand in her band.

const NOW = new Date(2026, 11, 14, 15, 0).getTime()
const WIDE = { columns: 200, rows: 50 }
const LIMIT = 131072
const ANIMS = ['hearts', 'squish', 'sleep', 'paws', 'sparks', 'kittens', 'alarm', 'knead'] as const
const SKINS = ['neko', 'term', 'sakura', 'cyber', 'theme'] as const

const isWhole = (svg: string): void => {
  expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true)
  expect(svg.endsWith('</svg>')).toBe(true)
  expect(svg.length).toBeLessThan(LIMIT)
  expect(svg).not.toMatch(/<script|\son[a-z]+=|href=["'](?!#)/i)
  expect(svg).toContain('prefers-reduced-motion:reduce')
}

test('every tip she shows fits the app', () => {
  for (const anim of ANIMS) {
    isWhole(portrait({ mood: 'daily', anim }))
  }
})

test('the short version fits the app too', () => {
  for (const anim of ['hearts', 'knead'] as const) {
    isWhole(portrait({ mood: 'stale', anim, size: 'mini', fat: 0.5 }))
  }
})

test('every skin fits the app, kneading in green phosphor too: the largest picture there is', () => {
  // Kneading draws her paws in five poses; green phosphor walks the ring in
  // all its 36 colours, and lays scan lines over her hair.
  for (const skin of SKINS) {
    isWhole(portrait({ mood: 'big', anim: skin === 'term' ? 'knead' : 'alarm', skin, fat: 1 }))
  }
})

test('she is as large as her band seats her, the short version smaller', () => {
  const full = portraitSize('full')
  const mini = portraitSize('mini')

  expect(full.width).toBeGreaterThan(mini.width)
  expect(full.height).toBeGreaterThan(mini.height)
  expect(portrait({ mood: 'daily' })).toContain(`width="${full.width}" height="${full.height}"`)
  expect(portrait({ mood: 'daily', size: 'mini' })).toContain(`width="${mini.width}" height="${mini.height}"`)
})

test('what moves: her eyes blink, her ear flicks, her tail sways, her hair shimmers', () => {
  const daily = portrait({ mood: 'daily', anim: 'hearts' })

  for (const part of ['.e0{', '.e1{', '.r0{', '.r1{', '.t{', '.w{', '.b{', '.f0{', '.f1{']) {
    expect(daily).toContain(part)
  }

  // Asleep, her eyes stay shut: nothing of them moves.
  const asleep = portrait({ mood: 'stale', anim: 'sleep' })

  expect(asleep).not.toContain('.e1{')
  // Kneading, her paws take turns, and her eyes smile shut.
  const kneading = portrait({ mood: 'daily', anim: 'knead' })

  expect(kneading).toContain('.p4{')
  expect(kneading).not.toContain('.e1{')
  // `squish` presses her down; the short version neither bobs nor floats.
  expect(portrait({ mood: 'daily', anim: 'squish' })).toContain('.s{')

  const mini = portrait({ mood: 'daily', size: 'mini' })

  expect(mini).not.toContain('.b{')
  expect(mini).not.toContain('.f0{')
  // Every pose but the first is hidden until the animation shows it, so a
  // picture held still shows each part once.
  expect(daily).toMatch(/\.e1\{opacity:0;/)
  expect(daily).toMatch(/\.e0\{animation:/)
})

test('a skin recolours her: green phosphor with scan lines, neon, night', () => {
  const of = (skin: PortraitProps['skin']) => portrait({ mood: 'daily', anim: 'hearts', skin })
  const neko = of('neko')

  expect(of('term')).toContain('id="scan"')
  expect(neko).not.toContain('id="scan"')

  for (const skin of ['term', 'sakura', 'cyber'] as const) {
    expect(of(skin)).not.toBe(neko)
  }

  // The theme's skin is her own colours.
  expect(of('theme')).toBe(neko)
  // Fuller, she is wider and blinks longer.
  expect(portrait({ mood: 'daily', fat: 1 })).not.toBe(neko)
})

// The engine beneath her band: she speaks Russian, and her store is `kept`.
function engine(on: On) {
  const kept = new Map<string, unknown>([['lang', 'ru']])

  mock.clock(on, { now: NOW })
  on('store.get', (_, e) => ({ value: kept.get(e.key) }) as never)
  on('store.set', (_, e) => {
    kept.set(e.key, e.value)

    return { value: undefined } as never
  })
  on('command.register', () => ({ value: { command: 'token-chan' } }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { context: { tokens: 20_000 }, rateLimits: [], startedAt: NOW } }) as never)
  on('fs.read', () => {
    throw new Error('no ledger')
  })
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }) as never)
}

async function begin($: Engine, args = ''): Promise<void> {
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  await $.command.run({ command: 'token-chan', args } as never)
}

const band = ($: Engine, surface: 'terminal' | 'desktop' | 'mobile') =>
  $.ui.mount({
    plugin: 'token-chan',
    component: 'AbovePrompt',
    surface,
    viewport: WIDE,
    props: { hasSurvey: false },
  } as never)

test('in the desktop app her band draws her picture where the terminal draws her cells', async ($, on) => {
  engine(on)
  await begin($)

  const desk = await band($, 'desktop')
  const picture = await desk.find({ type: 'Svg' })

  expect(picture?.props.alt).toContain('Токен-тян')
  expect(picture?.props.width).toBe(portraitSize('full').width)
  expect(String(picture?.props.source)).toContain('@keyframes')
  // Her message still stands beside her, still.
  expect(await desk.find({ type: 'Text', text: /^ Семпай! / })).toBeDefined()
  await desk.unmount()

  // The terminal keeps its cells; a phone keeps her words alone.
  const terminal = await band($, 'terminal')

  expect(await terminal.find({ type: 'Svg' })).toBeUndefined()
  expect(await terminal.find({ type: 'Client' })).toBeDefined()
  await terminal.unmount()

  const phone = await band($, 'mobile')

  expect(await phone.find({ type: 'Svg' })).toBeUndefined()
  await phone.unmount()
})

test('in the desktop app the short version peeks out smaller, and neko mimi mode kneads', async ($, on) => {
  engine(on)
  await begin($, 'mini')

  const mini = await band($, 'desktop')

  expect((await mini.find({ type: 'Svg' }))?.props.width).toBe(portraitSize('mini').width)
  await mini.unmount()

  await $.command.run({ command: 'token-chan', args: 'full' } as never)
  await $.command.run({ command: 'token-chan', args: 'nyan' } as never)

  const nyan = await band($, 'desktop')

  expect(String((await nyan.find({ type: 'Svg' }))?.props.source)).toContain('.p4{')
  await nyan.unmount()
})
