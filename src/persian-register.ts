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
}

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
  ["خیلیا", "خیلی‌ها"],
];

const plain = (word: string) => word.replace(/[‌ \p{M}]/gu, "");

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
  ...[...lexicon.values()].map((entry) => entry.formal),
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
  return lexicon.get(plain(word));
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
      lexicon.has(plain(original)) ||
      (/\p{L}\u0650$/u.test(original) &&
        /^[ \t]*(?:[.!?؟…]|\n|$)/.test(text.slice(offset + original.length)))
    )
      casual++;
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
    const entry = lexicon.get(plain(original));
    if (!entry || dictionary.has(original.toLocaleLowerCase("fa"))) continue;
    const base = { offset, length: original.length, original };
    if (register === "formal") {
      if (options.categories?.delivery === false) continue;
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
      issues.push({
        ...base,
        id: `fa-register-casual:${offset}:${original}`,
        ruleId: "fa-register-casual",
        replacements: [entry.casual[0]],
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
