export type Mood = 'daily' | 'big' | 'stale'

// What Token-chan says: her mood (it picks the face), the line beside her
// ears, and up to four lines under it.
// What she does while she speaks; each tip has its own.
export type Anim =
  | 'hearts'
  | 'squish'
  | 'sleep'
  | 'paws'
  | 'sparks'
  | 'kittens'
  | 'alarm'
  | 'knead'

// `isPhoto` asks for the test picture in true pixels in place of her drawing.
export type Note = {
  mood: Mood
  anim: Anim
  title: string
  lines: string[]
  isPhoto?: true
  // The session's figures: its lines stand still and she stays longer.
  isStats?: true
  // The figures as rows of a name and its words, the advice first; drawn
  // whole, in place of the ticker.
  // A third value of true marks a row worth a look: a blinking red mark.
  table?: [string, string, boolean?][]
  // What her conclusion advises doing: the slash command the menu's first
  // digit runs, and how it reads on the button.
  act?: { command: string; args?: string; face: string }
  // Set on statistics of several days, counted from the journals: how many.
  period?: number
  // Which page of the journals' statistics it is, where it is not the days'
  // money: the tools', the skills' or the sessions'. Absent from older notes.
  view?: View
  // The figures stand in columns: drawn in the monospaced face everywhere.
  isTable?: true
  // How much she has eaten, 0 to 1, from the session's size against the
  // heavy-session trigger: the fuller, the rounder and lazier she is drawn.
  fat?: number
  // What she calls out after «Семпай!», picked when the note is shown;
  // `shoutId` tells one showing from the next, so the call runs in again.
  shout?: string
  shoutId?: number
  // Seconds until she folds away, set while the last of them are counted.
  hidesIn?: number
  // The word in the rule above her message, in place of the one her mood picks.
  tag?: string
  // «♡ Экономия»'s chart, drawn above its table; absent from older notes.
  chart?: Chart
  // The language she said it in, set when it is shown: her call, the rule's
  // word and the chart's legend follow it, while the menu follows the setting.
  // Absent from older notes: then the setting.
  lang?: Lang
}

// The journals' statistics beside the days' money: what the tools put into
// the chat, what the skills did, how the sessions went (pages.ts).
export type View = 'tools' | 'skills' | 'sessions'

// The language she speaks: English (the default), Russian, Spanish, Japanese
// or Chinese (Simplified).
export type Lang = 'en' | 'ru' | 'es' | 'ja' | 'zh'

// What «♡ Экономия»'s chart is drawn from: one point a calendar day, oldest
// first, today last, in dollars at API prices. `spent` is the journals'
// ledger's, `saved` the counted compactions'. Plain numbers, as the note is kept in
// the session's state. `isSpentMissing` when the ledger could not be read.
export type Chart = { days: string[]; spent: number[]; saved: number[]; isSpentMissing?: true }

// The compaction made while the person was away, kept until they are back:
// the sizes before and after, in tokens, and when; `by: 'claude'` when Claude
// Code made it (its idle compaction), absent when she did.
export type Slept = { before: number; after?: number; at: number; by?: 'claude' }

// What the counted compactions saved, an estimate at API prices: dollars,
// tokens not read or written again (less the compactions' own), and how many.
// Counted are hers and Claude Code's while the person is away. Her pings that
// kept the cache warm (`/token-chan warm`) are counted too: what each cost is
// taken off, what writing the conversation again would have cost is added when
// the person came back to a cache they kept warm; `pings` is how many, absent
// where there were none.
export type Saved = { usd: number; tokens: number; count: number; pings?: number }

// How she is drawn: six dots a cell (sextant glyphs), or two (half blocks) for
// a terminal that draws no sextants. Picked by the terminal unless the person
// has chosen (`/token-chan fine` or `blocks`; `auto` hands it back).
export type Style = 'fine' | 'blocks'

// How her message runs: `v` line after line, `h` as one running row.
export type Ticker = 'v' | 'h'

// Her colours: `neko` pink and white, `term` a green phosphor terminal.
// `sakura` is night blue with pale pink, `cyber` neon magenta and cyan,
// `theme` the person's own Claude Code theme.
export type Skin = 'neko' | 'term' | 'sakura' | 'cyber' | 'theme'

// `full`: the whole band; `mini`: she peeks over the edge beside three rows.
export type Size = 'full' | 'mini'

// What her band shows: her message or a statistic (`main`), or her menu
// (`menu`), drawn in place of the message. An older version kept `settings`
// or `period` here; those are read as `main`.
export type Page = 'main' | 'menu'

declare module 'claude-code' {
  interface PluginState {
    // bigAt: when she last spoke of a heavy session, in ms; 0 for never.
    'token-chan': {
      note: Note | null
      style: Style
      bigAt: number
      ticker: Ticker
      skin: Skin
      size: Size
      page: Page
      // From how many thousand tokens she speaks of a heavy session, and of
      // a cold cache.
      bigK: number
      staleK: number
      // Whether she compacts the conversation herself before the cache goes
      // cold; this session only.
      autoCompact: boolean
      // The compaction made while the person was away, hers or Claude Code's,
      // until she has told of it.
      slept: Slept | null
      // What the counted compactions saved in this session.
      savedSession: Saved
      // The node of the menu the cursor is on (map.ts), where the menu opens
      // again; empty before the person has walked it: its first node.
      cursor: string
      // The language she speaks, kept in the store under `lang` as well.
      lang: Lang
      // Whether she keeps the one-hour cache warm with pings while the person
      // is away, in place of compacting; kept in the store under `warm`. Off
      // unless the person turns it on: each ping is a paid request.
      keepWarm: boolean
    }
  }
}
