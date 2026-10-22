import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  normalizePersian,
  persianIssues,
  persianRuleIssues,
} from "../src/persian";
import {
  createPersianSpeller,
  persianSpellingIssues,
} from "../src/persian-spelling";

const ZWNJ = "‌";
const apply = (
  text: string,
  issue: { offset: number; length: number; replacements: string[] },
) =>
  text.slice(0, issue.offset) +
  issue.replacements[0] +
  text.slice(issue.offset + issue.length);

test("normalization replaces Arabic letters without moving any span", () => {
  const text = "😀 اين كتاب و حتى خيلي";
  const normalized = normalizePersian(text);
  assert.equal(normalized, "😀 این کتاب و حتی خیلی");
  assert.equal(normalized.length, text.length);
  assert.equal(
    Buffer.byteLength(normalized, "utf8"),
    Buffer.byteLength(text, "utf8"),
  );
});

test("Arabic letters are reported per word, honoring personal words and categories", () => {
  const text = "😀 اين كتاب";
  const issues = persianRuleIssues(text);
  assert.deepEqual(
    issues.map((issue) => [
      issue.original,
      issue.replacements[0],
      issue.offset,
    ]),
    [
      ["اين", "این", 3],
      ["كتاب", "کتاب", 7],
    ],
  );
  assert.deepEqual(
    persianRuleIssues(text, { dictionary: ["اين", "كتاب"] }),
    [],
  );
  assert.deepEqual(
    persianRuleIssues(text, { categories: { correctness: false } }),
    [],
  );
});

test("continuous prefix and plural suffixes take a half-space", () => {
  for (const [text, fixed] of [
    ["من می خواهم بروم", `من می${ZWNJ}خواهم بروم`],
    ["او نمی داند", `او نمی${ZWNJ}داند`],
    ["کتاب ها را آوردم", `کتاب${ZWNJ}ها را آوردم`],
    ["دوستان های من", `دوستان${ZWNJ}های من`],
    ["بزرگ ترین شهر", `بزرگ${ZWNJ}ترین شهر`],
  ]) {
    const issues = persianRuleIssues(text);
    assert.equal(issues.length, 1, text);
    assert.equal(apply(text, issues[0]), fixed);
  }
});

test("correct Persian, code and look-alike words are left alone", () => {
  for (const text of [
    `من می${ZWNJ}خواهم بروم.`,
    `کتاب${ZWNJ}ها را آوردم.`,
    "میز و میوه و میدان",
    "هامون و هادی آمدند",
    "لباس تر شد",
    "۱۰ ها",
    "کتاب، ها",
    "`می خواهم` در کد",
    "Hello world",
  ])
    assert.deepEqual(persianRuleIssues(text), [], text);
});

test("rules win over overlapping engine matches and keep exact spans", () => {
  const text = "من می خواهم";
  const raw = [
    {
      offset: 2,
      length: 2,
      message: "engine",
      rule: { id: "SOME_RULE" },
      replacements: [{ value: "x" }],
    },
  ];
  const issues = persianIssues(text, raw);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].ruleId, "fa-zwnj-mi");
});

test("dictionary spelling finds typos, accepts half-space compounds and personal words", () => {
  const speller = createPersianSpeller({
    aff: readFileSync("node_modules/dictionary-fa/index.aff", "utf8"),
    dic: readFileSync("node_modules/dictionary-fa/index.dic", "utf8"),
  });
  const text = "😀 من دیروز به بازارر رفتم و کتاب‌ها را خریدم.";
  const issues = persianSpellingIssues(text, speller);
  assert.deepEqual(
    issues.map((issue) => issue.original),
    ["بازارر"],
  );
  assert.equal(issues[0].replacements[0], "بازار");
  assert.equal(apply(text, issues[0]), text.replace("بازارر", "بازار"));
  assert.deepEqual(
    persianSpellingIssues(text, speller, { dictionary: ["بازارر"] }),
    [],
  );
  // Arabic letters are left to the dedicated rule.
  assert.deepEqual(persianSpellingIssues("خيلي خوب", speller), []);
  // Short vowels and tatweel stay inside the word they decorate.
  assert.deepEqual(persianSpellingIssues("کِتاب", speller), []);
  assert.deepEqual(persianSpellingIssues("کتـاب", speller), []);
  const marked = persianSpellingIssues("کِتابب خوب", speller);
  assert.deepEqual(
    marked.map((issue) => [issue.original, issue.offset]),
    [["کِتابب", 0]],
  );
  assert.equal(marked[0].replacements[0], "کتاب");
});
