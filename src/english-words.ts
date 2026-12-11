/**
 * English words written in Persian letters that Persian has not adopted
 * (اینفورمیشن, ریکامند), and their English spelling (information, recommend).
 * When the writer asks for it (the englishInLatin setting), Sarv offers the
 * English spelling as a card, and dictation writes it directly.
 *
 * The table (public/tinyfix/english.tsv) comes from scripts/build-english-table.ts:
 * CMUdict pronunciations spelled by rule in Persian letters (tinyfix-fa's
 * english.py), keeping only English words Persian web text uses in Latin
 * letters, and dropping spellings Persian has adopted (کامپیوتر, میتینگ) or
 * that the Persian dictionary lists.
 */
import type { EngineOptions, Issue } from "./engine";
import { tokenize, wordKey } from "./wrong-word";

export class EnglishWords {
  private readonly latin = new Map<string, string>();

  /** `table`: one "Persian spelling<TAB>English word" per line. */
  constructor(table: string) {
    for (const line of table.split("\n")) {
      const [persian, english] = line.split("\t");
      if (persian && english) this.latin.set(persian, english);
    }
  }

  get size() {
    return this.latin.size;
  }

  /** The English spelling of a Persian-letter word, when it is one. */
  toLatin(word: string): string | undefined {
    return this.latin.get(wordKey(word));
  }

  /** Each English word in the text, as its range and English spelling. */
  find(text: string, known?: (word: string) => boolean) {
    return tokenize(text).flatMap(({ start, end, text: token }) => {
      const english = this.toLatin(token);
      const original = text.slice(start, end);
      return english && !known?.(original)
        ? [{ offset: start, length: end - start, original, english }]
        : [];
    });
  }
}

/** Dictation: English words Persian has not adopted, written in English. */
export function latinTranscript(text: string, english: EnglishWords): string {
  let result = "";
  let at = 0;
  for (const word of english.find(text)) {
    result += text.slice(at, word.offset) + word.english;
    at = word.offset + word.length;
  }
  return result + text.slice(at);
}

/**
 * Cards offering the English spelling. They replace a spelling or context-model
 * card on the same word; other rules and the user's dictionary win.
 */
export function withEnglishWords(
  text: string,
  issues: Issue[],
  english: EnglishWords,
  options: EngineOptions = {},
  known?: (word: string) => boolean,
): Issue[] {
  if (!options.englishInLatin || options.categories?.clarity === false)
    return issues;
  const dictionary = new Set((options.dictionary ?? []).map(wordKey));
  const replaceable = new Set(["fa-spelling", "fa-wrong-word"]);
  let result = [...issues];
  for (const word of english.find(text, known)) {
    if (dictionary.has(wordKey(word.original))) continue;
    const end = word.offset + word.length;
    const overlapping = result.filter(
      (issue) => word.offset < issue.offset + issue.length && end > issue.offset,
    );
    if (overlapping.some((issue) => !replaceable.has(issue.ruleId))) continue;
    result = result.filter((issue) => !overlapping.includes(issue));
    result.push({
      id: `fa-english-word:${word.offset}:${word.original}`,
      ruleId: "fa-english-word",
      offset: word.offset,
      length: word.length,
      original: word.original,
      replacements: [word.english],
      message: `«${word.original}» واژه‌ای انگلیسی است؛ با حروف انگلیسی بنویسید: ${word.english}`,
      shortMessage: "واژهٔ انگلیسی",
      category: "clarity",
      kind: "style",
    });
  }
  return result.sort((a, b) => a.offset - b.offset);
}
