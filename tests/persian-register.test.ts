import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  detectPersianRegister,
  persianRegisterIssues,
} from "../src/persian-register";
import { persianIssues } from "../src/persian";
import {
  createPersianSpeller,
  persianSpellingIssues,
} from "../src/persian-spelling";

const ZWNJ = "‌";
const fixes = (text: string, mode: "auto" | "formal" | "casual") =>
  persianRegisterIssues(text, { persianRegister: mode }).map((issue) => [
    issue.original,
    issue.replacements[0],
  ]);

test("detects formal and colloquial Persian", () => {
  for (const text of [
    "می‌خوام برم خونه.",
    "اون دیگه نمیاد.",
    "آره، یه کم دیر شد.",
    "نمیدونم چیه.",
  ])
    assert.equal(detectPersianRegister(text), "casual", text);
  for (const text of [
    "می‌خواهم به خانه بروم.",
    "این کتاب بسیار خوب است.",
    "او دیگر نمی‌آید.",
    "سلام",
    "",
  ])
    assert.equal(detectPersianRegister(text), "formal", text);
});

test("formal mode offers the formal form of colloquial words", () => {
  assert.deepEqual(fixes("می‌خوام برم خونه", "formal"), [
    [`می${ZWNJ}خوام`, `می${ZWNJ}خواهم`],
    ["برم", "بروم"],
    ["خونه", "خانه"],
  ]);
  assert.deepEqual(fixes("نمیدونم چیه", "formal"), [
    ["نمیدونم", `نمی${ZWNJ}دانم`],
    ["چیه", "چیست"],
  ]);
  assert.deepEqual(fixes("اون فردا میاد", "formal"), [
    ["اون", "آن"],
    ["میاد", `می${ZWNJ}آید`],
  ]);
  // A می prefix written apart from its verb is one colloquial word.
  assert.deepEqual(fixes("من می خوام", "formal"), [
    ["می خوام", `می${ZWNJ}خواهم`],
  ]);
  const [issue] = persianRegisterIssues("خونه", { persianRegister: "formal" });
  assert.equal(issue.category, "delivery");
  assert.equal(issue.kind, "style");
});

test("casual mode accepts colloquial words and fixes only their spelling", () => {
  assert.deepEqual(fixes(`می${ZWNJ}خوام برم خونه`, "casual"), []);
  assert.deepEqual(fixes("اون دیگه میاد", "casual"), []);
  assert.deepEqual(fixes("میخوام", "casual"), [["میخوام", `می${ZWNJ}خوام`]]);
  assert.deepEqual(fixes("نمی دونم", "casual"), [
    ["نمی دونم", `نمی${ZWNJ}دونم`],
  ]);
});

test("automatic mode follows the text: casual text is left alone, stray casual words in formal text are flagged", () => {
  assert.deepEqual(fixes(`می${ZWNJ}خوام برم خونه`, "auto"), []);
  assert.deepEqual(
    fixes(`این گزارش آماده است و فردا به خونه می${ZWNJ}رود.`, "auto"),
    [["خونه", "خانه"]],
  );
  const [issue] = persianRegisterIssues(
    "این گزارش آماده است و فردا به خونه می‌رود.",
  );
  assert.match(issue.message, /بیشتر این متن رسمی است/);
});

test("formal words that look colloquial are never flagged", () => {
  for (const text of [
    "بره در دشت می‌چرخد.",
    "بیان این مطلب دشوار است.",
    "حرف نون",
    "در میان جمع",
    "او به برن رفت.",
    "می‌خواهم به خانه بروم.",
  ])
    assert.deepEqual(fixes(text, "formal"), [], text);
});

test("personal words and categories turn register suggestions off", () => {
  assert.deepEqual(
    persianRegisterIssues("خونه", {
      persianRegister: "formal",
      dictionary: ["خونه"],
    }),
    [],
  );
  assert.deepEqual(
    persianRegisterIssues("خونه", {
      persianRegister: "formal",
      categories: { delivery: false },
    }),
    [],
  );
});

test("colloquial words are not misspellings, and register wins over the half-space rule", () => {
  const speller = createPersianSpeller({
    aff: readFileSync("node_modules/dictionary-fa/index.aff", "utf8"),
    dic: readFileSync("node_modules/dictionary-fa/index.dic", "utf8"),
  });
  const text = `می${ZWNJ}خوام برم خونه`;
  const casual = persianIssues(
    text,
    [],
    { persianRegister: "casual" },
    persianSpellingIssues(text, speller, {}, "casual"),
  );
  assert.deepEqual(casual, []);
  const formal = persianIssues("من می خوام", [], { persianRegister: "formal" });
  assert.deepEqual(
    formal.map((issue) => [issue.ruleId, issue.replacements[0]]),
    [["fa-register-formal", `می${ZWNJ}خواهم`]],
  );
});

test("casual verbs from every stem, person and prefix are verbs, not typos", () => {
  for (const sentence of [
    "اگه بتونن حتماً میان.",
    "اگه بدونن ناراحت می‌شن.",
    "بذارش رو میز.",
    "بیارش اینجا.",
    "نذاشتم بره.",
    "مترو خیلی شلوغ بود، نتونستم بشینم.",
    "کلیدم کجاس؟",
    "مرسی که اومدی.",
    "این کتابو واسم بیار.",
    "نمی‌دونم چی بگم.",
  ])
    assert.deepEqual(fixes(sentence, "casual"), [], sentence);
  assert.deepEqual(fixes("باید زودتر آماده بشن.", "formal"), [
    ["بشن", "بشوند"],
  ]);
  assert.deepEqual(fixes("اگر بتونین زودتر بیایید.", "formal"), [
    ["بتونین", "بتوانید"],
  ]);
  assert.deepEqual(fixes("بره در دشت می‌چرخد.", "formal"), []);
});

test("casual «است», contractions and pronoun forms are accepted in casual text", () => {
  for (const sentence of [
    "هر جا باشین، میایم دنبالتون.",
    "بهمون خبر بده وقتی رسیدی.",
    "نمی‌دونم چرا اینترنت انقدر کنده امروز.",
    "تو که می‌دونی من چقدر کار دارم.",
    "رئیسم گفت جلسه رو بندازیم برای شنبه.",
  ])
    assert.deepEqual(fixes(sentence, "auto"), [], sentence);
});
