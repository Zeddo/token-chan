import { expect, test } from 'claude-code/testing'

import { LANGS, WORDS } from '../hooks/i18n'
import { cellOf, cellsOf, fitCells, padEndCells, padStartCells, windowCells } from '../hooks/width'

// Cells, as the terminal draws them: what her band's sums count in, so that a
// Japanese or Chinese line is measured as wide as it is drawn.

test('cells: ASCII and Cyrillic take one a character, Japanese and Chinese two, marks none', () => {
  expect(cellsOf('')).toBe(0)
  expect(cellsOf('Token-chan')).toBe(10)
  expect(cellsOf('Токен-тян')).toBe(9)
  expect(cellsOf('¡Senpai! día')).toBe(12)
  expect(cellsOf('トークンちゃん')).toBe(14)
  expect(cellsOf('上下文')).toBe(6)
  expect(cellsOf('缓存凉了')).toBe(8)
  // Full-width punctuation is wide too.
  expect(cellsOf('、。！？「」：（）～〜')).toBe(22)
  // Mixed: Latin and CJK side by side.
  expect(cellsOf('Token酱 ♡ 会话')).toBe(14)
  expect(cellsOf('約260K トークン')).toBe(15)
  expect(cellsOf('Claude 每一步')).toBe(13)
  // Beyond the basic plane: a rare ideograph and an emoji drawn wide.
  expect(cellsOf('𠀋')).toBe(2)
  expect(cellsOf('🐱')).toBe(2)
})

test('her own symbols, the box lines, the sextants and the braille stay at one cell', () => {
  const glyphs = '♡◀▶▸▾›·✓×←→☼≡⇣↑↓≈—…─│┄├└━✦🬀🬻⠀⣿⢂'

  for (const glyph of glyphs) {
    expect([glyph, cellOf(glyph.codePointAt(0) ?? 0)]).toEqual([glyph, 1])
  }

  // Half-width katakana and the kaomoji's dots are narrow; the full-width «ｏ» is not.
  expect(cellsOf('(=^･ω･^=)')).toBe(9)
  expect(cellsOf('ｶﾀｶﾅ')).toBe(4)
  expect(cellsOf('ｏO')).toBe(3)
})

test('her icons take one cell as the terminals draw them: × and ☼, never ✕ or ⚙', () => {
  // ✕ and ⚙ are one cell by Unicode, yet Windows Terminal (Cascadia Mono),
  // Alacritty and the classic console (Consolas) draw them from a wider
  // fallback font, over the space after them: «✕Hide», «⚙Settings». × and ☼
  // are in those fonts and stay in their cell.
  expect(cellsOf('×')).toBe(1)
  expect(cellsOf('☼')).toBe(1)

  for (const lang of LANGS) {
    const w = WORDS[lang]
    const faces = [
      ...Object.values(w.buttons).map(one => (typeof one === 'string' ? one : one.face)),
      ...Object.values(w.map),
      w.actFace('/compact'),
    ]

    for (const face of faces) {
      expect([lang, face, /[✕⚙]/u.test(face)]).toEqual([lang, face, false])

      // A face that starts with an icon: one cell, then the space.
      const [icon = '', next = ''] = Array.from(face)

      if (!/[\p{L}\p{N}]/u.test(icon) && next === ' ') {
        expect([lang, face, cellsOf(icon)]).toEqual([lang, face, 1])
      }
    }
  }

  expect(WORDS.en.buttons.hide.face).toBe('× Hide')
  expect(WORDS.en.buttons.menu.face).toBe('≡ Menu')
  expect(WORDS.en.map.settings).toBe('☼ Settings')
  expect(WORDS.ru.map.settings).toBe('☼ Настройки')
})

test('combining marks and invisible characters take no cell', () => {
  expect(cellsOf('é')).toBe(1)
  expect(cellsOf('が')).toBe(2)
  expect(cellsOf('a​b﻿')).toBe(2)
  expect(cellsOf('♡️')).toBe(1)
  expect(cellsOf('\t')).toBe(0)
})

test('fitting cuts by cells and never splits a wide character', () => {
  expect(fitCells('Token-chan', 5)).toBe('Token')
  expect(fitCells('Токен-тян', 5)).toBe('Токен')
  expect(fitCells('トークン', 4)).toBe('トー')
  // The third character would cross the edge: it is left out whole.
  expect(fitCells('トークン', 5)).toBe('トー')
  expect(fitCells('ab上下', 3)).toBe('ab')
  expect(fitCells('ab上下', 4)).toBe('ab上')
  expect(fitCells('short', 50)).toBe('short')
  expect(fitCells('anything', 0)).toBe('')
  // A mark stays with the character it sits on.
  expect(fitCells('éx', 1)).toBe('é')

  for (let cells = 0; cells <= 20; cells += 1) {
    const fitted = fitCells('せんぱい！ 圧縮 → /compact', cells)

    expect(cellsOf(fitted) <= cells).toBe(true)
    // Never more than one cell short: only a wide character left out.
    expect(cellsOf(fitted) >= cells - 1 || fitted === 'せんぱい！ 圧縮 → /compact').toBe(true)
  }
})

test('padding counts cells, and leaves a wider text as it is', () => {
  expect(padEndCells('Cache', 9)).toBe('Cache    ')
  expect(padEndCells('キャッシュ', 12)).toBe('キャッシュ  ')
  expect(cellsOf(padEndCells('缓存', 9))).toBe(9)
  expect(padEndCells('コンテキスト', 9)).toBe('コンテキスト')
  expect(padStartCells('$0', 6)).toBe('    $0')
  expect(padStartCells('¥', 3)).toBe('  ¥')
})

test('a window over a running line is exactly its width; a wide character cut by an edge stays blank', () => {
  const line = 'ab上下cd'

  expect(windowCells(line, 0, 4)).toBe('ab上')
  // «下» crosses the right edge.
  expect(windowCells(line, 1, 4)).toBe('b上 ')
  // «上» crosses the left edge.
  expect(windowCells(line, 3, 4)).toBe(' 下c')
  // Where the text ends, the window is shorter.
  expect(windowCells(line, 6, 4)).toBe('cd')

  const loop = line + line

  for (let from = 0; from < 7; from += 1) {
    expect(cellsOf(windowCells(loop, from, 5))).toBe(5)
  }
})
