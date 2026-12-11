// Scores Barg on the spelling fixes Persian Wikipedia editors made.
//
// Data: "Persian (Farsi) Wikipedia Spelling Corrections"
//   (huggingface.co/datasets/Phazel/persian-wikipedia-spelling-corrections,
//   revision 64513e3879444f66dc8c526ab7d62329ced43dc8, CC BY-SA 4.0), saved
//   by `node bench/fetch.mjs` into bench/data/wiki-spelling (not committed).
//   Only its TEST split is scored: the split is made by a hash of the
//   corrected word, so no word fixed there is fixed in train.
//
//   npx tsx scripts/bench-wiki-spelling.ts                 # score this checkout
//   npx tsx scripts/bench-wiki-spelling.ts --src DIR       # score another checkout's src/
//   npx tsx scripts/bench-wiki-spelling.ts --cap 300 --pair-cap 3 --window 160 --real-word-cap 2000
//   npx tsx scripts/bench-wiki-spelling.ts --candidates out.tsv   # also part 3
//   npx tsx scripts/bench-wiki-spelling.ts --no-context-model
//
// Run it from this repository's root: node_modules, public/tinyfix (the
// context model) and the data are read from here even with --src.
//
// 1. Sentences (edits/test.tsv.gz). For each edit the checker reads the
//    sentence before the fix, in the formal register: is the wrong word
//    flagged (an issue overlapping it), is the first suggestion the fix, is
//    it in the top 3, did autoFix fire and was it right. Then the sentence
//    after the fix: is the corrected word flagged (a false alarm). Grouped by
//    error_type × confidence; real-word errors (context_dependent,
//    p_spelling ≥ 0.5 and sonnet_label = spelling) apart; zwnj/spacing
//    edits (half-spaces) apart and not in the main score. Edits are sampled
//    by a hash of rev_id and word: at most --cap per group and --pair-cap per
//    (wrong, right) pair, so a few common pairs (برگذار) do not dominate.
//    Long sentences are cut to --window characters on each side of the word.
// 2. Words (pairs/test.tsv, confidence = high, error_type = non_word), each
//    checked alone: is the wrong word flagged, the right one accepted, the
//    first suggestion right.
// 3. With --candidates FILE: pairs from the TRAIN split (non_word, fix_tier
//    sure, confidence high) where Hunspell (dictionary-fa) rejects the wrong
//    word and accepts the right one: candidates for fixing as you type,
//    written to FILE with whether Barg already auto-fixes each, alone and in
//    one of its train sentences.
//
// In the word groups, fixes that only join words across a space (a space the
// editor left: می شود) or put a half-space into the word (میگیرد →
// می‌گیرد) are left out and counted apart; a split of the word with a space
// (برگذار → بر گذار) counts. --dump FILE
// writes one JSON line per sentence edit, for checking cases by hand.
// Ezafe and tanvin marks (fa-ezafe, fa-tanvin) are neither detections nor
// false alarms here, as in scripts/bench.ts: Wikipedia leaves them out. Nor
// are fixes that only change what the dataset normalizes away (Arabic ي and
// ك, diacritics): its sentences keep their original characters.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import nspell from "nspell";

const { values: args } = parseArgs({
  options: {
    src: { type: "string", default: "." },
    label: { type: "string" },
    cap: { type: "string", default: "300" },
    "real-word-cap": { type: "string", default: "2000" },
    "pair-cap": { type: "string", default: "3" },
    window: { type: "string", default: "160" },
    "word-limit": { type: "string", default: "0" },
    out: { type: "string" },
    candidates: { type: "string" },
    "no-context-model": { type: "boolean", default: false },
    examples: { type: "string", default: "12" },
    dump: { type: "string" },
  },
});
const CAP = Number(args.cap);
const REAL_WORD = "real-word (context_dependent, p_spelling≥0.5, sonnet=spelling)";
const capOf = (group: string) =>
  group === REAL_WORD ? Number(args["real-word-cap"]) : CAP;
const PAIR_CAP = Number(args["pair-cap"]);
const WINDOW = Number(args.window);
const EXAMPLES = Number(args.examples);
const DATA = "bench/data/wiki-spelling/";
const label = args.label ?? path.basename(path.resolve(args.src));
/** With --dump FILE: one JSON line per sentence edit, for checking by hand. */
const dump: string[] | undefined = args.dump ? [] : undefined;

interface Found {
  offset: number;
  length: number;
  replacements: string[];
  ruleId: string;
  autoFix?: boolean;
}

// ── Normalization, as the dataset's: NFKC, Persian letters, no diacritics,
// tatweel or bidi marks, one ZWNJ at most and none at a word's edges. ZWNJ is
// kept, so half-space fixes still count.
const ZWNJ = "\u200c";
function norm(text: string) {
  return text
    .normalize("NFKC")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/ة/g, "ه")
    .replace(/ۀ/g, "ه")
    .replace(/[\p{M}ـ\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "")
    .replace(/\u200c+/g, ZWNJ)
    .replace(/\u200c(?=[\s\p{P}]|$)|(?<=^|[\s\p{P}])\u200c/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

// ── The checker ──────────────────────────────────────────────────────────
const [wasm, pack, aff, dic] = await Promise.all([
  readFile("node_modules/lingotweaker-wasm/web/lt_wasm_bg.wasm"),
  readFile("node_modules/lingotweaker-data-fa/packs/fa.pack.gz"),
  readFile("node_modules/dictionary-fa/index.aff", "utf8"),
  readFile("node_modules/dictionary-fa/index.dic", "utf8"),
]);
const { createLtChecker } = await import(
  pathToFileURL(path.resolve(args.src, "src/lt-engine.ts")).href
);
let loadWrongWords: (() => Promise<unknown>) | undefined;
if (!args["no-context-model"]) {
  // Fail loudly: without the model the real-word numbers would read as zero.
  loadWrongWords = (
    await import(
      pathToFileURL(path.resolve(args.src, "scripts/wrong-word-node.ts")).href
    )
  ).loadWrongWords;
  await loadWrongWords!();
  console.error("context model (tinyfix-fa) loaded from public/tinyfix/");
}
const checker = createLtChecker(
  "fa",
  async () => ({
    wasm: Uint8Array.from(wasm).buffer,
    pack: gunzipSync(pack),
    dictionary: { aff, dic },
  }),
  loadWrongWords,
);
const OMITTED_MARKS = new Set(["fa-ezafe", "fa-tanvin"]);
let checks = 0,
  checkMs = 0,
  pendingRetries = 0,
  pendingLost = 0;
const rulesSeen = new Map<string, number>();
async function check(text: string): Promise<Found[]> {
  const start = performance.now();
  // The context model gets WRONG_WORD_WAIT_MS per check: when it was still
  // scoring, ask again (the same text reuses its run) so its cards count.
  let { issues, pending } = (await checker.checkWithStatus(text, {
    persianRegister: "formal",
  })) as { issues: Found[]; pending: boolean };
  for (let tries = 0; pending && tries < 5; tries++) {
    pendingRetries++;
    ({ issues, pending } = await checker.checkWithStatus(text, {
      persianRegister: "formal",
    }));
  }
  if (pending) pendingLost++;
  checkMs += performance.now() - start;
  checks++;
  for (const issue of issues)
    rulesSeen.set(issue.ruleId, (rulesSeen.get(issue.ruleId) ?? 0) + 1);
  // Also drop fixes the dataset's normalization makes moot (Arabic ي → ی):
  // its before and after sentences keep their original characters.
  return issues.filter(
    (issue) =>
      !OMITTED_MARKS.has(issue.ruleId) &&
      norm(issue.replacements[0] ?? "") !==
        norm(text.slice(issue.offset, issue.offset + issue.length)),
  );
}
const speller = nspell({ aff, dic });
/** Hunspell knows the word, or each part of a half-spaced word. */
const hunspellKnows = (word: string) =>
  speller.correct(word) ||
  (word.includes(ZWNJ) &&
    word.split(ZWNJ).every((part) => !part || speller.correct(part)));

// ── Data ─────────────────────────────────────────────────────────────────
/** A field the writer quoted ("…" with "" for "): about 1.7% of the
 * sentences contain a quote mark. No field holds a tab or a newline. */
const unquote = (cell: string) =>
  cell.length > 1 && cell.startsWith('"') && cell.endsWith('"')
    ? cell.slice(1, -1).replace(/""/g, '"')
    : cell;
function tsv(text: string) {
  const [head, ...lines] = text.split("\n");
  const columns = head.split("\t");
  return lines
    .filter((line) => line)
    .map((line) => {
      const cells = line.split("\t");
      return Object.fromEntries(
        columns.map((c, i) => [c, unquote(cells[i] ?? "")]),
      );
    });
}
const hash = (s: string) =>
  createHash("sha1").update(s).digest().readUInt32BE(0);
const pct = (n: number, d: number) =>
  d ? Math.round((1000 * n) / d) / 10 : null;

// ── Locating the edited word ─────────────────────────────────────────────
interface Located {
  text: string; // the before sentence, maybe cut to a window
  after: string; // the after sentence, cut the same way
  start: number; // the wrong word in `text`
  end: number;
  afterStart: number; // the right word in `after`
  afterEnd: number;
  expected: string; // norm(text with the word replaced by right)
}
const tokens = (s: string) =>
  [...s.matchAll(/[\p{L}\p{M}\p{N}\u200c\u200d\u200e\u200fـ]+/gu)].map(
    (m) => ({ text: m[0], start: m.index!, end: m.index! + m[0].length }),
  );
/** Finds the token whose normalized form is `wrong` in `before` and `right`
 * in `after`, at the same place among the tokens around it. */
function locate(row: Record<string, string>): Located | string {
  const { before, after, wrong, right } = row;
  if (!before || !after) return "empty sentence";
  const a = tokens(before),
    b = tokens(after);
  // The common token prefix and suffix leave the changed stretch.
  let p = 0;
  while (p < a.length && p < b.length && norm(a[p].text) === norm(b[p].text))
    p++;
  let s = 0;
  while (
    s < a.length - p &&
    s < b.length - p &&
    norm(a[a.length - 1 - s].text) === norm(b[b.length - 1 - s].text)
  )
    s++;
  const changedA = a.slice(p, a.length - s),
    changedB = b.slice(p, b.length - s);
  let i = changedA.findIndex((t) => norm(t.text) === norm(wrong));
  let j = changedB.findIndex((t) => norm(t.text) === norm(right));
  // A half-space fix may join or split tokens: fall back to the stretch.
  if (i < 0 || j < 0) {
    if (!changedA.length || !changedB.length) return "word not found";
    const textA = before.slice(changedA[0].start, changedA.at(-1)!.end);
    const textB = after.slice(changedB[0].start, changedB.at(-1)!.end);
    if (norm(textA) !== norm(wrong) || norm(textB) !== norm(right))
      return "word not found";
    i = j = 0;
    changedA.splice(0, changedA.length, {
      text: textA,
      start: changedA[0].start,
      end: changedA.at(-1)!.end,
    });
    changedB.splice(0, changedB.length, {
      text: textB,
      start: changedB[0].start,
      end: changedB.at(-1)!.end,
    });
  }
  const wa = changedA[i],
    wb = changedB[j];
  // Cut to a window at word boundaries, the same stretch on both sides.
  const cut = (s: string, start: number, end: number) => {
    let from = Math.max(0, start - WINDOW),
      to = Math.min(s.length, end + WINDOW);
    if (from > 0) {
      // The first space after `from`, if it comes before the word.
      const space = s.indexOf(" ", from);
      from = space >= 0 && space < start ? space + 1 : start;
    }
    if (to < s.length) {
      const space = s.lastIndexOf(" ", to);
      to = space > end ? space : end;
    }
    return { from, to };
  };
  const ca = cut(before, wa.start, wa.end),
    cb = cut(after, wb.start, wb.end);
  const text = before.slice(ca.from, ca.to);
  const afterText = after.slice(cb.from, cb.to);
  const start = wa.start - ca.from,
    end = wa.end - ca.from;
  const expected = norm(text.slice(0, start) + right + text.slice(end));
  // Other changes in the same stretch would make every suggestion look wrong.
  if (expected !== norm(afterText)) return "other changes nearby";
  return {
    text,
    after: afterText,
    start,
    end,
    afterStart: wb.start - cb.from,
    afterEnd: wb.end - cb.from,
    expected,
  };
}

const overlaps = (i: Found, start: number, end: number) =>
  i.offset < end && i.offset + i.length > start;
/** A fix that only changes spaces and half-spaces at the word: a join of a
 * space the editor left (می شود → می‌شود, گرداب هایی → گرداب‌هایی) or a
 * half-space put into it (میگیرد → می‌گیرد). About spacing, not spelling:
 * left out of the word groups, counted apart, kept in the half-space ones.
 * A split of one word with a space (برگذار → بر گذار) is not left out: the
 * writer sees that card, and on a correct word it is a false alarm. */
const spacingOnly = (text: string, i: Found) => {
  const original = text.slice(i.offset, i.offset + i.length);
  const replacement = i.replacements[0] ?? "";
  const split = !/\s/.test(original) && /\s/.test(replacement);
  return (
    !split &&
    replacement.replace(/[\s\u200c]/g, "") ===
      original.replace(/[\s\u200c]/g, "")
  );
};
/** Scores every issue over the word, not only the first: an earlier join
 * can sit over the same word as the spelling fix. */
function score(text: string, issues: Found[], expected: string) {
  const fixes = (i: Found, k: number) =>
    k < i.replacements.length && norm(applyFix(text, i, k)) === expected;
  const top1 = issues.find((i) => fixes(i, 0));
  // The same, but blind to spaces and half-spaces: Barg's «می‌توانند» for an
  // editor's «میتوانند» or «می توانند».
  const loose = (t: string) => t.replace(/[\s\u200c]/g, "");
  const top1Lenient = issues.some(
    (i) =>
      i.replacements.length > 0 &&
      loose(norm(applyFix(text, i, 0))) === loose(expected),
  );
  return {
    issue: top1 ?? issues[0],
    top1: !!top1,
    top1Lenient,
    top3: issues.some((i) => [0, 1, 2].some((k) => fixes(i, k))),
    auto: issues.find((i) => i.autoFix && !fixes(i, 0)) ?? issues.find((i) => i.autoFix),
    autoRight: issues.some((i) => i.autoFix && fixes(i, 0)),
  };
}
const applyFix = (text: string, issue: Found, k: number) =>
  text.slice(0, issue.offset) +
  (issue.replacements[k] ?? "") +
  text.slice(issue.offset + issue.length);

// ── 1. Sentences ─────────────────────────────────────────────────────────
interface Tally {
  edits: number;
  flagged: number;
  top1: number;
  top1Lenient: number;
  top3: number;
  autoFix: number;
  autoFixRight: number;
  falseAlarm: number;
  falseAutoFix: number;
  joinsIgnored: number;
  pairs: Set<string>;
  pairsTop1: Set<string>;
  pairsFlagged: Set<string>;
  rules: Record<string, number>;
  misses: string[];
  wrongFixes: string[];
  falseAlarms: string[];
}
const tally = (): Tally => ({
  edits: 0,
  flagged: 0,
  top1: 0,
  top1Lenient: 0,
  top3: 0,
  autoFix: 0,
  autoFixRight: 0,
  falseAlarm: 0,
  falseAutoFix: 0,
  joinsIgnored: 0,
  pairs: new Set(),
  pairsTop1: new Set(),
  pairsFlagged: new Set(),
  rules: {},
  misses: [],
  wrongFixes: [],
  falseAlarms: [],
});
const show = (text: string, start: number, end: number, note: string) =>
  `…${text.slice(Math.max(0, start - 30), start)}[${text.slice(start, end)}${note}]${text.slice(end, end + 30)}…`.replace(
    /\n/g,
    " ",
  );

function groupOf(row: Record<string, string>) {
  if (row.kind === "zwnj" || row.error_type === "spacing")
    return `half-space (${row.error_type})`;
  return `${row.error_type} · ${row.confidence}`;
}
const isRealWord = (row: Record<string, string>) =>
  row.error_type === "context_dependent" &&
  row.p_spelling !== "" &&
  Number(row.p_spelling) >= 0.5 &&
  row.sonnet_label === "spelling";

async function sentences() {
  const rows = tsv(
    gunzipSync(await readFile(DATA + "edits/test.tsv.gz")).toString("utf8"),
  );
  // Deterministic sample: by hash, at most PAIR_CAP edits per pair and CAP
  // per group; the real-word group is its own sample with the same caps.
  const order = rows
    .map((row) => ({ row, h: hash(`${row.rev_id}\t${row.wrong}\t${row.right}`) }))
    .sort((x, y) => x.h - y.h)
    .map(({ row }) => row);
  const perPair = new Map<string, number>();
  const groupSize = new Map<string, number>();
  const groupTotal = new Map<string, number>();
  const sample: { row: Record<string, string>; groups: string[] }[] = [];
  const skipped: Record<string, number> = {};
  const skippedByGroup: Record<string, number> = {};
  const skippedExamples: string[] = [];
  for (const row of order) {
    const groups = [groupOf(row)];
    if (isRealWord(row)) groups.push(REAL_WORD);
    for (const g of groups) groupTotal.set(g, (groupTotal.get(g) ?? 0) + 1);
    const pair = `${row.wrong}\t${row.right}`;
    if ((perPair.get(pair) ?? 0) >= PAIR_CAP) continue;
    const wanted = groups.filter((g) => (groupSize.get(g) ?? 0) < capOf(g));
    if (!wanted.length) continue;
    const located = locate(row);
    if (typeof located === "string") {
      skipped[located] = (skipped[located] ?? 0) + 1;
      for (const g of wanted) skippedByGroup[g] = (skippedByGroup[g] ?? 0) + 1;
      if (located === "other changes nearby" && skippedExamples.length < 10)
        skippedExamples.push(`${row.wrong} → ${row.right}: ${row.before.slice(0, 200)} ⟶ ${row.after.slice(0, 200)}`);
      continue;
    }
    perPair.set(pair, (perPair.get(pair) ?? 0) + 1);
    for (const g of wanted) groupSize.set(g, (groupSize.get(g) ?? 0) + 1);
    sample.push({ row: Object.assign(row, { located }), groups: wanted });
  }

  const groups = new Map<string, Tally>();
  const start = performance.now();
  for (const { row, groups: names } of sample) {
    const at = (row as unknown as { located: Located }).located;
    const pair = `${row.wrong} → ${row.right}`;
    const halfSpace = row.kind === "zwnj" || row.error_type === "spacing";
    const keep = (text: string) => (i: Found) =>
      halfSpace || !spacingOnly(text, i);
    const over = (await check(at.text)).filter((i) =>
      overlaps(i, at.start, at.end),
    );
    const issues = over.filter(keep(at.text));
    // Spacing fixes left out over the wrong word (the after side is not counted).
    const joins = over.length - issues.length;
    const { issue, top1, top1Lenient, top3, auto, autoRight } = score(
      at.text,
      issues,
      at.expected,
    );
    const afterIssues = (await check(at.after))
      .filter((i) => overlaps(i, at.afterStart, at.afterEnd))
      .filter(keep(at.after));
    dump?.push(
      JSON.stringify({
        rev_id: row.rev_id, wrong: row.wrong, right: row.right, groups: names,
        text: at.text, start: at.start, end: at.end, after: at.after,
        afterStart: at.afterStart, afterEnd: at.afterEnd,
        flagged: !!issue, top1, top1Lenient, top3, autoFix: !!auto, autoRight, joins,
        issues: issues.map(({ ruleId, offset, length, replacements, autoFix }) => ({ ruleId, offset, length, replacements: replacements.slice(0, 3), autoFix })),
        afterIssues: afterIssues.map(({ ruleId, offset, length, replacements, autoFix }) => ({ ruleId, offset, length, replacements: replacements.slice(0, 3), autoFix })),
      }),
    );
    for (const name of names) {
      const t = groups.get(name) ?? tally();
      groups.set(name, t);
      t.edits++;
      t.joinsIgnored += joins;
      t.pairs.add(pair);
      if (issue) {
        t.flagged++;
        t.pairsFlagged.add(pair);
        t.rules[issue.ruleId] = (t.rules[issue.ruleId] ?? 0) + 1;
      }
      if (top1) {
        t.top1++;
        t.pairsTop1.add(pair);
      }
      if (top1Lenient) t.top1Lenient++;
      if (top3) t.top3++;
      if (auto) t.autoFix++;
      if (autoRight) t.autoFixRight++;
      if (!issue && t.misses.length < EXAMPLES)
        t.misses.push(`${pair}: ${show(at.text, at.start, at.end, "")}`);
      if (issue && !top1 && t.wrongFixes.length < EXAMPLES)
        t.wrongFixes.push(
          `${pair} (${issue.ruleId}${auto ? ", autoFix" : ""}): got ${issue.replacements.slice(0, 3).join("، ") || "no suggestion"}`,
        );
      if (afterIssues.length) {
        t.falseAlarm++;
        if (afterIssues.some((i) => i.autoFix)) t.falseAutoFix++;
        if (t.falseAlarms.length < EXAMPLES)
          t.falseAlarms.push(
            `${row.right} (${afterIssues[0].ruleId}${afterIssues[0].autoFix ? ", autoFix" : ""} → ${afterIssues[0].replacements[0] ?? "∅"}): ${show(at.after, at.afterStart, at.afterEnd, "")}`,
          );
      }
    }
  }
  const seconds = (performance.now() - start) / 1000;
  const summary = (t: Tally) => ({
    edits: t.edits,
    pairs: t.pairs.size,
    caught: pct(t.flagged, t.edits),
    top1: pct(t.top1, t.edits),
    top1IgnoringHalfSpaces: pct(t.top1Lenient, t.edits),
    top3: pct(t.top3, t.edits),
    autoFix: pct(t.autoFix, t.edits),
    autoFixRight: pct(t.autoFixRight, t.edits),
    autoFixWrong: t.autoFix - t.autoFixRight,
    pairsCaught: pct(t.pairsFlagged.size, t.pairs.size),
    pairsTop1: pct(t.pairsTop1.size, t.pairs.size),
    falseAlarmOnFix: pct(t.falseAlarm, t.edits),
    falseAutoFixOnFix: t.falseAutoFix,
    spacingFixesIgnored: t.joinsIgnored,
    rules: t.rules,
    misses: t.misses,
    wrongFixes: t.wrongFixes,
    falseAlarms: t.falseAlarms,
  });
  const byGroup = Object.fromEntries(
    [...groups]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, t]) => [
        name,
        { inTestSplit: groupTotal.get(name), ...summary(t) },
      ]),
  );
  // The main score: word edits, no half-space or real-word double count.
  const main = tally();
  for (const [name, t] of groups) {
    if (name.startsWith("half-space") || name.startsWith("real-word")) continue;
    for (const k of [
      "edits", "flagged", "top1", "top1Lenient", "top3", "autoFix", "autoFixRight",
      "falseAlarm", "falseAutoFix", "joinsIgnored",
    ] as const)
      main[k] += t[k];
    for (const p of t.pairs) main.pairs.add(p);
    for (const p of t.pairsTop1) main.pairsTop1.add(p);
    for (const p of t.pairsFlagged) main.pairsFlagged.add(p);
  }
  const { misses: _m, wrongFixes: _w, falseAlarms: _f, rules: _r, ...mainSummary } =
    summary(main);
  return {
    sampled: sample.length,
    skippedWhileLocating: skipped,
    skippedByGroup,
    skippedExamples,
    msPerSentence: Math.round((1000 * seconds) / Math.max(1, 2 * sample.length)),
    seconds: Math.round(seconds),
    mainWordEdits: mainSummary,
    byGroup,
  };
}

// ── 2. Words alone ───────────────────────────────────────────────────────
async function words() {
  const rows = tsv(await readFile(DATA + "pairs/test.tsv", "utf8")).filter(
    (r) => r.confidence === "high" && r.error_type === "non_word",
  );
  const limit = Number(args["word-limit"]) || rows.length;
  const t = { pairs: 0, flagged: 0, top1: 0, top3: 0, autoFix: 0, autoFixRight: 0, rightFlagged: 0, hunspellRejectsWrong: 0, hunspellAcceptsRight: 0 };
  const misses: string[] = [],
    wrongFixes: string[] = [],
    falseAlarms: string[] = [];
  const start = performance.now();
  for (const row of rows.slice(0, limit)) {
    t.pairs++;
    const wrong = row.wrong,
      right = norm(row.right);
    if (!hunspellKnows(wrong)) t.hunspellRejectsWrong++;
    if (hunspellKnows(row.right)) t.hunspellAcceptsRight++;
    const issues = (await check(wrong)).filter(
      (i) => overlaps(i, 0, wrong.length) && !spacingOnly(wrong, i),
    );
    const { issue, top1, top3, auto, autoRight } = score(wrong, issues, right);
    if (issue) t.flagged++;
    else if (misses.length < 25) misses.push(`${wrong} → ${row.right}`);
    if (top1) t.top1++;
    else if (issue && wrongFixes.length < 25)
      wrongFixes.push(`${wrong} → ${row.right} (${issue.ruleId}): got ${issue.replacements.slice(0, 3).join("، ") || "none"}`);
    if (top3) t.top3++;
    if (auto) t.autoFix++;
    if (autoRight) t.autoFixRight++;
    const rightIssues = await check(row.right);
    if (rightIssues.length) {
      t.rightFlagged++;
      if (falseAlarms.length < 25)
        falseAlarms.push(`${row.right} (${rightIssues[0].ruleId} → ${rightIssues[0].replacements[0] ?? "∅"})`);
    }
  }
  return {
    pairs: t.pairs,
    caught: pct(t.flagged, t.pairs),
    top1: pct(t.top1, t.pairs),
    top3: pct(t.top3, t.pairs),
    autoFix: pct(t.autoFix, t.pairs),
    autoFixRight: pct(t.autoFixRight, t.pairs),
    rightWordFlagged: pct(t.rightFlagged, t.pairs),
    hunspellRejectsWrong: pct(t.hunspellRejectsWrong, t.pairs),
    hunspellAcceptsRight: pct(t.hunspellAcceptsRight, t.pairs),
    seconds: Math.round((performance.now() - start) / 1000),
    misses,
    wrongFixes,
    falseAlarms,
  };
}

// ── 3. Fix-as-you-type candidates from train ─────────────────────────────
async function candidates(file: string) {
  const pairs = tsv(await readFile(DATA + "pairs/train.tsv", "utf8")).filter(
    (r) =>
      r.error_type === "non_word" &&
      r.fix_tier === "sure" &&
      r.confidence === "high",
  );
  const considered = pairs.length;
  const kept = pairs.filter((r) => !hunspellKnows(r.wrong) && hunspellKnows(r.right));
  // One train sentence per kept pair, the first by hash.
  const wanted = new Map(kept.map((r) => [`${r.wrong}\t${r.right}`, r]));
  const sentence = new Map<string, { row: Record<string, string>; h: number }>();
  for (const row of tsv(
    gunzipSync(await readFile(DATA + "edits/train.tsv.gz")).toString("utf8"),
  )) {
    const key = `${row.wrong}\t${row.right}`;
    if (!wanted.has(key) || !row.before) continue;
    const h = hash(`${row.rev_id}\t${key}`);
    if (!sentence.has(key) || h < sentence.get(key)!.h) {
      if (typeof locate(row) === "string") continue;
      sentence.set(key, { row, h });
    }
  }
  const out = [
    ["wrong", "right", "edits", "editors", "p_fix", "barg_alone", "barg_alone_first", "barg_in_sentence", "barg_sentence_first"].join("\t"),
  ];
  const t = { alone: 0, aloneFlagged: 0, aloneTop1: 0, inSentence: 0, sentences: 0, sentenceTop1: 0, either: 0 };
  const start = performance.now();
  for (const r of kept.sort((a, b) => Number(b.edits) - Number(a.edits))) {
    const issues = (await check(r.wrong)).filter(
      (i) => overlaps(i, 0, r.wrong.length) && !spacingOnly(r.wrong, i),
    );
    const alone = score(r.wrong, issues, norm(r.right));
    const auto = alone.auto;
    const aloneOk = alone.autoRight;
    if (issues.length) t.aloneFlagged++;
    if (alone.top1) t.aloneTop1++;
    if (aloneOk) t.alone++;
    let inSentence = "";
    let sentenceFirst = "";
    const s = sentence.get(`${r.wrong}\t${r.right}`);
    if (s) {
      t.sentences++;
      const at = locate(s.row) as Located;
      const found = (await check(at.text)).filter(
        (i) => overlaps(i, at.start, at.end) && !spacingOnly(at.text, i),
      );
      const inS = score(at.text, found, at.expected);
      const sAuto = inS.auto;
      const ok = inS.autoRight;
      if (inS.top1) t.sentenceTop1++;
      if (ok) t.inSentence++;
      inSentence = ok ? "autofix" : sAuto ? "autofix-wrong" : found.length ? "card" : "none";
      sentenceFirst = inS.issue?.replacements[0] ?? "";
      if (ok || aloneOk) t.either++;
    } else if (aloneOk) t.either++;
    out.push(
      [
        r.wrong, r.right, r.edits, r.editors, r.p_fix,
        aloneOk ? "autofix" : auto ? "autofix-wrong" : issues.length ? "card" : "none",
        alone.issue?.replacements[0] ?? "",
        inSentence, sentenceFirst,
      ].join("\t"),
    );
  }
  await writeFile(file, out.join("\n") + "\n");
  return {
    file,
    trainPairsNonWordSureHigh: considered,
    hunspellRejectsWrongAcceptsRight: kept.length,
    editsCovered: kept.reduce((n, r) => n + Number(r.edits), 0),
    bargFlagsAlone: t.aloneFlagged,
    bargFirstSuggestionRightAlone: t.aloneTop1,
    bargAutoFixesAlone: t.alone,
    withTrainSentence: t.sentences,
    bargFirstSuggestionRightInSentence: t.sentenceTop1,
    bargAutoFixesInSentence: t.inSentence,
    bargAutoFixesEither: t.either,
    seconds: Math.round((performance.now() - start) / 1000),
  };
}

const result: Record<string, unknown> = {
  label,
  src: path.resolve(args.src),
  data: "Phazel/persian-wikipedia-spelling-corrections@64513e3 (CC BY-SA 4.0), test split",
  register: "formal",
  cap: CAP,
  pairCap: PAIR_CAP,
  window: WINDOW,
  contextModel: !args["no-context-model"],
};
result.sentences = await sentences();
console.error(`sentences done (${checks} checks)`);
result.words = await words();
console.error("words done");
if (args.candidates) result.candidates = await candidates(args.candidates);
result.msPerCheck = Math.round((10 * checkMs) / checks) / 10;
// Checks where the context model missed its wait; any lost would make the
// run depend on machine load.
result.contextModelRetries = pendingRetries;
result.contextModelLost = pendingLost;
if (dump && args.dump) await writeFile(args.dump, dump.join("\n") + "\n");
result.rulesFired = Object.fromEntries(
  [...rulesSeen].sort((a, b) => b[1] - a[1]),
);

const out = args.out ?? `bench/results/wiki-spelling-${label}.json`;
await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(result, null, 2) + "\n");

// A short table on stdout.
const s = result.sentences as Awaited<ReturnType<typeof sentences>>;
const line = (name: string, g: Record<string, unknown>) =>
  `${name.padEnd(66)} ${String(g.edits).padStart(5)} ${String(g.pairs).padStart(5)}  caught ${String(g.caught).padStart(5)}  top1 ${String(g.top1).padStart(5)} (±zwnj ${String(g.top1IgnoringHalfSpaces).padStart(5)})  top3 ${String(g.top3).padStart(5)}  auto ${String(g.autoFix).padStart(5)} (right ${String(g.autoFixRight).padStart(5)})  FA ${String(g.falseAlarmOnFix).padStart(5)}`;
console.log(`Wikipedia spelling fixes, test split · ${label} · ${s.sampled} edits sampled, ${s.msPerSentence} ms per sentence`);
console.log(line("MAIN (word edits, all groups but half-space)", s.mainWordEdits));
for (const [name, g] of Object.entries(s.byGroup)) console.log(line(name, g));
const w = result.words as Awaited<ReturnType<typeof words>>;
console.log(
  `\nWords alone (high, non_word): ${w.pairs} pairs · caught ${w.caught} · top1 ${w.top1} · top3 ${w.top3} · autoFix ${w.autoFix} (right ${w.autoFixRight}) · right word flagged ${w.rightWordFlagged}`,
);
if (result.candidates) console.log("\nCandidates:", result.candidates);
console.log(
  `\n${result.msPerCheck} ms per check · context model re-asked ${pendingRetries}×, lost ${pendingLost} · results in ${out}`,
);
