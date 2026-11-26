// The TypeScript port of tinyfix-fa must read text, find candidates and score
// them exactly as the Python engine does (tests/fixtures/tinyfix-golden.json,
// written by tinyfix-fa/scripts/golden.py from the shipped bundle). Most of its
// sentences come from PerSpellData (Romina Oji et al., NSURL 2021, MIT).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cachedScorer, sentenceWindow, judge, modelInputs, findWrongWords, tokenize, inTypedForm, type Scorer } from "../src/wrong-word";
import { withWrongWords } from "../src/lt-engine";
import type { Issue } from "../src/engine";
import { loadLexicon, nodeScorer } from "../scripts/wrong-word-node";

const lexicon = loadLexicon();
const golden: {
  cases: {
    text: string;
    tokens: string[];
    judged: (ReturnType<typeof modelInputs>[number] & {
      best: string;
      kind: string;
      margin: number;
      changes: boolean;
    })[];
  }[];
} = JSON.parse(readFileSync("tests/fixtures/tinyfix-golden.json", "utf8"));
const score = await nodeScorer();

test("tokens match Python, with ranges in the original text", () => {
  for (const { text, tokens } of golden.cases) {
    const found = tokenize(text);
    // Latin words are kept (lowercased) since v3; a v2 fixture shows them as <lat>.
    assert.deepEqual(
      found.map((token, i) => (tokens[i] === "<lat>" && /^[a-z]+$/.test(token.text) ? "<lat>" : token.text)),
      tokens,
      text,
    );
    for (const token of found)
      assert.ok(token.start < token.end && token.end <= text.length, text);
  }
  // A word keeps its marks and tatweel; the range covers them.
  const text = "به کِتـــاب";
  const [, book] = tokenize(text);
  assert.equal(book.text, "کتاب");
  assert.equal(text.slice(book.start, book.end), "کِتـــاب");
});

test("judged words, flags and model inputs match Python exactly", () => {
  for (const { text, tokens, judged } of golden.cases) {
    const rows = modelInputs(lexicon, tokens);
    assert.deepEqual(
      rows,
      judged.map(({ position, rare, inflected, left, right, candidates, kinds }) => ({
        position,
        rare,
        inflected,
        left,
        right,
        candidates,
        kinds,
      })),
      text,
    );
  }
});

test("margins and decisions match the Python engine on the quantized model", async () => {
  let compared = 0;
  let flips = 0;
  for (const { text, tokens, judged } of golden.cases) {
    const results = await judge(lexicon, tokens, score);
    results.forEach((result, i) => {
      const expected = judged[i];
      // Two near-tied candidates can trade places with that drift.
      if (result.best !== expected.best) {
        assert.ok(result.close.includes(expected.best), `${text}: ${result.best} vs ${expected.best}`);
        flips++;
      } else assert.equal(result.kind, expected.kind, text);
      // Dynamic int8 quantization scales activations per batch, so a score
      // moves a little with the rest of the batch (up to 0.15 seen here).
      assert.ok(Math.abs(result.margin - expected.margin) < 0.3, `${text}: ${result.margin} vs ${expected.margin}`);
      assert.equal(result.changes, expected.changes, text);
      compared++;
    });
  }
  assert.ok(compared > 1000);
  assert.ok(flips <= 3, `${flips} near-tie flips`);
});

test("casual verb forms and common words with endings are left alone", async () => {
  for (const text of [
    "بچه‌ها باید زودتر برن خونه و باشن منتظر",
    "امیدوارم اتاقا تمیز باشه و کار پیداس ولی شکلت خوشمزه بود",
  ])
    assert.deepEqual(await findWrongWords(lexicon, text, score), [], text);
});

test("a real word in the wrong place is found, with its original range", async () => {
  const text = "دانشجویان دانشگاه تهـرِن در اعتراض شرکت کردند";
  const [found] = await findWrongWords(lexicon, text, score);
  // The writer's tatweel stays; the letter next to the change loses its vowel.
  assert.equal(found?.replacement, "تهـران");
  assert.equal(found.original, "تهـرِن");
  assert.equal(text.slice(found.offset, found.offset + found.length), "تهـرِن");
});

const issue = (fields: Partial<Issue>): Issue => ({
  id: "x",
  ruleId: "fa-spelling",
  offset: 0,
  length: 0,
  original: "",
  replacements: [],
  message: "",
  shortMessage: "",
  category: "correctness",
  kind: "spelling",
  ...fields,
});

test("a pick on a misspelling becomes its first suggestion, not a second card", () => {
  const text = "دانشگاه تهرن";
  const spelling = issue({ offset: 8, length: 4, original: "تهرن", replacements: ["تهر", "تهران"] });
  const merged = withWrongWords(text, [spelling], [
    { offset: 8, length: 4, original: "تهرن", replacement: "تهران", margin: 12, close: [] },
  ]);
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0].replacements, ["تهران", "تهر"]);
});

test("a near tie keeps the dictionary's first suggestion first", () => {
  const text = "مورد اسابت";
  const spelling = issue({ offset: 5, length: 5, original: "اسابت", replacements: ["اصابت", "ایابت"] });
  const merged = withWrongWords(text, [spelling], [
    { offset: 5, length: 5, original: "اسابت", replacement: "اسارت", margin: 17, close: ["اصابت"] },
  ]);
  assert.deepEqual(merged[0].replacements, ["اصابت", "اسارت", "ایابت"]);
});

test("a misspelt stem before a half-space ending is judged by its stem", async () => {
  const text = "رزمندگان به طور خسمانه‌ای مورد اسابت و حمله قرار گرفتند";
  const found = await findWrongWords(lexicon, text, score);
  const hostile = found.find((word) => word.original === "خسمانه‌ای");
  assert.equal(hostile?.replacement, "خصمانه‌ای");
  assert.ok(found.find((word) => word.original === "اسابت")?.close.includes("اصابت"));
  for (const correct of [
    "به طور دوستانه‌ای صحبت کردیم و کتاب‌های خوبی خریدیم",
    "خانه‌ای در شهر خریدند و دانشجویان کلاس‌هایشان را رفتند",
  ])
    assert.deepEqual(await findWrongWords(lexicon, correct, score), [], correct);
});

test("other rules, the user's dictionary and switched-off correctness win", () => {
  const text = "مردم ابران آمدند";
  const found = [{ offset: 5, length: 5, original: "ابران", replacement: "ایران", margin: 9, close: [] }];
  const register = issue({ ruleId: "fa-register-formal", offset: 5, length: 5, original: "ابران", replacements: ["x"] });
  assert.deepEqual(withWrongWords(text, [register], found), [register]);
  assert.deepEqual(withWrongWords(text, [], found, { dictionary: ["ابران"] }), []);
  // The dictionary entry matches however the word is dressed: marks, tatweel.
  const dressed = "مردم ابـرانِ آمدند";
  const dressedFound = [{ offset: 5, length: 7, original: "ابـرانِ", replacement: "ایـرانِ", margin: 9, close: [] }];
  assert.deepEqual(withWrongWords(dressed, [], dressedFound, { dictionary: ["ابران"] }), []);
  assert.deepEqual(withWrongWords(text, [], found, { categories: { correctness: false } }), []);
  const [card] = withWrongWords(text, [], found);
  assert.equal(card.ruleId, "fa-wrong-word");
  assert.deepEqual(card.replacements, ["ایران"]);
  assert.equal(text.slice(card.offset, card.offset + card.length), card.original);
});

test("half-spaces are read as the model knows words, and put back in picks", async () => {
  const ZWNJ = "‌";
  // The training text had no half-spaces: می‌شد must read as میشد, not as a rare word.
  for (const text of [`و آزم محل حادثه می${ZWNJ}شد`, `کتاب${ZWNJ}ها را به خانه${ZWNJ}ها بردند`])
    assert.ok(
      !(await findWrongWords(lexicon, text, score)).some((word) => word.original.includes(ZWNJ)),
      text,
    );
  assert.equal(inTypedForm(`می${ZWNJ}شد`, "میکشد"), `می${ZWNJ}کشد`);
  assert.equal(inTypedForm(`کتاپ${ZWNJ}ها`, "کتابها"), `کتاب${ZWNJ}ها`);
  assert.equal(inTypedForm("تهرن", "تهران"), "تهران");
});

test("a pick keeps the writer's marks and ۀ outside the changed letters", () => {
  assert.equal(inTypedForm("کِتاپ", "کتاب"), "کِتاب");
  assert.equal(inTypedForm("اِبران", "ایران"), "ایران");
  assert.equal(inTypedForm("خانۀ‌تاریک", "خانهتاریک"), "خانۀ‌تاریک");
  assert.equal(inTypedForm("خانۀ‌تاریک", "خانهباریک"), "خانۀ‌باریک");
  // Deleted letters leave no doubled or dangling joiners.
  assert.equal(inTypedForm("خانه‌ی‌ها", "خانهها"), "خانه‌ها");
  assert.equal(inTypedForm("کتاب‌ها", "کتاب"), "کتاب");
  assert.equal(inTypedForm("می‌رود", "رود"), "رود");
  assert.equal(inTypedForm("بـت", "ب"), "ب");
});

test("whitespace and byte-order marks split text as in Python", () => {
  assert.deepEqual(tokenize("\ufeffسلام دنیا").map((t) => t.text), ["\ufeff", "سلام", "دنیا"]);
  assert.deepEqual(tokenize("سلام\x1cدنیا\x85خوب").map((t) => t.text), ["سلام", "دنیا", "خوب"]);
});

test("the score cache returns every row even when it must evict", async () => {
  const width = 9;
  let calls = 0;
  const score: Scorer = async (rows) => {
    calls++;
    const out = new Float32Array(rows.length * width);
    rows.forEach((row, r) => out.fill(row.candidates[0], r * width, (r + 1) * width));
    return out;
  };
  const row = (id: number) => ({ left: [id], right: [], candidates: [id], kinds: [0] });
  const cached = cachedScorer(score, width, 3);
  assert.equal((await cached([row(1), row(2), row(3), row(4)]))[3 * width], 4);
  const again = await cached([row(1), row(5)]);
  assert.deepEqual([again[0], again[width]], [1, 5]);
  assert.equal(calls, 2);
});

test("the context stops at sentence marks, as tinyfix-fa's sentence_window does", () => {
  // ids: 10 11 . 12 13 [14] 15 . 16 ; "." is 9
  const ids = [10, 11, 9, 12, 13, 14, 15, 9, 16];
  assert.deepEqual(sentenceWindow(ids, 5, 6, 4, new Set([9])), [
    [0, 0, 0, 3, 12, 13],
    [0, 0, 9, 15],
  ]);
  assert.deepEqual(sentenceWindow(ids, 1, 6, 4, new Set([9]))[0], [0, 0, 0, 0, 3, 10]);
  // Without sentence marks (v2) it is the plain window.
  assert.deepEqual(sentenceWindow(ids, 5, 4, 2, new Set()), [
    [11, 9, 12, 13],
    [9, 15],
  ]);
});
