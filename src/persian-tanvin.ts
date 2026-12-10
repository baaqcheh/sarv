import type { EngineOptions, Issue } from "./engine";
import type { PersianRegister } from "./persian-register";
import { proseMask } from "./prose";

/**
 * Arabic-origin adverbs that formal Persian writes with tanvin: لطفا → لطفاً.
 * Picked by hand from the words HPLT writes with tanvin most often. Left out:
 * words whose plain form is another word (جدا "apart", اسما, علیا, عرفا and
 * عقلا "mystics", "the wise", دوما "Duma"), Persian words, which the Academy
 * writes without tanvin (خواهشا، دوما، گاها), forms it rejects (اکثرا) or that
 * take another fix (ناچارا → به ناچار), and Arabic phrases.
 */
const TANVIN = new Set(
  `معمولا کاملا مثلا اصلا واقعا حتما تقریبا احتمالا قبلا صرفا قطعا لطفا ظاهرا
  مخصوصا مجددا دقیقا بعدا خصوصا نسبتا عملا غالبا عمدتا اساسا اولا اصولا اخیرا
  مطمئنا فعلا ضمنا رسما نهایتا عموما مسلما بعضا اتفاقا مستقیما فورا کلا ثانیا
  شخصا دائما دایما حدودا لزوما طبیعتا طبعا شدیدا اصطلاحا حقیقتا سریعا تماما
  منحصرا یقینا مجموعا احیانا مرتبا الزاما مطلقا ثالثا رابعا خامسا عمدا قاعدتا
  موقتا ذاتا انصافا صراحتا ابدا جمعا متعاقبا عمیقا متقابلا عینا صریحا ترجیحا
  سابقا مشخصا شرعا قانونا جدیدا علنا نوعا اصالتا مکررا تدریجا قلبا رأسا حقا
  اکیدا فرضا قهرا مستقلا اجمالا تصادفا اشتباها احتراما ضرورتا
  نتیجتا مستندا کتبا سهوا مضافا تلویحا ایضا اقلا مشترکا اجبارا ماهیتا
  اختصاصا قویا ندرتا نقدا فطرتا ذیلا منفردا عادتا تبعا اثباتا مجازا
  عجالتا تحقیقا مختصرا مستمرا منطقا تعمدا حضورا مفصلا دفعتا متناوبا اخلاقا`
    .split(/\s+/)
    .filter(Boolean),
);

const LETTER = "(?:(?=\\p{Script=Arabic})\\p{L}|\\p{M}|\\u200c)";
const WORD = new RegExp(`(?<!${LETTER})${LETTER}+(?!${LETTER})`, "gu");
/** Arabic yeh and kaf count as the Persian letters (the letters rule fixes those). */
const persianLetters = (word: string) =>
  word.replace(/[يى]/g, "ی").replace(/ك/g, "ک");

/** Whether a word, short vowels aside, is one this list writes with tanvin:
 * the speller knows it then (تبعاً is no misspelling of طبعاً). */
export const tanvinWord = (word: string) =>
  TANVIN.has(persianLetters(word.replace(/[\p{M}ـ]/gu, "")));

/** The tanvin form for a word missing it, or undefined. */
export function withTanvin(word: string): string | undefined {
  if (/\p{M}/u.test(word)) return undefined;
  return TANVIN.has(persianLetters(word)) ? `${word}ً` : undefined;
}

/**
 * Formal text writes tanvin on Arabic-origin adverbs (لطفاً، حتماً). Casual
 * text often leaves it off and that is not marked. Suggestions only: never
 * fixed by itself.
 */
export function tanvinIssues(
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
  for (const match of proseMask(text).matchAll(WORD)) {
    const original = match[0];
    const fix = withTanvin(original);
    if (!fix || dictionary.has(original.toLocaleLowerCase("fa"))) continue;
    issues.push({
      id: `fa-tanvin:${match.index}:${original}`,
      ruleId: "fa-tanvin",
      offset: match.index!,
      length: original.length,
      original,
      replacements: [fix],
      message: `در نوشتار رسمی «${original}» با تنوین نوشته می‌شود: «${fix}».`,
      shortMessage: "تنوین",
      category: "correctness",
      kind: "spelling",
    });
  }
  return issues;
}
