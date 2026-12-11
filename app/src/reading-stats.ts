/**
 * The quiet footer's numbers: words and reading time. Pure functions, no
 * DOM; the footer's words are in src/locales/pages.ts (`stats.*`).
 */

/**
 * A word starts with a letter or digit and runs on through letters, marks,
 * digits and the half-space (U+200C), so «می‌روم» is one word, not two.
 * A dot, comma or slash between digits stays inside a number («۳٫۵»,
 * «۱٬۲۳۴», 3.14, ۱۴۰۳/۰۵/۱۲); other punctuation is never a word.
 */
const WORD =
  /[\p{L}\p{N}](?:[\p{L}\p{M}\p{N}\u200c\u200d_'’-]|[.,٫٬/:](?=\p{N}))*/gu;

export function wordCount(text: string): number {
  return text.match(WORD)?.length ?? 0;
}

/** Whole minutes to read `words`, rounded up (240 words is two minutes). */
export function readingMinutes(words: number, wpm = 200): number {
  return words > 0 ? Math.ceil(words / wpm) : 0;
}
