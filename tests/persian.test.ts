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
  // A word written with vowel marks inside is deliberate; leave it alone.
  assert.deepEqual(persianSpellingIssues("کِتابب خوب", speller), []);
  const typo = persianSpellingIssues("کتابب خوب", speller);
  assert.deepEqual(
    typo.map((issue) => [issue.original, issue.offset]),
    [["کتابب", 0]],
  );
  assert.equal(typo[0].replacements[0], "کتاب");
});

test("valid Persian forms the dictionary does not list are accepted", () => {
  const speller = createPersianSpeller({
    aff: readFileSync("node_modules/dictionary-fa/index.aff", "utf8"),
    dic: readFileSync("node_modules/dictionary-fa/index.dic", "utf8"),
  });
  for (const word of [
    `میلیون${ZWNJ}ها`,
    "مردمانش",
    `اساسی${ZWNJ}ترین`,
    "کدنویسی",
    `بزرگ${ZWNJ}رایانه${ZWNJ}ها`,
    "یکدیگرند",
    "نتیجۀ",
    `ضرب${ZWNJ}المثل${ZWNJ}ها`,
    "میزها",
  ])
    assert.equal(speller.analyze(word).kind, "known", word);
});

test("common Persian mistakes get the right first suggestion", () => {
  const speller = createPersianSpeller({
    aff: readFileSync("node_modules/dictionary-fa/index.aff", "utf8"),
    dic: readFileSync("node_modules/dictionary-fa/index.dic", "utf8"),
  });
  const first = (word: string) => {
    const analysis = speller.analyze(word);
    return analysis.kind === "typo"
      ? analysis.suggestions[0]
      : analysis.kind === "half-space" || analysis.kind === "space"
        ? analysis.fix
        : analysis.kind;
  };
  for (const [wrong, right] of [
    ["میخواهم", `می${ZWNJ}خواهم`],
    ["نمیداند", `نمی${ZWNJ}داند`],
    ["درمورد", "در مورد"],
    ["براساس", "بر اساس"],
    ["ویا", "و یا"],
    ["کتاپ", "کتاب"],
    ["بزرک", "بزرگ"],
    ["تهرن", "تهران"],
    ["امرز", "امروز"],
    ["خانواد", "خانواده"],
    ["کامپیتر", "کامپیوتر"],
    ["مدرسع", "مدرسه"],
    ["کتابب", "کتاب"],
  ])
    assert.equal(first(wrong), right, wrong);
});

test("names and quoted forms stay quiet; colloquial words need casual text", () => {
  const speller = createPersianSpeller({
    aff: readFileSync("node_modules/dictionary-fa/index.aff", "utf8"),
    dic: readFileSync("node_modules/dictionary-fa/index.dic", "utf8"),
  });
  const flags = (text: string, register: "formal" | "casual" = "formal") =>
    persianSpellingIssues(text, speller, {}, register).map((i) => i.original);
  // A repeated unknown word is a name; so is one followed by its Latin spelling.
  assert.deepEqual(flags("ساکر محبوب است. ساکر در آمریکا بازی می‌شود."), []);
  assert.deepEqual(flags("شبکهٔ آرپانت (ARPANET) نخستین شبکه بود."), []);
  // Vowel-marked words, spelled-out letters and suffixes after a tatweel.
  assert.deepEqual(flags("لِسانُ الغیب و اف‌تی‌پی و پسوند ـیگ"), []);
  // Colloquial forms: accepted in casual text, formal fix in formal text,
  // and weak guesses (attached و) never flagged in formal text.
  assert.deepEqual(flags("اگه بارون بیاد", "casual"), []);
  assert.deepEqual(flags("فردا بارون می‌آید."), ["بارون"]);
  assert.deepEqual(flags("در شهر لکنو جشن می‌گیرند."), []);
});

test("engine rules that misfire on Persian are dropped", () => {
  const text = `معنی شبکه شبکه${ZWNJ}ها است.`;
  const start = text.indexOf("شبکه");
  assert.deepEqual(
    persianIssues(text, [
      {
        offset: start,
        length: 9,
        rule: { id: "PERSIAN_WORD_REPEAT_RULE" },
        replacements: [{ value: "شبکه" }],
      },
      {
        offset: 0,
        length: 4,
        rule: { id: "PERSIAN_WORD_REPEAT_BEGINNING_RULE" },
        replacements: [{ value: "" }],
      },
      // The ezafe suggestion (شبکۀ شبکه‌ها) is another rule's, not checked here.
    ]).filter((issue) => issue.ruleId !== "fa-ezafe"),
    [],
  );
});

test("English sentences and English words keep the engine's hands off", () => {
  const raw = (text: string, value: string, id: string) => {
    const offset = text.indexOf(value);
    return {
      offset,
      length: value.length,
      rule: { id },
      replacements: [{ value: "؟" }],
    };
  };
  const english = "Is this really necessary? Or not";
  assert.deepEqual(
    persianIssues(english, [raw(english, "?", "ReplaceEnglishMarks")]),
    [],
  );
  const repeated = "I had had enough.";
  assert.deepEqual(
    persianIssues(repeated, [
      raw(repeated, "had had", "PERSIAN_WORD_REPEAT_RULE"),
    ]),
    [],
  );
  // A Persian question still gets its Persian question mark.
  const persian = "حالت خوبه ?";
  assert.equal(
    persianIssues(persian, [raw(persian, "?", "ReplaceEnglishMarks")])[0]
      .replacements[0],
    "؟",
  );
});

test("cards name look-alike letters a fix swaps", async () => {
  const { lookalikeChange } = await import("../src/lookalike");
  assert.deepEqual(lookalikeChange("اين", "این"), {
    from: ["arabicYeh"],
    to: ["persianYeh"],
  });
  assert.deepEqual(lookalikeChange("می خواستم", "می‌خواستم"), {
    from: ["space"],
    to: ["zwnj"],
  });
  assert.equal(lookalikeChange("اسلا", "اصلا"), null);
});
