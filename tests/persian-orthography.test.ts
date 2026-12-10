import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createLtChecker } from "../src/lt-engine";
import { ezafeIssues, ezafeReplacements } from "../src/persian-ezafe";
import { detectPersianRegister } from "../src/persian-register";
import { tanvinIssues, withTanvin } from "../src/persian-tanvin";
import { loadWrongWords } from "../scripts/wrong-word-node";

const ZWNJ = "‌";

test("tanvin: a closed list, formal text only", () => {
  assert.equal(withTanvin("لطفا"), "لطفاً");
  assert.equal(withTanvin("حتما"), "حتماً");
  // Another word when written plain, or already marked.
  for (const word of ["جدا", "اسما", "دنیا", "ما", "لطفاً", "ناچارا"])
    assert.equal(withTanvin(word), undefined, word);
  const formal = "لطفا این نامه را برسانید و حتما جواب بدهید.";
  assert.deepEqual(
    tanvinIssues(formal, "formal").map((i) => [i.original, i.replacements[0], !!i.autoFix]),
    [
      ["لطفا", "لطفاً", false],
      ["حتما", "حتماً", false],
    ],
  );
  assert.deepEqual(tanvinIssues(formal, "casual"), []);
  assert.deepEqual(tanvinIssues(formal, "formal", { dictionary: ["لطفا"] }).length, 1);
});

test("ezafe: the writer's own spelling comes first", () => {
  assert.deepEqual(ezafeReplacements("درباره"), ["دربارۀ", `درباره${ZWNJ}ی`]);
  assert.deepEqual(ezafeReplacements("درباره", `نامه${ZWNJ}ی او را خواندم.`), [
    `درباره${ZWNJ}ی`,
    "دربارۀ",
  ]);
  assert.deepEqual(ezafeReplacements("درباره", "خانهٔ ما"), ["دربارهٔ", `درباره${ZWNJ}ی`]);
  const text = "ما درباره این موضوع صحبت کردیم.";
  assert.deepEqual(
    ezafeIssues(text, "formal").map((i) => [i.original, i.replacements[0], !!i.autoFix]),
    [["درباره", "دربارۀ", false]],
  );
  assert.deepEqual(ezafeIssues(text, "casual"), []);
  // Not before a verb, not at the end of a line, never on a marked ezafe.
  for (const clean of [
    "این مقاله را خواندم.",
    "او به مدرسه رفت.",
    "دربارۀ این موضوع صحبت کردیم.",
    "ما درباره\nاین موضوع صحبت کردیم.",
  ])
    assert.deepEqual(ezafeIssues(clean, "formal"), [], clean);
});

test("whole checker: new cards, casual half-spaces fixed as typed, fixes pass a second check", async () => {
  const [wasmFile, persianPack, aff, dic] = await Promise.all([
    readFile("node_modules/lingotweaker-wasm/web/lt_wasm_bg.wasm"),
    readFile("node_modules/lingotweaker-data-fa/packs/fa.pack.gz"),
    readFile("node_modules/dictionary-fa/index.aff", "utf8"),
    readFile("node_modules/dictionary-fa/index.dic", "utf8"),
  ]);
  const checker = createLtChecker(
    "fa",
    async () => ({
      wasm: Uint8Array.from(wasmFile).buffer,
      pack: gunzipSync(persianPack),
      dictionary: { aff, dic },
    }),
    loadWrongWords,
  );
  const check = async (text: string) => {
    let result;
    do result = await checker.checkWithStatus(text, { persianRegister: "auto" });
    while (result.pending);
    return result.issues.map((i) => [i.ruleId, i.original, i.replacements[0], !!i.autoFix]);
  };
  assert.deepEqual(await check("لطفا این نامه را به مدیر شرکت برسانید."), [
    ["fa-tanvin", "لطفا", "لطفاً", false],
  ]);
  assert.deepEqual(await check("ما درباره این موضوع صحبت کردیم."), [
    ["fa-ezafe", "درباره", "دربارۀ", false],
  ]);
  // Accepted fixes are not flagged again.
  for (const fixed of [
    "لطفاً این نامه را به مدیر شرکت برسانید.",
    "ما دربارۀ این موضوع صحبت کردیم.",
    "ما دربارهٔ این موضوع صحبت کردیم.",
    `ما درباره${ZWNJ}ی این موضوع صحبت کردیم.`,
  ])
    assert.deepEqual(await check(fixed), [], fixed);
  // Casual half-spaces are fixed as typed.
  assert.deepEqual(await check("بچه ها رو بردم پارک و دیر برمیگردن."), [
    ["fa-zwnj-suffix", "بچه ها", `بچه${ZWNJ}ها`, true],
    ["fa-half-space", "برمیگردن", `برمی${ZWNJ}گردن`, true],
  ]);
  // In formal text «ها» is no particle: a plural before any word.
  assert.deepEqual(await check("بچه ها به مدرسه رفتند."), [
    ["fa-zwnj-suffix", "بچه ها", `بچه${ZWNJ}ها`, true],
  ]);
  assert.deepEqual(await check("بچه‌ها میگردن دنبال توپ، میخوام برم."), [
    ["fa-half-space", "میگردن", `می${ZWNJ}گردن`, true],
    ["fa-register-casual", "میخوام", `می${ZWNJ}خوام`, true],
  ]);
  // «می خوانم» written apart is the formal verb, not a casual one (the
  // register rules ask the dictionary, loaded by the first check).
  assert.equal(
    detectPersianRegister("من این کتاب را میخواهم و فردا می خوانم."),
    "formal",
  );
  assert.deepEqual(await check("من این کتاب را میخواهم و فردا می خوانم."), [
    ["fa-half-space", "میخواهم", `می${ZWNJ}خواهم`, true],
    ["fa-zwnj-mi", "می خوانم", `می${ZWNJ}خوانم`, true],
  ]);
  // The casual particle «ها» stays a card.
  for (const text of [
    "مواظب باش ها!",
    "دیگه نمیام ها.",
    "خیلی خوبه ها ولی دیره.",
    "مرسی ها خیلی لطف کردی.",
    "زود ها بیا خونه.",
    "حالا ها نرو بمون.",
    "بیا ها بریم.",
    "برو ها دیگه.",
    "بخور ها سرد میشه.",
    "نرو ها خطرناکه.",
    "آره دیگه ها رفتیم خونه.",
    "دیروز ها رفتیم سینما.",
    "تو ها که میدونی.",
    "من ها که گفتم.",
    "عجب ها که اینطوریه.",
    "مثلا ها و اینا.",
    "خدایا ها شکرت.",
    "عزیزم ها مواظب باش سرده.",
    "داداش ها خیلی قشنگه.",
  ])
    assert.ok(
      (await check(text)).every(([rule, , , auto]) => rule !== "fa-zwnj-suffix" || !auto),
      text,
    );
  // A half-space the writer put in is never taken out (the casual lexicon
  // writes some forms without one).
  for (const text of [
    `فردا کتابو می${ZWNJ}ذارم رو میزت.`,
    `اگه بیای نمی${ZWNJ}ذارم بری.`,
    `اون${ZWNJ}ها رو دیدم دیروز.`,
    `این${ZWNJ}جوری که نمیشه بابا.`,
    `اون${ZWNJ}جا خیلی شلوغه.`,
  ])
    assert.ok(
      (await check(text)).every(
        ([rule, original, fix]) =>
          rule !== "fa-register-casual" ||
          String(fix).split(ZWNJ).length > String(original).split(ZWNJ).length,
      ),
      text,
    );
  // Words that start with «می» and end in a casual ending, but are nouns or
  // names: never read as a verb.
  for (const text of [
    "میمنه و میسره سپاه آماده بودند.",
    "سردردم میگرنه، باید برم دکتر.",
    "اینجا میدانه، نه خیابون.",
  ])
    assert.ok(
      (await check(text)).every(([, , , auto]) => !auto),
      text,
    );
  // No ezafe on a pronounced «ه» (راهِ), before a light verb or the copula,
  // or on a misspelling, which keeps its spelling card.
  for (const text of [
    "او به پایگاه اصلی بازگشت.",
    "او در ماه دوم بازگشت.",
    "اعضای گروه نظارت آمدند.",
    "ما ادامه دادیم و رفتیم.",
    "ما نتیجه گرفتیم که درست است.",
    "ما اجازه دادیم که بروند.",
  ])
    assert.ok(
      (await check(text)).every(([rule]) => rule !== "fa-ezafe"),
      text,
    );
  const misspelled = await check("خانوده من در تهران زندگی می‌کند.");
  assert.ok(misspelled.every(([rule]) => rule !== "fa-ezafe"), String(misspelled));
  // A tanvin fix is not undone by another card; plurals spelled like a
  // tanvin word are left alone.
  for (const text of [
    "تبعاً این موضوع درست است.",
    "رأساً این موضوع درست است.",
    "عرفا و حکما معتقدند که عشق اصل است.",
    "عقلا گفته‌اند صبر کن.",
  ])
    assert.deepEqual(await check(text), [], text);
  // A casual form the dictionary also knows stays a card (نمیری: "may you
  // not die"), and vowel marks the writer typed are never dropped.
  for (const text of ["خدا کنه هیچوقت نمیری عزیزم.", "من میدونَم که میای."])
    assert.ok(
      (await check(text)).every(([rule, , , auto]) => rule !== "fa-register-casual" || !auto),
      text,
    );
  // Nouns spelled like a verb stem, and half-spaced compounds, keep their card.
  for (const [text, word] of [
    ["او در حوزه رسانه کار می‌کند.", "حوزه"],
    [`این کار به${ZWNJ}وسیله دولت انجام شد.`, `به${ZWNJ}وسیله`],
  ])
    assert.ok(
      (await check(text)).some(([rule, original]) => rule === "fa-ezafe" && original === word),
      text,
    );
});
