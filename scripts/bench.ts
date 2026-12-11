// Dast's Persian checking benchmark. See bench/README.md.
//
//   node bench/fetch.mjs                    # once: public data
//   npx tsx scripts/bench.ts                # score this checkout
//   npx tsx scripts/bench.ts --baseline     # score bare Hunspell (dictionary-fa)
//   npx tsx scripts/bench.ts --src DIR --label NAME   # score another checkout
//   npx tsx scripts/bench.ts --split test   # the held-out sentences
//   npx tsx scripts/bench.ts --no-context-model   # without tinyfix-fa
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import nspell from "nspell";

const { values: args } = parseArgs({
  options: {
    src: { type: "string", default: "." },
    label: { type: "string" },
    baseline: { type: "boolean", default: false },
    split: { type: "string", default: "dev" },
    quiet: { type: "boolean", default: false },
    "no-context-model": { type: "boolean", default: false },
  },
});
const ROOT = process.cwd();
const label = args.label ?? (args.baseline ? "hunspell" : "current");

interface Found {
  offset: number;
  length: number;
  replacements: string[];
  ruleId?: string;
}
type Register = "auto" | "formal" | "casual";
type Check = (text: string, register: Register) => Promise<Found[]>;

const ZWNJ = "‌";
const persianLetters = (text: string) =>
  text.replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/ۀ/g, "هٔ");
/** For FAspell, whose corrections mix spaces and half-spaces and keep
 * short vowels inconsistently. */
const loose = (text: string) =>
  persianLetters(text)
    .replace(/[\p{M}ـ]/gu, "")
    .replace(/[‌\s]+/g, " ")
    .trim();

const [wasm, pack, aff, dic] = await Promise.all([
  readFile("node_modules/lingotweaker-wasm/web/lt_wasm_bg.wasm"),
  readFile("node_modules/lingotweaker-data-fa/packs/fa.pack.gz"),
  readFile("node_modules/dictionary-fa/index.aff", "utf8"),
  readFile("node_modules/dictionary-fa/index.dic", "utf8"),
]);

async function dastChecker(src: string): Promise<Check> {
  const { createLtChecker } = await import(
    pathToFileURL(path.resolve(src, "src/lt-engine.ts")).href
  );
  // The context model, when that checkout has one (see scripts/wrong-word-node.ts).
  const loadWrongWords = args["no-context-model"]
    ? undefined
    : await import(pathToFileURL(path.resolve(src, "scripts/wrong-word-node.ts")).href).then(
        (module) => module.loadWrongWords,
        () => undefined,
      );
  const checker = createLtChecker(
    "fa",
    async () => ({
      wasm: Uint8Array.from(wasm).buffer,
      pack: gunzipSync(pack),
      dictionary: { aff, dic },
    }),
    loadWrongWords,
  );
  return (text, register) => checker.check(text, { persianRegister: register });
}

/** The floor: every Arabic-script word Hunspell does not know. */
function hunspellChecker(): Check {
  const speller = nspell({ aff, dic });
  return async (text) =>
    [...text.matchAll(/[؀-ۿ‌]+/g)].flatMap((match) => {
      const word = match[0].replace(/^‌+|‌+$/g, "");
      if (!word || speller.correct(persianLetters(word))) return [];
      return [
        {
          offset: match.index! + match[0].indexOf(word),
          length: word.length,
          replacements: speller.suggest(persianLetters(word)).slice(0, 5),
          ruleId: "hunspell",
        },
      ];
    });
}

const check = args.baseline ? hunspellChecker() : await dastChecker(args.src);

/** Applies the first suggestion of each issue, last first. */
function apply(text: string, issues: Found[], choice = 0) {
  let out = text;
  for (const issue of [...issues].sort((a, b) => b.offset - a.offset))
    out =
      out.slice(0, issue.offset) +
      (issue.replacements[choice] ?? issue.replacements[0] ?? "") +
      out.slice(issue.offset + issue.length);
  return out;
}

/** Written ezafe and tanvin: Wikipedia and the corrected versions of the
 * bench's sentences often leave them out, though the Academy writes them. */
const OMITTED_MARKS = new Set(["fa-ezafe", "fa-tanvin"]);

const pct = (n: number, d: number) =>
  d ? Math.round((1000 * n) / d) / 10 : null;

// ── 1. FAspell: real misspelled words, checked one at a time ───────────────
async function faspell() {
  let raw: string;
  try {
    raw = await readFile("bench/data/faspell_main.csv", "utf8");
  } catch {
    return null;
  }
  const speller = nspell({ aff, dic });
  const pairs = new Map<string, { correct: string; category: string }>();
  for (const line of raw.split("\n").slice(1)) {
    const [wrong, correct, category] = line
      .split(/[,\t]/)
      .map((s) => s?.trim());
    if (!wrong || !correct) continue;
    const w = persianLetters(wrong),
      c = persianLetters(correct);
    if (loose(w) === loose(c) || pairs.has(w)) continue;
    pairs.set(w, { correct: c, category: category || "?" });
  }
  const total = { cases: 0, caught: 0, top1: 0, top3: 0 };
  const realWord = { cases: 0, caught: 0, top1: 0 };
  const byCategory: Record<string, typeof total> = {};
  const misses: string[] = [];
  for (const [wrong, { correct, category }] of pairs) {
    // A misspelling that is itself a dictionary word (اسن → است) needs
    // context; reported apart.
    const isRealWord = !wrong.includes(" ") && speller.correct(wrong);
    const issues = await check(wrong, "auto");
    const caught = issues.length > 0;
    const top1 = caught && loose(apply(wrong, issues)) === loose(correct);
    const top3 =
      top1 ||
      (issues.length === 1 &&
        [1, 2].some((k) => loose(apply(wrong, issues, k)) === loose(correct)));
    if (isRealWord) {
      realWord.cases++;
      realWord.caught += +caught;
      realWord.top1 += +top1;
      continue;
    }
    const bucket = (byCategory[category] ??= {
      cases: 0,
      caught: 0,
      top1: 0,
      top3: 0,
    });
    for (const t of [total, bucket]) {
      t.cases++;
      t.caught += +caught;
      t.top1 += +top1;
      t.top3 += +top3;
    }
    if (!top1 && misses.length < 40)
      misses.push(
        `${wrong} → ${correct}  (got ${caught ? issues[0].replacements.slice(0, 3).join("، ") || "no suggestion" : "nothing"})`,
      );
  }
  // The corrected words should pass untouched.
  const corrects = [
    ...new Set([...pairs.values()].map((p) => p.correct)),
  ].filter((c) => !c.includes(" "));
  let falseAlarms = 0;
  for (const word of corrects)
    if (
      (await check(word, "auto")).some((i) => !OMITTED_MARKS.has(i.ruleId ?? ""))
    )
      falseAlarms++;
  return {
    cases: total.cases,
    recall: pct(total.caught, total.cases),
    top1: pct(total.top1, total.cases),
    top3: pct(total.top3, total.cases),
    correctWordsFlagged: pct(falseAlarms, corrects.length),
    correctWords: corrects.length,
    byCategory: Object.fromEntries(
      Object.entries(byCategory).map(([k, t]) => [
        k,
        {
          cases: t.cases,
          recall: pct(t.caught, t.cases),
          top1: pct(t.top1, t.cases),
        },
      ]),
    ),
    realWordErrors: {
      cases: realWord.cases,
      recall: pct(realWord.caught, realWord.cases),
      top1: pct(realWord.top1, realWord.cases),
    },
    misses,
  };
}

// ── 2. Sentences: wrong and corrected versions of real writing ─────────────
interface Region {
  start: number;
  end: number;
  correct: string;
}
/** The stretches where the wrong sentence differs from the corrected one,
 * found by aligning whitespace-separated tokens. */
function regions(wrong: string, correct: string): Region[] {
  const tok = (s: string) =>
    [...s.matchAll(/\S+/g)].map((m) => ({
      text: m[0],
      start: m.index!,
      end: m.index! + m[0].length,
    }));
  const a = tok(wrong),
    b = tok(correct);
  const lcs = Array.from({ length: a.length + 1 }, () =>
    new Array(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lcs[i][j] =
        a[i].text === b[j].text
          ? lcs[i + 1][j + 1] + 1
          : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const matches: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length; )
    if (a[i].text === b[j].text) matches.push([i++, j++]);
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) i++;
    else j++;
  const out: Region[] = [];
  let pi = -1,
    pj = -1;
  for (const [i, j] of [...matches, [a.length, b.length] as [number, number]]) {
    if (i > pi + 1 || j > pj + 1) {
      const start = pi >= 0 ? a[pi].end : 0;
      const end = i < a.length ? a[i].start : wrong.length;
      const cs = pj >= 0 ? b[pj].end : 0;
      const ce = j < b.length ? b[j].start : correct.length;
      out.push({ start, end, correct: correct.slice(cs, ce) });
    }
    pi = i;
    pj = j;
  }
  return out;
}

type Row = string[]; // [register, type, wrong, correct]
async function ownSentences(): Promise<Row[]> {
  const raw = await readFile("bench/sentences.tsv", "utf8");
  return raw
    .split("\n")
    .filter((line) => line.trim() && !line.startsWith("#"))
    .map((line) => line.split("\t"))
    .filter((cols) => cols[0] === args.split && cols.length >= 6)
    .map(([, register, type, , wrong, correct]) => [
      register,
      type,
      wrong,
      correct,
    ]);
}
async function perspell(): Promise<Row[] | null> {
  try {
    return (await readFile("bench/data/perspell.tsv", "utf8"))
      .split("\n")
      .filter(Boolean)
      .map((line) => line.split("\t"))
      .map(([type, wrong, correct]) => ["auto", type, wrong, correct]);
  } catch {
    return null;
  }
}

async function sentences(name: string, rows: Row[] | null) {
  if (!rows) return null;
  const total = {
    edits: 0,
    caught: 0,
    top1: 0,
    top3: 0,
    issues: 0,
    onTarget: 0,
    cleanFlags: 0,
  };
  const byType: Record<
    string,
    { edits: number; caught: number; top1: number }
  > = {};
  const report: string[] = [];
  for (const [register, type, wrong, correct] of rows) {
    const reg = (
      ["formal", "casual", "auto"].includes(register) ? register : "auto"
    ) as Register;
    const want = regions(wrong, correct);
    const overlaps = (issue: Found, r: Region) =>
      issue.offset < Math.max(r.end, r.start + 1) &&
      issue.offset + issue.length > r.start - (r.end === r.start ? 1 : 0);
    // An ezafe or tanvin card where the corrected sentence leaves the mark
    // out is not a false alarm by the Academy's rules: left out of the count.
    const issues = (await check(wrong, reg)).filter(
      (i) =>
        !OMITTED_MARKS.has(i.ruleId ?? "") || want.some((r) => overlaps(i, r)),
    );
    total.issues += issues.length;
    total.onTarget += issues.filter((i) =>
      want.some((r) => overlaps(i, r)),
    ).length;
    const notes: string[] = [];
    for (const r of want) {
      const mine = issues.filter((i) => overlaps(i, r));
      const expected = wrong.slice(0, r.start) + r.correct + wrong.slice(r.end);
      const top1 = mine.length > 0 && apply(wrong, mine) === expected;
      const top3 =
        top1 ||
        (mine.length === 1 &&
          [1, 2].some((k) => apply(wrong, mine, k) === expected));
      const bucket = (byType[type] ??= { edits: 0, caught: 0, top1: 0 });
      total.edits++;
      total.caught += +(mine.length > 0);
      total.top1 += +top1;
      total.top3 += +top3;
      bucket.edits++;
      bucket.caught += +(mine.length > 0);
      bucket.top1 += +top1;
      if (!top1)
        notes.push(
          `missed «${wrong.slice(r.start, r.end).trim()}» → «${r.correct.trim()}»${mine.length ? ` (got «${mine[0].replacements[0] ?? ""}»)` : ""}`,
        );
    }
    for (const i of issues)
      if (!want.some((r) => overlaps(i, r)))
        notes.push(
          `false alarm «${wrong.slice(i.offset, i.offset + i.length)}» → «${i.replacements[0] ?? ""}»`,
        );
    // The corrected sentence should pass untouched.
    const clean = (await check(correct, reg)).filter(
      (i) => !OMITTED_MARKS.has(i.ruleId ?? ""),
    );
    total.cleanFlags += clean.length;
    for (const i of clean)
      notes.push(
        `flags the correct version: «${correct.slice(i.offset, i.offset + i.length)}»`,
      );
    if (notes.length) report.push(`${wrong}\n    ${notes.join("\n    ")}`);
  }
  return {
    name,
    sentences: rows.length,
    edits: total.edits,
    precision: pct(total.onTarget, total.issues),
    recall: pct(total.caught, total.edits),
    top1: pct(total.top1, total.edits),
    top3: pct(total.top3, total.edits),
    flagsOnCorrectVersions: total.cleanFlags,
    byType: Object.fromEntries(
      Object.entries(byType).map(([k, t]) => [
        k,
        {
          edits: t.edits,
          recall: pct(t.caught, t.edits),
          top1: pct(t.top1, t.edits),
        },
      ]),
    ),
    report,
  };
}

// ── 3. Correct text: every flag is a false alarm ──────────────────────────
async function cleanText() {
  const sources: {
    name: string;
    file: string;
    register: Register;
    /** Classical spelling is not modern Persian: shown, not counted. */
    apart?: boolean;
  }[] = [
    {
      name: "wikipedia (formal)",
      file: "bench/data/wikipedia-fa.txt",
      register: "auto",
    },
    {
      name: "fixtures: formal",
      file: "tests/fixtures/persian-formal.txt",
      register: "auto",
    },
    {
      name: "fixtures: casual",
      file: "tests/fixtures/persian-casual.txt",
      register: "auto",
    },
    {
      name: "fixtures: mixed",
      file: "tests/fixtures/persian-mixed.txt",
      register: "auto",
    },
  ];
  // Prose from many fields: written for Dast (bench/domains) and real
  // Wikipedia and Wikisource text (downloaded by bench/fetch.mjs).
  for (const dir of ["bench/domains", "bench/data/domains"])
    for (const file of (await readdir(dir).catch(() => [])).sort())
      if (file.endsWith(".txt"))
        sources.push({
          name: `${dir === "bench/domains" ? "domain" : "real"}: ${file.replace(/\.txt$/, "")}`,
          file: `${dir}/${file}`,
          register: "auto",
          apart: file.startsWith("classical-"),
        });
  for (const file of await readdir("bench/clean").catch(() => []))
    if (file.endsWith(".txt"))
      sources.push({
        name: `bench/clean/${file}`,
        file: `bench/clean/${file}`,
        register: "auto",
      });
  const out: Record<string, unknown> = {};
  let allWords = 0,
    allFlags = 0,
    allMarks = 0,
    ms = 0;
  for (const source of sources) {
    let text: string;
    try {
      text = await readFile(source.file, "utf8");
    } catch {
      continue;
    }
    let words = 0,
      flags = 0,
      marks = 0;
    const byRule: Record<string, number> = {};
    const examples: string[] = [];
    for (const paragraph of text.split(/\n+/).filter((p) => p.trim())) {
      words += paragraph.split(/\s+/).filter(Boolean).length;
      const started = performance.now();
      const issues = await check(paragraph, source.register);
      ms += performance.now() - started;
      // A written ezafe or tanvin the text leaves out is a real omission by
      // the Academy's rules (Wikipedia often omits them): counted apart.
      const omitted = issues.filter((i) => OMITTED_MARKS.has(i.ruleId ?? ""));
      marks += omitted.length;
      flags += issues.length - omitted.length;
      for (const i of issues) {
        byRule[i.ruleId ?? "?"] = (byRule[i.ruleId ?? "?"] ?? 0) + 1;
        if (examples.length < 25)
          examples.push(
            `«${paragraph.slice(i.offset, i.offset + i.length)}» → «${i.replacements[0] ?? ""}» (${i.ruleId})`,
          );
      }
    }
    if (!source.apart) {
      allWords += words;
      allFlags += flags;
      allMarks += marks;
    }
    out[source.name] = {
      words,
      flags,
      per1000: Math.round((10000 * flags) / words) / 10,
      ezafeAndTanvinSuggestions: marks,
      byRule,
      examples,
    };
  }
  return {
    words: allWords,
    per1000: Math.round((10000 * allFlags) / allWords) / 10,
    ezafeAndTanvinPer1000: Math.round((10000 * allMarks) / allWords) / 10,
    msPer1000Words: Math.round((1000 * ms) / allWords),
    sources: out,
  };
}

const result = {
  label,
  checker: args.baseline ? "hunspell" : path.resolve(args.src),
  date: new Date().toISOString(),
  faspell: await faspell(),
  sentences: await sentences(
    `your sentences (${args.split})`,
    await ownSentences(),
  ),
  perspell: await sentences("PerSpellData", await perspell()),
  clean: await cleanText(),
};
await mkdir("bench/results", { recursive: true });
await writeFile(`bench/results/${label}.json`, JSON.stringify(result, null, 2));

const f = result.faspell,
  c = result.clean;
console.log(`\n${label}`);
if (f)
  console.log(
    `  FAspell (${f.cases} misspelled words): caught ${f.recall}%, right first fix ${f.top1}%, in top 3 ${f.top3}%; correct words flagged ${f.correctWordsFlagged}%`,
  );
for (const s of [result.sentences, result.perspell]) {
  if (!s) continue;
  console.log(
    `  ${s.name} (${s.sentences} sentences, ${s.edits} mistakes): precision ${s.precision}%, caught ${s.recall}%, right first fix ${s.top1}%, in top 3 ${s.top3}%; flags on corrected versions ${s.flagsOnCorrectVersions}`,
  );
  if (s.name === "PerSpellData")
    for (const [type, t] of Object.entries(s.byType))
      console.log(
        `    ${type}: caught ${t.recall}%, right first fix ${t.top1}% (${t.edits})`,
      );
}
console.log(
  `  Correct text (${c.words} words): ${c.per1000} false alarms per 1,000 words; ${c.msPer1000Words} ms per 1,000 words; ${c.ezafeAndTanvinPer1000} ezafe and tanvin suggestions per 1,000 words (counted apart: the text often leaves them out)`,
);
for (const [name, value] of Object.entries(c.sources) as [
  string,
  { per1000: number; words: number },
][])
  console.log(`    ${name}: ${value.per1000} per 1,000 (${value.words} words)`);
if (!args.quiet && result.sentences?.report.length)
  console.log(
    `\n  Sentence details:\n  ${result.sentences.report.join("\n  ")}`,
  );
console.log(`\n  Full results: bench/results/${label}.json`);
