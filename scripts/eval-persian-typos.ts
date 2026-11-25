// Measures whether real Persian mistakes are caught and fixed correctly:
// each case is a sentence containing one mistake and the expected fix.
//
//   npx tsx scripts/eval-persian-typos.ts
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createLtChecker } from "../src/lt-engine";
import { loadWrongWords } from "./wrong-word-node";

const ZWNJ = "‌";
/** [sentence, wrong word or phrase, expected first suggestion] */
export const TYPO_CASES: [string, string, string][] = [
  ["من میخواهم فردا به دانشگاه بروم.", "میخواهم", `می${ZWNJ}خواهم`],
  ["او نمیداند که جلسه لغو شده است.", "نمیداند", `نمی${ZWNJ}داند`],
  ["ما می خواهیم زودتر برسیم.", "می خواهیم", `می${ZWNJ}خواهیم`],
  ["کتاب ها روی میز هستند.", "کتاب ها", `کتاب${ZWNJ}ها`],
  ["این بزرگ ترین شهر کشور است.", "بزرگ ترین", `بزرگ${ZWNJ}ترین`],
  ["اين كتاب را خواندم.", "اين", "این"],
  ["این كتاب را خواندم.", "كتاب", "کتاب"],
  ["درمورد این موضوع صحبت کردیم.", "درمورد", "در مورد"],
  ["براساس گزارش‌ها، قیمت‌ها بالا رفت.", "براساس", "بر اساس"],
  ["بااین حال، او نیامد.", "بااین", "با این"],
  ["من یک کتاپ خریدم.", "کتاپ", "کتاب"],
  ["این خانه خیلی بزرک است.", "بزرک", "بزرگ"],
  ["من دانشجوو هستم.", "دانشجوو", "دانشجو"],
  ["او در تهرن زندگی می‌کند.", "تهرن", "تهران"],
  ["وضعیت اقتصدی کشور بهتر شد.", "اقتصدی", "اقتصادی"],
  ["امرز هوا سرد است.", "امرز", "امروز"],
  ["این مشکک را حل کردیم.", "مشکک", "مشکل"],
  ["خانواد من در شیراز زندگی می‌کنند.", "خانواد", "خانواده"],
  ["کامپیتر من خراب شده است.", "کامپیتر", "کامپیوتر"],
  ["مدرسع امروز تعطیل است.", "مدرسع", "مدرسه"],
  ["من اسلا نمی‌دانستم.", "اسلا", "اصلا"],
  ["او زکر خدا می‌گوید.", "زکر", "ذکر"],
  ["لطفا صبر کنید ?", "?", "؟"],
  ["سلام ، خوبی؟", " ،", "،"],
];

const [wasm, pack, aff, dic] = await Promise.all([
  readFile("node_modules/lingotweaker-wasm/web/lt_wasm_bg.wasm"),
  readFile("node_modules/lingotweaker-data-fa/packs/fa.pack.gz"),
  readFile("node_modules/dictionary-fa/index.aff", "utf8"),
  readFile("node_modules/dictionary-fa/index.dic", "utf8"),
]);
const checker = createLtChecker("fa", async () => ({
  wasm: Uint8Array.from(wasm).buffer,
  pack: gunzipSync(pack),
  dictionary: { aff, dic },
}), process.argv.includes("--no-context-model") ? undefined : loadWrongWords);

let caught = 0,
  fixed = 0;
for (const [sentence, wrong, expected] of TYPO_CASES) {
  const start = sentence.indexOf(wrong);
  const issues = await checker.check(sentence, { persianRegister: "formal" });
  const issue = issues.find(
    (i) => i.offset <= start && i.offset + i.length >= start + wrong.length,
  );
  const first = issue?.replacements[0];
  const applied =
    issue &&
    sentence.slice(0, issue.offset) +
      (first ?? "") +
      sentence.slice(issue.offset + issue.length);
  const ok =
    !!issue &&
    (first === expected ||
      applied ===
        sentence.slice(0, start) +
          expected +
          sentence.slice(start + wrong.length));
  if (issue) caught++;
  if (ok) fixed++;
  console.log(
    `${ok ? "✓" : issue ? "~" : "✗"} ${wrong} → ${expected}${issue && !ok ? `   (got ${first ?? "no suggestion"})` : ""}`,
  );
}
console.log(
  `\ncaught ${caught}/${TYPO_CASES.length}, correct first fix ${fixed}/${TYPO_CASES.length}`,
);
