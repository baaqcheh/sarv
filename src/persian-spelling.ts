import nspell from "nspell";
import type { EngineOptions, Issue } from "./engine";
import { proseMask } from "./prose";
import { normalizePersian } from "./persian";

export interface PersianDictionary {
  aff: string;
  dic: string;
}

const ZWNJ = "‌";
const CACHE_LIMIT = 4096;

/** Hunspell Persian (dictionary-fa). Built once per worker; lookups are cached. */
export function createPersianSpeller(dictionary: PersianDictionary) {
  const speller = nspell(dictionary);
  const cache = new Map<string, readonly string[] | null>();
  // Words are checked without short vowels or tatweel, which the dictionary omits.
  const plain = (word: string) => word.replace(/[\p{M}ـ]/gu, "");
  const known = (word: string) =>
    speller.correct(word) ||
    // Compounds written with a half-space are fine when every part is a word.
    (word.includes(ZWNJ) &&
      word.split(ZWNJ).every((part) => part && speller.correct(part)));
  /** null when the word is known; otherwise up to five suggestions. */
  return (source: string): readonly string[] | null => {
    const word = plain(source);
    if (cache.has(word)) return cache.get(word)!;
    const result = known(word)
      ? null
      : Object.freeze(
          speller
            .suggest(word)
            .filter((candidate) => candidate !== word)
            .slice(0, 5),
        );
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
    cache.set(word, result);
    return result;
  };
}

export type PersianSpeller = ReturnType<typeof createPersianSpeller>;

/** Spelling issues for Persian words. Arabic-letter variants are normalized
 * first because a separate rule reports them. */
export function persianSpellingIssues(
  text: string,
  speller: PersianSpeller,
  options: EngineOptions = {},
): Issue[] {
  if (options.categories?.correctness === false) return [];
  const dictionary = new Set(
    (options.dictionary ?? []).map((word) => word.toLocaleLowerCase("fa")),
  );
  const prose = normalizePersian(proseMask(text));
  const issues: Issue[] = [];
  for (const match of prose.matchAll(
    /(?:(?=\p{Script=Arabic})\p{L}|[\p{M}\u0640\u200c])+/gu,
  )) {
    // Short vowels and tatweel are shared by every Arabic-script language, so
    // they belong to the word; leading or trailing joiners do not.
    const word = match[0]
      .replace(/^[\p{M}\u0640\u200c]+/u, "")
      .replace(/[\u0640\u200c]+$/, "");
    if (!word) continue;
    const offset = match.index! + match[0].indexOf(word);
    if (Array.from(word).length < 2 || word.length > 48) continue;
    const original = text.slice(offset, offset + word.length);
    if (
      dictionary.has(original.toLocaleLowerCase("fa")) ||
      dictionary.has(word.toLocaleLowerCase("fa"))
    )
      continue;
    const suggestions = speller(word);
    if (!suggestions) continue;
    issues.push({
      id: `fa-spelling:${offset}:${original}`,
      ruleId: "fa-spelling",
      offset,
      length: word.length,
      original,
      replacements: [...suggestions],
      message: suggestions.length
        ? "این کلمه در واژه‌نامه نیست. شاید غلط املایی باشد."
        : "این کلمه در واژه‌نامه نیست. ممکن است نام خاص یا اصطلاح تخصصی باشد.",
      shortMessage: suggestions.length
        ? "غلط املایی احتمالی"
        : "کلمهٔ ناشناخته",
      category: "correctness",
      kind: "spelling",
    });
  }
  return issues;
}
