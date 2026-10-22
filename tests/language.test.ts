import assert from "node:assert/strict";
import test from "node:test";
import { detectLanguage } from "../src/language";

test("detects Persian and English locally, including short and mixed messages", () => {
  for (const text of [
    "سلام",
    "من می‌خواهم به خانه بروم.",
    "اين كتاب خيلي خوب است",
    "مرسی!",
    "جلسه فردا ساعت ۱۰ است.",
    "من از React و TypeScript استفاده می‌کنم.",
    "لطفاً این لینک را ببینید https://example.com/a/very/long/path",
  ])
    assert.equal(detectLanguage(text), "fa", text);
  for (const text of [
    "Is this really neseccary?",
    "Hello world!",
    "This works.",
    "My favorite color is blue.",
    "I learned the word سلام today and loved it.",
    "",
    "1234",
  ])
    assert.equal(detectLanguage(text), "en", text);
  assert.equal(detectLanguage("سلام دنیا", "en"), "en");
  assert.equal(detectLanguage("Hello world!", "fa"), "fa");
});
