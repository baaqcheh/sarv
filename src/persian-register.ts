import type { EngineOptions, Issue } from "./engine";
import { proseMask } from "./prose";

/**
 * Written Persian has two registers: formal/standard (رسمی، کتابی) and
 * colloquial (محاوره). Colloquial words are not misspellings, but they do not
 * belong in formal writing. The lexicon lists common colloquial forms that are
 * never a correct formal word, so "بره" (lamb) or "بیان" (statement) are absent.
 */
export type PersianRegister = "formal" | "casual";
export type PersianRegisterMode = "auto" | PersianRegister;

const ZWNJ = "‌";

interface Entry {
  /** Accepted colloquial spellings; the first is preferred. */
  casual: string[];
  formal: string;
  /** From the verb generator: yields to a real word spelled the same. */
  generated?: boolean;
}
/** The dictionary, when loaded: a generated casual verb that is also a real
 * word (بر "on", نرم "soft", بخوان "read!") is that word, not a verb. */
let knownWord: ((word: string) => boolean) | undefined;
export function useDictionary(known: (word: string) => boolean) {
  knownWord = known;
}
/** Whether the loaded dictionary knows a word; undefined before it loads. */
export const dictionaryKnows = (word: string): boolean | undefined =>
  knownWord?.(word);

/** Present-tense verbs by person: colloquial endings and formal forms.
 * Empty cells are forms that are the same in both registers or ambiguous. */
const presentVerbs: [string[], string[]][] = [
  [
    ["خوام", "خوای", "خواد", "خوایم", "خواین", "خوان"],
    ["خواهم", "خواهی", "خواهد", "خواهیم", "خواهید", "خواهند"],
  ],
  [
    ["رم", "ری", "ره", "ریم", "رین", "رن"],
    ["روم", "روی", "رود", "رویم", "روید", "روند"],
  ],
  [
    ["گم", "گی", "گه", "گیم", "گین", "گن"],
    ["گویم", "گویی", "گوید", "گوییم", "گویید", "گویند"],
  ],
  [
    ["دونم", "دونی", "دونه", "دونیم", "دونین", "دونن"],
    ["دانم", "دانی", "داند", "دانیم", "دانید", "دانند"],
  ],
  [
    ["تونم", "تونی", "تونه", "تونیم", "تونین", "تونن"],
    ["توانم", "توانی", "تواند", "توانیم", "توانید", "توانند"],
  ],
  [
    ["شم", "شی", "شه", "شیم", "شین", "شن"],
    ["شوم", "شوی", "شود", "شویم", "شوید", "شوند"],
  ],
  [
    ["دم", "دی", "ده", "دیم", "دین", "دن"],
    ["دهم", "دهی", "دهد", "دهیم", "دهید", "دهند"],
  ],
  [
    ["", "", "کنه", "", "کنین", "کنن"],
    ["", "", "کند", "", "کنید", "کنند"],
  ],
];
/** آمدن: "میام" is written joined or as "می‌آم"; "میان" means "among". */
const comeVerbs: [string, string][] = [
  ["ام", "آیم"],
  ["ایم", "آییم"],
  ["ای", "آیی"],
  ["اد", "آید"],
  ["این", "آیید"],
];
const otherWords: [string, string][] = [
  // آوردن: میارم، بیاری.
  ["میارم", "می‌آورم"],
  ["میاری", "می‌آوری"],
  ["میاره", "می‌آورد"],
  ["میاریم", "می‌آوریم"],
  ["میارین", "می‌آورید"],
  ["میارن", "می‌آورند"],
  ["نمیارم", "نمی‌آورم"],
  ["نمیاره", "نمی‌آورد"],
  ["بیارم", "بیاورم"],
  ["بیاری", "بیاوری"],
  ["بیاره", "بیاورد"],
  ["بیاریم", "بیاوریم"],
  ["بیارین", "بیاورید"],
  ["بیارن", "بیاورند"],
  ["بیار", "بیاور"],
  ["نیار", "نیاور"],
  // Compound verbs without a prefix: معرفی کنین، کمک کنن.
  ["کنین", "کنید"],
  ["بکنین", "بکنید"],
  ["بخوام", "بخواهم"],
  ["بخوای", "بخواهی"],
  ["بخواد", "بخواهد"],
  ["بگه", "بگوید"],
  ["بگن", "بگویند"],
  ["بدونم", "بدانم"],
  ["بدونی", "بدانی"],
  ["بدونه", "بداند"],
  ["بتونم", "بتوانم"],
  ["بتونی", "بتوانی"],
  ["بتونه", "بتواند"],
  ["بشه", "بشود"],
  ["بیاد", "بیاید"],
  ["بکنه", "بکند"],
  ["اون", "آن"],
  ["اونجا", "آنجا"],
  ["اونا", "آن‌ها"],
  ["اونها", "آن‌ها"],
  ["اینا", "این‌ها"],
  ["اینو", "این را"],
  ["اونو", "آن را"],
  ["یه", "یک"],
  ["خونه", "خانه"],
  ["دیگه", "دیگر"],
  ["آره", "بله"],
  ["بهش", "به او"],
  ["ازش", "از او"],
  ["باهاش", "با او"],
  ["واسه", "برای"],
  ["چیه", "چیست"],
  ["چطوری", "چگونه"],
  ["اینجوری", "این‌گونه"],
  ["اونجوری", "آن‌گونه"],
  ["همینجوری", "همین‌گونه"],
  ["هنوزم", "هنوز هم"],
  ["اگه", "اگر"],
  ["چقد", "چقدر"],
  ["چقده", "چقدر است"],
  ["بندازم", "بیندازم"],
  ["بندازی", "بیندازی"],
  ["بندازه", "بیندازد"],
  ["بذارم", "بگذارم"],
  ["بذاری", "بگذاری"],
  ["بذاره", "بگذارد"],
  ["بذار", "بگذار"],
  ["میذارم", "می‌گذارم"],
  ["میذاره", "می‌گذارد"],
  ["نمیذارم", "نمی‌گذارم"],
  ["نمیذاره", "نمی‌گذارد"],
  ["شم", "شوم"],
  ["بشم", "بشوم"],
  ["همش", "همه‌اش"],
  ["مرسی", "سپاسگزارم"],
  ["ایول", "آفرین"],
  ["خیلیا", "خیلی‌ها"],
  ["کجاس", "کجاست"],
  ["انقدر", "آن‌قدر"],
  ["بهمون", "به ما"],
  ["بهتون", "به شما"],
  ["بهشون", "به آن‌ها"],
  ["باهامون", "با ما"],
  ["باهاتون", "با شما"],
  ["باهاشون", "با آن‌ها"],
  ["برام", "برایم"],
  ["برات", "برایت"],
  ["براش", "برایش"],
  ["برامون", "برایمان"],
  ["براتون", "برایتان"],
  ["براشون", "برایشان"],
  ["چیکار", "چه کار"],
  ["چی‌کار", "چه کار"],
  ["واسم", "برایم"],
  ["واست", "برایت"],
  ["واسش", "برایش"],
  ["واسمون", "برایمان"],
  ["واستون", "برایتان"],
  ["واسشون", "برایشان"],
];

/** Casual plurals with «ـا» for «ـها» (روزا → روزها): nouns written this way
 * at least 100 times in HPLT's Persian web text, picked by hand from those
 * the dictionary does not know. A rule for every word ending in «ا» would
 * also accept typos such as زبرا (زیرا) and قیلا (قبلا). */
const casualPlurals = `
روزا دخترا پسرا وقتا حرفا چیزا آدما ادما مردا عکسا قدیما روشا خبرا ابرا
تیما خانما لباسا کتابا سوالا جوانا فیلما ساعتا قولا ماشینا درختا بزرگا
دردا فکرا دستا کلاسا معلما آشغالا ظرفا چشما مریضا کاربرا بزرگترا مادرا
بازیگرا برادرا نظرا
`;

/**
 * Casual verbs, generated: stems people say differently (بذار for بگذار,
 * تون for توان), with every person, the prefixes می/نمی/ب/ن, and an attached
 * pronoun (بذارش، نذاشتمش). One table instead of hundreds of hand-written
 * forms, so a casual verb is not read as a misspelling of another word
 * (بتونن is not «بتون», بشینم is not «نشینم»).
 */
interface Stem {
  casual: string;
  formal: string;
  /** Casual/formal forms with the subjunctive «ب», when they differ. */
  be?: [string, string];
  /** With the negative «ن». */
  ne?: [string, string];
  /** With «می»: casual joined form and formal. */
  mi?: [string, string];
  /** Casual third person singular when it is not stem + «ه». */
  third?: string;
}
const PRESENT: Stem[] = [
  { casual: "خوا", formal: "خواه", third: "خواد" },
  { casual: "ر", formal: "رو" },
  { casual: "گ", formal: "گوی" },
  { casual: "دون", formal: "دان" },
  { casual: "تون", formal: "توان" },
  { casual: "ش", formal: "شو" },
  { casual: "د", formal: "ده" },
  { casual: "خون", formal: "خوان" },
  { casual: "ذار", formal: "گذار" },
  { casual: "شین", formal: "نشین" },
  {
    casual: "یار",
    formal: "آور",
    be: ["بیار", "بیاور"],
    ne: ["نیار", "نیاور"],
    mi: ["میار", "می‌آور"],
  },
  {
    casual: "نداز",
    formal: "انداز",
    be: ["بنداز", "بینداز"],
    ne: ["ننداز", "نینداز"],
    mi: ["میندازم", "می‌انداز"],
  },
];
const PAST: Stem[] = [
  {
    casual: "اومد",
    formal: "آمد",
    ne: ["نیومد", "نیامد"],
    mi: ["میومد", "می‌آمد"],
  },
  { casual: "ذاشت", formal: "گذاشت" },
  { casual: "تونست", formal: "توانست" },
  { casual: "خوند", formal: "خواند" },
  { casual: "دونست", formal: "دانست" },
];
const PERSON_CASUAL = ["م", "ی", "ه", "یم", "ین", "ن"];
const PERSON_FORMAL = ["م", "ی", "د", "یم", "ید", "ند"];
const PAST_CASUAL = ["م", "ی", "", "یم", "ین", "ن"];
const PAST_FORMAL = ["م", "ی", "", "یم", "ید", "ند"];
const CLITICS = ["", "ش", "ت", "م", "شون", "تون", "مون"];
/** Generated forms that are also ordinary words: left alone. */
const REAL_WORDS = new Set([
  "بره", // lamb
  "نره", // male
  "بدن", // body
  "بده", // give (the formal imperative)
  "بدی", // badness
  "بدم",
  "بری", // free of
  "دین", // religion
  "برن", // Bern
  "بدون", // without
  "بتون", // concrete
]);
/** Forms that are two different verbs: accepted, but no single formal fix. */
const AMBIGUOUS = new Set(["بشین", "نشین", "میشین", "نمیشین"]);
function verbForms(): [string, string][] {
  const out: [string, string][] = [];
  const add = (casual: string, formal: string) => {
    for (const clitic of CLITICS)
      out.push([casual + clitic, formal + (clitic ? clitic : "")]);
  };
  for (const stem of PRESENT) {
    const prefixes: [string, string][] = [
      stem.be ?? ["ب" + stem.casual, "ب" + stem.formal],
      stem.ne ?? ["ن" + stem.casual, "ن" + stem.formal],
      stem.mi
        ? [stem.mi[0].replace(/م$/, ""), stem.mi[1]]
        : ["می" + stem.casual, "می‌" + stem.formal],
      stem.mi
        ? ["ن" + stem.mi[0].replace(/م$/, ""), "ن" + stem.mi[1]]
        : ["نمی" + stem.casual, "نمی‌" + stem.formal],
    ];
    for (const [casualStem, formalStem] of prefixes) {
      PERSON_CASUAL.forEach((ending, person) => {
        let casual = casualStem + ending;
        if (person === 2 && stem.third)
          casual = casualStem.slice(0, -stem.casual.length) + stem.third;
        add(casual, formalStem + PERSON_FORMAL[person]);
      });
    }
    // Imperatives: بذار → بگذار، ننداز → نینداز.
    const [be, beFormal] = stem.be ?? ["ب" + stem.casual, "ب" + stem.formal];
    const [ne, neFormal] = stem.ne ?? ["ن" + stem.casual, "ن" + stem.formal];
    add(be, beFormal);
    add(ne, neFormal);
  }
  for (const stem of PAST) {
    const prefixes: [string, string][] = [
      [stem.casual, stem.formal],
      stem.ne ?? ["ن" + stem.casual, "ن" + stem.formal],
      stem.mi ?? ["می" + stem.casual, "می‌" + stem.formal],
      [
        "نمی" + (stem.mi ? stem.mi[0].slice(2) : stem.casual),
        "نمی‌" + stem.formal,
      ],
    ];
    for (const [casualStem, formalStem] of prefixes)
      PAST_CASUAL.forEach((ending, person) =>
        add(casualStem + ending, formalStem + PAST_FORMAL[person]),
      );
  }
  return out.filter(
    ([casual, formal]) =>
      casual !== formal.replace(/\u200c/g, "") && !REAL_WORDS.has(casual),
  );
}

const plain = (word: string) => word.replace(/[‌ \p{M}]/gu, "");

/**
 * Whether `to` is `from` with half-spaces added, and nothing else changed:
 * a space may become a half-space, or one may be put in (میخوام → می‌خوام).
 * A half-space is never taken out, and a word with short vowels never matches.
 */
export function onlyAddsJoiners(from: string, to: string): boolean {
  // Vowel marks the writer typed would be lost (میدونَم → می‌دونم).
  if (/\p{M}/u.test(from)) return false;
  const a = from,
    b = to.replace(/\p{M}/gu, "");
  let i = 0,
    j = 0,
    added = false;
  while (i < a.length || j < b.length) {
    if (a[i] === b[j]) i++, j++;
    else if (b[j] === ZWNJ && a[i] === " ") (i++, j++, (added = true));
    else if (b[j] === ZWNJ) (j++, (added = true));
    else return false;
  }
  return added;
}

function buildLexicon(): Map<string, Entry> {
  const lexicon = new Map<string, Entry>();
  const add = (casual: string[], formal: string) =>
    lexicon.set(plain(casual[0]), { casual, formal });
  for (const prefix of ["می", "نمی"]) {
    for (const [casual, formal] of presentVerbs)
      casual.forEach((ending, person) => {
        if (ending)
          add(
            [`${prefix}${ZWNJ}${ending}`],
            `${prefix}${ZWNJ}${formal[person]}`,
          );
      });
    for (const [ending, formal] of comeVerbs) {
      const entry = {
        casual: [`${prefix}${ending}`, `${prefix}${ZWNJ}آ${ending.slice(1)}`],
        formal: `${prefix}${ZWNJ}${formal}`,
      };
      for (const spelling of entry.casual) lexicon.set(plain(spelling), entry);
    }
  }
  for (const [casual, formal] of otherWords) add([casual], formal);
  for (const casual of casualPlurals.split(/\s+/).filter(Boolean))
    add([casual], `${casual.slice(0, -1)}${ZWNJ}ها`);
  // Generated verbs never replace a hand-written entry.
  for (const [casual, formal] of verbForms()) {
    const key = plain(casual);
    if (lexicon.has(key)) continue;
    // «می» and «نمی» take a half-space in casual writing too.
    const preferred = casual.replace(/^(ن?می)(?!\u200c)/, "$1\u200c");
    lexicon.set(key, {
      casual: [preferred],
      formal: AMBIGUOUS.has(casual) ? "" : formal,
      generated: true,
    });
  }
  return lexicon;
}

const lexicon = buildLexicon();

/** Words only formal writing uses. */
const formalMarkers = new Set([
  "است",
  "را",
  "هستند",
  "نیست",
  "می‌باشد",
  "نمی‌باشد",
  "آن",
  "آنجا",
  "خانه",
  "دیگر",
  "برای",
  ...[...lexicon.values()].map((entry) => entry.formal).filter(Boolean),
]);

const LETTER = "(?:(?=\\p{Script=Arabic})\\p{L}|\\p{M})";
// A word, or a می/نمی prefix written apart from its verb with a space.
const TOKEN = new RegExp(
  `(?<!${LETTER}|\\u200c)(?:ن?می )?(?:${LETTER}|\\u200c)+`,
  "gu",
);

interface Token {
  offset: number;
  original: string;
}
function tokens(text: string): Token[] {
  return [...proseMask(text).matchAll(TOKEN)].map((match) => ({
    offset: match.index!,
    original: match[0],
  }));
}

/** The colloquial lexicon entry for a word, ignoring half-spaces and short vowels. */
export function colloquialEntry(word: string): Entry | undefined {
  const entry = lexicon.get(plain(word));
  // «می خوانم» with a space is the formal verb written apart, not a casual one.
  if (
    entry?.generated &&
    (knownWord?.(word) || knownWord?.(word.replace(/ +/g, ZWNJ)))
  )
    return undefined;
  return entry;
}

/** Which register most of the text is written in. Ties and texts without
 * markers count as formal, the standard for written Persian. */
export function detectPersianRegister(
  text: string,
  /** Colloquial words found by other means, such as the speller. */
  extraCasual = 0,
): PersianRegister {
  let casual = extraCasual,
    formal = 0;
  for (const { offset, original } of tokens(text)) {
    if (
      colloquialEntry(original) ||
      (/\p{L}\u0650$/u.test(original) &&
        /^[ \t]*(?:[.!?؟…]|\n|$)/.test(text.slice(offset + original.length)))
    )
      // A casual word is clear evidence; formal markers are often neutral.
      casual += 2;
    else if (formalMarkers.has(original.replace(/\p{M}/gu, ""))) formal++;
  }
  return casual > formal ? "casual" : "formal";
}

/**
 * Formal register: colloquial words get their formal replacement.
 * Casual register: colloquial words are accepted; only their spelling
 * conventions are corrected ("میخوام" → "می‌خوام").
 */
export function persianRegisterIssues(
  text: string,
  options: EngineOptions = {},
  detected?: PersianRegister,
): Issue[] {
  const mode = options.persianRegister ?? "auto";
  const register =
    mode === "auto" ? (detected ?? detectPersianRegister(text)) : mode;
  const dictionary = new Set(
    (options.dictionary ?? []).map((word) => word.toLocaleLowerCase("fa")),
  );
  const issues: Issue[] = [];
  for (const { offset, original } of tokens(text)) {
    // A kasreh at the end of a sentence is a casual "is" written as a vowel
    // mark: قشنگِ. → قشنگه / قشنگ است. Mid-sentence it is an ezafe.
    const kasreh = /^(\p{L}+)\u0650$/u.exec(original);
    if (
      kasreh &&
      !/[اوهیآ]$/.test(kasreh[1]) &&
      /^[ \t]*(?:[.!?؟…]|\n|$)/.test(text.slice(offset + original.length)) &&
      options.categories?.correctness !== false
    ) {
      const casual = `${kasreh[1]}ه`,
        formal = `${kasreh[1]} است`;
      issues.push({
        offset,
        length: original.length,
        original,
        id: `fa-final-kasreh:${offset}:${original}`,
        ruleId: "fa-final-kasreh",
        replacements:
          register === "formal" ? [formal, casual] : [casual, formal],
        message: `«است» در پایان جمله با کسره نوشته نمی‌شود: در محاوره «${casual}» و در نوشتار رسمی «${formal}».`,
        shortMessage: "کسره به جای «ه»",
        category: "correctness",
        kind: "spelling",
      });
      continue;
    }
    const entry = colloquialEntry(original);
    if (!entry || dictionary.has(original.toLocaleLowerCase("fa"))) continue;
    const base = { offset, length: original.length, original };
    if (register === "formal") {
      if (options.categories?.delivery === false || !entry.formal) continue;
      issues.push({
        ...base,
        id: `fa-register-formal:${offset}:${original}`,
        ruleId: "fa-register-formal",
        replacements: [entry.formal],
        message:
          (mode === "auto" ? "بیشتر این متن رسمی است. " : "") +
          `«${original}» محاوره‌ای است؛ در نوشتار رسمی «${entry.formal}» به کار می‌رود.`,
        shortMessage: "زبان محاوره",
        category: "delivery",
        kind: "style",
      });
    } else if (!entry.casual.includes(original.replace(/\p{M}/gu, ""))) {
      if (options.categories?.correctness === false) continue;
      // The lexicon's form only lacks a half-space the writer put in
      // (می‌ذارم، اون‌ها): what they wrote is as good, so no card.
      if (onlyAddsJoiners(entry.casual[0], original)) continue;
      issues.push({
        ...base,
        id: `fa-register-casual:${offset}:${original}`,
        ruleId: "fa-register-casual",
        replacements: [entry.casual[0]],
        // Only a joiner changes (میخوام → می‌خوام): safe to fix as typed.
        // Not a word the dictionary knows as written: نمیری is also "may you
        // not die", not only "you don't go".
        ...(onlyAddsJoiners(original, entry.casual[0]) &&
          !knownWord?.(original) && { autoFix: true }),
        message:
          "در نوشتار محاوره هم «می» و «نمی» با نیم‌فاصله به فعل می‌چسبند.",
        shortMessage: "نیم‌فاصله",
        category: "correctness",
        kind: "grammar",
      });
    }
  }
  return issues;
}
