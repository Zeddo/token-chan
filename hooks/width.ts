// How many terminal cells a text takes. Her band is laid out in cells, and a
// cell is not a character: a Chinese or Japanese character, a kana and the
// full-width marks (、。！？「」：) take two; a combining mark or a zero-width
// one takes none; everything else takes one: Latin, Cyrillic, her ♡ ◀ › · ✓ ×
// ← ☼ ≡ ⇣, the box lines, the sextants of her picture, the braille of her
// chart. Her icons are picked so that the terminals' own fonts draw them in
// one cell too: ✕ and ⚙ were drawn wider by Windows Terminal, Alacritty and the
// classic console, over the space after them, so × and ☼ stand in their place.
// The terminal draws them so and the engine measures them so; every sum of
// hers counts the same way, never by a string's `.length`. Nothing here
// reaches the engine: text comes in, numbers and text go out.

// East Asian Wide and Fullwidth code points (UAX #11), as runs of first and
// last, in order. The emoji drawn wide by default are among them.
const WIDE: readonly (readonly [number, number])[] = [
  [0x1100, 0x115f],
  [0x231a, 0x231b],
  [0x2329, 0x232a],
  [0x23e9, 0x23ec],
  [0x23f0, 0x23f0],
  [0x23f3, 0x23f3],
  [0x25fd, 0x25fe],
  [0x2614, 0x2615],
  [0x2648, 0x2653],
  [0x267f, 0x267f],
  [0x2693, 0x2693],
  [0x26a1, 0x26a1],
  [0x26aa, 0x26ab],
  [0x26bd, 0x26be],
  [0x26c4, 0x26c5],
  [0x26ce, 0x26ce],
  [0x26d4, 0x26d4],
  [0x26ea, 0x26ea],
  [0x26f2, 0x26f3],
  [0x26f5, 0x26f5],
  [0x26fa, 0x26fa],
  [0x26fd, 0x26fd],
  [0x2705, 0x2705],
  [0x270a, 0x270b],
  [0x2728, 0x2728],
  [0x274c, 0x274c],
  [0x274e, 0x274e],
  [0x2753, 0x2755],
  [0x2757, 0x2757],
  [0x2795, 0x2797],
  [0x27b0, 0x27b0],
  [0x27bf, 0x27bf],
  [0x2b1b, 0x2b1c],
  [0x2b50, 0x2b50],
  [0x2b55, 0x2b55],
  // CJK radicals and symbols, the ideographic space and punctuation 、。「」.
  [0x2e80, 0x303e],
  // Hiragana, katakana, bopomofo, Hangul jamo, enclosed and compatibility CJK.
  [0x3041, 0x33ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xa000, 0xa4cf],
  [0xa960, 0xa97f],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe10, 0xfe19],
  [0xfe30, 0xfe6f],
  // Full-width forms: ！（），：？～ and the rest; the half-width ones after
  // them (｡ ･ ｶ) stay at one.
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x16fe0, 0x16fe4],
  [0x16ff0, 0x16ff1],
  [0x17000, 0x18cff],
  [0x18d00, 0x18d08],
  [0x1aff0, 0x1b2ff],
  [0x1f004, 0x1f004],
  [0x1f0cf, 0x1f0cf],
  [0x1f18e, 0x1f18e],
  [0x1f191, 0x1f19a],
  [0x1f200, 0x1f202],
  [0x1f210, 0x1f23b],
  [0x1f240, 0x1f248],
  [0x1f250, 0x1f251],
  [0x1f260, 0x1f265],
  [0x1f300, 0x1f320],
  [0x1f32d, 0x1f335],
  [0x1f337, 0x1f37c],
  [0x1f37e, 0x1f393],
  [0x1f3a0, 0x1f3ca],
  [0x1f3cf, 0x1f3d3],
  [0x1f3e0, 0x1f3f0],
  [0x1f3f4, 0x1f3f4],
  [0x1f3f8, 0x1f43e],
  [0x1f440, 0x1f440],
  [0x1f442, 0x1f4fc],
  [0x1f4ff, 0x1f53d],
  [0x1f54b, 0x1f54e],
  [0x1f550, 0x1f567],
  [0x1f57a, 0x1f57a],
  [0x1f595, 0x1f596],
  [0x1f5a4, 0x1f5a4],
  [0x1f5fb, 0x1f64f],
  [0x1f680, 0x1f6c5],
  [0x1f6cc, 0x1f6cc],
  [0x1f6d0, 0x1f6d2],
  [0x1f6d5, 0x1f6d7],
  [0x1f6dc, 0x1f6df],
  [0x1f6eb, 0x1f6ec],
  [0x1f6f4, 0x1f6fc],
  [0x1f7e0, 0x1f7eb],
  [0x1f7f0, 0x1f7f0],
  [0x1f90c, 0x1f93a],
  [0x1f93c, 0x1f945],
  [0x1f947, 0x1f9ff],
  [0x1fa70, 0x1faff],
  [0x20000, 0x2fffd],
  [0x30000, 0x3fffd],
]

// Drawn as nothing: combining and enclosing marks (the kana's ゙ ゚ among them),
// control characters, and the invisible ones (zero-width space and joiner,
// variation selectors, the byte-order mark).
const ZERO = /^[\p{Mn}\p{Me}\p{Cc}\p{Default_Ignorable_Code_Point}]$/u

const isWide = (code: number): boolean => {
  let low = 0
  let high = WIDE.length - 1

  while (low <= high) {
    const middle = (low + high) >> 1
    const [first, last] = WIDE[middle] ?? [0, -1]

    if (code < first) {
      high = middle - 1
    } else if (code > last) {
      low = middle + 1
    } else {
      return true
    }
  }

  return false
}

// The cells of one code point: 0, 1 or 2.
export const cellOf = (code: number): 0 | 1 | 2 => {
  // Printable ASCII, the most of what she says, at once.
  if (code >= 0x20 && code < 0x7f) {
    return 1
  }

  if (ZERO.test(String.fromCodePoint(code))) {
    return 0
  }

  return isWide(code) ? 2 : 1
}

// The cells a text takes on one row.
export const cellsOf = (text: string): number => {
  let sum = 0

  for (const char of text) {
    sum += cellOf(char.codePointAt(0) ?? 0)
  }

  return sum
}

// The text cut to at most `cells` cells from its start. A wide character
// that would cross the edge is left out whole, never split; a mark stays with
// the character it sits on.
export const fitCells = (text: string, cells: number): string => {
  if (!(cells > 0)) {
    return ''
  }

  let used = 0
  let fitted = ''

  for (const char of text) {
    const cell = cellOf(char.codePointAt(0) ?? 0)

    if (used + cell > cells) {
      break
    }

    used += cell
    fitted += char
  }

  return fitted
}

// The text with spaces after it, or before it, up to `cells` cells; a text
// already that wide or wider is left as it is.
export const padEndCells = (text: string, cells: number): string =>
  text + ' '.repeat(Math.max(0, cells - cellsOf(text)))

export const padStartCells = (text: string, cells: number): string =>
  ' '.repeat(Math.max(0, cells - cellsOf(text))) + text

// What shows of the text through a window `width` cells wide whose left edge
// is at cell `from`: for a line that runs past. A wide character cut by
// either edge leaves its cells inside blank, so the window never draws half
// of one and never grows. Shorter than `width` only where the text ends.
export const windowCells = (text: string, from: number, width: number): string => {
  const to = from + width
  let at = 0
  let shown = ''
  // Whether the character before was drawn whole: its marks follow it.
  let isDrawn = false

  for (const char of text) {
    const cell = cellOf(char.codePointAt(0) ?? 0)

    if (cell === 0) {
      if (isDrawn) {
        shown += char
      }

      continue
    }

    if (at >= to) {
      break
    }

    const end = at + cell

    if (end <= from) {
      isDrawn = false
    } else if (at < from || end > to) {
      shown += ' '.repeat(Math.min(end, to) - Math.max(at, from))
      isDrawn = false
    } else {
      shown += char
      isDrawn = true
    }

    at = end
  }

  return shown
}
