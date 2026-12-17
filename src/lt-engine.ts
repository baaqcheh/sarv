import init, { LtEngine } from "lingotweaker-wasm";
import type { EngineOptions, Issue } from "./engine";
import { proseMask } from "./prose";
import { normalizePersian, persianIssues } from "./persian";
import {
  colloquialWordCount,
  createPersianSpeller,
  persianSpellingIssues,
  type PersianDictionary,
} from "./persian-spelling";
import {
  colloquialEntry,
  detectPersianRegister,
  useDictionary,
} from "./persian-register";
import { normalizeWord, wordKey, type WrongWord } from "./wrong-word";
import { withEnglishWords, type EnglishWords } from "./english-words";
import { LOANWORDS } from "./persian-loanwords";

/** Finds real words in the wrong place (see wrong-word.ts). */
export type WrongWordFinder = ((text: string) => Promise<WrongWord[]>) & {
  /** Whether people commonly write this word (it is in the model's
   * vocabulary): such a word is never changed as the writer types. */
  common?: (word: string) => boolean;
};

/** How long the other cards wait for the context model once they are ready.
 * A model still loading or scoring keeps going, and later checks use it. */
export const WRONG_WORD_WAIT_MS = 2000;

/**
 * Adds the context model's picks as cards. A word another rule already
 * reports keeps that card: a misspelling gets the pick as its first
 * suggestion, and register, spacing and letter rules win outright. Words in
 * technical content, the user's dictionary and listed colloquial words are
 * left alone.
 */
export function withWrongWords(
  text: string,
  issues: Issue[],
  found: WrongWord[],
  options: EngineOptions = {},
): Issue[] {
  if (options.categories?.correctness === false || !found.length) return issues;
  // Read as the model reads words: without marks, tatweel or half-spaces.
  const dictionary = new Set((options.dictionary ?? []).map(wordKey));
  const prose = proseMask(text);
  const result = [...issues];
  for (const word of found) {
    const end = word.offset + word.length;
    if (
      prose.slice(word.offset, end) !== word.original ||
      dictionary.has(wordKey(word.original)) ||
      colloquialEntry(word.original) ||
      colloquialEntry(normalizeWord(word.original))
    )
      continue;
    const overlapping = result.findIndex(
      (issue) =>
        word.offset < issue.offset + issue.length && end > issue.offset,
    );
    if (overlapping >= 0) {
      const issue = result[overlapping];
      if (
        issue.ruleId === "fa-spelling" &&
        issue.offset === word.offset &&
        issue.length === word.length
      ) {
        // The model's pick goes first, unless the dictionary's first
        // suggestion scores about as well: اسابت is اصابت (a same-sound
        // letter) before اسارت.
        const first = word.close.includes(issue.replacements[0])
          ? issue.replacements[0]
          : word.replacement;
        result[overlapping] = {
          ...issue,
          replacements: [
            first,
            ...[word.replacement, ...issue.replacements].filter(
              (r, i, all) => r !== first && all.indexOf(r) === i,
            ),
          ],
        };
      }
      continue;
    }
    result.push({
      id: `fa-wrong-word:${word.offset}:${word.original}`,
      ruleId: "fa-wrong-word",
      offset: word.offset,
      length: word.length,
      original: word.original,
      replacements: [word.replacement],
      message: `در این جمله «${word.replacement}» درست‌تر به نظر می‌رسد.`,
      shortMessage: "کلمهٔ نابه‌جا",
      category: "correctness",
      kind: "spelling",
    });
  }
  return result.sort((a, b) => a.offset - b.offset);
}

/** Words the casual particle «ها» often follows (مرسی ها، حالا ها نرو). */
const PARTICLE_HOSTS = new Set(
  `مرسی ممنون زود دیر فردا امروز دیروز امشب حالا الان هنوز دیگه دیگر آره نه
  خوب خب راست باشه اصلا اصلاً حتما حتماً واقعا واقعاً مثلا مثلاً بعدا بعداً عمرا
  یواش مواظب حواست مبادا مگه مگر پس عجب سلام آفرین هیس خدایا عزیزم داداش
  بابا رفیق من تو او اون ما شما اونا آنها ایشان این آن`
    .split(/\s+/)
    .filter(Boolean),
);
/** After a plural, not the particle: the object marker in any register… */
const OBJECT_MARKER = new Set(["را", "رو"]);
/** …and in formal text, where there is no particle, prepositions too. */
const FORMAL_PLURAL_NEXT = new Set(
  "از به با در برای نیز هستند بودند".split(" "),
);

/**
 * Which fixes are sure enough to make as the writer types (Issue.autoFix);
 * the rest stay cards. Arabic letters always; a half-space after «می» when
 * the rest is surely a verb; a half-space before a written plural ending;
 * a misspelling only when the context model, reading the sentence, picks
 * the same word as the dictionary and does not know the typed word as one
 * people write (ایول, روزا, تکس are). On the benchmarks such misspelling
 * fixes were right about 96 times in 100 (most of the rest were the same
 * word spelled another way) and changed one word in 56,000 words of correct
 * text; without the model's pick, 161, mostly names.
 */
function sureFixes(
  text: string,
  /** The text's register, as the engine chose it. */
  textRegister: "formal" | "casual",
  issues: Issue[],
  found: WrongWord[] | undefined,
  common: ((word: string) => boolean) | undefined,
  speller: ReturnType<typeof createPersianSpeller> | undefined,
  options: EngineOptions,
): Issue[] {
  const dictionary = new Set((options.dictionary ?? []).map(wordKey));
  const sure = (issue: Issue) => {
    const fix = issue.replacements[0] ?? "";
    // A word the writer added to their dictionary is never changed.
    if (
      issue.original.split(/\s+/).some((word) => dictionary.has(wordKey(word)))
    )
      return false;
    switch (issue.ruleId) {
      case "fa-arabic-letters":
        return true;
      case "fa-half-space":
      case "fa-zwnj-mi":
        return !!speller?.verbAfterMi(fix.split(ZWNJ).slice(1).join(ZWNJ));
      case "fa-register-casual":
        // Set only when a joiner alone changes (میخوام → می‌خوام).
        return true;
      case "fa-zwnj-suffix": {
        const [word, suffix] = [fix.split(ZWNJ)[0], fix.split(ZWNJ).at(-1)];
        if (SURE_SUFFIXES.has(suffix ?? "")) return true;
        // Bare «ها» is also a casual particle (مواظب باش ها!، بیا ها بریم،
        // مرسی ها، تو ها که می‌دونی) and «هات»، «هام»… casual words. The
        // particle follows nearly anything and is followed by «که» or «و»,
        // so «ها» is sure as a plural only before a word that follows plurals,
        // not the particle: «را»/«رو» (بچه ها رو), and in formal text also a
        // preposition (کتاب ها از). The word before must be a known word, no
        // verb (it takes «ن»; «ب» or «ن» starts an imperative: برو، نرو), no
        // pronoun and no word the particle often follows.
        const after = text.slice(issue.offset + issue.length);
        const next = /^ +((?:(?=\p{Script=Arabic})\p{L})+)/u.exec(after)?.[1];
        const bare = word.replace(/[\p{M}ـ]/gu, "");
        const imperative =
          /^[بن]/.test(bare) &&
          !!speller?.known(bare.slice(1)) &&
          !!speller?.negates(bare.slice(1));
        return (
          suffix === "ها" &&
          !!speller &&
          !!next &&
          (OBJECT_MARKER.has(next) ||
            (textRegister === "formal" && FORMAL_PLURAL_NEXT.has(next))) &&
          speller.known(word) &&
          !speller.negates(word) &&
          !/^ن?می/.test(bare) &&
          !imperative &&
          !PARTICLE_HOSTS.has(bare)
        );
      }
      case "fa-spelling": {
        const pick = found?.find(
          (word) =>
            word.offset === issue.offset && word.length === issue.length,
        );
        return (
          !!found &&
          !!common &&
          !common(issue.original) &&
          pick?.replacement === fix
        );
      }
      default:
        return false;
    }
  };
  return issues.map((issue) => {
    if (!issue.autoFix || sure(issue)) return issue;
    const { autoFix: _, ...card } = issue;
    return card;
  });
}

const ZWNJ = "\u200c";
const SURE_SUFFIXES = new Set([
  "های",
  "هایی",
  "هایم",
  "هایت",
  "هایش",
  "هایمان",
  "هایتان",
  "هایشان",
  "ترین",
]);

/** The register rules ask the dictionary whether a generated form is a word. */
function withDictionary<T extends { known(word: string): boolean }>(
  speller: T,
) {
  useDictionary((word) => speller.known(word));
  return speller;
}

/** Languages checked by the bundled LingoTweaker engine; English uses Harper. */
export type LtLanguage = "fa";

const locales: Record<LtLanguage, string> = { fa: "fa-IR" };
const names: Record<LtLanguage, string> = { fa: "Persian" };

let initializing: ReturnType<typeof init> | undefined;
function initializeWasm(wasm: ArrayBuffer) {
  // The bindings share one global WASM instance. Concurrent initialization
  // would replace its memory and invalidate engines created by the first call.
  return (initializing ??= init({ module_or_path: wasm }).catch((error) => {
    initializing = undefined;
    throw error;
  }));
}

/** LingoTweaker reports UTF-8 byte ranges; editors use UTF-16 code units. */
export function ltByteMatches(text: string, matches: any[]): any[] {
  const offsets = new Map<number, number>([[0, 0]]);
  let bytes = 0;
  let units = 0;
  for (const character of text) {
    const point = character.codePointAt(0)!;
    bytes += point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4;
    units += character.length;
    offsets.set(bytes, units);
  }
  return matches.flatMap((match) => {
    const start = offsets.get(match.range?.start);
    const end = offsets.get(match.range?.end);
    if (start === undefined || end === undefined || end < start) return [];
    return [
      {
        offset: start,
        length: end - start,
        message: match.message,
        shortMessage: match.short_message,
        replacements: match.suggestions,
        rule: { id: match.rule_id, issueType: match.issue_type?.toLowerCase() },
      },
    ];
  });
}

export function createLtChecker(
  language: LtLanguage,
  loadAssets: () => Promise<{
    wasm: ArrayBuffer;
    pack: Uint8Array;
    /** The engine's Persian rules have no spelling; Hunspell supplies it. */
    dictionary?: PersianDictionary;
  }>,
  /** Optional: when it fails, the other checks still return. */
  loadWrongWords?: () => Promise<WrongWordFinder>,
  /** Optional, for the englishInLatin setting; a failure leaves it out. */
  loadEnglish?: () => Promise<EnglishWords>,
) {
  let loading:
    | Promise<{
        instance: LtEngine;
        speller?: ReturnType<typeof createPersianSpeller>;
      }>
    | undefined;
  const engine = () =>
    (loading ??= (async () => {
      const { wasm, pack, dictionary } = await loadAssets();
      await initializeWasm(wasm);
      const instance = new LtEngine(
        locales[language],
        pack,
        JSON.stringify({ today: new Date().toISOString() }),
      );
      // Never report an incomplete initialization as a successful grammar check.
      if (
        !instance.active_rule_count() ||
        JSON.parse(instance.compile_failures_json()).length
      ) {
        instance.free();
        throw new Error(
          `${names[language]} grammar rules could not be loaded.`,
        );
      }
      return {
        instance,
        speller: dictionary && withDictionary(createPersianSpeller(dictionary)),
      };
    })().catch((error) => {
      loading = undefined;
      throw error;
    }));
  // A repeated check of the same text (a retry while the model is still
  // scoring) waits for the scoring already under way instead of starting over.
  let inFlight: { text: string; found: Promise<WrongWord[]> } | undefined;
  const findWrongWordsOnce = (text: string) => {
    if (inFlight?.text === text) return inFlight.found;
    const found = loadWrongWords!().then((find) => find(text));
    const entry = { text, found };
    inFlight = entry;
    const done = () => {
      if (inFlight === entry) inFlight = undefined;
    };
    found.then(done, done);
    return found;
  };
  const checker = {
    async check(text: string, options: EngineOptions = {}): Promise<Issue[]> {
      return (await checker.checkWithStatus(text, options)).issues;
    },
    /**
     * Issues, and whether the context model was still scoring when they were
     * returned (it only gets WRONG_WORD_WAIT_MS): ask again for its cards.
     */
    async checkWithStatus(
      text: string,
      options: EngineOptions = {},
    ): Promise<{ issues: Issue[]; pending: boolean }> {
      if (!text.trim()) return { issues: [], pending: false };
      const english =
        options.englishInLatin && loadEnglish
          ? loadEnglish().catch(() => undefined)
          : undefined;
      const wrongWords =
        options.categories?.correctness === false || !loadWrongWords
          ? undefined
          : findWrongWordsOnce(text).catch(() => [] as WrongWord[]);
      const { instance, speller } = await engine();
      const prose = proseMask(text);
      // Arabic yeh/kaf are reported by Sarv itself (see persian.ts); the engine
      // and dictionary see the Persian letters so they do not call them typos.
      const input = normalizePersian(prose);
      const result = JSON.parse(instance.check_matches_json(input));
      if (!Array.isArray(result.matches))
        throw new Error("Invalid grammar result.");
      const matches = ltByteMatches(input, result.matches);
      // Formal or colloquial: chosen in settings, or detected from the text.
      const mode = options.persianRegister ?? "auto";
      const register =
        mode !== "auto"
          ? mode
          : detectPersianRegister(
              text,
              speller
                ? (sentence: string) => colloquialWordCount(sentence, speller)
                : 0,
            );
      const issues = persianIssues(
        text,
        matches,
        options,
        speller ? persianSpellingIssues(text, speller, options, register) : [],
        register,
      );
      let checked = issues;
      let pending = false;
      if (wrongWords) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const found = await Promise.race([
          wrongWords,
          new Promise<undefined>((resolve) => {
            timer = setTimeout(() => resolve(undefined), WRONG_WORD_WAIT_MS);
          }),
        ]);
        clearTimeout(timer);
        pending = !found;
        // Loaded by now when the model answered; otherwise not waited for.
        const finder = found
          ? await loadWrongWords!().catch(() => undefined)
          : undefined;
        checked = withWrongWords(
          text,
          sureFixes(text, register, checked, found, finder?.common, speller, options),
          found ?? [],
          options,
        );
      } else
        checked = sureFixes(
          text,
          register,
          checked,
          undefined,
          undefined,
          speller,
          options,
        );
      const table = await english;
      if (!table) return { issues: checked, pending };
      // A Persian word the dictionary knows stays Persian; listed loanwords
      // count as English here (پرزنت, ریپورت are the writer's choice).
      const known = (word: string) =>
        !!speller?.known(word) && !LOANWORDS.has(normalizeWord(word));
      return {
        issues: withEnglishWords(text, checked, table, options, known),
        pending,
      };
    },
  };
  return checker;
}
