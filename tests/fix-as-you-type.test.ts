import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import type { Issue } from "../src/engine";
import {
  fixesToMake,
  followTyping,
  madeFixCards,
} from "../src/fix-as-you-type";
import { createLtChecker } from "../src/lt-engine";
import { loadWrongWords } from "../scripts/wrong-word-node";

const issue = (offset: number, original: string, fix: string): Issue => ({
  id: `x:${offset}`,
  ruleId: "fa-spelling",
  offset,
  length: original.length,
  original,
  replacements: [fix],
  message: "",
  shortMessage: "",
  category: "correctness",
  kind: "spelling",
  autoFix: true,
});

test("typing continues a stretch; paste, undo and typing elsewhere end it", () => {
  let span = followTyping(null, "insertText", 10, 11);
  assert.deepEqual(span, { from: 10, to: 11 });
  span = followTyping(span, "insertText", 11, 12);
  assert.deepEqual(span, { from: 10, to: 12 });
  span = followTyping(span, "deleteContentBackward", 12, 11);
  assert.deepEqual(span, { from: 10, to: 11 });
  assert.deepEqual(followTyping(span, "insertText", 3, 4), { from: 3, to: 4 });
  for (const type of ["insertFromPaste", "historyUndo", "insertFromDrop"])
    assert.equal(followTyping(span, type, 11, 20), null, type);
  // Typing over a selection starts a new stretch.
  assert.equal(followTyping(span, "insertText", null, 12), null);
});

test("only words typed and then finished are fixed, last first", () => {
  const text = "من به بازارر رفتم و کتابب خریدم";
  const issues = [
    issue(text.indexOf("بازارر"), "بازارر", "بازار"),
    issue(text.indexOf("کتابب"), "کتابب", "کتاب"),
  ];
  const all = { from: 0, to: text.length };
  // The caret is still in کتابب: only بازارر is finished.
  const inWord = text.indexOf("کتابب") + 3;
  assert.deepEqual(
    fixesToMake(text, issues, { from: 0, to: inWord }, inWord, new Set()).map(
      (i) => i.original,
    ),
    ["بازارر"],
  );
  assert.deepEqual(
    fixesToMake(text, issues, all, text.length, new Set()).map(
      (i) => i.original,
    ),
    ["کتابب", "بازارر"],
  );
  // Text that was there before the writer started typing is left alone.
  const after = text.indexOf("رفتم");
  assert.deepEqual(
    fixesToMake(
      text,
      issues,
      { from: after, to: text.length },
      text.length,
      new Set(),
    ).map((i) => i.original),
    ["کتابب"],
  );
  // A word changed back is not fixed again; cards that are not sure never are.
  assert.deepEqual(
    fixesToMake(text, issues, all, text.length, new Set(["بازارر", "کتابب"])),
    [],
  );
  assert.deepEqual(
    fixesToMake(
      text,
      issues.map(({ autoFix: _, ...card }) => card),
      all,
      text.length,
      new Set(),
    ),
    [],
  );
  // Nothing without typing, or with a selection.
  assert.deepEqual(fixesToMake(text, issues, null, text.length, new Set()), []);
  assert.deepEqual(fixesToMake(text, issues, all, null, new Set()), []);
});

test("a fix stays offered back while it is in place", () => {
  const made = [{ offset: 6, original: "بازارر", replacement: "بازار" }];
  const [card] = madeFixCards("من به بازار رفتم", made);
  assert.equal(card.original, "بازار");
  assert.deepEqual(card.replacements, ["بازارر"]);
  assert.deepEqual(
    madeFixCards("من به بازارها رفتم", [{ ...made[0], offset: 30 }]),
    [],
  );
});

test("sure fixes need the context model's agreement; casual and borrowed words never are", async () => {
  const [wasmFile, persianPack, aff, dic] = await Promise.all([
    readFile("node_modules/lingotweaker-wasm/web/lt_wasm_bg.wasm"),
    readFile("node_modules/lingotweaker-data-fa/packs/fa.pack.gz"),
    readFile("node_modules/dictionary-fa/index.aff", "utf8"),
    readFile("node_modules/dictionary-fa/index.dic", "utf8"),
  ]);
  const assets = async () => ({
    wasm: Uint8Array.from(wasmFile).buffer,
    pack: gunzipSync(persianPack),
    dictionary: { aff, dic },
  });
  /** Sure fixes, once the context model has answered (the pages ask again
   * while it is still loading). */
  const sure = async (
    checker: ReturnType<typeof createLtChecker>,
    text: string,
    persianRegister: "auto" | "casual" = "auto",
  ) => {
    let result;
    do result = await checker.checkWithStatus(text, { persianRegister });
    while (result.pending);
    return result.issues
      .filter((i) => i.autoFix)
      .map((i) => [i.original, i.replacements[0]]);
  };
  const withModel = createLtChecker("fa", assets, loadWrongWords);
  assert.deepEqual(
    await sure(withModel, "ابنکه گفتی درست است. آنحا خیلی شلوغ بود."),
    [
      ["ابنکه", "اینکه"],
      ["آنحا", "آنها"],
    ],
  );
  // The dictionary's guess alone is not enough (بازارر is still a card).
  assert.deepEqual(
    await sure(withModel, "من دیروز به بازارر رفتم و یک کتابب خریدم."),
    [],
  );
  // Letters and half-spaces.
  assert.deepEqual(await sure(withModel, "اين كتاب را ميخواهم."), [
    ["اين", "این"],
    ["كتاب", "کتاب"],
    ["ميخواهم", "میخواهم"],
  ]);
  for (const text of [
    "ایول. این روزا دارم یه اپی درست می‌کنم. اسپیچ تو تکس هم داره.",
    "نمی‌دونم کجا باشن، معلوم نیست چقدر طول می‌کشه.",
  ])
    assert.deepEqual(await sure(withModel, text, "casual"), [], text);
  // Names and words the context model has no opinion on stay cards.
  assert.deepEqual(
    await sure(withModel, "ریناتو کارلوس مارتینز جونیور در برزیل به دنیا آمد."),
    [],
  );
  // Half-spaces: only after «می» before a sure verb, and before written
  // plural endings. Names, loanwords, «می» as wine, «نمی» as moisture and
  // the casual particle «ها» stay cards.
  const ZWNJ = "‌";
  assert.deepEqual(
    await sure(withModel, "من این را میخواهم و می خواهم. کتاب های بزرگ ترین."),
    [
      ["میخواهم", `می${ZWNJ}خواهم`],
      ["می خواهم", `می${ZWNJ}خواهم`],
      ["کتاب های", `کتاب${ZWNJ}های`],
      ["بزرگ ترین", `بزرگ${ZWNJ}ترین`],
    ],
  );
  for (const text of [
    "امروز میکاپ کردم و رفتم بیرون.",
    "سگ من میلو اسم دارد.",
    "ساقی می بیاور که عمر کوتاه است.",
    "یه کم نمی از بارون مونده.",
    "مواظب باش ها!",
    "دیگه نمیام ها.",
  ])
    assert.deepEqual(await sure(withModel, text), [], text);
  // A word in the writer's dictionary is never changed.
  assert.deepEqual(
    (
      await withModel.check("اين را ميخواهم.", { dictionary: ["ميخواهم"] })
    ).filter((i) => i.autoFix && i.original === "ميخواهم"),
    [],
  );
  // Without the context model, no typo is sure.
  const alone = createLtChecker("fa", assets);
  assert.deepEqual(
    await sure(alone, "ابنکه گفتی درست است. آنحا خیلی شلوغ بود."),
    [],
  );
});
