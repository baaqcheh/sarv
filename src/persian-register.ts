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
 * Empty cells are forms that are the same in both registers or ambiguous.
 * The seventh column is the second person plural written with the formal
 * ending (می‌گید، می‌دونید). It is hand-written here, not generated, because
 * the dictionary reads some of them joined as other words (میگ + ید), and a
 * generated form would yield to that reading. Not for «رید» and «دید»:
 * those are other verbs (ریدن، دیدن). */
const presentVerbs: [string[], string[]][] = [
  [
    ["خوام", "خوای", "خواد", "خوایم", "خواین", "خوان", "خواید"],
    ["خواهم", "خواهی", "خواهد", "خواهیم", "خواهید", "خواهند", "خواهید"],
  ],
  [
    ["رم", "ری", "ره", "ریم", "رین", "رن", ""],
    ["روم", "روی", "رود", "رویم", "روید", "روند", ""],
  ],
  [
    ["گم", "گی", "گه", "گیم", "گین", "گن", "گید"],
    ["گویم", "گویی", "گوید", "گوییم", "گویید", "گویند", "گویید"],
  ],
  [
    ["دونم", "دونی", "دونه", "دونیم", "دونین", "دونن", "دونید"],
    ["دانم", "دانی", "داند", "دانیم", "دانید", "دانند", "دانید"],
  ],
  [
    ["تونم", "تونی", "تونه", "تونیم", "تونین", "تونن", "تونید"],
    ["توانم", "توانی", "تواند", "توانیم", "توانید", "توانند", "توانید"],
  ],
  [
    ["شم", "شی", "شه", "شیم", "شین", "شن", "شید"],
    ["شوم", "شوی", "شود", "شویم", "شوید", "شوند", "شوید"],
  ],
  [
    ["دم", "دی", "ده", "دیم", "دین", "دن", ""],
    ["دهم", "دهی", "دهد", "دهیم", "دهید", "دهند", ""],
  ],
  [
    ["", "", "کنه", "", "کنین", "کنن", ""],
    ["", "", "کند", "", "کنید", "کنند", ""],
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
  ["نیاد", "نیاید"],
  ["بایه", "باید"],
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
  ["گرون", "گران"],
  ["ارزون", "ارزان"],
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
  // Found often in casual posts (SynPerForm) and checked against the
  // dictionary: none of these is a formal word.
  ["هستن", "هستند"],
  ["نیستن", "نیستند"],
  ["هستین", "هستید"],
  ["نیستین", "نیستید"],
  ["کیه", "کیست"],
  ["چیشد", "چه شد"],
  ["بخدا", "به خدا"],
  ["ازین", "از این"],
  ["ازینکه", "از اینکه"],
  ["ازینا", "از این‌ها"],
  ["اینارو", "این‌ها را"],
  ["ایناست", "این‌هاست"],
  ["همرو", "همه را"],
  ["هرچی", "هرچه"],
  ["هرکی", "هر کس"],
  ["هروقت", "هر وقت"],
  ["هرکاری", "هر کاری"],
  ["هیچکی", "هیچ‌کس"],
  ["همه‌مون", "همه‌مان"],
  ["اونور", "آن طرف"],
  ["اینور", "این طرف"],
  ["اینجاس", "اینجاست"],
  ["انشالله", "ان‌شاءالله"],
  ["ایشالله", "ان‌شاءالله"],
  ["ماشالله", "ماشاءالله"],
  // «یه» joined to its noun: یبار، یه‌بار.
  ["یبار", "یک بار"],
  ["یه‌بار", "یک بار"],
  ["یبارم", "یک بار هم"],
  ["ینفر", "یک نفر"],
  ["یجایی", "یک جایی"],
  ["یه‌روزی", "یک روزی"],
  // Predicates with the casual «ـن» for «ـند» or «ـه» for «است».
  ["خوبن", "خوبند"],
  ["مجبورن", "مجبورند"],
  ["منتظرن", "منتظرند"],
  ["حساسن", "حساسند"],
  ["عجیبن", "عجیبند"],
  ["معتقدن", "معتقدند"],
  ["بلدن", "بلدند"],
  // «اشتباهه»، «دانشگاهه» are also the casual definite («اشتباهه رو»):
  // the speller reads them by their place in the sentence.
  ["جدیه", "جدی است"],
  // The object marker «و»/«رو» after a vowel, which the speller's general
  // rule leaves out because names end that way too.
  ["کسیو", "کسی را"],
  ["چیزیو", "چیزی را"],
  ["یکیو", "یکی را"],
  ["گوشیو", "گوشی را"],
  ["راهو", "راه را"],
  ["دانشگاهو", "دانشگاه را"],
  ["دنیارو", "دنیا را"],
  ["کارارو", "کارها را"],
  ["درسارو", "درس‌ها را"],
  ["خانوما", "خانم‌ها"],
  ["خانومم", "خانمم"],
];

/** Casual words whose formal forms are everyday words in casual text too
 * (دوست، کوچک، دو): they are not evidence that a text is formal. */
const everydayWords: [string, string][] = [
  ["برا", "برای"],
  ["آخه", "آخر"],
  ["مثه", "مثل"],
  ["دوس", "دوست"],
  ["دوسش", "دوستش"],
  ["دوسم", "دوستم"],
  ["کوچیک", "کوچک"],
  ["کوچیکی", "کوچکی"],
  ["کوچیکم", "کوچکم"],
  ["کوچیک‌تر", "کوچک‌تر"],
  ["تومن", "تومان"],
  ["تومنی", "تومانی"],
  ["استخون", "استخوان"],
  ["چار", "چهار"],
  // Counters: formal writing drops «تا» (دوتا کتاب → دو کتاب). Not «یکتا»
  // ("unique") or «چندتا», which the dictionary lists as words.
  ...counters(),
];

function counters(): [string, string][] {
  return [
    ...[
      "دو",
      "سه",
      "چهار",
      "پنج",
      "شش",
      "شیش",
      "هفت",
      "هشت",
      "ده",
      "صد",
      "هزار",
    ].map((number): [string, string] => [
      `${number}${number.endsWith("ه") ? ZWNJ : ""}تا`,
      number === "شیش" ? "شش" : number,
    ]),
    ["چنتا", "چند"],
  ];
}
/** Words after which a counter is not followed by its noun: «دوتا از
 * کتاب‌ها»، «دوتا رو». There «دو از» and «دو را» are no Persian. */
const NOT_COUNTED = new Set(
  "از را رو هم که و یا با به در تا برای اینجا اونجا آنجا اینا".split(" "),
);

/** Nouns ending in a silent «ه» that drop it before a casual clitic:
 * خانوادم (خانواده‌ام)، هزینش (هزینه‌اش). Hand-picked from SynPerForm. */
const silentHNouns = `
خانواده علاقه هزینه بقیه ترجمه تجربه بچه
`;
const H_CLITICS: [string, string][] = [
  ["م", "‌ام"],
  ["ت", "‌ات"],
  ["ش", "‌اش"],
  ["مون", "‌مان"],
  ["تون", "‌تان"],
  ["شون", "‌شان"],
];

/** Casual plurals whose formal forms (بازی‌ها، بعضی‌ها) casual writers use
 * as often: no sign that a text is formal. */
const everydayPlurals = "بعضیا ایرانیا امتحانا بازیا مامانا تازگیا همینا".split(
  " ",
);
/** Casual plurals with «ـا» for «ـها» (روزا → روزها): nouns written this way
 * at least 100 times in HPLT's Persian web text, picked by hand from those
 * the dictionary does not know. A rule for every word ending in «ا» would
 * also accept typos such as زبرا (زیرا) and قیلا (قبلا). */
const casualPlurals = `
روزا دخترا پسرا وقتا حرفا چیزا آدما ادما مردا عکسا قدیما روشا خبرا ابرا
تیما خانما لباسا کتابا سوالا جوانا فیلما ساعتا قولا ماشینا درختا بزرگا
دردا فکرا دستا کلاسا معلما آشغالا ظرفا چشما مریضا کاربرا بزرگترا مادرا
بازیگرا برادرا نظرا ${everydayPlurals.join(" ")}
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
  /** Only the persons, without the third plural, the imperative or an
   * attached pronoun: for a stem whose other forms are typos of common
   * words (نخات for نجات, بخان for بخوان). */
  bare?: boolean;
  /** Past stems: the bare and «ن» forms + «ن» are read as the infinitive
   * (موندن → ماندن), which SynPerForm's formal side has 397 times to 19
   * for «ماندند». */
  infinitive?: boolean;
}
/** افتادن: its formal forms (بیفتم، می‌افتد) are everyday words in casual
 * text too, so they are no sign of formal writing. */
const AFTADAN: Stem = {
  casual: "یوفت",
  formal: "افت",
  be: ["بیوفت", "بیفت"],
  ne: ["نیوفت", "نیفت"],
  mi: ["میوفت", "می‌افت"],
};
/** افتادن spelled without «و» (میفتم، بیفته، نیفته), as Dadmatech's
 * informal2formal lists it. Its «ب» and «ن» forms are formal when the
 * ending is (بیفتم، نیفتند), so only the casual endings are new. */
const AFTADAN_SHORT: Stem = {
  casual: "یفت",
  formal: "افت",
  be: ["بیفت", "بیفت"],
  ne: ["نیفت", "نیفت"],
  mi: ["میفت", "می‌افت"],
};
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
  // افتادن: میوفته، بیوفتم، نیوفته.
  AFTADAN,
  // گذاشتن written with «ز»: بزارم، میزارن. Dictionary-fa lists some of
  // these (بزار), which keep their own reading; the rest get the formal fix.
  { casual: "زار", formal: "گذار" },
  // خواستن written without «و»: بخام، بخاد. Its third plural (بخان،
  // میخان) is بخوان mistyped, and with a pronoun or as an imperative it
  // would read typos of نجات and نهایت (نخات، نخایت) as verbs.
  { casual: "خا", formal: "خواه", third: "خاد", bare: true },
  AFTADAN_SHORT,
  // «ان» said «ون», from Dadmatech's informal2formal verb list (Apache-2.0):
  // بمونم، برسونه، بترسونی. Not «رون» (راندن): برون and روند are words.
  { casual: "مون", formal: "مان" },
  { casual: "رسون", formal: "رسان" },
  { casual: "ترسون", formal: "ترسان" },
  { casual: "خندون", formal: "خندان" },
  { casual: "خوابون", formal: "خوابان" },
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
  // From the same list: موندم، رسوندیم، نترسوندی.
  { casual: "موند", formal: "ماند", infinitive: true },
  { casual: "رسوند", formal: "رساند", infinitive: true },
  { casual: "ترسوند", formal: "ترساند", infinitive: true },
  { casual: "خندوند", formal: "خنداند", infinitive: true },
  { casual: "خوابوند", formal: "خواباند", infinitive: true },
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
  // نمونه: sample, نمونه‌ش and نمونش its sample, not «نماندش»; the same
  // for the other pronouns but «م» (نمونم: I should not stay).
  ...CLITICS.map((clitic) => "نمونه" + clitic),
  ...["ش", "ت", "شون", "تون", "مون"].map((clitic) => "نمون" + clitic),
]);
/** Generated forms that are typos of a common word more often than casual
 * verbs: left to the speller. ذاشته and نذاشته (گذاشته) are «د» → «ذ», the
 * key beside it, in داشته and نداشته, which are 20000 and 150 times as
 * common in tinyfix-fa's corpus. */
const TYPO_SHAPES = new Set(["ذاشته", "نذاشته"]);
/** Forms that are two different verbs: accepted, but no single formal fix. */
const AMBIGUOUS = new Set(["بشین", "نشین", "میشین", "نمیشین"]);
function verbForms(
  present: Stem[] = PRESENT,
  past: Stem[] = PAST,
): [string, string][] {
  const out: [string, string][] = [];
  const add = (casual: string, formal: string, bare = false) => {
    for (const clitic of bare ? [""] : CLITICS)
      out.push([casual + clitic, formal + (clitic ? clitic : "")]);
  };
  for (const stem of present) {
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
        if (stem.bare && person === 5) return;
        let casual = casualStem + ending;
        if (person === 2 && stem.third)
          casual = casualStem.slice(0, -stem.casual.length) + stem.third;
        add(casual, formalStem + PERSON_FORMAL[person], stem.bare);
        // The second person plural is also written with the formal ending:
        // بذارید، بگید، می‌دونید.
        // Not for «د» and «ر»: بدید، می‌دید (دیدن) and می‌رید (ریدن) are
        // other verbs; the dictionary already accepts برید، می‌رید.
        if (person === 4 && stem.casual !== "د" && stem.casual !== "ر")
          add(casualStem + "ید", formalStem + "ید", stem.bare);
      });
    }
    if (stem.bare) continue;
    // Imperatives: بذار → بگذار، ننداز → نینداز.
    const [be, beFormal] = stem.be ?? ["ب" + stem.casual, "ب" + stem.formal];
    const [ne, neFormal] = stem.ne ?? ["ن" + stem.casual, "ن" + stem.formal];
    add(be, beFormal);
    add(ne, neFormal);
  }
  for (const stem of past) {
    const prefixes: [string, string][] = [
      [stem.casual, stem.formal],
      stem.ne ?? ["ن" + stem.casual, "ن" + stem.formal],
      stem.mi ?? ["می" + stem.casual, "می‌" + stem.formal],
      [
        "نمی" + (stem.mi ? stem.mi[0].slice(2) : stem.casual),
        "نمی‌" + stem.formal,
      ],
    ];
    prefixes.forEach(([casualStem, formalStem], prefix) => {
      // Listed first, so the infinitive wins over «ـند» (موندن، نموندنش).
      if (stem.infinitive && prefix < 2)
        add(casualStem + "ن", formalStem + "ن");
      PAST_CASUAL.forEach((ending, person) => {
        add(casualStem + ending, formalStem + PAST_FORMAL[person]);
        if (person === 4) add(casualStem + "ید", formalStem + "ید");
      });
      // The past participle: اومده، نیومده، مونده → آمده، نیامده، مانده.
      out.push([casualStem + "ه", formalStem + "ه"]);
    });
  }
  return out.filter(
    ([casual, formal]) =>
      casual !== formal.replace(/\u200c/g, "") &&
      !REAL_WORDS.has(casual) &&
      !TYPO_SHAPES.has(casual),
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
    if (a[i] === b[j]) (i++, j++);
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
  // Built from other entries by rule: yields to a real word spelled the same
  // and to an entry already listed.
  const derive = (casual: string, formal: string) => {
    if (!lexicon.has(plain(casual)))
      lexicon.set(plain(casual), { casual: [casual], formal, generated: true });
  };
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
      // «می‌آیم» is also the formal "I come": that spelling is not casual.
      const spelled = `آ${ending.slice(1)}`;
      const entry = {
        casual: [
          `${prefix}${ending}`,
          ...(comeVerbs.some(([, f]) => f === spelled)
            ? []
            : [`${prefix}${ZWNJ}${spelled}`]),
        ],
        formal: `${prefix}${ZWNJ}${formal}`,
      };
      for (const spelling of entry.casual) lexicon.set(plain(spelling), entry);
    }
  }
  for (const [casual, formal] of [...otherWords, ...everydayWords])
    add([casual], formal);
  for (const casual of casualPlurals.split(/\s+/).filter(Boolean)) {
    const formal = `${casual.slice(0, -1)}${ZWNJ}ها`;
    add([casual], formal);
    // With the casual object marker: روزارو → روزها را.
    derive(`${casual}رو`, `${formal} را`);
  }
  // A clitic after a dropped silent «ه»: خانوادم → خانواده‌ام. Generated, so
  // a real word spelled the same (نامش) keeps its own reading.
  for (const noun of silentHNouns.split(/\s+/).filter(Boolean))
    for (const [clitic, formal] of H_CLITICS)
      derive(noun.slice(0, -1) + clitic, noun + formal);
  // «در» and «بر» before a casual «بیار»، «میار»، «میاد» or «اومد»:
  // دربیارم، درمیارن، برمیاد، دراومد. Not «درمیان» ("among"), which
  // comeVerbs leaves out.
  for (const particle of ["در", "بر"])
    for (const [casual, formal] of [
      ...otherWords,
      ...comeVerbsWithMi(),
      ...verbForms(),
    ])
      if (/^(?:بیار|ن?میار|ن?میا|اومد|نیومد|ن?میومد)/.test(casual))
        derive(particle + casual, particle + formal);
  // Generated verbs never replace a hand-written entry.
  for (const [casual, formal] of verbForms()) {
    const key = plain(casual);
    if (lexicon.has(key)) continue;
    // «می» and «نمی» take a half-space in casual writing too, but not
    // before a vowel letter, where the casual form is written joined
    // (میومد، میارمش), not می‌ومد; nor where the «ا» of افتادن is
    // dropped (میفته, 582 times in SynPerForm to 1 for می‌فته).
    const preferred = casual.replace(/^(ن?می)(?![\u200cاوآ]|فت)/, "$1\u200c");
    lexicon.set(key, {
      casual: [preferred],
      formal: AMBIGUOUS.has(casual) ? "" : formal,
      generated: true,
    });
  }
  return lexicon;
}

/** آمدن with «می»/«نمی»: میام → می‌آیم. */
function comeVerbsWithMi(): [string, string][] {
  return ["می", "نمی"].flatMap((prefix) =>
    comeVerbs.map(([ending, formal]): [string, string] => [
      prefix + ending,
      `${prefix}${ZWNJ}${formal}`,
    ]),
  );
}

const lexicon = buildLexicon();
const COUNTER_KEYS = new Set(counters().map(([casual]) => plain(casual)));

/**
 * Whether the text after a counter starts with the noun it counts: a word
 * right after it (no punctuation between) that is no function word, no
 * verb (the dictionary knows it with the negative «ن»: خریدم، نخریدم) and
 * no casual word. Unsure cases count as no noun, so no card is given; some
 * nouns read as verbs too (بار: نبار), and those lose the card.
 */
function countedNounFollows(after: string): boolean {
  const next = new RegExp(`^[ \\t]+((?:${LETTER}|\\u200c)+)`, "u").exec(
    after,
  )?.[1];
  if (!next) return false;
  const bare = next.replace(/\p{M}/gu, "");
  return (
    !NOT_COUNTED.has(bare) &&
    !/^ن?می\u200c/.test(bare) &&
    (knownWord === undefined || (knownWord(bare) && !knownWord(`ن${bare}`))) &&
    !colloquialEntry(bare)
  );
}

/** Formal forms of everyday words: neutral, not formal evidence. */
const everyday = new Set([
  ...everydayWords.map(([, formal]) => formal),
  ...verbForms([AFTADAN, AFTADAN_SHORT], []).map(([, formal]) => formal),
  // Past participles and infinitives (گذاشته، مانده، ماندن) are as common
  // in casual text as in formal.
  ...PAST.flatMap((stem) =>
    [
      stem.formal,
      stem.ne?.[1] ?? "ن" + stem.formal,
      stem.mi?.[1] ?? "می‌" + stem.formal,
    ].flatMap((formal) => [formal + "ه", formal + "ن"]),
  ),
  // From «بایه»: «باید» is as common in casual text as in formal.
  "باید",
  // Casual writers spell these the standard way too (بچه‌ام، بازی‌ها،
  // هیچ‌کس، ماشاءالله): no sign that a text is formal.
  ...silentHNouns
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((noun) => H_CLITICS.map(([, clitic]) => noun + clitic)),
  ...everydayPlurals.map((casual) => `${casual.slice(0, -1)}${ZWNJ}ها`),
  "هیچ‌کس",
  "ان‌شاءالله",
  "ماشاءالله",
]);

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
  ...[...lexicon.values()]
    .map((entry) => entry.formal)
    // «درآمد» is also "income", an everyday word.
    .filter(
      (formal) =>
        formal && !everyday.has(formal) && !/^(?:در|بر)آمد/.test(formal),
    ),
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
  // So is «میخوانم» joined: its half-spaced form «می‌خوانم» is a real word
  // (خواندن), not «می‌خوان» (they want) with a pronoun.
  if (
    entry?.generated &&
    (knownWord?.(word) ||
      knownWord?.(word.replace(/ +/g, ZWNJ)) ||
      entry.casual.some((form) => form !== word && knownWord?.(form)))
  )
    return undefined;
  return entry;
}

/** Which register most of the text is written in. Each sentence votes by
 * its own words, so a few colloquial words gathered in one sentence do not
 * outvote a text whose other sentences are formal. A tie goes to the
 * words across the whole text; a tie there, or a text without markers,
 * counts as formal, the standard for written Persian. */
export function detectPersianRegister(
  text: string,
  /** Colloquial words found by other means (the speller): a count for the
   * whole text, or a counter run on each sentence. */
  extraCasual: number | ((sentence: string) => number) = 0,
): PersianRegister {
  let casualVotes = 0,
    formalVotes = 0,
    casual = 0,
    formal = 0;
  for (const sentence of sentences(text)) {
    const score = sentenceScore(
      sentence,
      typeof extraCasual === "function" ? extraCasual(sentence) : 0,
    );
    casual += score.casual;
    formal += score.formal;
    if (score.casual > score.formal) casualVotes++;
    // A whole sentence with no colloquial word is written the standard way.
    else if (score.formal || score.words >= 4) formalVotes++;
  }
  // A whole-text count has no sentence of its own: each word is a vote.
  if (typeof extraCasual === "number") {
    casualVotes += extraCasual;
    casual += extraCasual * 2;
  }
  if (casualVotes !== formalVotes)
    return casualVotes > formalVotes ? "casual" : "formal";
  return casual > formal ? "casual" : "formal";
}

/** Sentences, with the mark that ends each one; line breaks end them too. */
function sentences(text: string) {
  return text.match(/[^.!?؟…\n]+(?:[.!?؟…]+|\n|$)/gu) ?? [];
}

/** One sentence's evidence: colloquial words count double, as a casual
 * word is clear evidence and formal markers are often neutral. */
function sentenceScore(sentence: string, extraCasual: number) {
  let casual = extraCasual * 2,
    formal = 0;
  for (const { offset, original } of tokens(sentence)) {
    if (
      colloquialEntry(original) ||
      (/\p{L}\u0650$/u.test(original) &&
        /^[ \t]*(?:[.!?؟…]|\n|$)/.test(sentence.slice(offset + original.length)))
    )
      // A casual word is clear evidence; formal markers are often neutral.
      casual += 2;
    else if (formalMarkers.has(original.replace(/\p{M}/gu, ""))) formal++;
  }
  return { casual, formal, words: tokens(sentence).length };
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
      // «دوتا» → «دو» only before the noun it counts: «دوتا خریدم» and
      // «دوتا از دوستانم» would become «دو خریدم»، «دو از دوستانم».
      if (
        COUNTER_KEYS.has(plain(original)) &&
        !countedNounFollows(text.slice(offset + original.length))
      )
        continue;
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
      // The half-spaced «یه»، «همه»، «کوچیک» and counter entries are as
      // common written solid (یهبار، همهمون، کوچیکتر، سهتا) and fine in
      // casual text: the card below is for «می»، «نمی» and «چی‌کار».
      if (
        /^(?:یه|همه|کوچیک)\u200c|\u200cتا$/.test(entry.casual[0]) &&
        onlyAddsJoiners(original, entry.casual[0])
      )
        continue;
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
