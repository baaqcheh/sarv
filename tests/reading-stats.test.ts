import assert from "node:assert/strict";
import test from "node:test";
import { readingMinutes, wordCount } from "../app/src/reading-stats";

const ZWNJ = "\u200c";

test("the half-space joins one Persian word", () => {
  assert.equal(wordCount(`می${ZWNJ}روم`), 1);
  assert.equal(wordCount(`کتاب${ZWNJ}ها را می${ZWNJ}خوانم`), 3);
  assert.equal(wordCount("نوشته‌ی ما"), 2);
  assert.equal(wordCount("نوشتهٔ خوب"), 2);
});

test("mixed Persian and Latin text", () => {
  assert.equal(wordCount("سرو با API و GitHub کار می‌کند"), 7);
  assert.equal(wordCount("don't stop—keep going"), 4);
  assert.equal(wordCount("e-mail نامه"), 2);
});

test("numbers are words, in Persian or Latin digits", () => {
  assert.equal(wordCount("۱۴۰۳ سال"), 2);
  assert.equal(wordCount("2024 و ۳٫۵ و ۱٬۲۳۴ و 3.14"), 7);
  assert.equal(wordCount("۱۴۰۳/۰۵/۱۲"), 1);
  assert.equal(wordCount("ساعت ۱۰:۳۰ شد."), 3);
});

test("punctuation is not counted", () => {
  assert.equal(wordCount(""), 0);
  assert.equal(wordCount("  — ! ؟ ، ؛ « » ... "), 0);
  assert.equal(wordCount("«سلام»، دنیا! خوبی؟"), 3);
  assert.equal(wordCount("پایان.\n\nآغاز"), 2);
});

test("reading time rounds up whole minutes", () => {
  assert.equal(readingMinutes(0), 0);
  assert.equal(readingMinutes(1), 1);
  assert.equal(readingMinutes(200), 1);
  assert.equal(readingMinutes(240), 2);
  assert.equal(readingMinutes(240, 240), 1);
});
