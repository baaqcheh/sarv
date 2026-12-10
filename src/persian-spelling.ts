import nspell from "nspell";
import { tanvinWord } from "./persian-tanvin";
import type { EngineOptions, Issue } from "./engine";
import { proseMask } from "./prose";
import { normalizePersian } from "./persian";
import type { PersianRegister } from "./persian-register";
import { LOANWORDS } from "./persian-loanwords";

export interface PersianDictionary {
  aff: string;
  dic: string;
}

const ZWNJ = "‌";
const CACHE_LIMIT = 4096;

/** What the speller concluded about one word. */
export type WordAnalysis =
  | { kind: "known" }
  /** "میشد": the continuous prefix needs a half-space. */
  | { kind: "half-space"; fix: string }
  /** "براساس": a preposition joined to the next word. */
  | { kind: "space"; fix: string }
  /** A colloquial form of a known word, with its formal equivalent. */
  | {
      kind: "colloquial";
      formal: string;
      /** Guessed from an attached و or ه, which names can also end with. */
      weak: boolean;
    }
  /** Probably a typo: close dictionary words exist. */
  | {
      kind: "typo";
      suggestions: string[];
      /** One suggestion is clearly closest: a candidate for fixing as you type. */
      sure: boolean;
    }
  /** Not in the dictionary and nothing close: likely a name or term. */
  | { kind: "unknown" };

// Endings and prefixes that combine with almost any stem. The dictionary
// lists stems and common forms, not every combination.
const SUFFIXES = [
  "هایشان",
  "هایتان",
  "هایمان",
  "هایش",
  "هایت",
  "هایم",
  "هایی",
  "های",
  "ها",
  // Casual plural with a possessive or object marker: ویدئوهاش، کتابامو.
  "هاشون",
  "هاتون",
  "هامون",
  "هاشو",
  "هاتو",
  "هامو",
  "هارو",
  "هاش",
  "هات",
  "هام",
  "ترین",
  "تر",
  "گان",
  "یان",
  "ان",
  "ات",
  "یی",
  "ای",
  "ی",
  "شان",
  "تان",
  "مان",
  "اش",
  "ام",
  "ش",
  "م",
  "ت",
  "ند",
  "ید",
  "یم",
  "ست",
  "اند",
  "ایم",
  "اید",
];
// Not here: می/نمی (written joined they are a half-space mistake), بر/در
// (usually a preposition missing its space) and single letters (too loose).
const PREFIXES = [
  "نا",
  "بی",
  "هم",
  "پیش",
  "پس",
  "باز",
  "فرا",
  "ابر",
  "ریز",
  "وا",
];
const SUFFIX_SET = new Set(SUFFIXES);
/** Short words that are often joined to the next word by mistake. */
const JOINED_PREPOSITIONS = ["با", "بر", "در", "از", "به", "تا", "و"];
/** Short words that may follow a joined preposition: ویا، ازاین، درآن. */
const FUNCTION_WORDS = new Set([
  "یا",
  "با",
  "از",
  "در",
  "به",
  "این",
  "آن",
  "که",
  "هم",
]);
/** Persian letters that differ only by dots: a common source of typos. */
const SKELETONS = [
  "بپتثنی",
  "جچحخ",
  "دذ",
  "رزژ",
  "سش",
  "صض",
  "طظ",
  "عغ",
  "فق",
  "کگ",
  "اآ",
];
const skeleton = new Map<string, number>();
SKELETONS.forEach((group, index) => {
  for (const letter of group) skeleton.set(letter, index);
});

/** Letters that sound the same in Persian, so writers confuse them
 * (اسلا → اصلا، زکر → ذکر، طلاش → تلاش). */
const HOMOPHONES = ["سصث", "زذضظ", "تط", "هح", "قغ", "اع"];
const homophone = new Map<string, string>();
for (const group of HOMOPHONES)
  for (const letter of group) homophone.set(letter, group.replace(letter, ""));

/** Rows of the standard Persian keyboard (ISIRI 9147); a slip to a
 * neighbouring key is a likely typo. */
const KEYBOARD = ["ضصثقفغعهخحجچ", "شسیبلاتنمکگ", "ظطزرذدپو"];
function neighbours(a: string, b: string): boolean {
  return KEYBOARD.some((row) => {
    const index = row.indexOf(a);
    return index >= 0 && (row[index - 1] === b || row[index + 1] === b);
  });
}

/** Long-vowel letters, often left out or doubled when typing quickly. */
const VOWEL_LETTERS = new Set(["ا", "و", "ی", "ه"]);

/** Edit distance where swapping letters of the same shape or neighbouring
 * keys, or adding or dropping a vowel letter, costs half, and a doubled keystroke
 * (کتابب → کتاب) costs a quarter. */
export function persianDistance(a: string, b: string): number {
  const x = Array.from(a),
    y = Array.from(b);
  if (
    x.length === y.length + 1 &&
    x.some(
      (letter, index) =>
        index > 0 &&
        letter === x[index - 1] &&
        [...x.slice(0, index), ...x.slice(index + 1)].join("") === b,
    )
  )
    return 0.25;
  const rows = Array.from({ length: x.length + 1 }, (_, i) =>
    Array.from({ length: y.length + 1 }, (_, j) =>
      i === 0 ? j : j === 0 ? i : 0,
    ),
  );
  for (let i = 1; i <= x.length; i++)
    for (let j = 1; j <= y.length; j++) {
      const same = x[i - 1] === y[j - 1];
      // A same-sound letter is the likeliest slip of all.
      const sound = !!homophone.get(x[i - 1])?.includes(y[j - 1]);
      const shape =
        (skeleton.has(x[i - 1]) &&
          skeleton.get(x[i - 1]) === skeleton.get(y[j - 1])) ||
        neighbours(x[i - 1], y[j - 1]);
      rows[i][j] = Math.min(
        rows[i - 1][j] + (VOWEL_LETTERS.has(x[i - 1]) ? 0.5 : 1),
        rows[i][j - 1] + (VOWEL_LETTERS.has(y[j - 1]) ? 0.5 : 1),
        rows[i - 1][j - 1] + (same ? 0 : sound ? 0.4 : shape ? 0.5 : 1),
      );
      if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1])
        rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
    }
  return rows[x.length][y.length];
}

/** Hunspell Persian (dictionary-fa) plus Persian morphology. Built once per
 * worker; analyses are cached. */
export function createPersianSpeller(dictionary: PersianDictionary) {
  const speller = nspell(dictionary);
  const cache = new Map<string, WordAnalysis>();
  const lookup = (word: string) =>
    word.length > 0 &&
    (speller.correct(word) ||
      // English words written in Persian letters: لاگین، اکانت، فایل.
      LOANWORDS.has(word) ||
      // Older texts write the ezafe as "ۀ"; the dictionary has "ه".
      (word.endsWith("ۀ") && speller.correct(`${word.slice(0, -1)}ه`)));

  /** Known as written or through endings and prefixes. */
  const morph = (word: string, depth = 0): boolean => {
    if (lookup(word)) return true;
    if (depth > 2) return false;
    // The Arabic article in loanwords: المثل، البلدان.
    if (
      word.startsWith("ال") &&
      word.length >= 5 &&
      morph(word.slice(2), depth + 1)
    )
      return true;
    if (word.includes(ZWNJ))
      return word
        .split(ZWNJ)
        .every(
          (part, index) =>
            part &&
            (morph(part, depth + 1) ||
              (index > 0 && SUFFIX_SET.has(part)) ||
              (index === 0 && (part === "می" || part === "نمی"))),
        );
    for (const suffix of SUFFIXES)
      if (
        word.length - suffix.length >= 2 &&
        word.endsWith(suffix) &&
        morph(word.slice(0, -suffix.length), depth + 1)
      )
        return true;
    for (const prefix of PREFIXES)
      if (
        word.length - prefix.length >= 3 &&
        word.startsWith(prefix) &&
        morph(word.slice(prefix.length), depth + 1)
      )
        return true;
    return false;
  };

  /** Compounds written solid: الکترومکانیکی، هندوایرانی. */
  const compound = (word: string): boolean => {
    for (let split = 2; split <= word.length - 3; split++) {
      const first = word.slice(0, split);
      if (split === 2 && word.length - split < 4) continue;
      if (
        !JOINED_PREPOSITIONS.includes(first) &&
        first !== "می" &&
        first !== "نمی" &&
        lookup(first) &&
        morph(word.slice(split), 1)
      )
        return true;
    }
    return false;
  };

  /** A colloquial form of a known word, or null. */
  const formalOf = (word: string): { formal: string; weak: boolean } | null => {
    // «‌س» for «است»: خوشمزه‌س، خسته‌س.
    if (word.endsWith(`${ZWNJ}س`) && morph(word.slice(0, -2)))
      return { formal: `${word.slice(0, -2)} است`, weak: true };
    if (word.includes(ZWNJ)) {
      // خونه‌ی → خانه‌ی: convert the colloquial part, keep the rest.
      let weak = false;
      let changed = false;
      const parts = word.split(ZWNJ).map((part, index) => {
        if (morph(part) || (index > 0 && SUFFIX_SET.has(part)) || part === "ی")
          return part;
        const found = formalOf(part);
        if (!found) return null;
        changed = true;
        weak ||= found.weak;
        return found.formal;
      });
      return changed && parts.every(Boolean)
        ? { formal: parts.join(ZWNJ), weak }
        : null;
    }
    // "ون" for "ان" and "وم" for "ام": بارون، خونه، کدوم، تموم.
    for (const [pattern, formal] of [
      // Not at the start: there «و» is "and" (مرگ‌ومیر، گفت‌وگو).
      [/(?<=.)ون(?=[^ون]*$)/u, "ان"],
      [/(?<=.)وم(?=[^وم]*$)/u, "ام"],
    ] as const) {
      const candidate = word.replace(pattern, formal);
      if (candidate !== word && morph(candidate))
        return { formal: candidate, weak: false };
    }
    // Verb endings: بزنه → بزند، بیاین → بیایید (only with a verb prefix).
    if (/^(?:ب|ن|نمی|می)/.test(word)) {
      if (word.endsWith("ه") && lookup(`${word.slice(0, -1)}د`))
        return { formal: `${word.slice(0, -1)}د`, weak: false };
      if (word.endsWith("ین") && lookup(`${word.slice(0, -2)}ید`))
        return { formal: `${word.slice(0, -2)}ید`, weak: false };
    }
    // The same endings on verbs without a prefix: باشن → باشند، باشه → باشد،
    // دارن → دارند. A stem counts as a verb only when the dictionary has both
    // its «ـد» and «ـند» forms, so nouns (باسن، بدن) are not taken for verbs.
    const verb = (stem: string) => lookup(`${stem}د`) && lookup(`${stem}ند`);
    if (word.length >= 3) {
      if (word.endsWith("ین") && verb(word.slice(0, -2)))
        return { formal: `${word.slice(0, -2)}ید`, weak: false };
      if (word.endsWith("ن") && verb(word.slice(0, -1)))
        return { formal: `${word.slice(0, -1)}ند`, weak: false };
      if (word.endsWith("ه") && verb(word.slice(0, -1)))
        return { formal: `${word.slice(0, -1)}د`, weak: false };
    }
    const stem = word.slice(0, -1);
    // «ـه» for «است» after a casual word: گرونه → گران است.
    if (word.length > 3 && word.endsWith("ه") && !morph(stem)) {
      const casual = /[اوه]$/.test(stem) ? null : formalOf(stem);
      if (casual && !casual.formal.includes(" "))
        return { formal: `${casual.formal} است`, weak: true };
    }
    // After «ی» too: کار سختیه → کار سختی است.
    if (word.length > 4 && /ی$/.test(stem) && word.endsWith("ه") && morph(stem))
      return { formal: `${stem} است`, weak: true };
    if (word.length > 3 && !/[اوهی]$/.test(stem) && morph(stem)) {
      // Attached object marker: کتابو → کتاب را.
      if (word.endsWith("و")) return { formal: `${stem} را`, weak: true };
      // Attached copula: قشنگه → قشنگ است.
      if (word.endsWith("ه")) return { formal: `${stem} است`, weak: true };
    }
    return null;
  };

  /**
   * The formal verb behind what follows «می», or undefined: it also takes
   * «ن» and «ب» (or stands alone) as a verb does: خواهم (نخواهم، بخواهم).
   * Casual person endings are read as their formal ones (گردن → گردند،
   * گرده → گردد، گردین → گردید). Names and loanwords (میکاپ، میلو), «می» as
   * wine (می ناب) and «نمی» as moisture (نمی از) fail it.
   */
  const verbStem = (rest: string) => {
    const stem = rest.replace(/[\p{M}ـ]/gu, "");
    if (Array.from(stem).length < 3) return undefined;
    const readings = [stem];
    // A casual ending only when «می» + the word, with or without that ending,
    // is no word of its own: میمونه is also میمون + «ه» (is), میسره a word.
    const bare = stem.replace(/(?:ین|ن|ه)$/u, "");
    const casual = !lookup(`می${stem}`) && !lookup(`می${bare}`);
    if (!casual) {
      // Read as written only.
    } else if (stem.endsWith("ین")) readings.push(`${stem.slice(0, -2)}ید`);
    else if (stem.endsWith("ن")) readings.push(`${stem}د`);
    else if (stem.endsWith("ه")) readings.push(`${stem.slice(0, -1)}د`);
    return readings.find(
      (reading) =>
        lookup(`ن${reading}`) && (lookup(`ب${reading}`) || lookup(reading)),
    );
  };

  /**
   * «بر»، «در»… + «می» + a sure verb (برمیگردن، درمیارن): the fix with
   * a half-space after «می», or undefined. The compound must be a verb
   * the dictionary knows with that prefix (برگردند، برنگردند).
   */
  const prefixedContinuous = (word: string): string | undefined => {
    const match = /^(بر|در|ور|فرا|باز)(ن?می)(?!‌)(.{2,})$/u.exec(
      word.replace(/[\p{M}ـ]/gu, ""),
    );
    if (!match) return undefined;
    const [, prefix, mi, rest] = match;
    const stem = verbStem(rest);
    if (
      !stem ||
      !(
        lookup(`${prefix}${stem}`) ||
        lookup(`${prefix}ن${stem}`) ||
        lookup(`${prefix}می${ZWNJ}${stem}`)
      )
    )
      return undefined;
    return `${prefix}${mi}${ZWNJ}${rest}`;
  };

  const analyze = (word: string): WordAnalysis => {
    if (lookup(word) || tanvinWord(word)) return { kind: "known" };
    // «برمیگردن»: a prefixed verb with its «می» joined.
    const prefixed = /^(بر|در|ور|فرا|باز)ن?می(?!‌)/u.test(word)
      ? prefixedContinuous(word)
      : undefined;
    if (prefixed) return { kind: "half-space", fix: prefixed };
    // "میشد", "نمیداند": a known verb behind a joined می/نمی. Checked before
    // endings, which could otherwise explain it away (نمید + اند). Real words
    // that start with می (میلیون‌ها، میزها) have a known first part or stem.
    const continuous = /^(ن?می)(?!\u200c)(.{2,})$/u.exec(word);
    const head = word.split(ZWNJ)[0];
    if (
      continuous &&
      // The dictionary lists the half-space form (نمی‌داند)…
      (lookup(`${continuous[1]}${ZWNJ}${continuous[2]}`) ||
        // …or the rest is a word and no ending explains the whole.
        (!lookup(head) &&
          !SUFFIXES.some(
            (suffix) =>
              head.endsWith(suffix) && lookup(head.slice(0, -suffix.length)),
          ) &&
          morph(continuous[2])))
    )
      return {
        kind: "half-space",
        fix: `${continuous[1]}${ZWNJ}${continuous[2]}`,
      };
    if (morph(word)) return { kind: "known" };
    const colloquial = formalOf(word);
    if (colloquial && !colloquial.weak)
      return { kind: "colloquial", ...colloquial };
    for (const preposition of JOINED_PREPOSITIONS) {
      const rest = word.slice(preposition.length);
      if (
        word.startsWith(preposition) &&
        // بهتره is بهتر + a casual "is", not به + تره.
        !colloquial &&
        (FUNCTION_WORDS.has(rest.split(ZWNJ)[0]) ||
          (preposition !== "و" &&
            rest.length >= 3 &&
            lookup(rest.split(ZWNJ)[0])))
      )
        return { kind: "space", fix: `${preposition} ${rest}` };
    }
    // Offer only suggestions that are genuinely close; anything else is more
    // likely a name or a term than a typo.
    // Short words have many close neighbours, so they need a closer match.
    const length = Array.from(word).length;
    const limit = length <= 5 ? 0.5 : length <= 8 ? 1 : 1.5;
    // Hunspell misses the commonest Persian typo, a dropped vowel letter
    // (امرز → امروز), so try those insertions directly.
    const letters = Array.from(word);
    const inserted: string[] = [];
    for (let index = 1; index <= letters.length; index++)
      for (const vowel of VOWEL_LETTERS) {
        const candidate = [
          ...letters.slice(0, index),
          vowel,
          ...letters.slice(index),
        ].join("");
        if (lookup(candidate)) inserted.push(candidate);
      }
    // Hunspell also misses same-sound letters (اسلا → اصلا).
    letters.forEach((letter, index) => {
      for (const other of homophone.get(letter) ?? "") {
        const candidate = [
          ...letters.slice(0, index),
          other,
          ...letters.slice(index + 1),
        ].join("");
        if (lookup(candidate)) inserted.push(candidate);
      }
    });
    const ranked = [...new Set([...inserted, ...speller.suggest(word)])]
      .filter((candidate) => candidate !== word)
      .map((candidate) => ({
        candidate,
        distance: persianDistance(word, candidate),
      }))
      .filter(({ distance }) => distance <= limit)
      .sort((a, b) => a.distance - b.distance);
    // A solid compound (کدنویسی) is accepted unless a one-slip reading exists
    // (کامپیتر is کامپیوتر, not کام + پیتر).
    if (!ranked.some(({ distance }) => distance <= 0.5) && compound(word))
      return { kind: "known" };
    if (colloquial) return { kind: "colloquial", ...colloquial };
    const suggestions = ranked.map(({ candidate }) => candidate).slice(0, 5);
    const sure =
      ranked.length > 0 &&
      length >= 4 &&
      (ranked.length === 1 || ranked[1].distance > ranked[0].distance);
    return suggestions.length
      ? { kind: "typo", suggestions, sure }
      : { kind: "unknown" };
  };

  return {
    /** Whether the dictionary knows the word as written. */
    known: (word: string) => {
      const bare = word.replace(/[\p{M}ـ]/gu, "");
      // The dictionary lists some words only with their half-space (می‌خوانم).
      return lookup(bare.replace(/\u200c/g, "")) || lookup(bare);
    },
    /**
     * Whether what follows «می» is surely a verb: it also takes «ن» and «ب»
     * (or stands alone) as a verb does: خواهم (نخواهم، بخواهم). Names and
     * loanwords (میکاپ، میلو), «می» as wine (می ناب) and «نمی» as moisture
     * (نمی از) fail it; so do casual forms the dictionary lacks, which stay
     * cards.
     */
    verbAfterMi: (rest: string) => verbStem(rest) !== undefined,
    prefixedContinuous: (word: string) => prefixedContinuous(word),
    /** Whether the dictionary knows «ن» + the word: a verb (نباش، نکن). */
    negates: (word: string) => lookup(`ن${word.replace(/[\p{M}ـ]/gu, "")}`),
    /** Words are compared without short vowels or tatweel. */
    analyze(source: string): WordAnalysis {
      const word = source.replace(/[\p{M}ـ]/gu, "");
      const cached = cache.get(word);
      if (cached) return cached;
      const result = analyze(word);
      if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
      cache.set(word, result);
      return result;
    },
  };
}

export type PersianSpeller = ReturnType<typeof createPersianSpeller>;

const WORD = /(?:(?=\p{Script=Arabic})\p{L}|[\p{M}ـ‌])+/gu;

/** Words of the text with their offsets, without leading or trailing joiners. */
function words(text: string) {
  const prose = normalizePersian(proseMask(text));
  return [...prose.matchAll(WORD)].flatMap((match) => {
    const word = match[0].replace(/^[\p{M}ـ‌]+/u, "").replace(/[ـ‌]+$/, "");
    if (!word || Array.from(word).length < 2 || word.length > 48) return [];
    return [{ word, offset: match.index! + match[0].indexOf(word) }];
  });
}

/** Count of colloquial forms the speller recognizes, for register detection. */
export function colloquialWordCount(text: string, speller: PersianSpeller) {
  return words(text).filter(
    ({ word }) => speller.analyze(word).kind === "colloquial",
  ).length;
}

/**
 * Spelling issues for Persian words. Arabic-letter variants are normalized
 * first because a separate rule reports them. Colloquial forms are accepted in
 * casual writing and given formal replacements in formal writing.
 */
export function persianSpellingIssues(
  text: string,
  speller: PersianSpeller,
  options: EngineOptions = {},
  register: PersianRegister = "formal",
): Issue[] {
  const dictionary = new Set(
    (options.dictionary ?? []).map((word) => word.toLocaleLowerCase("fa")),
  );
  const list = words(text);
  // A word repeated in the same text is deliberate: a name or a term.
  const counts = new Map<string, number>();
  for (const { word } of list) counts.set(word, (counts.get(word) ?? 0) + 1);
  const issues: Issue[] = [];
  for (const { word, offset } of list) {
    const original = text.slice(offset, offset + word.length);
    if (
      dictionary.has(original.toLocaleLowerCase("fa")) ||
      dictionary.has(word.toLocaleLowerCase("fa"))
    )
      continue;
    // Vowel marks inside a word (an ezafe at the end is fine) mark names,
    // archaic forms and Arabic quotations.
    if (/\p{M}(?!$)/u.test(word)) continue;
    // Spelled-out letters (اف‌تی‌پی) and suffixes quoted after a tatweel (ـیگ).
    if (word.split(ZWNJ).every((part) => Array.from(part).length <= 2))
      continue;
    if (text[offset - 1] === "\u0640") continue;
    // A transliterated name followed by its original spelling: آرپانت (ARPANET).
    if (
      /^\s*\(\s*[A-Za-z]/.test(
        text.slice(offset + word.length, offset + word.length + 8),
      )
    )
      continue;
    if (/[^؀-ۿ‌\p{M}]/u.test(word) || /[ٹڈڑںھےۓړڅځڼښڤ]/.test(word)) continue;
    const analysis = speller.analyze(word);
    const base = { offset, length: word.length, original };
    if (analysis.kind === "colloquial") {
      // A weak guess is only trusted in text that is already casual.
      if (
        register === "casual" ||
        analysis.weak ||
        options.categories?.delivery === false
      )
        continue;
      issues.push({
        ...base,
        id: `fa-register-formal:${offset}:${original}`,
        ruleId: "fa-register-formal",
        replacements: [analysis.formal],
        message: `«${original}» محاوره‌ای است؛ در نوشتار رسمی «${analysis.formal}» به کار می‌رود.`,
        shortMessage: "زبان محاوره",
        category: "delivery",
        kind: "style",
      });
      continue;
    }
    if (options.categories?.correctness === false) continue;
    if (analysis.kind === "half-space")
      issues.push({
        ...base,
        id: `fa-half-space:${offset}:${original}`,
        ruleId: "fa-half-space",
        replacements: [analysis.fix],
        autoFix: true,
        message: "پیشوند «می» با نیم‌فاصله به فعل می‌چسبد.",
        shortMessage: "نیم‌فاصله",
        category: "correctness",
        kind: "grammar",
      });
    else if (analysis.kind === "space")
      issues.push({
        ...base,
        id: `fa-joined-word:${offset}:${original}`,
        ruleId: "fa-joined-word",
        replacements: [analysis.fix],
        message: "این دو کلمه جدا نوشته می‌شوند.",
        shortMessage: "فاصله",
        category: "correctness",
        kind: "grammar",
      });
    else if (
      analysis.kind === "typo" &&
      counts.get(word) === 1 &&
      // Two-letter words are mostly abbreviations.
      Array.from(word).length >= 3
    )
      issues.push({
        ...base,
        id: `fa-spelling:${offset}:${original}`,
        ruleId: "fa-spelling",
        replacements: analysis.suggestions,
        ...(analysis.sure && { autoFix: true }),
        message: "این کلمه در واژه‌نامه نیست. شاید غلط املایی باشد.",
        shortMessage: "غلط املایی احتمالی",
        category: "correctness",
        kind: "spelling",
      });
  }
  return issues;
}
