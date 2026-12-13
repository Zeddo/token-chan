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
// Her ping, as the model reads it.
const PING_START = 'Token-chan is keeping the prompt cache warm'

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
  // What was submitted, the person's prompts and her pings, with what was
  // put beside each for the model.
  prompts: { text: string; context?: readonly string[] }[]
  // Set, a summary written ahead of time waits for it: a compaction under way.
  hold?: Promise<void>
  // Set, the size a compaction reports before it, in place of the
  // conversation's: another loop's compaction come without its id.
  reported?: number
  // Her store, as she keeps it.
  kept: Map<string, unknown>
}
// What Claude Code's settings files and environment hold, as she reads them,
// and what her store holds from earlier sessions.
type Setup = { settings?: Record<string, unknown>; env?: Record<string, string>; store?: Record<string, unknown> }

function engine(on: On, clock: Clock, setup: Setup = {}): World {
  // She speaks Russian here, as these tests were written in it. Her store is
  // held here, so that a test can read what she keeps.
  const kept = new Map<string, unknown>(Object.entries({ lang: 'ru', ...setup.store }))
  const w: World = {
    kept,
    tokens: 150_000,
    expiresAt: START + 60 * MINUTE,
    ttl: '1h',
    status: 'idle',
    compactions: [],
    notes: [],
    prompts: [],
  }

  on('store.get', (_, e) => ({ value: kept.get(e.key) }) as never)
  on('store.set', (_, e) => {
    kept.set(e.key, e.value)

    return { value: undefined } as never
  })
  on('store.delete', (_, e) => {
    kept.delete(e.key)

    return { value: undefined } as never
  })
  on('store.keys', () => ({ value: [...kept.keys()] }) as never)
  mock.env(on, setup.env ?? {})
  on('settings.read', () => ({ value: setup.settings ?? {} }) as never)
  on('command.register', () => ({ value: { command: 'token-chan' } }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.info', () => ({ value: { state: { status: w.status } } }) as never)
  on('session.usage', () => ({ value: usage(w, clock) }) as never)
  on('session.compact', async (_, e) => {
    const before = w.reported ?? w.tokens

    w.compactions.push(
      e.instructions === undefined
        ? { trigger: e.trigger }
        : { trigger: e.trigger, instructions: e.instructions },
    )

    // Written ahead of time: kept for later, nothing installed.
    if (e.trigger === 'precompute') {
      if (w.hold !== undefined) {
        await w.hold
      }

      return { messages: [SUMMARY], tokensBefore: before, usage: PRECOMPUTE_USAGE }
    }

    w.tokens = 12_000

    return { messages: [SUMMARY], tokensBefore: before, tokensAfter: 12_000 }
  })
  on('session.measure', (_, e) => ({ changed: e.changed }) as never)
  on('prompt.submit', (_, e) => {
    w.prompts.push(e.context === undefined ? { text: e.text } : { text: e.text, context: e.context })

    return { text: e.text }
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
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
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null } as never
  })
}

// Her pings sent so far.
const pingsOf = (w: World) => w.prompts.filter(one => one.text.startsWith(PING_START))

// What a ping's request cost, as the API reports it: the conversation read
// from the cache, the last answer and the ping written to it for an hour, a
// one-word reply. On Opus 5.5: 3 × 4 + 5 × 20 + 150k × 0.2 + 200 × 8 = $0.031712.
const PING_USAGE = {
  input_tokens: 3,
  output_tokens: 5,
  cache_read_input_tokens: 150_000,
  cache_creation_input_tokens: 200,
  ephemeral_5m_input_tokens: 0,
  ephemeral_1h_input_tokens: 200,
  model: 'claude-opus-5-5',
}

// Her ping's turn, as the engine runs it after her submit: the cache read,
// and its end an hour on.
async function pingTurn(
  $: {
    turn: { start: (e: never) => Promise<unknown>; complete: (e: never) => Promise<unknown> }
    session: { measure: (e: never) => Promise<unknown> }
  },
  w: World,
  clock: Clock,
  turnId: string,
  used?: typeof PING_USAGE,
) {
  await $.turn.start({ text: PING_START, turnId } as never)
  await $.turn.complete({ ...TURN_END, turnId, ...(used === undefined ? {} : { usage: used }) } as never)
  w.expiresAt = clock.now() + 60 * MINUTE
  await measure($ as never, w, clock)
}

// The engine's version, as `$.session.version()` gives it.
const version = (on: On, base: string) =>
  on('session.version', () => ({ value: { version: `${base} (Claude Code)`, base } }) as never)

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

test('past Claude Code\'s threshold she leaves it to Claude Code; if none came by a minute before the end, she compacts', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  w.tokens = 250_000
  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(58 * MINUTE + 59_000)
  expect(w.compactions.length).toBe(0)

  // Claude Code's own did not fire: a minute before the end, hers, once.
  await clock.advance(1_000)
  expect(w.compactions.length).toBe(1)
  expect(w.compactions[0]?.instructions ?? '').toContain(KEEP_START)
  await clock.advance(60 * MINUTE)
  expect(w.compactions.length).toBe(1)

  // Back: she tells of hers.
  await $.prompt.submit({ text: 'привет' } as never)
  expect(lastNote(w)?.title ?? '').toContain('пока Вас не было')
})

test('Claude Code compacted in time: her late timer stays quiet', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  w.tokens = 250_000
  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(54 * MINUTE)
  await idleCompaction($ as never)
  await clock.advance(30 * MINUTE)
  expect(w.compactions.map(one => one.trigger)).toEqual(['precompute', 'auto'])
})

test('a compaction under way at the late minute: she waits for it, and does not compact after it', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)
  let release = () => {}

  w.tokens = 250_000
  w.hold = new Promise(done => {
    release = done
  })
  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(58 * MINUTE + 50_000)

  // Claude Code's summary written ahead of time, late, still being written.
  const ahead = $.session.compact({ trigger: 'precompute', messages: [SUMMARY] } as never)

  await clock.advance(20_000)
  expect(w.compactions.map(one => one.trigger)).toEqual(['precompute'])

  release()
  await ahead
  await $.session.compact({ trigger: 'auto', messages: [SUMMARY] } as never)
  await clock.advance(MINUTE)
  expect(w.compactions.map(one => one.trigger)).toEqual(['precompute', 'auto'])
})

test('after hers in a pause, Claude Code\'s own compaction is not let run a second time', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  w.tokens = 250_000
  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(59 * MINUTE)
  expect(w.compactions.length).toBe(1)

  const late = (await $.session.compact({ trigger: 'auto', messages: [SUMMARY] } as never)) as { skip?: string }

  expect(late.skip ?? '').toContain('уже сжала')
  expect(w.compactions.length).toBe(1)
})

// Before Claude Code 2.1.314 its compaction while away needs its feature
// flags, which these switches keep from being fetched: there she compacts
// three minutes before the end herself. From 2.1.314, or with the flags
// fetched, she leaves it to Claude Code.
const VERSIONS: { base: string; env: Record<string, string>; isHers: boolean }[] = [
  { base: '2.1.300', env: { DISABLE_TELEMETRY: '1' }, isHers: true },
  { base: '2.1.250-dev', env: { CLAUDE_CODE_USE_BEDROCK: 'true' }, isHers: true },
  { base: '2.1.313', env: { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }, isHers: true },
  { base: '2.1.314', env: { DISABLE_TELEMETRY: '1' }, isHers: false },
  { base: '2.2.0', env: { CLAUDE_CODE_USE_VERTEX: '1' }, isHers: false },
  { base: '2.1.300', env: {}, isHers: false },
]

for (const one of VERSIONS) {
  test(`version guard: ${one.base} with ${Object.keys(one.env).join(', ') || 'flags fetched'}: ${one.isHers ? 'she compacts' : 'Claude Code does'}`, async ($, on) => {
    const clock = mock.clock(on, { now: START })
    const w = engine(on, clock, { env: one.env })

    version(on, one.base)
    w.tokens = 250_000
    await start($ as never)
    await measure($ as never, w, clock)
    await clock.advance(58 * MINUTE)
    expect(w.compactions.length).toBe(one.isHers ? 1 : 0)
  })
}

test('its threshold moves with CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS; a value it cannot read keeps 200k', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock, { env: { CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS: '120000' } })

  // 150k is past a threshold of 120k: Claude Code's to compact, not hers
  // three minutes before the end.
  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(58 * MINUTE)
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

test('the menu carries «♡ Экономия», on both surfaces', async ($, on) => {
  const clock = mock.clock(on, { now: START })

  engine(on, clock)
  // The menu she stored open on the statistics, as an earlier press left it.
  on('state.get', (_, e, next) =>
    e.key === 'page'
      ? ({ value: { value: 'menu', version: 1 } } as never)
      : e.key === 'cursor'
        ? ({ value: { value: 'session', version: 1 } } as never)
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

test('Claude Code\'s compaction nobody came back to costs her nothing; once the person is back, it is booked whole', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  priced(on)
  w.tokens = 250_000
  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(57 * MINUTE)
  await idleCompaction($ as never)

  // Nobody back yet: nothing is booked, not even its price, as it was Claude
  // Code's to make. Her log says it waits for the first request after.
  await $.command.run({ command: 'token-chan', args: 'saved' } as never)
  expect(lastNote(w)?.table?.[0]?.[1] ?? '').toBe('пока ноль — сжатий ещё не было')
  expect(w.kept.get('savedDays')).toBeUndefined()

  const logged = (w.kept.get('savedLog') ?? []) as { what: string; by?: string; booked?: string; loop?: string }[]

  expect(logged.some(one => one.what === 'compaction' && one.by === 'claude' && one.booked !== undefined)).toBe(true)
  expect(logged.some(one => one.what === 'compaction seen' && one.loop === 'main')).toBe(true)

  // Back two hours later: its price and what it brought, together.
  await clock.advance(120 * MINUTE)
  await returnAndAsk($ as never, 'claude-opus-5-5')
  expect(lastNote(w)?.table?.[0]?.[1] ?? '').toContain('≈ $1.81 · 456 тыс. токенов — 1 сжатие, оценка')

  const booked = ((w.kept.get('savedLog') ?? []) as { what: string; why?: string[] }[]).filter(one => one.what === 'booked')

  expect(booked.at(-1)?.why ?? []).toContain('claude')
})

test('a compaction of another size than the conversation is not counted as Claude Code\'s while away', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  priced(on)
  w.tokens = 250_000
  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(57 * MINUTE)

  // 370k before, where the conversation holds 250k: another loop's.
  w.reported = 370_000
  await $.session.compact({ trigger: 'auto', messages: [SUMMARY] } as never)
  await clock.advance(120 * MINUTE)
  await returnAndAsk($ as never, 'claude-opus-5-5')

  expect(lastNote(w)?.table?.[0]?.[1] ?? '').toBe('пока ноль — сжатий ещё не было')

  const logged = (w.kept.get('savedLog') ?? []) as { what: string }[]

  expect(logged.some(one => one.what.startsWith('not counted'))).toBe(true)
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

// Keeping the cache warm with pings while the person is away: off unless they
// turn it on, as each ping is a paid request.

test('pings are off by default: away, she compacts as before and sends nothing', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(58 * MINUTE)
  expect(pingsOf(w).length).toBe(0)
  expect(w.compactions.length).toBe(1)
})

test('/token-chan warm: a ping 12 minutes before the end, once a window, at most three in a row, then the compaction', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  await start($ as never)

  const said = (await $.command.run({ command: 'token-chan', args: 'warm' } as never)) as { text?: string }

  expect(said.text ?? '').toContain('/token-chan nowarm')
  await measure($ as never, w, clock)
  await clock.advance(47 * MINUTE)
  expect(pingsOf(w).length).toBe(0)

  await clock.advance(MINUTE)
  expect(pingsOf(w).length).toBe(1)
  // Nothing of hers beside it, no note for the model.
  expect(pingsOf(w)[0]?.context).toBe(undefined)
  expect(w.compactions.length).toBe(0)

  // Its turn moved the cache's end: the next ping 48 minutes on, not before.
  await pingTurn($ as never, w, clock, 'p1')
  await clock.advance(47 * MINUTE)
  expect(pingsOf(w).length).toBe(1)
  await clock.advance(MINUTE)
  expect(pingsOf(w).length).toBe(2)
  await pingTurn($ as never, w, clock, 'p2')
  await clock.advance(48 * MINUTE)
  expect(pingsOf(w).length).toBe(3)
  await pingTurn($ as never, w, clock, 'p3')

  // The third was the last: then the compaction three minutes before the end.
  await clock.advance(56 * MINUTE)
  expect(pingsOf(w).length).toBe(3)
  expect(w.compactions.length).toBe(0)
  await clock.advance(2 * MINUTE)
  expect(w.compactions.length).toBe(1)
  await clock.advance(120 * MINUTE)
  expect(pingsOf(w).length).toBe(3)

  // Back: the compaction first, and a line of the pings before it.
  await $.prompt.submit({ text: 'привет' } as never)

  const lines = (lastNote(w)?.lines ?? []).join(' ')

  expect(lines).toContain('Было ~150 тыс. токенов, стало ~12 тыс.')
  expect(lines).toContain('До этого 3 пинга')
})

test('a ping whose turn never came: no second one in that window, and the compaction as before', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  await start($ as never)
  await $.command.run({ command: 'token-chan', args: 'warm' } as never)
  await measure($ as never, w, clock)
  await clock.advance(56 * MINUTE)
  expect(pingsOf(w).length).toBe(1)
  expect(w.compactions.length).toBe(0)
  await clock.advance(2 * MINUTE)
  expect(pingsOf(w).length).toBe(1)
  expect(w.compactions.length).toBe(1)
})

test('never a ping while Claude answers, an agent works or a question waits; tried again once free', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  await start($ as never)
  await $.command.run({ command: 'token-chan', args: 'warm' } as never)
  await measure($ as never, w, clock)

  w.status = 'busy'
  await clock.advance(49 * MINUTE)
  expect(pingsOf(w).length).toBe(0)
  w.status = 'waiting'
  await clock.advance(MINUTE)
  expect(pingsOf(w).length).toBe(0)

  // Free again, ten minutes before the end: the ping.
  w.status = 'idle'
  await clock.advance(30_000)
  expect(pingsOf(w).length).toBe(1)
})

test('busy until too close to Claude Code\'s own compaction: no ping at all', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  w.tokens = 250_000
  await start($ as never)
  await $.command.run({ command: 'token-chan', args: 'warm' } as never)
  await measure($ as never, w, clock)
  w.status = 'busy'
  await clock.advance(53 * MINUTE)
  w.status = 'idle'
  await clock.advance(5 * MINUTE)
  expect(pingsOf(w).length).toBe(0)
})

test('back to a cache her ping kept warm: what it cost, what the rewrite would have, and «Экономия» counts the difference', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  priced(on)
  await start($ as never)
  await $.command.run({ command: 'token-chan', args: 'warm' } as never)
  await measure($ as never, w, clock)
  await clock.advance(48 * MINUTE)
  await pingTurn($ as never, w, clock, 'p1', PING_USAGE)

  // Back at minute 65: without the ping the cache would have gone cold at 60.
  await clock.advance(17 * MINUTE)
  await $.prompt.submit({ text: 'привет' } as never)

  const note = lastNote(w)
  const lines = (note?.lines ?? []).join(' ')

  expect(note?.title ?? '').toContain('пока Вас не было, я грела кэш')
  expect(note?.tag ?? '').toBe('грела кэш')
  expect(lines).toContain('1 пинг ≈ $0.03.')
  // 150k written again for an hour at 8 per million.
  expect(lines).toContain('Записать разговор заново стоило бы ≈ $1.20.')
  expect(lines).toContain('Разницу считаю в «♡ Экономия».')

  // 150k read at 0.2 where it would have been written at 8: $1.17, less the
  // ping's $0.031712 = $1.138288. The ping's tokens are spent: 150,208.
  await $.command.run({ command: 'token-chan', args: 'saved' } as never)

  const saved = lastNote(w)

  expect(saved?.table?.[0]?.[1] ?? '').toBe('≈ $1.14 · -150 тыс. токенов — 1 пинг, оценка')
  expect((saved?.lines ?? []).join(' ')).toContain('только пинги')
})

test('back before the cache would have gone cold: the ping was not needed, and only its cost is counted', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  priced(on)
  await start($ as never)
  await $.command.run({ command: 'token-chan', args: 'warm' } as never)
  await measure($ as never, w, clock)
  await clock.advance(48 * MINUTE)
  await pingTurn($ as never, w, clock, 'p1', PING_USAGE)
  await clock.advance(5 * MINUTE)
  await $.prompt.submit({ text: 'привет' } as never)
  expect((lastNote(w)?.lines ?? []).join(' ')).toContain('Кэш и так не успел бы остыть.')

  await $.command.run({ command: 'token-chan', args: 'saved' } as never)
  expect(lastNote(w)?.table?.[0]?.[1] ?? '').toBe('≈ $-0.03 · -150 тыс. токенов — 1 пинг, оценка')
})

test('pings nobody came back to are pure cost: the cache went cold all the same', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  priced(on)
  await start($ as never)
  // No compaction of hers in this session: pings alone.
  await $.command.run({ command: 'token-chan', args: 'nocompact' } as never)
  await $.command.run({ command: 'token-chan', args: 'warm' } as never)
  await measure($ as never, w, clock)

  for (const turnId of ['p1', 'p2', 'p3']) {
    await clock.advance(48 * MINUTE)
    await pingTurn($ as never, w, clock, turnId, PING_USAGE)
  }

  await clock.advance(5 * 60 * MINUTE)
  expect(pingsOf(w).length).toBe(3)
  expect(w.compactions.length).toBe(0)

  await $.prompt.submit({ text: 'привет' } as never)
  expect((lastNote(w)?.lines ?? []).join(' ')).toContain('Кэш всё равно остыл.')

  // Three pings at $0.031712: $0.095136 spent, nothing saved.
  await $.command.run({ command: 'token-chan', args: 'saved' } as never)
  expect(lastNote(w)?.table?.[0]?.[1] ?? '').toBe('≈ $-0.10 · -451 тыс. токенов — 3 пинга, оценка')
})

test('the person\'s prompt ends the pings in a row: after it, three more may come', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  await start($ as never)
  await $.command.run({ command: 'token-chan', args: 'warm' } as never)
  await measure($ as never, w, clock)
  await clock.advance(48 * MINUTE)
  await pingTurn($ as never, w, clock, 'p1')
  await clock.advance(48 * MINUTE)
  await pingTurn($ as never, w, clock, 'p2')

  // The person writes, and leaves again.
  await clock.advance(10 * MINUTE)
  await $.prompt.submit({ text: 'привет' } as never)
  await $.turn.start({ text: 'привет', turnId: 't2' } as never)
  await $.turn.complete({ ...TURN_END, turnId: 't2' } as never)
  w.expiresAt = clock.now() + 60 * MINUTE
  await measure($ as never, w, clock)

  for (const turnId of ['p3', 'p4', 'p5']) {
    await clock.advance(48 * MINUTE)
    await pingTurn($ as never, w, clock, turnId)
  }

  await clock.advance(48 * MINUTE)
  expect(pingsOf(w).length).toBe(5)
})

test('/token-chan nowarm stops the pings; the choice is kept for the next session', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  await start($ as never)
  await $.command.run({ command: 'token-chan', args: 'warm' } as never)
  await measure($ as never, w, clock)

  const said = (await $.command.run({ command: 'token-chan', args: 'nowarm' } as never)) as { text?: string }

  expect(said.text ?? '').toContain('/token-chan warm')
  await clock.advance(50 * MINUTE)
  expect(pingsOf(w).length).toBe(0)
  expect(w.kept.get('warm')).toBe(false)
})

test('a session with pings kept on in the store sends them from the start', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock, { store: { warm: true } })

  await start($ as never)
  await measure($ as never, w, clock)
  await clock.advance(48 * MINUTE)
  expect(pingsOf(w).length).toBe(1)
})

test('the settings button turns the pings on and off, and is kept', async ($, on) => {
  const clock = mock.clock(on, { now: START })
  const w = engine(on, clock)

  // A prompt and its answer: her note to press through.
  await start($ as never)
  await $.prompt.submit({ text: 'привет' } as never)
  await $.turn.start({ text: 'привет', turnId: 't1' } as never)
  await $.turn.complete(TURN_END as never)

  const ui = await $.ui.mount({
    plugin: 'token-chan',
    component: 'AbovePrompt',
    surface: 'terminal',
    props: { hasSurvey: false },
  } as never)
  const face = async () => (await ui.find({ type: 'Button', key: 'warm' }))?.text ?? ''

  // The menu, its settings, and down their branch to the cache's.
  await ui.press({ key: 'menu' })
  await ui.press({ key: 'settings' })

  for (let step = 0; step < 5; step += 1) {
    await ui.press({ key: 'key-down' })
  }

  expect(await face()).toContain('Кэш: сжать')
  await ui.press({ key: 'warm' })
  expect(w.kept.get('warm')).toBe(true)
  expect(await face()).toContain('Кэш: греть')
  await ui.unmount()

  await measure($ as never, w, clock)
  await clock.advance(48 * MINUTE)
  expect(pingsOf(w).length).toBe(1)
})
