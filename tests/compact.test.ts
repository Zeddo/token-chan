import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

// Her own compaction before the cache goes cold, on a mocked clock: no test
// waits an hour. The hooks here stand for the engine beneath her.

const MINUTE = 60_000
const START = 1_700_000_000_000

// A compaction leaves at least one message: the summary.
const SUMMARY = { role: 'user' as const, text: 'summary', toolUses: [] }
// The end of a main-loop turn, as the engine raises it.
const TURN_END = { answer: 'ok', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer' as const }

const PRICE = { input: 4, output: 20, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.2 }

type Clock = ReturnType<typeof mock.clock>
type World = {
  tokens: number
  expiresAt: number
  ttl: '5m' | '1h'
  status: 'idle' | 'busy' | 'waiting'
  compactions: { trigger: string; instructions?: string }[]
  notes: unknown[]
}

function engine(on: On, clock: Clock): World {
  const w: World = {
    tokens: 150_000,
    expiresAt: START + 60 * MINUTE,
    ttl: '1h',
    status: 'idle',
    compactions: [],
    notes: [],
  }

  // She speaks Russian here, as these tests were written in it.
  mock.store(on, { lang: 'ru' })
  on('command.register', () => ({ value: { command: 'token-chan' } }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.info', () => ({ value: { state: { status: w.status } } }) as never)
  on('session.usage', () => ({ value: usage(w, clock) }) as never)
  on('session.compact', (_, e) => {
    const before = w.tokens

    w.compactions.push(
      e.instructions === undefined
        ? { trigger: e.trigger }
        : { trigger: e.trigger, instructions: e.instructions },
    )
    w.tokens = 12_000

    return { messages: [SUMMARY], tokensBefore: before, tokensAfter: 12_000 }
  })
  on('session.measure', (_, e) => ({ changed: e.changed }) as never)
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('state.set', (_, e, next) => {
    if (e.key === 'note') {
      w.notes.push(e.value)
    }

    return next(e)
  })

  return w
}

const usage = (w: World, clock: Clock) => ({
  context: { tokens: w.tokens, window: 1_000_000, percent: Math.round(w.tokens / 10_000) },
  rateLimits: [],
  startedAt: START,
  promptCache: { isWarm: clock.now() < w.expiresAt, expiresAt: w.expiresAt, ttl: w.ttl },
})

// What the engine raises after each request: the cache's new end.
async function measure($: { session: { measure: (e: never) => Promise<unknown> } }, w: World, clock: Clock) {
  const u = usage(w, clock)

  await $.session.measure({ ...u, changed: ['promptCache', 'context'] } as never)
}

async function start($: { session: { start: (e: never) => Promise<unknown> } }) {
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
}

test('away: compacts 3 minutes before the cache goes cold, once, and tells on return', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  await start($ as never)
  await measure($ as never, w, clock)

  await clock.advance(56 * MINUTE)
  expect(w.compactions.length).toBe(0)

  await clock.advance(2 * MINUTE)
  expect(w.compactions.length).toBe(1)
  // (The test kit does not stamp `trigger: 'plugin'` as a session does.)
  expect(w.compactions[0]?.instructions ?? '').toContain('Token-chan asks the summary to keep')

  // The compaction's request moved the cache; the conversation is small now.
  w.expiresAt = clock.now() + 60 * MINUTE
  await measure($ as never, w, clock)
  await clock.advance(180 * MINUTE)
  expect(w.compactions.length).toBe(1)

  // Back at the keyboard: her note says what she did while they were away.
  await $.prompt.submit({ text: 'привет' } as never)

  const last = w.notes.at(-1) as { title?: string; lines?: string[] } | null
  expect(last?.title ?? '').toContain('пока Вас не было')
  expect((last?.lines ?? []).join(' ')).toContain('Было ~150 тыс. токенов, стало ~12 тыс.')
})

test('one compaction per pause: a heavy conversation not touched since is left alone', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(58 * MINUTE)
  expect(w.compactions.length).toBe(1)

  // Say the summary came out large and the cache was warmed again, no turn.
  w.tokens = 150_000
  w.expiresAt = clock.now() + 60 * MINUTE
  await measure($ as never, w, clock)
  await clock.advance(60 * MINUTE)
  expect(w.compactions.length).toBe(1)
})

test('busy: nothing while Claude answers or an agent works', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  w.status = 'busy'
  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(70 * MINUTE)
  expect(w.compactions.length).toBe(0)
})

test('the five-minute cache is left alone', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  w.ttl = '5m'
  w.expiresAt = START + 5 * MINUTE
  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(20 * MINUTE)
  expect(w.compactions.length).toBe(0)
})

test('below 100k tokens nothing is compacted', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  w.tokens = 90_000
  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(70 * MINUTE)
  expect(w.compactions.length).toBe(0)
})

test('a request in between moves her wait to the new end', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(30 * MINUTE)

  // The person wrote again at minute 30: the cache now ends at minute 90.
  w.expiresAt = clock.now() + 60 * MINUTE
  await $.turn.complete(TURN_END)
  await measure($ as never, w, clock)

  await clock.advance(28 * MINUTE)
  expect(w.compactions.length).toBe(0)

  await clock.advance(31 * MINUTE)
  expect(w.compactions.length).toBe(1)
})

test('/token-chan nocompact turns it off for the session', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  await start($ as never)
  await $.command.run({ command: 'token-chan', args: 'nocompact' } as never)
  await measure($ as never, w, clock)
  await clock.advance(70 * MINUTE)
  expect(w.compactions.length).toBe(0)
})

test('her heavy-session warning carries the «⇣ Сжать» button, on both surfaces', async ($, on) => {
  const clock = mock.clock(on, { now: START })

  engine(on, clock)
  // The warning she stored, as an earlier prompt left it.
  on('state.get', (_, e, next) =>
    e.key === 'note'
      ? ({
          value: {
            value: {
              mood: 'big',
              anim: 'alarm',
              title: 'Токен-тян ♡ сессия разрослась: ~160 тыс.',
              lines: ['Каждый шаг Claude перечитывает всё это.'],
              fat: 1,
              shout: 'Я могу Вам помочь!',
              shoutId: 1,
            },
            version: 1,
          },
        } as never)
      : next(e),
  )
  // The session loads her language from the store.
  await start($ as never)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({
      plugin: 'token-chan',
      component: 'AbovePrompt',
      surface,
      props: { hasSurvey: false },
    } as never)

    expect((await ui.find({ type: 'Text', text: /⇣ Сжать/ }))?.text).toContain('⇣ Сжать')
    await ui.unmount()
  }
})

test('the statistics page carries «♡ Сэкономила», on both surfaces', async ($, on) => {
  const clock = mock.clock(on, { now: START })

  engine(on, clock)
  on('state.get', (_, e, next) =>
    e.key === 'page'
      ? ({ value: { value: 'period', version: 1 } } as never)
      : e.key === 'note'
        ? ({
            value: {
              value: { mood: 'daily', anim: 'hearts', title: 'Токен-тян ♡ совет', lines: ['…'], shoutId: 1 },
              version: 1,
            },
          } as never)
        : next(e),
  )
  // The session loads her language from the store.
  await start($ as never)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({
      plugin: 'token-chan',
      component: 'AbovePrompt',
      surface,
      props: { hasSurvey: false },
    } as never)

    expect((await ui.find({ type: 'Text', text: /♡ Сэкономила/ }))?.text).toContain('♡ Сэкономила')
    await ui.unmount()
  }
})

test('«Сэкономила» counts her away compaction: the rewrite avoided, then each request, less her cost', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)
  let step = 0

  // Opus 5.5's prices, per million: input 4, output 20, 1h write 8, read 0.2.
  on('fs.read', () => ({ value: JSON.stringify({ models: { 'claude-opus-5-5': PRICE }, fallback: 'claude-opus-5-5' }) }) as never)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null } as never
  })

  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(58 * MINUTE)
  expect(w.compactions.length).toBe(1)

  // Back two hours later: the old cache would have been cold. Three requests.
  await clock.advance(120 * MINUTE)
  await $.turn.start({ text: 'привет', turnId: 't2' })

  for (; step < 3; step += 1) {
    // A step streams: it runs as it is read, to its end.
    const stream = $.turn.step({ turnId: 't2', index: step, model: 'claude-opus-5-5', messageCount: 3 })

    for await (const _chunk of stream) {
      // Nothing to read in the chunks; the plugin counts the step itself.
    }
  }

  await $.turn.complete({ ...TURN_END, turnId: 't2' })
  await $.command.run({ command: 'token-chan', args: 'saved' } as never)

  // Her cost: 150k read + an 8k summary = 0.03 + 0.16 = $0.19, 158k tokens.
  // The first request: 138k not written again = $1.104; two more: 138k not
  // re-read each = $0.0552. Net $0.9692; 3 × 138k − 158k = 256k tokens.
  const last = w.notes.at(-1) as { title?: string; table?: [string, string][] } | null
  expect(last?.title ?? '').toContain('я сэкономила ≈ $0.97')
  expect(last?.table?.[0]?.[1] ?? '').toContain('≈ $0.97 · 256 тыс. токенов — 1 сжатие')
})

test('any compaction gets her keep list after the person\'s own words', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  await start($ as never)
  // The person's `/compact сохрани план`, as the engine raises it.
  await $.session.compact({ trigger: 'manual', messages: [SUMMARY], instructions: 'сохрани план' })

  const asked = w.compactions[0]?.instructions ?? ''
  expect(asked.startsWith('сохрани план')).toBe(true)
  expect(asked).toContain('Token-chan asks the summary to keep')
})
