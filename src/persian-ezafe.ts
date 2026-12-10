import type { EngineOptions, Issue } from "./engine";
import { dictionaryKnows, type PersianRegister } from "./persian-register";
import { proseMask } from "./prose";
import model from "./data/ezafe-model.json";

/**
 * The ezafe after a silent ه is written: خانه ما → خانۀ ما. Whether a word
 * takes one before the next word depends on the sentence, so a small logistic
 * model guesses from the words around it. It was trained on HPLT documents
 * whose writers mark the ezafe (tinyfix-fa/scripts/ezafe_mine.py and
 * ezafe_train.py); only the words it saw written with an ezafe are judged.
 */
const weights = new Map(Object.entries(model.weights as Record<string, number>));
const VERBISH = new Set<string>(model.verbish);
const FUNCTION = new Set<string>(model.function);

/**
 * Probability needed for a card. Tuned on Persian Wikipedia (the bench's
 * dev text, not the accuracy test): at 0.65 the model puts back 68% of the
 * ezafes its writers marked, and nearly all of its other flags, read by hand,
 * are ezafes the writers left unmarked (گوشهٔ خیابان، نمایندهٔ مجلس).
 * Measured against held-out HPLT documents it is right about eight times in ten.
 */
export const EZAFE_THRESHOLD = 0.65;

/**
 * Words whose final ه is pronounced take the ezafe as a short vowel, never
 * written: راهِ، گروهِ، توجهِ. The model saw a few written by mistake. All
 * words in «اه» are of this kind, and these others.
 */
const PRONOUNCED_H = new Set(
  "اندوه انبوه ستوه شکوه باشکوه پرشکوه کوه گروه پژوه وجوه توجیه تشبیه تنبیه تنزیه شبیه فقیه سفیه کریه نبیه وجیه توجه متوجه موجه وجه شبه تنبه مشابه متشابه تشابه فقه کنه ده مه سه".split(
    " ",
  ),
);
const pronouncedH = (word: string) =>
  word.endsWith("اه") ||
  PRONOUNCED_H.has(word) ||
  // With a prefix written joined (وتوجه، باشکوه); not the short entries,
  // or باده "wine" would read as با + ده.
  [...PRONOUNCED_H].some(
    (entry) =>
      entry.length > 2 &&
      word.endsWith(entry) &&
      /^(?:و|در|از|به|با)$/.test(word.slice(0, -entry.length)),
  );

/**
 * Light verbs and the copula: a word ending in ه before them is the first
 * part of a compound verb (ادامه دادیم، نتیجه گرفتیم) or a predicate (خسته
 * است), which takes no ezafe. Only conjugated forms, so nouns and adjectives
 * spelled like a stem (رسانه، شدید، ساخت، بخش، زن، دار) still get their card.
 */
const PAST = "کرد|داد|زد|شد|گرفت|نمود|یافت|آورد|گردید|خورد|کشید|بخشید|رساند";
const PRESENT = "کن|ده|زن|شو|گیر|نما|یاب|آور|گرد|خور|کش|بخش|رسان";
const LIGHT_VERB = new RegExp(
  [
    // Past, with person endings or as a participle: کردیم، نداد، شده.
    `^ن?(?:${PAST})(?:م|ی|یم|ند|ه)?$`,
    // Present with a prefix: می‌کنیم، نمی‌دهد، بگیرند.
    `^(?:می|نمی|ب|ن)(?:${PRESENT})(?:م|ی|د|یم|ید|ند)$`,
    // Present without one, third person or plural: دهد، کنند، شوند.
    `^(?:${PRESENT})(?:د|یم|ند)$`,
    "^(?:است|هست|نیست|بود|باشد|باشند|باشم|بودند|بوده|هستند|نیستند)$",
  ].join("|"),
);

const ZWNJ = "‌";
const EZAFE_FORMS = { hamza: "ۀ", mark: "هٔ", yeh: `ه${ZWNJ}ی` } as const;
type EzafeForm = keyof typeof EZAFE_FORMS;

/** A word as the model read it: Persian letters, no joiners or short vowels. */
function key(token: string): string {
  return token
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/ۀ/g, "ه")
    .replace(/[ً-ٕٓ-ٰٟـ‌]/g, "")
    .replace(/هٔ$/, "ه");
}
// Letters only, as in training: a token with punctuation attached is not a word.
const WORD =
  /^[ء-غف-يپچژکگیٔۀ]+$/u;

function probability(prev: string, word: string, next: string): number {
  const features = [
    `w=${word}`,
    `n=${next}`,
    `p=${prev}`,
    `wn=${word}|${next}`,
    `pw=${prev}|${word}`,
    "bias",
  ];
  if (VERBISH.has(next) || next.startsWith("می") || next.startsWith("نمی"))
    features.push("n:verb");
  if (FUNCTION.has(next)) features.push("n:function");
  if (FUNCTION.has(prev)) features.push("p:function");
  const z = features.reduce((sum, f) => sum + (weights.get(f) ?? 0), 0);
  return 1 / (1 + Math.exp(-z));
}

/** The writer's own ezafe spelling, when the text already has one. */
function preferredForm(text: string): EzafeForm {
  const count = (pattern: RegExp) => text.match(pattern)?.length ?? 0;
  const forms: [EzafeForm, number][] = [
    ["hamza", count(/ۀ/g)],
    ["mark", count(/هٔ/g)],
    ["yeh", count(new RegExp(`ه${ZWNJ}ی(?=[\\s،.؛:!؟])`, "g"))],
  ];
  const [best] = forms.sort((a, b) => b[1] - a[1]);
  return best[1] > 0 ? best[0] : "hamza";
}

/** The ezafe spellings to offer for a word ending in ه, preferred first. */
export function ezafeReplacements(word: string, text = ""): string[] {
  const stem = word.slice(0, -1);
  const first = preferredForm(text);
  const order: EzafeForm[] =
    first === "yeh" ? ["yeh", "hamza"] : [first, "yeh"];
  return order.map((form) => stem + EZAFE_FORMS[form]);
}

/**
 * Formal text only: casual writing marks the ezafe as it likes (خونه‌ی).
 * Suggestions only, never fixed by itself.
 */
export function ezafeIssues(
  text: string,
  register: PersianRegister,
  options: EngineOptions = {},
): Issue[] {
  if (register !== "formal" || options.categories?.correctness === false)
    return [];
  const dictionary = new Set(
    (options.dictionary ?? []).map((word) => word.toLocaleLowerCase("fa")),
  );
  const issues: Issue[] = [];
  for (const candidate of ezafeScores(text, (word) => dictionaryKnows(word) ?? true)) {
    if (candidate.probability < EZAFE_THRESHOLD) continue;
    const token = { text: candidate.word, offset: candidate.offset };
    const next = { text: candidate.next };
    if (dictionary.has(token.text.toLocaleLowerCase("fa"))) continue;
    const replacements = ezafeReplacements(token.text, text);
    issues.push({
      id: `fa-ezafe:${token.offset}:${token.text}`,
      ruleId: "fa-ezafe",
      offset: token.offset,
      length: token.text.length,
      original: token.text,
      replacements,
      message: `اینجا احتمالاً کسرهٔ اضافه لازم است و بعد از «ه» نوشته می‌شود: «${replacements[0]} ${next.text}».`,
      shortMessage: "کسرهٔ اضافه",
      category: "correctness",
      kind: "grammar",
    });
  }
  return issues;
}

/** Every word the model judges, with its probability of taking an ezafe. */
export function ezafeScores(
  text: string,
  /** Whether the speller knows a word: a misspelling gets its spelling card. */
  known?: (word: string) => boolean,
): { offset: number; word: string; next: string; probability: number }[] {
  const prose = proseMask(text);
  const tokens = [...prose.matchAll(/\S+/g)].map((match) => ({
    text: match[0],
    offset: match.index!,
    key: key(match[0]),
  }));
  const out = [];
  for (let index = 0; index < tokens.length - 1; index++) {
    const token = tokens[index],
      next = tokens[index + 1];
    if (!token.text.endsWith("ه") || token.text.endsWith("هٔ")) continue;
    // The next word must follow on the same line, after spaces only.
    if (/\n/.test(prose.slice(token.offset + token.text.length, next.offset)))
      continue;
    if (!WORD.test(token.key) || !WORD.test(next.key)) continue;
    if (!weights.has(`w=${token.key}`) || pronouncedH(token.key)) continue;
    if (LIGHT_VERB.test(next.key)) continue;
    // A misspelling keeps its spelling card. A half-spaced compound is read
    // by its last part (به‌وسیله، به‌گفته), which the dictionary lists alone.
    if (known && !known(token.text) && !known(token.text.split(ZWNJ).at(-1)!))
      continue;
    // The word before as training read it: as written, short of ي and ك, so a
    // marked one keeps its ezafe (حوزۀ علمیه); with a joiner or short vowel it
    // was no word.
    const before = tokens[index - 1];
    const raw = before?.text.replace(/[يى]/g, "ی").replace(/ك/g, "ک");
    const prev = raw && WORD.test(raw) ? raw : "<s>";
    out.push({
      offset: token.offset,
      word: token.text,
      next: next.text,
      probability: probability(prev, token.key, next.key),
    });
  }
  return out;
}
