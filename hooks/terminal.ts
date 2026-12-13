// The terminal she is drawn in: which one it is, from the marks it leaves in
// the environment; whether it draws the sextants her fine picture is made of;
// and the shape of its cells, so that her picture keeps its proportions in any
// of them. register.tsx reads the environment and the engine's cell size and
// hands them here; neko.tsx lays her canvas out by the same sums, so the band
// seats her Client at exactly the size she draws. Nothing here reaches the
// engine: plain values come in, plain values go out.

// The terminals she knows by name. `unknown` is everything else, the classic
// Windows console among them: it sets no mark of its own.
export type Terminal =
  | 'wezterm'
  | 'windows-terminal'
  | 'alacritty'
  | 'kitty'
  | 'ghostty'
  | 'foot'
  | 'vscode'
  | 'tabby'
  | 'unknown'

// The environment variables she looks at, as register.tsx reads them.
export type Marks = {
  TERM_PROGRAM?: string
  TERM?: string
  WT_SESSION?: string
  WEZTERM_PANE?: string
  ALACRITTY_LOG?: string
  ALACRITTY_WINDOW_ID?: string
  KITTY_WINDOW_ID?: string
  GHOSTTY_RESOURCES_DIR?: string
}

// Which terminal the marks name. A terminal started from another inherits the
// other's marks, so the one each terminal sets afresh at every start comes
// first: TERM_PROGRAM (WezTerm, VS Code, Tabby, Ghostty write over whatever was
// there), then the marks of terminals that do not write it, then TERM; and
// Windows Terminal's WT_SESSION last, as every program started from one of its
// tabs inherits it. Seen on Windows 11: WezTerm sets TERM_PROGRAM=WezTerm and
// WEZTERM_PANE; Windows Terminal WT_SESSION alone; Alacritty ALACRITTY_LOG and
// TERM=xterm-256color; VS Code TERM_PROGRAM=vscode; Tabby TERM_PROGRAM=Tabby;
// the classic console nothing.
export const terminalOf = (marks: Marks): Terminal => {
  const program = (marks.TERM_PROGRAM ?? '').toLowerCase()
  const term = (marks.TERM ?? '').toLowerCase()

  if (program === 'wezterm') {
    return 'wezterm'
  }

  if (program === 'vscode') {
    return 'vscode'
  }

  if (program === 'tabby') {
    return 'tabby'
  }

  if (program === 'ghostty') {
    return 'ghostty'
  }

  if (program === 'kitty') {
    return 'kitty'
  }

  if (marks.ALACRITTY_LOG !== undefined || marks.ALACRITTY_WINDOW_ID !== undefined || term === 'alacritty') {
    return 'alacritty'
  }

  if (marks.KITTY_WINDOW_ID !== undefined || term === 'xterm-kitty') {
    return 'kitty'
  }

  if (marks.GHOSTTY_RESOURCES_DIR !== undefined || term === 'xterm-ghostty') {
    return 'ghostty'
  }

  if (marks.WEZTERM_PANE !== undefined || term === 'wezterm') {
    return 'wezterm'
  }

  if (term === 'foot' || term.startsWith('foot-')) {
    return 'foot'
  }

  if (marks.WT_SESSION !== undefined) {
    return 'windows-terminal'
  }

  return 'unknown'
}

// The terminals that draw the sextants (U+1FB00–1FB3B) themselves, whatever
// the font: checked on Windows in WezTerm, Windows Terminal and Alacritty;
// kitty, Ghostty and foot draw the block's glyphs on their own as well. The
// classic console and Tabby show boxes in their place, and so may a terminal
// she does not know. VS Code's terminal (1.149) draws them, but darkens the
// part of a cell whose two colours are close (its minimum contrast ratio, 4.5
// by default), which stripes her face; half blocks it leaves alone. All of
// these get half blocks.
const SEXTANTS: readonly Terminal[] = ['wezterm', 'windows-terminal', 'alacritty', 'kitty', 'ghostty', 'foot']

// How she is drawn when the person has not said: six dots a cell where the
// terminal draws them, two (half blocks) everywhere else.
export const styleFor = (terminal: Terminal): 'fine' | 'blocks' =>
  SEXTANTS.includes(terminal) ? 'fine' : 'blocks'

// A cell's shape, its height over its width, in the terminal her picture was
// drawn for: WezTerm, as the README's picture shows her (cells of 13 × 31
// pixels there). In a terminal whose cells are shorter she is drawn on more
// rows, so that she is as tall for her width as there.
export const REFERENCE_SHAPE = 31 / 13

// The shape a terminal's cells have with its own default font, for where the
// engine is not told the real size: on Windows no terminal tried reports it.
// Measured on Windows 11 at 125% scale: Windows Terminal (Cascadia Mono 12)
// 12 × 23 pixels, Alacritty (Consolas) 10 × 21. WezTerm is the reference;
// VS Code (9 × 22) and Tabby are within a few percent of it; the classic
// console (9 × 20) sets no mark to know it by. For the rest she has no
// measure, and draws as always.
const SHAPES: Partial<Record<Terminal, number>> = {
  'windows-terminal': 23 / 12,
  alacritty: 21 / 10,
}

// Within this much of the reference she is drawn as she always was: the
// difference would not show, and her own picture stays exactly as made.
const NEAR = 0.04
// A cell size past these is not believed: she is drawn as always.
const STRETCH_MIN = 0.7
const STRETCH_MAX = 1.5

// How many times taller, in this terminal's rows, her picture must be drawn
// to look as in the reference: from the engine's cell size where the terminal
// says it, else from the terminal's default shape, else 1.
export const stretchOf = (
  cellPixels: { width: number; height: number } | undefined,
  terminal: Terminal,
): number => {
  const shape =
    cellPixels !== undefined && cellPixels.width > 0 && cellPixels.height > 0
      ? cellPixels.height / cellPixels.width
      : SHAPES[terminal]

  if (shape === undefined || !Number.isFinite(shape)) {
    return 1
  }

  const stretch = REFERENCE_SHAPE / shape

  return Math.abs(stretch - 1) < NEAR || stretch < STRETCH_MIN || stretch > STRETCH_MAX ? 1 : stretch
}

// Her canvas in cells as neko.tsx draws it at the reference: the full picture,
// and the short version that peeks over the edge.
export const FULL = { columns: 26, rows: 8 }
export const MINI = { columns: 14, rows: 5 }

// Her canvas in this terminal's cells, and where her picture sits on it.
// `scaleX` and `scaleY`: how many cells here one reference cell takes across
// and down; `left` and `top`: the blank cells before the picture. The rows are
// as many as her stretched picture wants, rounded; the columns as many as
// keep her proportions on those rows, never more than at the reference, so
// her band never grows wider. The picture is fitted in whole, centred across
// and standing on the bottom edge, where her breath runs under her.
export type Canvas = { columns: number; rows: number; scaleX: number; scaleY: number; left: number; top: number }

export const canvasOf = (stretch: number, size: 'full' | 'mini'): Canvas => {
  const base = size === 'mini' ? MINI : FULL

  if (stretch === 1) {
    return { columns: base.columns, rows: base.rows, scaleX: 1, scaleY: 1, left: 0, top: 0 }
  }

  const tall = base.rows * stretch
  const rows = Math.max(1, Math.round(tall))
  const columns = Math.max(1, Math.min(base.columns, Math.round((base.columns * rows) / tall)))
  const scale = Math.min(columns / base.columns, rows / tall)

  return {
    columns,
    rows,
    scaleX: scale,
    scaleY: scale * stretch,
    left: (columns - base.columns * scale) / 2,
    top: rows - tall * scale,
  }
}
