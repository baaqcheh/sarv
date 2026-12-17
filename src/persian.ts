import type { EngineOptions, Issue } from "./engine";
import { ltIssues, type LtProfile } from "./lt-issues";
import { proseMask } from "./prose";
import {
  colloquialEntry,
  detectPersianRegister,
  persianRegisterIssues,
  type PersianRegister,
} from "./persian-register";
import { ezafeIssues } from "./persian-ezafe";
import { tanvinIssues } from "./persian-tanvin";

const ZWNJ = "‌";

const PERSIAN_LETTER: Record<string, string> = {
  ي: "ی",
  ى: "ی",
  ك: "ک",
};

/**
 * Persian is often typed on Arabic keyboard layouts, which produce Arabic yeh
 * and kaf (ي ى ك) instead of the Persian ی and ک. Every pair is one UTF-16 unit
 * and two UTF-8 bytes, so normalizing never moves a span the engine reports.
 */
export function normalizePersian(text: string): string {
  return text.replace(/[يىك]/g, (letter) => PERSIAN_LETTER[letter]);
}

const persianProfile: LtProfile = {
  locale: "fa",
  fallbackMessage: "این بخش را بررسی کنید.",
  spellingLabel: "غلط املایی",
  grammarLabel: "دستور زبان",
};

// A Persian word may contain zero-width non-joiners between its parts.
const WORD = "[\\p{L}\\p{M}\\u200c]";
// Arabic-script letters with any short vowels; not digits or punctuation.
const PERSIAN = "(?:(?=\\p{Script=Arabic})\\p{L}|\\p{M})";

/** Rules that only change letters or joiners. */
const SURE_RULES = new Set([
  "fa-zwnj-mi",
  "fa-zwnj-suffix",
  "fa-arabic-letters",
]);

/** Narrow rules for mistakes the bundled engine does not report. Each rule
 * matches a complete construction so ordinary text is never flagged. */
export function persianRuleIssues(
  text: string,
  options: EngineOptions = {},
): Issue[] {
  if (options.categories?.correctness === false) return [];
  const dictionary = new Set(
    (options.dictionary ?? []).map((word) => word.toLocaleLowerCase("fa")),
  );
  const prose = proseMask(text);
  const issues: Issue[] = [];
  const add = (
    ruleId: string,
    offset: number,
    original: string,
    replacement: string,
    message: string,
    shortMessage: string,
    kind: Issue["kind"],
  ) => {
    if (text.slice(offset, offset + original.length) !== original) return;
    if (
      issues.some(
        (other) =>
          offset < other.offset + other.length &&
          offset + original.length > other.offset,
      )
    )
      return;
    issues.push({
      id: `${ruleId}:${offset}:${original}`,
      ruleId,
      offset,
      length: original.length,
      original,
      replacements: [replacement],
      message,
      shortMessage,
      category: "correctness",
      kind,
      // Letters and joiners only, never another word: safe to fix as typed.
      ...(SURE_RULES.has(ruleId) && { autoFix: true }),
    });
  };
  // "می خواهم" and "نمی خواهم": the continuous prefix joins its verb with a half-space.
  for (const match of prose.matchAll(
    new RegExp(`(?<!${WORD})(ن?می) +(${PERSIAN}+)`, "gu"),
  ))
    add(
      "fa-zwnj-mi",
      match.index!,
      match[0],
      `${match[1]}${ZWNJ}${normalizePersian(match[2])}`,
      "پیشوند «می» با نیم‌فاصله به فعل می‌چسبد.",
      "نیم‌فاصله",
      "grammar",
    );
  // "کتاب ها", "بزرگ ترین", casual "ویدئو هاش": plural and superlative
  // suffixes take a half-space.
  for (const match of prose.matchAll(
    new RegExp(
      `(${PERSIAN}+) +(ها|های|هایی|هایم|هایت|هایش|هایمان|هایتان|هایشان|ترین|هام|هات|هاش|هامون|هاتون|هاشون|هامو|هاتو|هاشو|هارو)(?!${WORD})`,
      "gu",
    ),
  )) {
    if (match[1] === "می" || match[1] === "نمی") continue;
    add(
      "fa-zwnj-suffix",
      match.index!,
      match[0],
      `${match[1]}${ZWNJ}${match[2]}`,
      `پسوند «${match[2]}» با نیم‌فاصله به کلمه می‌چسبد.`,
      "نیم‌فاصله",
      "grammar",
    );
  }
  // One issue per word that uses Arabic letters instead of Persian ones.
  for (const match of prose.matchAll(
    new RegExp(`${WORD}*[يىك]${WORD}*`, "gu"),
  )) {
    if (dictionary.has(match[0].toLocaleLowerCase("fa"))) continue;
    add(
      "fa-arabic-letters",
      match.index!,
      match[0],
      normalizePersian(match[0]),
      "در فارسی «ی» و «ک» فارسی به کار می‌رود، نه «ي» و «ك» عربی.",
      "حروف عربی",
      "spelling",
    );
  }
  // Commas between Persian words: the Persian «،» and «؛», with no space
  // before and one after. Only between Persian letters, so 1,000 and
  // English stay as they are.
  const LATIN_MARK: Record<string, string> = { ",": "،", ";": "؛" };
  for (const match of prose.matchAll(
    new RegExp(`(?<=${PERSIAN}) *([,;،؛]) *(?=${PERSIAN})`, "gu"),
  )) {
    const mark = match[1];
    const persianMark = LATIN_MARK[mark] ?? mark;
    const replacement = `${persianMark} `;
    if (match[0] === replacement) continue;
    add(
      "fa-comma",
      match.index!,
      match[0],
      replacement,
      LATIN_MARK[mark]
        ? `در متن فارسی «${persianMark}» به کار می‌رود؛ پیش از آن فاصله نمی‌آید و پس از آن می‌آید.`
        : `پیش از «${persianMark}» فاصله نمی‌آید و پس از آن می‌آید.`,
      LATIN_MARK[mark] ? "ویرگول فارسی" : "فاصله با ویرگول",
      "grammar",
    );
  }
  return issues.sort((a, b) => a.offset - b.offset);
}

/** Adapt engine matches; `extra` holds dictionary spelling issues. Register and
 * local rules win over overlapping spelling or engine matches, and colloquial
 * words are never reported as misspellings. */
export function persianIssues(
  text: string,
  matches: any[],
  options: EngineOptions = {},
  extra: Issue[] = [],
  /** The text's register, when the caller has already detected it. */
  detected?: PersianRegister,
): Issue[] {
  const register = persianRegisterIssues(text, options, detected);
  const overlaps = (issue: Issue, others: Issue[]) =>
    others.some(
      (other) =>
        issue.offset < other.offset + other.length &&
        issue.offset + issue.length > other.offset,
    );
  const mode = options.persianRegister ?? "auto";
  const textRegister =
    mode !== "auto" ? mode : (detected ?? detectPersianRegister(text));
  const rules: Issue[] = [...register];
  for (const issue of [
    ...persianRuleIssues(text, options),
    ...tanvinIssues(text, textRegister, options),
    ...ezafeIssues(text, textRegister, options),
  ])
    if (!overlaps(issue, rules)) rules.push(issue);
  // Listed colloquial words belong to the register rules alone.
  extra = extra.filter((issue) => !colloquialEntry(issue.original));
  const seed = [
    ...rules,
    ...extra.filter(
      (issue) =>
        !rules.some(
          (rule) =>
            issue.offset < rule.offset + rule.length &&
            issue.offset + issue.length > rule.offset,
        ),
    ),
  ];
  return ltIssues(
    text,
    matches.filter((match) => !misfires(text, match)),
    options,
    persianProfile,
    seed,
  );
}

/** Engine rules that are wrong for Persian as typed in editors. */
function misfires(text: string, match: any): boolean {
  const rule = String(match.rule?.id ?? "");
  // Suggests deleting the first word when sentences start alike: a style
  // remark with a destructive fix.
  if (rule === "PERSIAN_WORD_REPEAT_BEGINNING_RULE") return true;
  // English words in Persian text are left as written, and so are English
  // sentences ("Is this right?" keeps its "?").
  if (/[A-Za-z]/.test(text.slice(match.offset, match.offset + match.length)))
    return true;
  const before = text.slice(0, match.offset).search(/[^.!?؟\n]*$/);
  const end = text.slice(match.offset).search(/[.!?؟\n]|$/);
  const sentence = text.slice(before, match.offset + end + 1);
  if (/[A-Za-z]/.test(sentence) && !/[\u0600-\u06FF]/.test(sentence))
    return true;
  // The engine splits words at the half-space, so "شبکه شبکه‌ها" looks like a
  // repeated word.
  if (rule.includes("REPEAT") && text[match.offset + match.length] === ZWNJ)
    return true;
  return false;
}
