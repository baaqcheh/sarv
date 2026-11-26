// English words Persian has not adopted, written in English letters
// (the englishInLatin setting): the shipped table, the card and dictation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  EnglishWords,
  latinTranscript,
  withEnglishWords,
} from "../src/english-words";
import type { Issue } from "../src/engine";

const english = new EnglishWords(readFileSync("public/tinyfix/english.tsv", "utf8"));
const sentence = "ما تا اینفورمیشن لازمه رو بررسی نکنیم نمیتونیم چیزی رو ریکامند کنیم";

test("unadopted English words map to English; adopted ones stay Persian", () => {
  assert.equal(english.toLatin("اینفورمیشن"), "information");
  assert.equal(english.toLatin("ریکامند"), "recommend");
  assert.equal(english.toLatin("دیدلاین"), "deadline");
  assert.equal(english.toLatin("پرزنت"), "present");
  for (const adopted of ["کامپیوتر", "ایمیل", "لینک", "دانلود", "میتینگ", "کنسل", "آنلاین", "تیم"])
    assert.equal(english.toLatin(adopted), undefined, adopted);
  // Persian words that only sound English stay put.
  for (const persian of ["کتاب", "بررسی", "لازمه", "جلسه", "پروژه"])
    assert.equal(english.toLatin(persian), undefined, persian);
});

test("dictation writes unadopted English words in English", () => {
  assert.equal(
    latinTranscript(sentence, english),
    "ما تا information لازمه رو بررسی نکنیم نمیتونیم چیزی رو recommend کنیم",
  );
  const persian = "کامپیوترم رو آپدیت کردم و ایمیل زدم";
  assert.equal(latinTranscript(persian, english), persian);
});

test("with the setting on, a card offers the English spelling", () => {
  const cards = withEnglishWords(sentence, [], english, { englishInLatin: true });
  assert.deepEqual(
    cards.map((card) => [card.ruleId, card.original, card.replacements[0]]),
    [
      ["fa-english-word", "اینفورمیشن", "information"],
      ["fa-english-word", "ریکامند", "recommend"],
    ],
  );
  for (const card of cards)
    assert.equal(sentence.slice(card.offset, card.offset + card.length), card.original);
});

test("off by default; the dictionary, clarity switch and other rules win", () => {
  assert.deepEqual(withEnglishWords(sentence, [], english, {}), []);
  assert.deepEqual(
    withEnglishWords(sentence, [], english, { englishInLatin: true, dictionary: ["ریکامند"] }).map((c) => c.original),
    ["اینفورمیشن"],
  );
  assert.deepEqual(
    withEnglishWords(sentence, [], english, { englishInLatin: true, categories: { clarity: false } }),
    [],
  );
  const at = sentence.indexOf("ریکامند");
  const rule = (ruleId: string): Issue => ({
    id: ruleId, ruleId, offset: at, length: 7, original: "ریکامند", replacements: ["x"],
    message: "", shortMessage: "", category: "correctness", kind: "spelling",
  });
  // A spelling or context card on the word gives way to the English one...
  const replaced = withEnglishWords(sentence, [rule("fa-spelling")], english, { englishInLatin: true });
  assert.ok(!replaced.some((c) => c.ruleId === "fa-spelling"));
  // ...but a register or letter rule keeps the word.
  const kept = withEnglishWords(sentence, [rule("fa-arabic-letters")], english, { englishInLatin: true });
  assert.ok(kept.some((c) => c.ruleId === "fa-arabic-letters"));
  assert.ok(!kept.some((c) => c.original === "ریکامند" && c.ruleId === "fa-english-word"));
});
