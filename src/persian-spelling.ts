import nspell from "nspell";
import { tanvinWord } from "./persian-tanvin";
import type { EngineOptions, Issue } from "./engine";
import { proseMask } from "./prose";
import { normalizePersian } from "./persian";
import type { PersianRegister } from "./persian-register";
import { LOANWORDS, WHOLE_LOANWORDS } from "./persian-loanwords";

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
      /** Words one slip away the writer may have meant instead: offered
       * after the formal form in formal text. */
      alternatives?: string[];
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
/** Endings a noun or adjective takes, not a verb: no person endings. */
const NOUN_ENDINGS = SUFFIXES.filter(
  (suffix) =>
    !["ند", "ید", "یم", "ست", "اند", "ایم", "اید"].includes(suffix) &&
    // Casual plurals stay casual: جست‌وجوهامون is جست‌وجوهایمان in formal
    // text, not a formal word.
    !/^ها(?:شون|تون|مون|شو|تو|مو|رو|ش|ت|م)$/.test(suffix),
);
/** Common words with «أ» that dictionary-fa lists only with «ا». With its
 * own «أ» words they show where a hamza belongs (see hamzaPlain). */
const HAMZA_WORDS = [
  "متأسف",
  "تأسف",
  "مستأجر",
  "جرأت",
  "مأیوس",
  "تأبین",
  "مسأله",
];
/** Common words dictionary-fa lacks: فرا (فرا رسید، فرا گرفت)، کرونا.
 * Accepted only as whole words, like the interjections: as parts with an
 * ending they would hide typos of فراوان and فراهم (فراون، فراان). */
const PERSIAN_ADDITIONS = new Set(["فرا", "کرونا"]);
/** Interjections dictionary-fa lacks. Accepted only as whole words: as the
 * second part of a solid compound they would hide typos of common words
 * (برناوه for برنامه, کشورآها for کشورها). */
const INTERJECTIONS = new Set(["آها", "اوه"]);
/** Endings a whole-word loanword may take: استیکرها، پوزیشنم. Words of four
 * letters or fewer take only the plural: with a one-letter ending they
 * would hide typos (فیکم for فیلم, ارورش for پرورش, شاپم for شام). */
const LOAN_PLURALS = ["ها", "های", "هایی"];
const LOAN_ENDINGS = [
  ...LOAN_PLURALS,
  "ی",
  "م",
  "ت",
  "ش",
  "ا",
  "مون",
  "تون",
  "شون",
];
/** Words whose tanvin form is an adverb and whose casual «ـند» form is rare,
 * so «ن» at their end is surely the tanvin: مثلن، واقعن. */
const TANVIN_ADVERBS = new Set(
  `مثل واقع اصل قبل حتم تقریب فعل لطف اتفاق ظاهر احتمال اول بعد معمول کل
اصول نسبت شخص یقین حقیقت اخیر عمد دائم تمام ضمن بعض صرف مجدد رسم عمل اساس
قطع شدید جمع`.split(/\s+/),
);
/** The commonest words starting with «آ», whose missing madda wins a tie
 * with another slip: اخر is آخر, not اخیر; with an ending too (اوردم is
 * آوردم, اخرش آخرش). A short list, not a frequency table: آسا، آموز and
 * آزاده are not here, so اسا stays است. */
const COMMON_MADDA = new Set(
  `آخر آیا آقا آن آنها آنجا آنچه آماده آمد آمدن آینده آب آزاد آسان آرام
آشنا آگاه آغاز آسمان آموزش آثار آورد آوردن آهنگ آدم آدرس آشپزخانه آتش آهسته
آبی آخرین آزمایش آزمون آمار آمریکا آلمان آشکار آینه آرزو آواز آهن آفتاب
آغوش آپدیت آبان آیفون آمپول آزار آلبوم آقای آمدند آوردن آهنگ`.split(/\s+/),
);
/** Words whose casual «ـه» is «است» at the end of a clause (اشتباهه.) and
 * the definite «ـه» inside one (اشتباهه رو درست کردم): «اشتباه است رو» is
 * no Persian, so the formal fix depends on the place. */
const CASUAL_HE = new Set(["اشتباه", "کوتاه", "دانشگاه", "یکی"]);
/** Short words that are often joined to the next word by mistake. */
const JOINED_PREPOSITIONS = ["با", "بر", "در", "از", "به", "تا", "و"];
/** Numbers and «چند», often joined to the noun they count. */
const JOINED_COUNTS = [
  "چند",
  "دو",
  "سه",
  "چهار",
  "پنج",
  "شش",
  "هفت",
  "هشت",
  "ده",
  "صد",
  "هزار",
];
/** Nouns those words count; a closed list, since «دو» + any word would read
 * typos such as دوسم (دوستم) as دو + سم. */
const COUNTED = new Set(
  `سال ماه روز هفته ساعت دقیقه ثانیه نفر بار دفعه شب`.split(" "),
);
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
  /** Words the dictionary lists as entries, not only through an affix:
   * باران is listed, سمندان is سمند + «ان». */
  const headwords = new Set(
    dictionary.dic.split("\n").map((line) => line.split("/")[0].trim()),
  );
  /** A loanword the speller may build on (WHOLE_LOANWORDS are not). */
  const loanword = (word: string) =>
    LOANWORDS.has(word) && !WHOLE_LOANWORDS.has(word);
  const listed = (word: string) => headwords.has(word) || loanword(word);
  const known = (word: string): boolean =>
    speller.correct(word) ||
    // English words written in Persian letters: لاگین، اکانت، فایل.
    loanword(word) ||
    // Older texts write the ezafe as "ۀ"; the dictionary has "ه".
    (word.endsWith("ۀ") && speller.correct(`${word.slice(0, -1)}ه`));
  const lookup = (word: string) => word.length > 0 && known(word);
  /**
   * The dictionary drops the hamza on alef in some forms: متأسفم is listed
   * only as متاسفم. The word with «ا» for «أ», when the dictionary has that
   * as a whole word, or undefined. Only the word as written is read so,
   * never the candidates and readings the checker builds (تأبید from
   * تأبین, ملجأی from ملجأ), and analyze still prefers a word one slip
   * away (رأیس is رأس). Each half-spaced part with «أ» must itself be a
   * word with «أ», alone or with one ending (متأسف + م، مسأله + ها), so a
   * stray «أ» for «ا» stays a typo of the «ا» word, even where a word with
   * «أ» starts the same way: تأکنون is تاکنون (not تأکید), خأنواده خانواده,
   * رأیانه رایانه (not رأی + ان + ه).
   */
  // Not «تر»، «ترین»، «گان»، «یان»: رأیگان is رایگان, رأیتر رایتر.
  const hamzaEndings = new Set(
    SUFFIXES.filter((suffix) => !["تر", "ترین", "گان", "یان"].includes(suffix)),
  );
  const hamzaWords = new Set(
    [...headwords, ...HAMZA_WORDS].filter((entry) => entry.includes("أ")),
  );
  const hamzaPart = (part: string): boolean =>
    !part.includes("أ") ||
    Array.from({ length: part.length - 1 }, (_, i) => i + 2).some(
      (cut) =>
        hamzaWords.has(part.slice(0, cut)) &&
        (cut === part.length || hamzaEndings.has(part.slice(cut))),
    );
  const hamzaPlain = (word: string): string | undefined => {
    if (!word.includes("أ") || !word.split(ZWNJ).every(hamzaPart))
      return undefined;
    const plain = word.replace(/أ/g, "ا");
    return speller.correct(plain) ? plain : undefined;
  };

  /** An interjection, or a whole-word loanword with at most one common
   * ending, with or without a half-space before it: شاپ، استیکرش، استیکر‌ها. */
  const wholeWord = (word: string): boolean => {
    if (INTERJECTIONS.has(word) || PERSIAN_ADDITIONS.has(word)) return true;
    const bare = word.replace(/\u200c/g, "");
    return [...WHOLE_LOANWORDS].some(
      (loan) =>
        bare.startsWith(loan) &&
        (bare === loan ||
          (Array.from(loan).length > 4 ? LOAN_ENDINGS : LOAN_PLURALS).includes(
            bare.slice(loan.length),
          )),
    );
  };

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
    if (
      word.includes(ZWNJ) &&
      word
        .split(ZWNJ)
        .every(
          (part, index) =>
            part &&
            (morph(part, depth + 1) ||
              (index > 0 && SUFFIX_SET.has(part)) ||
              (index === 0 && (part === "می" || part === "نمی"))),
        )
    )
      return true;
    // A noun ending on a half-spaced word the dictionary lists whole:
    // جست‌وجوی، کسب‌وکارها. Not on verbs, which the dictionary lists
    // half-spaced by the thousand: نمی‌تان + م، آراسته‌اند + م، برمی‌آشفت + ید
    // are no words.
    if (word.includes(ZWNJ))
      return NOUN_ENDINGS.some((suffix) => {
        const base = word.slice(0, -suffix.length);
        return (
          word.endsWith(suffix) &&
          !/^(?:بر|در|ور|فرا|باز)?ن?می\u200c/.test(base) &&
          !/\u200c(?:ام|ای|ایم|اید|اند|است|ست)$/.test(base) &&
          lookup(base)
        );
      });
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

  /** A chain of endings: ش، ها، هاش. */
  const endings = (rest: string): boolean =>
    rest === "" ||
    SUFFIXES.some(
      (suffix) => rest.startsWith(suffix) && endings(rest.slice(suffix.length)),
    ) ||
    rest === "ه" ||
    rest === "و";

  /** A colloquial form of a known word, or null. */
  const formalOf = (
    word: string,
  ): {
    formal: string;
    weak: boolean;
    yields?: boolean;
    name?: boolean;
    verb?: boolean;
  } | null => {
    // Tanvin written as «ن»: مثلن، واقعن → مثلاً، واقعاً. Not when the stem
    // + «ان» is a listed word: مسلمن is مسلمان missing its «ا» (but اصلن is
    // اصلاً, not the name اصلان). Sure only for adverbs; after an adjective
    // «ن» may be the casual «ـند» (جدیدن: جدیدند، مطمئنن: مطمئنند), so the
    // reading is a guess.
    if (
      word.length >= 4 &&
      word.endsWith("ن") &&
      tanvinWord(`${word.slice(0, -1)}ا`) &&
      (TANVIN_ADVERBS.has(word.slice(0, -1)) ||
        !headwords.has(`${word.slice(0, -1)}ان`))
    )
      return {
        formal: `${word.slice(0, -1)}اً`,
        weak: !TANVIN_ADVERBS.has(word.slice(0, -1)),
      };
    // «‌س» for «است»: خوشمزه‌س، خسته‌س.
    if (word.endsWith(`${ZWNJ}س`) && morph(word.slice(0, -2)))
      return { formal: `${word.slice(0, -2)} است`, weak: true };
    if (word.includes(ZWNJ)) {
      // A casual plural on a half-spaced word the dictionary lists whole:
      // جست‌وجوهامون → جست‌وجوهامان.
      const plural = /^(.+)ها(م|ت|ش)ون$/u.exec(word);
      if (plural && plural[1].includes(ZWNJ) && lookup(plural[1]))
        return { formal: `${plural[1]}ها${plural[2]}ان`, weak: false };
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
      const match = pattern.exec(word);
      if (!match) continue;
      const candidate = word.replace(pattern, formal);
      if (!morph(candidate)) continue;
      // When the new «ان»/«ام» is only an ending on another word (سمند + ان،
      // برند + ان، پا + م), the word is more likely a name (سمندون، شلدون،
      // پوم‌پوم): a guess, unless a listed word holds those letters (باران،
      // مهمان، آرام). Endings that hold them, such as «تون»، «شون»، stay sure.
      const end = match.index + 2;
      // Only the plural «ان», the possessive «م»/«ام» or «اند» closing the
      // word (انگل + اند for انگلوند): شکاندم keeps its card.
      const split = (cut: number) =>
        cut > 0 &&
        ["ان", "ام", "م", "اند"].includes(candidate.slice(cut)) &&
        morph(candidate.slice(0, cut)) &&
        // Not a causative verb: برگردان (برگرداند).
        !lookup(`${candidate.slice(0, cut)}اند`);
      // An ending that starts earlier and holds them: نظر + تان، به + شان.
      const held = Array.from({ length: match.index }, (_, cut) => cut).some(
        (cut) =>
          cut > 0 &&
          morph(candidate.slice(0, cut)) &&
          SUFFIXES.some(
            (suffix) =>
              candidate.startsWith(suffix, cut) &&
              cut + suffix.length >= end &&
              endings(candidate.slice(cut + suffix.length)),
          ),
      );
      const ending = (split(match.index) || split(match.index + 1)) && !held;
      const anchored = Array.from(
        { length: candidate.length - end + 1 },
        (_, i) => end + i,
      ).some(
        (cut) =>
          listed(candidate.slice(0, cut)) &&
          (cut === candidate.length || endings(candidate.slice(cut))),
      );
      if (!ending || anchored) return { formal: candidate, weak: false };
      // A casual «و» added to a word: خانوم is خانم, چهاروم چهارم.
      const dropped = word.slice(0, match.index) + word.slice(match.index + 1);
      if (listed(dropped)) return { formal: dropped, weak: false };
      return { formal: candidate, weak: true, name: true };
    }
    // Verb endings: بزنه → بزند، بیاین → بیایید (only with a verb prefix).
    // After «ب» or «ن» the verb must also stand without it (زند) or have a
    // plural (بودند), so a name such as نصیریه is not read as ن + صیریه.
    if (/^(?:ب|ن|نمی|می)/.test(word)) {
      const verbish = (stem: string, ending: string) =>
        lookup(stem + ending) &&
        (/^ن?می/.test(word) ||
          lookup(stem.slice(1) + ending) ||
          lookup(`${stem}ند`));
      if (word.endsWith("ه") && verbish(word.slice(0, -1), "د"))
        return { formal: `${word.slice(0, -1)}د`, weak: false, verb: true };
      if (word.endsWith("ین") && verbish(word.slice(0, -2), "ید"))
        return { formal: `${word.slice(0, -2)}ید`, weak: false, verb: true };
      // A joined «می» whose verb the dictionary lists only half-spaced:
      // میگیرن → می‌گیرند، نمیرسه → نمی‌رسد. verbStem reads the casual ending
      // only when the verb also takes «ن» and «ب», so a name is not a verb.
      const joined = /^(ن?می)(?!\u200c)(.+)$/u.exec(word);
      const reading = joined && verbStem(joined[2]);
      if (
        joined &&
        reading &&
        reading !== joined[2] &&
        presentVerb(joined[2], reading)
      )
        // Yields to a word one slip away: میدرن is مدرن mistyped, not
        // می‌درند, and میگرون is میکرون.
        return {
          formal: `${joined[1]}${ZWNJ}${reading}`,
          weak: false,
          yields: true,
        };
    }
    // The same endings on verbs without a prefix: باشن → باشند، باشه → باشد،
    // دارن → دارند. A stem counts as a verb only when the dictionary has both
    // its «ـد» and «ـند» forms, so nouns (باسن، بدن) are not taken for verbs.
    const verb = (stem: string) => lookup(`${stem}د`) && lookup(`${stem}ند`);
    // The past second person plural: کردین → کردید. The stem must be a past
    // verb the dictionary knows as an infinitive, negated and with both
    // endings (کردن، نکرد، کردید، کردند). The affixes alone also fit nouns
    // and adjectives (ملت: نملت، ملتید، ملتند), but those have no
    // infinitive (ملتن), and a plural such as مطرودین has none either.
    // Two-letter stems other than زد and شد, and the bookish خست, are
    // dictionary verbs nobody speaks; read casually they would hide typos of
    // همین (هدین) and نخستین (خستین). لند passes only through لندن (London)
    // and would hide چندین (لندین).
    const past = word.slice(0, -2);
    if (
      word.endsWith("ین") &&
      /[دت]$/.test(past) &&
      (Array.from(past).length > 2 || past === "زد" || past === "شد") &&
      past !== "خست" &&
      past !== "لند" &&
      lookup(past) &&
      lookup(`${past}ن`) &&
      // A verb has its past continuous (می‌کرد); سخت (سختن، سختید) has none,
      // so سختین is سختی mistyped.
      lookup(`می${ZWNJ}${past}`) &&
      lookup(`ن${past}`) &&
      lookup(`${past}ید`) &&
      lookup(`${past}ند`)
    )
      return { formal: `${past}ید`, weak: false, verb: true };
    if (word.length >= 3) {
      if (word.endsWith("ین") && verb(word.slice(0, -2)))
        return { formal: `${word.slice(0, -2)}ید`, weak: false, verb: true };
      if (word.endsWith("ن") && verb(word.slice(0, -1)))
        return { formal: `${word.slice(0, -1)}ند`, weak: false, verb: true };
      if (word.endsWith("ه") && verb(word.slice(0, -1)))
        return { formal: `${word.slice(0, -1)}د`, weak: false, verb: true };
    }
    const stem = word.slice(0, -1);
    // «ـه» for «است» after a casual word: گرونه → گران است.
    if (word.length > 3 && word.endsWith("ه") && !morph(stem)) {
      const casual = /[اوه]$/.test(stem) ? null : formalOf(stem);
      // Not after an adverb or a verb: «جمعاً است», «می‌الند است» and
      // «نماید است» are no Persian, so جمعنه, میالنه and نماینه are typos
      // (جمعه، میانه، نماینده).
      if (
        casual &&
        !casual.verb &&
        !casual.formal.includes(" ") &&
        !casual.formal.endsWith("اً") &&
        !/^ن?می\u200c/.test(casual.formal)
      )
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
   * Whether a casual ending read as formal (rest → reading) gives a present
   * verb: its other person is known negated too. گیرن → گیرند needs نگیرد,
   * and رسه → رسد needs نرسند. Without this a typo of a «می» word reads as
   * a verb: میپیون (میلیون) as می‌پیوند, which has no نپیود. A stem ending
   * in «ا» takes «ید» (آید، زاید), so «اد» is a past verb: میداه (میدان) is
   * not می‌داد.
   */
  const presentVerb = (rest: string, reading: string): boolean => {
    if (rest.endsWith("ین"))
      return (
        lookup(`ن${reading.slice(0, -2)}د`) ||
        lookup(`ن${reading.slice(0, -2)}ند`)
      );
    if (rest.endsWith("ن")) return lookup(`ن${reading.slice(0, -2)}د`);
    const stem = reading.slice(0, -1);
    return !stem.endsWith("ا") && lookup(`ن${stem}ند`);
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
    if (lookup(word) || tanvinWord(word) || wholeWord(word))
      return { kind: "known" };
    // اشتباهه، یکیه: casual either way, so register detection counts them;
    // persianSpellingIssues picks the formal fix by the place in the clause.
    if (word.endsWith("ه") && CASUAL_HE.has(word.slice(0, -1)))
      return {
        kind: "colloquial",
        formal: `${word.slice(0, -1)} است`,
        weak: true,
      };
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
    if (colloquial && !colloquial.weak && !colloquial.yields)
      return {
        kind: "colloquial",
        formal: colloquial.formal,
        weak: colloquial.weak,
      };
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
    // A missing madda (اخر → آخر، یاداوری → یادآوری) is a common slip:
    // those readings go first, so they win ties with another slip (اخر is
    // آخر before اخیر). With no word counts to hand, only readings likely to
    // be meant go first: a listed word with «آ» inside (یادآوری), or one of
    // the commonest words starting with «آ». Others keep the dictionary's
    // order, so اسا is است before آسا and اسفید is not «آسفید». A tie still
    // leaves the fix unsure, so nothing is changed as you type on this alone.
    const madda: string[] = [];
    letters.forEach((letter, index) => {
      if (letter !== "ا") return;
      const candidate = [
        ...letters.slice(0, index),
        "آ",
        ...letters.slice(index + 1),
      ].join("");
      if (
        index > 0
          ? headwords.has(candidate)
          : lookup(candidate) &&
            [...COMMON_MADDA].some(
              (common) =>
                candidate.startsWith(common) &&
                // An ending, not a casual «ه»: آزاده is not آزاد + «ه».
                !/^[هو]$/.test(candidate.slice(common.length)) &&
                endings(candidate.slice(common.length)),
            )
      )
        madda.push(candidate);
    });
    inserted.unshift(...madda);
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
    const pool = [...new Set([...inserted, ...speller.suggest(word)])];
    const ranked = pool
      .filter((candidate) => candidate !== word)
      .map((candidate) => ({
        candidate,
        distance: persianDistance(word, candidate),
      }))
      .filter(({ distance }) => distance <= limit)
      .sort((a, b) => a.distance - b.distance);
    // A solid compound (کدنویسی) is accepted unless a one-slip reading exists
    // (کامپیتر is کامپیوتر, not کام + پیتر).
    const close = ranked.some(({ distance }) => distance <= 0.5);
    // A joined «می» verb yields to a word one slip away that does not start
    // with «می»: میدرن is مدرن and میروه is میوه or مروه, not می‌درند or
    // می‌رود. A slip that keeps the «می» (میگیرن: میگرن، میزاین: میزان) is
    // no sign either way, so the verb stays, with that word as a second
    // choice in formal text: casual verbs are common and must not turn into
    // typos.
    if (colloquial?.yields) {
      const others = ranked
        .filter(({ distance }) => distance <= 0.5)
        .map(({ candidate }) => candidate);
      // A look-alike letter in a word of the same length is a typo, not a
      // casual verb: میگرون is میکرون with «گ» for «ک», not می‌گروند. A
      // vowel letter more or less (میگیرن: میگرن) is how casual verbs differ
      // from words anyway.
      const length = Array.from(word).length;
      if (
        !others.some(
          (other) =>
            !/^ن?می/.test(other) || Array.from(other).length === length,
        )
      )
        return {
          kind: "colloquial",
          formal: colloquial.formal,
          weak: false,
          ...(others.length > 0 && { alternatives: others.slice(0, 3) }),
        };
    }
    // A name guess (سمندون، شلدون) yields to a listed word one slip away
    // (ذرون is درون), or to one with a letter more or less and the rest in
    // order (مفهموم is مفهوم, هچون همچون). The «ان»/«ام» form it builds is
    // no rival: برندون is not برندان mistyped. Names and typos look alike
    // here, so nothing is changed as you type.
    if (colloquial?.name) {
      const drop = (chars: string[], index: number) =>
        [...chars.slice(0, index), ...chars.slice(index + 1)].join("");
      const oneLess = (long: string[], short: string) =>
        long.some((_, index) => drop(long, index) === short);
      let rivals = ranked
        .filter(({ distance }) => distance <= 0.5)
        .map(({ candidate }) => candidate)
        .filter(
          (candidate) => candidate !== colloquial.formal && listed(candidate),
        );
      if (rivals.length === 0)
        rivals = [
          ...pool,
          ...letters.map((_, index) => drop(letters, index)),
        ].filter(
          (candidate) =>
            headwords.has(candidate) &&
            (oneLess(letters, candidate) ||
              oneLess(Array.from(candidate), word)),
        );
      rivals = [...new Set(rivals)].filter(
        (candidate) => candidate !== colloquial.formal,
      );
      if (rivals.length > 0)
        return { kind: "typo", suggestions: rivals.slice(0, 5), sure: false };
    }
    if (!close && compound(word)) return { kind: "known" };
    // A hamza the dictionary drops (متأسفم), unless a word one slip away
    // is likelier: رأیس is رأس mistyped though رایس is a word.
    const plain = hamzaPlain(word);
    if (
      plain &&
      !ranked.some(
        ({ candidate, distance }) =>
          distance <= 0.5 && candidate.replace(/أ/g, "ا") !== plain,
      )
    )
      return { kind: "known" };
    // A number or «چند» joined to a counted noun: چندسال، دوماه. Only for
    // words that would otherwise be a misspelling: solid forms the compound
    // rule accepts (چندبار، هزاربار) are common in casual writing.
    for (const head of JOINED_COUNTS)
      if (word.startsWith(head) && COUNTED.has(word.slice(head.length)))
        return { kind: "space", fix: `${head} ${word.slice(head.length)}` };
    // A tanvin guess after a noun or adjective does not hide the word with
    // its final «ن» doubled: قانونن is قانون mistyped as often as قانوناً,
    // and مطمئنن may be مطمئناً, مطمئن or the casual مطمئنند. Both go on
    // the card, and nothing is changed as you type. Other slips are no
    // likelier than the tanvin (کاملن is کاملاً, not کاملان or کاملی), so
    // those stay a casual guess.
    const tanvinGuess =
      colloquial?.weak &&
      colloquial.formal.endsWith("اً") &&
      word.endsWith("نن") &&
      listed(word.slice(0, -1));
    const suggestions = ranked.map(({ candidate }) => candidate).slice(0, 5);
    if (colloquial && !colloquial.yields && !tanvinGuess)
      return {
        kind: "colloquial",
        formal: colloquial.formal,
        weak: colloquial.weak,
        // Formal text gets a card for a tanvin guess too: the word is wrong
        // there whether it is a casual tanvin or a typo (منطقن).
        ...(colloquial.weak &&
          colloquial.formal.endsWith("اً") &&
          suggestions.length > 0 && { alternatives: suggestions.slice(0, 4) }),
      };
    if (tanvinGuess)
      return {
        kind: "typo",
        suggestions: [
          word.slice(0, -1),
          colloquial.formal,
          ...suggestions.filter((other) => other !== word.slice(0, -1)),
        ].slice(0, 5),
        sure: false,
      };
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
      return (
        lookup(bare.replace(/\u200c/g, "")) || lookup(bare) || wholeWord(bare)
      );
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
    const base = { offset, length: word.length, original };
    if (word.endsWith("ه") && CASUAL_HE.has(word.slice(0, -1))) {
      const stem = word.slice(0, -1);
      // Casual text: both readings are casual Persian.
      if (register === "casual") continue;
      const final = /^[ \t]*(?:[.!?؟…،,؛:]|\n|$)/.test(
        text.slice(offset + word.length),
      );
      if (final) {
        if (options.categories?.delivery === false) continue;
        issues.push({
          ...base,
          id: `fa-register-formal:${offset}:${original}`,
          ruleId: "fa-register-formal",
          replacements: [`${stem} است`],
          message: `«${original}» محاوره‌ای است؛ در نوشتار رسمی «${stem} است» به کار می‌رود.`,
          shortMessage: "زبان محاوره",
          category: "delivery",
          kind: "style",
        });
      } else if (options.categories?.correctness !== false)
        issues.push({
          ...base,
          id: `fa-spelling:${offset}:${original}`,
          ruleId: "fa-spelling",
          replacements: [stem],
          message: "این کلمه در واژه‌نامه نیست. شاید غلط املایی باشد.",
          shortMessage: "غلط املایی احتمالی",
          category: "correctness",
          kind: "spelling",
        });
      continue;
    }
    const analysis = speller.analyze(word);
    if (analysis.kind === "colloquial") {
      // A casual tanvin guess with close words is wrong in formal text either
      // way: both readings go on a spelling card, fixed by hand only.
      if (
        analysis.weak &&
        analysis.alternatives &&
        register !== "casual" &&
        options.categories?.correctness !== false &&
        counts.get(word) === 1
      ) {
        issues.push({
          ...base,
          id: `fa-spelling:${offset}:${original}`,
          ruleId: "fa-spelling",
          replacements: [analysis.formal, ...analysis.alternatives],
          message: "این کلمه در واژه‌نامه نیست. شاید غلط املایی باشد.",
          shortMessage: "غلط املایی احتمالی",
          category: "correctness",
          kind: "spelling",
        });
        continue;
      }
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
        replacements: [analysis.formal, ...(analysis.alternatives ?? [])],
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
