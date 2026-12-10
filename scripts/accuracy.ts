/**
 * Scores Barg on the fixed accuracy test (bench/accuracy/texts.txt).
 *
 *   npx tsx scripts/accuracy.ts                    # this checkout
 *   npx tsx scripts/accuracy.ts --src ../barg-old  # another checkout
 *   npx tsx scripts/accuracy.ts --details          # every miss and false alarm
 *   npx tsx scripts/accuracy.ts --json out.json    # all numbers as JSON
 *
 * See bench/accuracy/README.md for the format and the conventions.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";

const { values: args } = parseArgs({
  options: {
    src: { type: "string", default: "." },
    details: { type: "boolean", default: false },
    json: { type: "string" },
    texts: { type: "string", default: "bench/accuracy/texts.txt" },
  },
});

export interface Mistake {
  start: number;
  end: number;
  right: string[];
  tag: string;
  optional: boolean;
}
export interface TestText {
  id: string;
  source: string;
  title: string;
  text: string;
  mistakes: Mistake[];
}

const MARK = /\{\{([\s\S]*?)(=>|~>)([\s\S]*?)(?:\s#(\w+))?\}\}/g;

/** Parses one block's body: the original text and its marked mistakes. */
export function parseMarked(body: string): Omit<TestText, "id" | "source" | "title"> {
  let text = "";
  const mistakes: Mistake[] = [];
  let last = 0;
  for (const match of body.matchAll(MARK)) {
    text += body.slice(last, match.index);
    const [, wrong, arrow, right, tag] = match;
    mistakes.push({
      start: text.length,
      end: text.length + wrong.length,
      right: right.split("||"),
      tag: tag ?? "other",
      optional: arrow === "~>",
    });
    text += wrong;
    last = match.index! + match[0].length;
  }
  text += body.slice(last);
  if (/\{\{|\}\}/.test(text)) throw new Error(`Unclosed mark in: ${body.slice(0, 80)}`);
  return { text, mistakes };
}

export function parseTexts(raw: string): TestText[] {
  return raw
    .split(/\n(?=# \d{3} )/)
    .map((block) => block.trim())
    .filter((block) => block.startsWith("# "))
    .map((block) => {
      const [head, ...rest] = block.split("\n");
      const match = /^# (\d{3}) (\w+) \| (.*)$/.exec(head);
      if (!match) throw new Error(`Bad header: ${head}`);
      return {
        id: match[1],
        source: match[2],
        title: match[3],
        ...parseMarked(rest.join("\n")),
      };
    });
}

interface Found {
  offset: number;
  length: number;
  replacements: string[];
  ruleId: string;
  autoFix?: boolean;
}

/** The three ezafe spellings, and ZWNJ around them, compare equal. */
const same = (text: string) => text.replace(/ۀ/g, "هٔ").replace(/‌+/g, "‌");

const overlaps = (issue: Found, start: number, end: number) =>
  issue.offset < end && issue.offset + issue.length > start;

/** Applies each issue's first suggestion inside [from, to). */
function applyFirst(text: string, issues: Found[], from: number, to: number) {
  let out = text.slice(from, to);
  for (const issue of [...issues].sort((a, b) => b.offset - a.offset))
    out =
      out.slice(0, issue.offset - from) +
      (issue.replacements[0] ?? "") +
      out.slice(issue.offset + issue.length - from);
  return out;
}

const pct = (n: number, d: number) => (d ? Math.round((1000 * n) / d) / 10 : 0);

async function main() {
  const texts = parseTexts(await readFile(args.texts, "utf8"));
  const { createLtChecker } = await import(
    pathToFileURL(path.resolve(args.src, "src/lt-engine.ts")).href
  );
  const { loadWrongWords } = await import(
    pathToFileURL(path.resolve(args.src, "scripts/wrong-word-node.ts")).href
  );
  const [wasm, pack, aff, dic] = await Promise.all([
    readFile("node_modules/lingotweaker-wasm/web/lt_wasm_bg.wasm"),
    readFile("node_modules/lingotweaker-data-fa/packs/fa.pack.gz"),
    readFile("node_modules/dictionary-fa/index.aff", "utf8"),
    readFile("node_modules/dictionary-fa/index.dic", "utf8"),
  ]);
  const checker = createLtChecker(
    "fa",
    async () => ({
      wasm: Uint8Array.from(wasm).buffer,
      pack: gunzipSync(pack),
      dictionary: { aff, dic },
    }),
    loadWrongWords,
  );

  const total = { mistakes: 0, caught: 0, right: 0, flags: 0, onMistake: 0, onOptional: 0, words: 0, autoFixes: 0, wrongAutoFixes: 0, halfAutoFixes: 0 };
  const byTag: Record<string, { mistakes: number; caught: number; right: number }> = {};
  const bySource: Record<string, { mistakes: number; caught: number; flags: number; onMistake: number }> = {};
  const falseAlarmsByRule: Record<string, number> = {};
  const notes: string[] = [];
  for (const t of texts) {
    let result;
    do result = await checker.checkWithStatus(t.text, { persianRegister: "auto" });
    while (result.pending);
    const issues: Found[] = result.issues;
    const src = (bySource[t.source] ??= { mistakes: 0, caught: 0, flags: 0, onMistake: 0 });
    total.words += t.text.split(/\s+/).filter(Boolean).length;
    const textNotes: string[] = [];
    const wrongFixed: Mistake[] = [];
    for (const m of t.mistakes.filter((m) => !m.optional)) {
      const mine = issues.filter((i) => overlaps(i, m.start, m.end));
      const from = Math.min(m.start, ...mine.map((i) => i.offset));
      const to = Math.max(m.end, ...mine.map((i) => i.offset + i.length));
      const got = mine.length ? same(applyFirst(t.text, mine, from, to)) : "";
      const right =
        mine.length > 0 &&
        m.right.some(
          (r) => same(t.text.slice(from, m.start) + r + t.text.slice(m.end, to)) === got,
        );
      const tag = (byTag[m.tag] ??= { mistakes: 0, caught: 0, right: 0 });
      total.mistakes++, src.mistakes++, tag.mistakes++;
      if (mine.length) total.caught++, src.caught++, tag.caught++;
      if (right) total.right++, tag.right++;
      else if (mine.length) wrongFixed.push(m);
      if (!right)
        textNotes.push(
          `${mine.length ? "wrong fix" : "missed"} [${m.tag}] «${t.text.slice(m.start, m.end)}» → «${m.right[0]}»${mine.length ? ` (Barg: «${mine[0].replacements[0] ?? ""}»)` : ""}`,
        );
    }
    for (const issue of issues) {
      const hits = t.mistakes.filter((m) => overlaps(issue, m.start, m.end));
      const onMistake = hits.some((m) => !m.optional);
      if (issue.autoFix) {
        total.autoFixes++;
        if (!onMistake && !hits.length) total.wrongAutoFixes++;
        // On a mistake, but what it leaves is still not a right form.
        else if (wrongFixed.some((m) => overlaps(issue, m.start, m.end)))
          total.halfAutoFixes++;
      }
      if (!onMistake && hits.length) {
        total.onOptional++;
        continue;
      }
      total.flags++, src.flags++;
      if (onMistake) total.onMistake++, src.onMistake++;
      else {
        falseAlarmsByRule[issue.ruleId] = (falseAlarmsByRule[issue.ruleId] ?? 0) + 1;
        textNotes.push(
          `false alarm (${issue.ruleId}${issue.autoFix ? ", automatic" : ""}) «${t.text.slice(issue.offset, issue.offset + issue.length)}» → «${issue.replacements[0] ?? ""}»`,
        );
      }
    }
    if (textNotes.length) notes.push(`${t.id} ${t.source} | ${t.title}\n  ${textNotes.join("\n  ")}`);
  }

  const precision = pct(total.onMistake, total.flags);
  const caught = pct(total.caught, total.mistakes);
  const accuracy =
    precision + caught ? Math.round((20 * precision * caught) / (precision + caught)) / 10 : 0;
  const summary = {
    texts: texts.length,
    words: total.words,
    mistakes: total.mistakes,
    accuracy,
    caught,
    precision,
    rightFix: pct(total.right, total.mistakes),
    flags: total.flags,
    falseAlarms: total.flags - total.onMistake,
    flagsOnOptional: total.onOptional,
    automaticFixes: total.autoFixes,
    automaticFixesOnCorrectText: total.wrongAutoFixes,
    automaticFixesLeavingAMistake: total.halfAutoFixes,
    byTag: Object.fromEntries(
      Object.entries(byTag)
        .sort((a, b) => b[1].mistakes - a[1].mistakes)
        .map(([k, v]) => [k, { mistakes: v.mistakes, caught: pct(v.caught, v.mistakes), rightFix: pct(v.right, v.mistakes) }]),
    ),
    bySource: Object.fromEntries(
      Object.entries(bySource).map(([k, v]) => [
        k,
        { mistakes: v.mistakes, caught: pct(v.caught, v.mistakes), precision: pct(v.onMistake, v.flags) },
      ]),
    ),
    falseAlarmsByRule,
  };
  if (args.details) console.log(notes.join("\n\n") + "\n");
  console.log(
    `${summary.texts} texts, ${summary.words} words, ${summary.mistakes} mistakes\n` +
      `accuracy ${accuracy}%  caught ${caught}%  precision ${precision}%  right fix ${summary.rightFix}%\n` +
      `${summary.flags} flags, ${summary.falseAlarms} false alarms, ${summary.flagsOnOptional} on optional spans; ` +
      `${summary.automaticFixes} automatic fixes: ${summary.automaticFixesOnCorrectText} on correct text, ${summary.automaticFixesLeavingAMistake} that leave a mistake not fully fixed`,
  );
  console.log("by kind:");
  for (const [tag, v] of Object.entries(summary.byTag))
    console.log(`  ${tag.padEnd(12)} ${String(v.mistakes).padStart(4)} mistakes  caught ${v.caught}%  right fix ${v.rightFix}%`);
  console.log("by source:");
  for (const [k, v] of Object.entries(summary.bySource))
    console.log(`  ${k.padEnd(12)} ${String(v.mistakes).padStart(4)} mistakes  caught ${v.caught}%  precision ${v.precision}%`);
  console.log("false alarms by rule:", JSON.stringify(falseAlarmsByRule));
  if (args.json) await writeFile(args.json, JSON.stringify({ ...summary, details: notes }, null, 2));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
