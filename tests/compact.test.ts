import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

// Compacting before the cache goes cold, on a mocked clock: no test waits an
// hour. The hooks here stand for the engine beneath her. Claude Code compacts
// a conversation past its threshold itself while the person is away (its idle
// compaction); she steps in only where it will not, keeps her list in every
// summary, and counts what either saved.

const MINUTE = 60_000
const START = 1_700_000_000_000

// A compaction leaves at least one message: the summary.
const SUMMARY = { role: 'user' as const, text: 'summary', toolUses: [] }
// The end of a main-loop turn, as the engine raises it.
const TURN_END = { answer: 'ok', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer' as const }
const KEEP_START = 'Token-chan asks the summary to keep'

// Prices per million tokens as the official table gives them
// (platform.claude.com/docs/en/about-claude/pricing, read 2026-12-13): a 5-minute
// write is 1.25× the input, a 1-hour write 2×, a read 0.1×, but 0.05× on
// Opus 5.5 and Sonnet 5.5 and 0.025× on Fable 5.2 and 5.1. Fable 5 reads at
// the usual 0.1×: a name that is a prefix of another must not catch it.
const PRICE = { input: 4, output: 20, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.2 }
const PRICES = {
  models: {
    'claude-opus-5-5': PRICE,
    'claude-fable-5-2': { input: 8, output: 40, cacheWrite5m: 10, cacheWrite1h: 16, cacheRead: 0.2 },
    'claude-fable-5': { input: 10, output: 50, cacheWrite5m: 12.5, cacheWrite1h: 20, cacheRead: 1 },
  },
  fallback: 'claude-opus-5-5',
}
// What Claude Code's summary written ahead of time cost: the conversation
// read from the warm cache, a little written to it, and the summary written.
// Not her guess for a compaction that reports nothing (the conversation
// read and an 8k summary), so a test tells the two apart.
const PRECOMPUTE_USAGE = {
  input_tokens: 0,
  output_tokens: 6_000,
  cache_read_input_tokens: 250_000,
  cache_creation_input_tokens: 2_000,
}

type Clock = ReturnType<typeof mock.clock>
type World = {
  tokens: number
  expiresAt: number
  ttl: '5m' | '1h'
  status: 'idle' | 'busy' | 'waiting'
  compactions: { trigger: string; instructions?: string }[]
  notes: unknown[]
}
// What Claude Code's settings files and environment hold, as she reads them.
type Setup = { settings?: Record<string, unknown>; env?: Record<string, string> }

function engine(on: On, clock: Clock, setup: Setup = {}): World {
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
  mock.env(on, setup.env ?? {})
  on('settings.read', () => ({ value: setup.settings ?? {} }) as never)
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

    // Written ahead of time: kept for later, nothing installed.
    if (e.trigger === 'precompute') {
      return { messages: [SUMMARY], tokensBefore: before, usage: PRECOMPUTE_USAGE }
    }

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

async function start(
  $: { session: { start: (e: never) => Promise<unknown> } },
  surface: string | null = 'terminal',
  isInteractive = true,
) {
  await $.session.start({ cwd: '/', surface, isInteractive } as never)
}

// The steps of the engine's own compaction while the person is away: the
// summary written ahead of time, then the compaction that installs it.
async function idleCompaction($: { session: { compact: (e: never) => Promise<unknown> } }) {
  await $.session.compact({ trigger: 'precompute', messages: [SUMMARY] } as never)
  await $.session.compact({ trigger: 'auto', messages: [SUMMARY] } as never)
}

// The person back: one turn of `steps` requests on `model`, then «Экономия».
async function returnAndAsk(
  $: {
    turn: {
      start: (e: never) => Promise<unknown>
      step: (e: never) => AsyncIterable<unknown>
      complete: (e: never) => Promise<unknown>
    }
    command: { run: (e: never) => Promise<unknown> }
  },
  model: string,
  steps = 3,
) {
  await $.turn.start({ text: 'привет', turnId: 't2' } as never)

  for (let step = 0; step < steps; step += 1) {
    // A step streams: it runs as it is read, to its end.
    for await (const _chunk of $.turn.step({ turnId: 't2', index: step, model, messageCount: 3 } as never)) {
      // Nothing to read in the chunks; the plugin counts the step itself.
    }
  }

  await $.turn.complete({ ...TURN_END, turnId: 't2' } as never)
  await $.command.run({ command: 'token-chan', args: 'saved' } as never)
}

// The prices file and the model requests, as the engine answers them.
function priced(on: On) {
  on('fs.read', () => ({ value: JSON.stringify(PRICES) }) as never)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null } as never
  })
}

const lastNote = (w: World) =>
  w.notes.at(-1) as { title?: string; lines?: string[]; tag?: string; table?: [string, string][] } | null

test('away, below Claude Code\'s threshold: she compacts 3 minutes before the cache goes cold, once, and tells on return', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  await start($ as never)
  await measure($ as never, w, clock)

  await clock.advance(56 * MINUTE)
  expect(w.compactions.length).toBe(0)

  await clock.advance(2 * MINUTE)
  expect(w.compactions.length).toBe(1)
  // (The test kit does not stamp `trigger: 'plugin'` as a session does.)
  expect(w.compactions[0]?.instructions ?? '').toContain(KEEP_START)

  // The compaction's request moved the cache; the conversation is small now.
  w.expiresAt = clock.now() + 60 * MINUTE
  await measure($ as never, w, clock)
  await clock.advance(180 * MINUTE)
  expect(w.compactions.length).toBe(1)

  // Back at the keyboard: her note says what she did while they were away.
  await $.prompt.submit({ text: 'привет' } as never)

  const last = lastNote(w)

  expect(last?.title ?? '').toContain('пока Вас не было')
  expect((last?.lines ?? []).join(' ')).toContain('Было ~150 тыс. токенов, стало ~12 тыс.')
})

test('past Claude Code\'s threshold she leaves it to Claude Code: no compaction of hers', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  w.tokens = 250_000
  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(70 * MINUTE)
  expect(w.compactions.length).toBe(0)
})

test('its threshold moves with CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS; a value it cannot read keeps 200k', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock, { env: { CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS: '120000' } })

  // 150k is past a threshold of 120k: Claude Code's to compact.
  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(70 * MINUTE)
  expect(w.compactions.length).toBe(0)
})

test('a threshold Claude Code cannot read stays at 200k: 150k is hers to compact', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock, { env: { CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS: '120k' } })

  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(58 * MINUTE)
  expect(w.compactions.length).toBe(1)
})

// Where Claude Code will not compact while the person is away, she does, at
// any size from 100k: here 250k, past its threshold.
const WONT: { name: string; setup: Setup; surface?: string | null; isInteractive?: boolean }[] = [
  { name: 'idleCompaction is false', setup: { settings: { idleCompaction: false } } },
  { name: 'autoCompactEnabled is false', setup: { settings: { autoCompactEnabled: false } } },
  { name: 'DISABLE_AUTO_COMPACT=1', setup: { env: { DISABLE_AUTO_COMPACT: '1' } } },
  { name: 'DISABLE_COMPACT=true', setup: { env: { DISABLE_COMPACT: 'true' } } },
  {
    name: 'in VS Code precomputeCompactionEnabled is false',
    setup: { settings: { precomputeCompactionEnabled: false } },
    surface: 'vscode',
  },
  { name: 'nobody is at the prompt (-p or the SDK)', setup: {}, surface: null, isInteractive: false },
]

for (const one of WONT) {
  test(`she compacts herself where Claude Code will not: ${one.name}`, async ($, on) => {
    const clock = mock.clock(on, { now: START })
    const w = engine(on, clock, one.setup)

    w.tokens = 250_000
    await start($ as never, one.surface === undefined ? 'terminal' : one.surface, one.isInteractive ?? true)
    await measure($ as never, w, clock)
    await clock.advance(56 * MINUTE)
    expect(w.compactions.length).toBe(0)
    await clock.advance(2 * MINUTE)
    expect(w.compactions.length).toBe(1)
  })
}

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

test('the statistics page carries «♡ Экономия», on both surfaces', async ($, on) => {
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

    expect((await ui.find({ type: 'Text', text: /♡ Экономия/ }))?.text).toContain('♡ Экономия')
    await ui.unmount()
  }
})

test('«Экономия» counts her away compaction: the rewrite avoided, then each request, less her cost', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  // Opus 5.5's prices, per million: input 4, output 20, 1h write 8, read 0.2.
  priced(on)

  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(58 * MINUTE)
  expect(w.compactions.length).toBe(1)

  // Back two hours later: the old cache would have been cold. Three requests.
  await clock.advance(120 * MINUTE)
  await returnAndAsk($ as never, 'claude-opus-5-5')

  // Her cost: 150k read + an 8k summary = 0.03 + 0.16 = $0.19, 158k tokens.
  // The first request: 138k not written again = $1.104; two more: 138k not
  // re-read each = $0.0552. Net $0.9692; 3 × 138k − 158k = 256k tokens.
  const last = lastNote(w)

  expect(last?.title ?? '').toContain('сжатия сэкономили ≈ $0.97')
  expect(last?.table?.[0]?.[1] ?? '').toContain('≈ $0.97 · 256 тыс. токенов — 1 сжатие, оценка')
  // The page says whose compactions it counts.
  expect((last?.lines ?? []).join(' ')).toContain('считаю свои сжатия и сжатия Claude Code без Вас')
})

test('Claude Code\'s compaction while the person is away gets her list, ahead of time and when installed', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  w.tokens = 250_000
  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(57 * MINUTE)
  await idleCompaction($ as never)

  expect(w.compactions.map(one => one.trigger)).toEqual(['precompute', 'auto'])

  for (const one of w.compactions) {
    expect(one.instructions ?? '').toContain(KEEP_START)
  }
})

test('«Экономия» counts Claude Code\'s compaction while away: the rewrite avoided, less the summary written ahead', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  priced(on)
  w.tokens = 250_000
  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(57 * MINUTE)
  expect(w.compactions.length).toBe(0)
  await idleCompaction($ as never)

  // Back two hours later, past the old cache's end. Three requests.
  await clock.advance(120 * MINUTE)
  await returnAndAsk($ as never, 'claude-opus-5-5')

  // Its cost, as the summary written ahead reported it: 250k read, 2k
  // written to the cache, 6k written out = 0.05 + 0.016 + 0.12 = $0.186,
  // 258k tokens. The first request: 238k not written again at 8 = $1.904;
  // two more: 238k not re-read at 0.2 each = $0.0952. Net $1.8132;
  // 3 × 238k − 258k = 456k tokens. (Her guess would have made it $1.79.)
  const last = lastNote(w)

  expect(last?.title ?? '').toContain('сжатия сэкономили ≈ $1.81')
  expect(last?.table?.[0]?.[1] ?? '').toContain('≈ $1.81 · 456 тыс. токенов — 1 сжатие, оценка')
})

test('back after Claude Code compacted while away, she says so: the sizes, and that it is counted', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  w.tokens = 250_000
  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(57 * MINUTE)
  await idleCompaction($ as never)
  await clock.advance(90 * MINUTE)
  await $.prompt.submit({ text: 'привет' } as never)

  const last = lastNote(w)
  const lines = (last?.lines ?? []).join(' ')

  expect(last?.title ?? '').toContain('Claude Code сжал разговор без Вас')
  expect(last?.tag ?? '').toBe('сжал Claude Code')
  expect(lines).toContain('Было ~250 тыс. токенов, стало ~12 тыс.')
  expect(lines).toContain('Что это сэкономило, считаю в «♡ Экономия».')
})

test('an `auto` compaction inside a turn is Claude Code\'s at its threshold: not counted, and she kneads', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  priced(on)
  w.tokens = 250_000
  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(57 * MINUTE)

  // The person is back and a turn runs: the conversation hits the threshold.
  await $.turn.start({ text: 'ещё', turnId: 't3' } as never)
  await $.session.compact({ trigger: 'auto', messages: [SUMMARY] } as never)

  expect(lastNote(w)?.title ?? '').toContain('умничка')

  await $.turn.complete({ ...TURN_END, turnId: 't3' } as never)
  await $.command.run({ command: 'token-chan', args: 'saved' } as never)
  expect(lastNote(w)?.table?.[0]?.[1] ?? '').toBe('пока ноль — сжатий ещё не было')
})

test('prices: the model\'s own cache rates count, matched by the longest name, through a cloud prefix', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  priced(on)
  w.tokens = 250_000
  await start($ as never)

  // A turn on Fable 5.2 by its Bedrock id: its prices, not Fable 5's, not the fallback's.
  await $.turn.start({ text: 'задача', turnId: 't1' } as never)

  for await (const _chunk of $.turn.step({ turnId: 't1', index: 0, model: 'us.anthropic.claude-fable-5-2', messageCount: 1 } as never)) {
    // The step runs as it is read.
  }

  await $.turn.complete(TURN_END)
  await measure($ as never, w, clock)
  await clock.advance(57 * MINUTE)
  await idleCompaction($ as never)
  await clock.advance(120 * MINUTE)
  await returnAndAsk($ as never, 'us.anthropic.claude-fable-5-2')

  // Fable 5.2: output 40, 1h write 16 (2 × 8), read 0.2 (0.025 × 8). Its cost:
  // 250k read, 2k written to the cache, 6k out = 0.05 + 0.032 + 0.24 = $0.322.
  // The first request: 238k not written again = $3.808; two more: 238k not
  // re-read = $0.0952. Net $3.5812. (Fable 5's prices would make it $4.65;
  // the fallback's, Opus 5.5, $1.81.)
  expect(lastNote(w)?.table?.[0]?.[1] ?? '').toContain('≈ $3.58 · 456 тыс. токенов — 1 сжатие, оценка')
})

test('any compaction gets her keep list after the person\'s own words', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  await start($ as never)
  // The person's `/compact сохрани план`, as the engine raises it.
  await $.session.compact({ trigger: 'manual', messages: [SUMMARY], instructions: 'сохрани план' })

  const asked = w.compactions[0]?.instructions ?? ''

  expect(asked.startsWith('сохрани план')).toBe(true)
  expect(asked).toContain(KEEP_START)
})
