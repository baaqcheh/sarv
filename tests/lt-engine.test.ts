import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createLtChecker } from "../src/lt-engine";

test("Persian remains usable after concurrent cold starts, including after a failed initialization", async () => {
  const [wasmFile, persianPack, aff, dic] = await Promise.all([
    readFile("node_modules/lingotweaker-wasm/web/lt_wasm_bg.wasm"),
    readFile("node_modules/lingotweaker-data-fa/packs/fa.pack.gz"),
    readFile("node_modules/dictionary-fa/index.aff", "utf8"),
    readFile("node_modules/dictionary-fa/index.dic", "utf8"),
  ]);
  const wasm = Uint8Array.from(wasmFile).buffer;
  const pack = gunzipSync(persianPack);
  let loads = 0;
  const persian = createLtChecker("fa", async () => ({
    wasm: loads++ === 0 ? new ArrayBuffer(0) : wasm,
    pack,
    dictionary: { aff, dic },
  }));
  const text = "😀 من دیروز به بازارر رفتم. چطوری ?";

  await assert.rejects(persian.check(text), WebAssembly.CompileError);
  for (let repeat = 0; repeat < 3; repeat++) {
    const issues = await persian.check(text);
    const spelling = issues.find((issue) => issue.original === "بازارر");
    assert(spelling, JSON.stringify(issues));
    assert.equal(spelling.replacements[0], "بازار");
    assert.equal(text.slice(spelling.offset, spelling.offset + 6), "بازارر");
    // The engine's own rules still run, with UTF-8 spans converted to UTF-16.
    const mark = issues.find((issue) => issue.replacements.includes("؟"));
    assert(mark, JSON.stringify(issues));
    assert.equal(text.slice(mark.offset, mark.offset + mark.length), "?");
  }
  // Arabic letters are reported once, by Vira's rule, not as a misspelling.
  const arabic = await persian.check("اين كتاب خيلي خوب است");
  assert.deepEqual(
    arabic.map((issue) => [
      issue.ruleId,
      issue.original,
      issue.replacements[0],
    ]),
    [
      ["fa-arabic-letters", "اين", "این"],
      ["fa-arabic-letters", "كتاب", "کتاب"],
      ["fa-arabic-letters", "خيلي", "خیلی"],
    ],
  );
  assert.deepEqual(await persian.check("این کتاب خیلی خوب است."), []);
});

test("English words in Persian text, in either alphabet, are left as written", async () => {
  const [wasmFile, persianPack, aff, dic] = await Promise.all([
    readFile("node_modules/lingotweaker-wasm/web/lt_wasm_bg.wasm"),
    readFile("node_modules/lingotweaker-data-fa/packs/fa.pack.gz"),
    readFile("node_modules/dictionary-fa/index.aff", "utf8"),
    readFile("node_modules/dictionary-fa/index.dic", "utf8"),
  ]);
  const checker = createLtChecker("fa", async () => ({
    wasm: Uint8Array.from(wasmFile).buffer,
    pack: gunzipSync(persianPack),
    dictionary: { aff, dic },
  }));
  const ZWNJ = "‌";
  const fixes = async (
    text: string,
    persianRegister: "auto" | "formal" | "casual",
  ) =>
    (await checker.check(text, { persianRegister })).map((issue) => [
      issue.original,
      issue.replacements[0],
    ]);
  for (const text of ["من نمیتونم login شم", `من نمیتونم لاگ${ZWNJ}این شم`]) {
    for (const register of ["auto", "casual"] as const)
      assert.deepEqual(
        await fixes(text, register),
        [["نمیتونم", `نمی${ZWNJ}تونم`]],
        `${register}: ${text}`,
      );
    assert.deepEqual(
      await fixes(text, "formal"),
      [
        ["نمیتونم", `نمی${ZWNJ}توانم`],
        ["شم", "شوم"],
      ],
      `formal: ${text}`,
    );
  }
  // A sentence-final kasreh is a casual "is"; mid-sentence it is an ezafe.
  // Same-sound letters (س/ص) are the likeliest fix.
  const kasreh = "چقد قشنگِ. این اسلا قابل قبول نیست.";
  assert.deepEqual(await fixes(kasreh, "auto"), [
    ["قشنگِ", "قشنگه"],
    ["اسلا", "اصلا"],
  ]);
  assert.deepEqual(await fixes(kasreh, "formal"), [
    ["چقد", "چقدر"],
    ["قشنگِ", "قشنگ است"],
    ["اسلا", "اصلا"],
  ]);
  assert.deepEqual(await fixes("کتابِ من اینجاست.", "formal"), []);
  // «و» starting the second half of a compound is "and", not colloquial «ون».
  assert.deepEqual(
    await fixes("مرگ‌ومیرها در این دوره کاهش یافت.", "formal"),
    [],
  );
  // Colloquial «آوردن» and compound verbs without a prefix.
  assert.deepEqual(
    await fixes("یادت نره شارژرمو بیاری. یه کتاب خوب معرفی کنین.", "casual"),
    [],
  );
  // Casual verb endings without a prefix are verbs, not typos (باشن ≠ باسن).
  assert.deepEqual(
    await fixes("نمی‌دونم کجا باشن، معلوم نیست چقدر طول می‌کشه.", "casual"),
    [],
  );
  assert.deepEqual(await fixes("معلوم نیست آنها کجا باشن.", "formal"), [
    ["باشن", "باشند"],
  ]);
  // Casual words and plurals, and English words in Persian letters, are not
  // typos (ایول ≠ ایوب، روزا ≠ رزا، تکس ≠ اکس).
  assert.deepEqual(
    await fixes(
      "ایول. این روزا دارم یه اپی درست می‌کنم. اسپیچ تو تکس هم داره. دخترا هم کمک کردن.",
      "casual",
    ),
    [],
  );
  assert.deepEqual(
    await fixes("همسایه‌ها در روزا گذشته کمک کردند.", "formal"),
    [["روزا", `روز${ZWNJ}ها`]],
  );
  // Casual «است» on adjectives, and real words the verb table must not take.
  for (const sentence of [
    "این گوشی خیلی گرونه.",
    "قیمتش ارزونه، بخرش.",
    "غذاش خوشمزه‌س ولی یه کم گرونه.",
    "کار سختیه ولی می‌شه انجامش داد.",
  ])
    assert.deepEqual(await fixes(sentence, "casual"), [], sentence);
  assert.deepEqual(
    await fixes("این کتاب بر اساس یک داستان واقعی نوشته شده است.", "formal"),
    [],
  );
  // A casual plural suffix written apart needs a half-space, not a new word.
  assert.deepEqual(await fixes("همیشه اول ویدئو هاش می‌گه.", "auto"), [
    ["ویدئو هاش", "ویدئو‌هاش"],
  ]);
  assert.deepEqual(await fixes("همیشه اول ویدئوهاش می‌گه.", "auto"), []);
  assert.deepEqual(await fixes("لطفاً کتاب را بیاری.", "formal"), [
    ["بیاری", "بیاوری"],
  ]);
  for (const text of (
    await readFile("tests/fixtures/persian-mixed.txt", "utf8")
  ).split("\n"))
    if (text.trim()) assert.deepEqual(await fixes(text, "auto"), [], text);
  // Pure English is not checked any more.
  assert.deepEqual(
    await fixes("We was happy with the the report.", "auto"),
    [],
  );
});

test("a slow context model returns the other cards now and its own on a later check", async () => {
  const [wasmFile, persianPack, aff, dic] = await Promise.all([
    readFile("node_modules/lingotweaker-wasm/web/lt_wasm_bg.wasm"),
    readFile("node_modules/lingotweaker-data-fa/packs/fa.pack.gz"),
    readFile("node_modules/dictionary-fa/index.aff", "utf8"),
    readFile("node_modules/dictionary-fa/index.dic", "utf8"),
  ]);
  const text = "دانشجویان دانشگاه تهرن در بازارر بودند";
  let release!: () => void;
  const scored = new Promise<void>((resolve) => (release = resolve));
  let runs = 0;
  const checker = createLtChecker(
    "fa",
    async () => ({
      wasm: Uint8Array.from(wasmFile).buffer,
      pack: gunzipSync(persianPack),
      dictionary: { aff, dic },
    }),
    async () => async (draft: string) => {
      runs++;
      await scored;
      const offset = draft.indexOf("تهرن");
      return [{ offset, length: 4, original: "تهرن", replacement: "تهران", margin: 12, close: [] }];
    },
  );
  const first = await checker.checkWithStatus(text);
  assert.equal(first.pending, true);
  assert(first.issues.some((issue) => issue.original === "بازارر"));
  release();
  const second = await checker.checkWithStatus(text);
  assert.equal(second.pending, false);
  assert.equal(second.issues.find((issue) => issue.original === "تهرن")?.replacements[0], "تهران");
  // The retry waited for the scoring already under way.
  assert.equal(runs, 1);
});
