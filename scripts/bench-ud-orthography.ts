// Sarv against hand-checked Persian orthography: the test sentences of the
// Persian Universal Dependencies treebank (UD_Persian-PerDT), whose `# text`
// lines are edited, published prose (news, academic writing, magazines,
// fiction) with half-spaces, written ezafe (هٔ) and tanvin (ً) as their
// writers and annotators left them. Four measures:
//
//   1. False alarms: the checker (formal register) on the gold sentences;
//      flags per 1,000 words by rule, with examples to read by hand.
//   2. Half-spaces: every ZWNJ replaced by a space, and every ZWNJ deleted;
//      how many gold half-space words Sarv's cards restore, and how many of
//      its spacing cards are right.
//   3. Ezafe: written هٔ removed; fa-ezafe recall and precision. The
//      treebank has no ezafe feature, so where the writers left ezafe
//      unwritten is estimated from the dependency tree (a noun or adjective
//      followed by its nmod, amod or flat), and fa-ezafe on the gold text is split by
//      that estimate.
//   4. Tanvin: ً removed; fa-tanvin recall and precision.
//
//   node bench/fetch.mjs                                  # once: the data
//   npx tsx scripts/bench-ud-orthography.ts               # score this checkout
//   npx tsx scripts/bench-ud-orthography.ts --src DIR --label NAME   # another checkout
//   npx tsx scripts/bench-ud-orthography.ts --limit 300 --examples 12 --out FILE
//   npx tsx scripts/bench-ud-orthography.ts --split dev   # the dev sentences
//
// Run from this checkout's root: the data, node_modules and public/tinyfix
// are read from here, and only src/ (and scripts/wrong-word-node.ts) from
// --src.
//
// Data: UD_Persian-PerDT (Rasooli et al., "The Persian Dependency Treebank
// Made Universal", 2020), CC BY-SA 4.0, github.com/UniversalDependencies/
// UD_Persian-PerDT at the commit in bench/data/ud-perdt/REVISION. Not
// committed; bench/fetch.mjs downloads it.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
  options: {
    src: { type: "string", default: "." },
    label: { type: "string", default: "current" },
    split: { type: "string", default: "test" },
    limit: { type: "string" },
    examples: { type: "string", default: "8" },
    out: { type: "string" },
    "no-context-model": { type: "boolean", default: false },
  },
});
const EXAMPLES = Number(args.examples);
const DATA = "bench/data/ud-perdt";

interface Issue {
  ruleId: string;
  offset: number;
  length: number;
  original?: string;
  replacements: string[];
  autoFix?: boolean;
}
type Check = (text: string) => Promise<Issue[]>;

// ── The checker, from --src ────────────────────────────────────────────────
const [wasm, pack, aff, dic] = await Promise.all([
  readFile("node_modules/lingotweaker-wasm/web/lt_wasm_bg.wasm"),
  readFile("node_modules/lingotweaker-data-fa/packs/fa.pack.gz"),
  readFile("node_modules/dictionary-fa/index.aff", "utf8"),
  readFile("node_modules/dictionary-fa/index.dic", "utf8"),
]);
async function sarvChecker(src: string): Promise<Check> {
  const { createLtChecker } = await import(
    pathToFileURL(path.resolve(src, "src/lt-engine.ts")).href
  );
  const loadWrongWords = args["no-context-model"]
    ? undefined
    : await import(
        pathToFileURL(path.resolve(src, "scripts/wrong-word-node.ts")).href
      ).then(
        (module) => module.loadWrongWords,
        () => undefined,
      );
  // Loaded before the first sentence, and said aloud: a checkout without the
  // model, or one that fails to load it, scores without fa-wrong-word cards.
  if (loadWrongWords) await loadWrongWords();
  contextModel = !!loadWrongWords;
  console.error(`context model (tinyfix-fa): ${contextModel ? "loaded" : "off"}`);
  const checker = createLtChecker(
    "fa",
    async () => ({
      wasm: Uint8Array.from(wasm).buffer,
      pack: gunzipSync(pack),
      dictionary: { aff, dic },
    }),
    loadWrongWords,
  );
  const options = { persianRegister: "formal" };
  if (!checker.checkWithStatus)
    return (text) => checker.check(text, options);
  // The engine gives the context model WRONG_WORD_WAIT_MS and otherwise
  // answers without its cards (and without the fixes it makes sure of), so a
  // slow moment would change the numbers. Ask again until it has answered.
  return async (text) => {
    for (let attempt = 0; ; attempt++) {
      const { issues, pending } = await checker.checkWithStatus(text, options);
      if (!pending) return issues;
      pendingChecks++;
      if (attempt >= 5) {
        unansweredChecks++;
        return issues;
      }
    }
  };
}
let contextModel = false,
  pendingChecks = 0,
  unansweredChecks = 0;
const check = await sarvChecker(args.src!);

// ── The treebank ───────────────────────────────────────────────────────────
interface Word {
  id: number;
  form: string;
  upos: string;
  head: number;
  deprel: string;
}
interface Token {
  form: string;
  start: number;
  end: number;
  /** The syntactic words of this surface token (more than one for clitics). */
  words: number[];
}
interface Sentence {
  id: string;
  text: string;
  words: Map<number, Word>;
  tokens: Token[];
}

function parse(raw: string) {
  const sentences: Sentence[] = [];
  let misaligned = 0;
  for (const block of raw.split(/\n\s*\n/)) {
    const lines = block.split("\n").filter(Boolean);
    const id = lines.find((l) => l.startsWith("# sent_id = "))?.slice(12);
    const text = lines.find((l) => l.startsWith("# text = "))?.slice(9);
    if (!id || text === undefined) continue;
    const words = new Map<number, Word>();
    const surface: { form: string; words: number[] }[] = [];
    let rangeEnd = 0;
    for (const line of lines) {
      if (line.startsWith("#")) continue;
      const cols = line.split("\t");
      if (cols.length !== 10) continue;
      const range = cols[0].match(/^(\d+)-(\d+)$/);
      if (range) {
        const [a, b] = [Number(range[1]), Number(range[2])];
        surface.push({
          form: cols[1],
          words: Array.from({ length: b - a + 1 }, (_, i) => a + i),
        });
        rangeEnd = b;
        continue;
      }
      if (cols[0].includes(".")) continue;
      const word = {
        id: Number(cols[0]),
        form: cols[1],
        upos: cols[3],
        head: Number(cols[6]),
        deprel: cols[7],
      };
      words.set(word.id, word);
      if (word.id > rangeEnd) surface.push({ form: word.form, words: [word.id] });
    }
    // Find each surface token in the text, in order.
    const tokens: Token[] = [];
    let cursor = 0,
      ok = true;
    for (const s of surface) {
      const at = text.indexOf(s.form, cursor);
      if (at < 0 || text.slice(cursor, at).trim()) {
        ok = false;
        break;
      }
      tokens.push({ form: s.form, start: at, end: at + s.form.length, words: s.words });
      cursor = at + s.form.length;
    }
    if (!ok) {
      misaligned++;
      continue;
    }
    sentences.push({ id, text, words, tokens });
  }
  return { sentences, misaligned };
}

const readSplit = (split: string) =>
  readFile(`${DATA}/fa_perdt-ud-${split}.conllu`, "utf8");
const parsed = parse(await readSplit(args.split!));
const sentences = args.limit
  ? parsed.sentences.slice(0, Number(args.limit))
  : parsed.sentences;

// ── Helpers ────────────────────────────────────────────────────────────────
const ZWNJ = "‌";
const HAMZA_ABOVE = "ٔ";
const TANVIN = "ً";
const norm = (s: string) =>
  s
    .replace(/ۀ/g, "هٔ")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/‏|‎/g, "");
/** A Persian word: an Arabic-script letter, so not ، ؛ ؟ or digits alone. */
const isPersian = (s: string) => /(?=[؀-ۿ])\p{L}/u.test(s);
const pct = (n: number, d: number) =>
  d ? Math.round((1000 * n) / d) / 10 : null;
const context = (text: string, start: number, end: number, rep?: string) =>
  `…${text.slice(Math.max(0, start - 30), start)}[${text.slice(start, end)}${
    rep !== undefined ? ` → ${rep || "∅"}` : ""
  }]${text.slice(end, end + 30)}…`.replace(/\n/g, " ");
/** Spread-out samples rather than the first few. */
const spread = <T>(items: T[], n: number) =>
  items.length <= n
    ? items
    : Array.from({ length: n }, (_, i) => items[Math.floor((i * items.length) / n)]);

/** A corrupted copy of `gold` and, for each of its characters, the gold
 * index it came from. */
interface Corrupted {
  text: string;
  from: number[];
}
function corrupt(
  gold: string,
  edit: (ch: string, i: number) => string,
): Corrupted {
  let text = "";
  const from: number[] = [];
  for (let i = 0; i < gold.length; i++) {
    const out = edit(gold[i], i);
    for (const ch of out) {
      text += ch;
      from.push(i);
    }
  }
  return { text, from };
}
/** The gold span a corrupted span stands for: deleted characters at its
 * edges are left out, those inside are kept. */
function goldSpan(c: Corrupted, start: number, end: number, gold: string) {
  const at = (k: number) => (k < c.from.length ? c.from[k] : gold.length);
  if (end <= start) {
    // An insertion: whatever was deleted at that point.
    const before = start > 0 ? c.from[start - 1] + 1 : 0;
    return [before, at(start)];
  }
  // A deleted mark (هٔ, ً) at the end belongs to the word.
  let e = c.from[end - 1] + 1;
  while (e < at(end) && /\p{M}/u.test(gold[e])) e++;
  return [at(start), e];
}
/** Applies the first suggestion of each issue, last first. */
function apply(text: string, issues: Issue[]) {
  let out = text;
  for (const i of [...issues].sort((a, b) => b.offset - a.offset))
    out =
      out.slice(0, i.offset) +
      (i.replacements[0] ?? "") +
      out.slice(i.offset + i.length);
  return out;
}
/** Gold tokens that a corrupted copy changed, each with the issues that
 * touch it and whether their first suggestions restore it. */
function score(
  gold: string,
  c: Corrupted,
  tokens: Token[],
  issues: Issue[],
  accept: (i: Issue) => boolean = () => true,
) {
  const spans = issues.map((i) =>
    goldSpan(c, i.offset, i.offset + i.length, gold),
  );
  return tokens.map((t) => {
    const touching = issues.filter((_, k) => {
      const [s, e] = spans[k];
      return s < t.end && (e > t.start || (e === s && s === t.start));
    });
    const used = touching.filter(accept);
    // The corrupted window covering the token and the issues used.
    let cs = c.from.findIndex((g) => g >= t.start);
    if (cs < 0) cs = c.text.length;
    let ce = cs;
    while (ce < c.text.length && c.from[ce] < t.end) ce++;
    for (const i of used) {
      cs = Math.min(cs, i.offset);
      ce = Math.max(ce, i.offset + i.length);
    }
    const [gs, ge] = goldSpan(c, cs, ce, gold);
    const local = used.map((i) => ({ ...i, offset: i.offset - cs }));
    const fixed = apply(c.text.slice(cs, ce), local);
    return {
      token: t,
      touching,
      restored: used.length > 0 && norm(fixed) === norm(gold.slice(gs, ge)),
    };
  });
}
const sansSpacing = (s: string) => norm(s).replace(/[‌\s]/g, "");
const isSpacingCard = (i: Issue, text: string) => {
  const original = text.slice(i.offset, i.offset + i.length);
  const rep = i.replacements[0];
  return rep !== undefined && rep !== original && sansSpacing(rep) === sansSpacing(original);
};
const sameIssue = (a: Issue, b: Issue) =>
  a.ruleId === b.ruleId && a.replacements[0] === b.replacements[0];

const t0 = Date.now();
const goldIssues = new Map<string, Issue[]>();
for (const s of sentences) goldIssues.set(s.id, await check(s.text));

// ── 1. False alarms on the gold sentences ──────────────────────────────────
const wordCount = sentences.reduce(
  (n, s) => n + s.tokens.filter((t) => isPersian(t.form)).length,
  0,
);
const byRule = new Map<string, { count: number; autoFix: number; samples: string[] }>();
for (const s of sentences)
  for (const i of goldIssues.get(s.id)!) {
    const e = byRule.get(i.ruleId) ?? { count: 0, autoFix: 0, samples: [] };
    e.count++;
    e.autoFix += +!!i.autoFix;
    e.samples.push(
      `${s.id}: ${context(s.text, i.offset, i.offset + i.length, i.replacements[0])}`,
    );
    byRule.set(i.ruleId, e);
  }
const falseAlarms = {
  sentences: sentences.length,
  words: wordCount,
  flags: [...byRule.values()].reduce((n, e) => n + e.count, 0),
  sentencesFlagged: sentences.filter((s) => goldIssues.get(s.id)!.length).length,
  byRule: Object.fromEntries(
    [...byRule.entries()]
      .sort((a, b) => b[1].count - a[1].count)
      .map(([rule, e]) => [
        rule,
        {
          count: e.count,
          per1000Words: Math.round((10000 * e.count) / wordCount) / 10,
          autoFix: e.autoFix,
          examples: spread(e.samples, EXAMPLES),
        },
      ]),
  ),
};

// ── 2. Half-spaces ─────────────────────────────────────────────────────────
const SUFFIXES = ["ی", "ای", "ام", "ات", "اش", "ایم", "اید", "اند", "یی"];
function zwnjKind(form: string) {
  const parts = form.split(ZWNJ);
  if (/^ن?می$/.test(parts[0])) return "mi- prefix";
  if (parts.slice(1).some((p) => /^ها(ی|یی|یم|یت|یش|یمان|یتان|یشان)?$/.test(p)))
    return "-ha plural";
  if (parts.slice(1).some((p) => /^تر(ین)?$/.test(p))) return "-tar/-tarin";
  if (parts.slice(1).some((p) => SUFFIXES.includes(p))) return "other suffix";
  return "compound/other";
}
async function halfSpaces(variant: "space" | "deleted") {
  const tally = {
    words: 0,
    caught: 0,
    restored: 0,
    restoredByAutoFix: 0,
    spacingCards: 0,
    spacingCardsRight: 0,
    spacingCardsAlsoOnGold: 0,
  };
  const byKind: Record<string, { words: number; caught: number; restored: number }> = {};
  const restoredBy: Record<string, number> = {};
  const spacingByRule: Record<string, { cards: number; right: number; alsoOnGold: number }> = {};
  /** Cards on a corrupted word that do not restore it. */
  const wrongByRule: Record<string, number> = {};
  const misses: string[] = [],
    wrong: string[] = [],
    badSpacing: string[] = [];
  for (const s of sentences) {
    if (!s.text.includes(ZWNJ)) continue;
    const c = corrupt(s.text, (ch) =>
      ch === ZWNJ ? (variant === "space" ? " " : "") : ch,
    );
    const issues = await check(c.text);
    const targets = s.tokens.filter((t) => t.form.includes(ZWNJ));
    const results = score(s.text, c, targets, issues);
    const autoResults = score(s.text, c, targets, issues, (i) => !!i.autoFix);
    // A card can touch two half-space words (a word-repeat card over both):
    // count it once, and not as wrong when it restores one of them.
    const helped = new Set(results.filter((r) => r.restored).flatMap((r) => r.touching));
    const counted = new Set<Issue>();
    results.forEach((r, k) => {
      const kind = zwnjKind(r.token.form);
      const b = (byKind[kind] ??= { words: 0, caught: 0, restored: 0 });
      tally.words++;
      b.words++;
      if (r.touching.length) {
        tally.caught++;
        b.caught++;
      }
      if (r.restored) {
        tally.restored++;
        b.restored++;
        for (const rule of new Set(r.touching.map((i) => i.ruleId)))
          restoredBy[rule] = (restoredBy[rule] ?? 0) + 1;
      } else {
        for (const i of r.touching) {
          if (helped.has(i) || counted.has(i)) continue;
          counted.add(i);
          wrongByRule[i.ruleId] = (wrongByRule[i.ruleId] ?? 0) + 1;
          wrong.push(
            `${i.ruleId}: gold «${r.token.form}» ${context(c.text, i.offset, i.offset + i.length, i.replacements[0])}`,
          );
        }
        if (!r.touching.length) misses.push(`${kind}: «${r.token.form}»`);
      }
      if (autoResults[k].restored) tally.restoredByAutoFix++;
    });
    // Precision: every card whose edit only moves spaces and half-spaces.
    const gold = goldIssues.get(s.id)!;
    for (const i of issues) {
      if (!isSpacingCard(i, c.text)) continue;
      const [gs, ge] = goldSpan(c, i.offset, i.offset + i.length, s.text);
      const right = norm(i.replacements[0]) === norm(s.text.slice(gs, ge));
      const onGold = gold.some(
        (g) => sameIssue(g, i) && g.offset === gs && g.length === ge - gs,
      );
      const r = (spacingByRule[i.ruleId] ??= { cards: 0, right: 0, alsoOnGold: 0 });
      tally.spacingCards++;
      r.cards++;
      if (right) {
        tally.spacingCardsRight++;
        r.right++;
      } else {
        if (onGold) {
          tally.spacingCardsAlsoOnGold++;
          r.alsoOnGold++;
        }
        badSpacing.push(
          `${i.ruleId}${onGold ? " (also on gold)" : ""}: ${context(c.text, i.offset, i.offset + i.length, i.replacements[0])}  gold «${s.text.slice(gs, ge)}»`,
        );
      }
    }
  }
  return {
    variant: variant === "space" ? "ZWNJ → space" : "ZWNJ deleted",
    halfSpaceWords: tally.words,
    recallCaught: pct(tally.caught, tally.words),
    recallRestored: pct(tally.restored, tally.words),
    recallRestoredByAutoFix: pct(tally.restoredByAutoFix, tally.words),
    counts: tally,
    spacingCardPrecision: pct(tally.spacingCardsRight, tally.spacingCards),
    byKind: Object.fromEntries(
      Object.entries(byKind)
        .sort((a, b) => b[1].words - a[1].words)
        .map(([k, b]) => [
          k,
          { ...b, recallRestored: pct(b.restored, b.words) },
        ]),
    ),
    restoredByRule: restoredBy,
    spacingCardsByRule: spacingByRule,
    wrongCardsOnCorruptedWordsByRule: wrongByRule,
    examples: {
      missed: spread(misses, EXAMPLES * 2),
      wrongCards: spread(wrong, EXAMPLES * 2),
      wrongSpacingCards: spread(badSpacing, EXAMPLES * 2),
    },
  };
}

// ── 3. Ezafe ───────────────────────────────────────────────────────────────
/** Forms written with هٔ anywhere in the treebank, without it: the words
 * these writers treat as taking a written ezafe (so not راه, گروه, ماه). */
const attested = new Set<string>();
for (const split of ["train", "dev", "test"]) {
  const raw = await readSplit(split).catch(() => "");
  // Split on anything but letters and marks: half-spaces (so the set holds
  // the last part of a compound, نامه of موافقت‌نامهٔ) and punctuation
  // (خانهٔ، is خانهٔ).
  for (const m of raw.matchAll(/^# text = (.*)$/gm))
    for (const w of norm(m[1]).split(/[^\p{L}\p{M}]+/u))
      if (w.endsWith("ه" + HAMZA_ABOVE)) attested.add(w.slice(0, -1));
}
/** Looked up as the set was built: by the part after the last half-space. */
const isAttested = (form: string) =>
  attested.has(norm(form).replace(/هٔ$/, "ه").split(ZWNJ).pop()!);
/** Syntactic ezafe after word k, read off the tree: the next word starts a
 * right-hand nmod or amod of a word at or before k, within whose phrase k
 * lies (کتاب [بزرگ] [من]); or k is a determiner or preposition in front of
 * its head, of a kind written with هٔ elsewhere (همهٔ, دربارهٔ). */
const SIMPLE_PREPOSITIONS = new Set("به از در با بر تا چون جز".split(" "));
const QUANTITY_NOUNS = new Set("همه عده گونه".split(" "));
const QUANTITY_DETERMINERS = new Set("این آن یک هیچ چند همین همان".split(" "));
function ezafeAfter(s: Sentence, k: number) {
  const word = s.words.get(k);
  if (!word || word.upos === "PUNCT") return false;
  const leftmost = new Map<number, number>();
  const lm = (id: number): number => {
    if (leftmost.has(id)) return leftmost.get(id)!;
    let m = id;
    for (const w of s.words.values()) if (w.head === id) m = Math.min(m, lm(w.id));
    leftmost.set(id, m);
    return m;
  };
  const dominates = (a: number, b: number) => {
    for (let x = b, n = 0; x && n < 200; x = s.words.get(x)?.head ?? 0, n++)
      if (x === a) return true;
    return false;
  };
  // A modifier opened by a simple preposition takes none (توجه به، حمله به),
  // nor do quantity words after a determiner (این همه، یک عده، هیچ گونه).
  const next = s.words.get(k + 1);
  if (next?.upos === "ADP" && SIMPLE_PREPOSITIONS.has(next.form)) return false;
  // The tree hangs the rest of the phrase on these, though none is written
  // or said with an ezafe: یک عده افراد، این همه مشکلات، همه چیز، 40 دقیقه
  // بارندگی، نقطه نقطه.
  const prev = s.words.get(k - 1);
  if (QUANTITY_NOUNS.has(word.form) && prev && QUANTITY_DETERMINERS.has(prev.form))
    return false;
  if (word.form === "همه" && next && /^(چیز|کس)/.test(next.form)) return false;
  if (prev?.upos === "NUM" || next?.form === word.form) return false;
  for (const w of s.words.values()) {
    const rel = w.deprel.split(":")[0];
    // Also multiword names (شبکهٔ نمایش، قوهٔ قضائیه: flat) and an
    // adjective's complement (آمادهٔ حرکت: obl:arg without a preposition).
    const modifier =
      rel === "nmod" ||
      rel === "amod" ||
      rel === "flat" ||
      (w.deprel === "obl:arg" && w.head === k && word.upos === "ADJ");
    if (modifier && w.id > k && w.head <= k && lm(w.id) === k + 1 && dominates(w.head, k))
      return true;
  }
  const rel = word.deprel.split(":")[0];
  return (
    (rel === "det" || rel === "case") &&
    word.head > k &&
    isAttested(word.form)
  );
}
async function ezafe() {
  const written = { sites: 0, proxyAgrees: 0, restored: 0, caught: 0 };
  const missedPatterns: Record<string, number> = {};
  /** ه-final words the tree says carry ezafe, written without هٔ. */
  const unwritten = { attested: 0, attestedFlaggedOnGold: 0, other: 0, otherFlaggedOnGold: 0 };
  const onGold = { total: 0, unwrittenAttested: 0, unwrittenOther: 0, noTreeEzafe: 0 };
  const stripped = { cards: 0, writtenRight: 0, writtenWrongForm: 0, unwrittenAttested: 0, unwrittenOther: 0, noTreeEzafe: 0 };
  const ex = {
    unwrittenAttested: [] as string[],
    unwrittenOther: [] as string[],
    goldFlagsNoTreeEzafe: [] as string[],
    strippedMissed: [] as string[],
    proxyDisagrees: [] as string[],
  };
  const lastWord = (t: Token) => t.words[t.words.length - 1];
  for (const s of sentences) {
    const gold = goldIssues.get(s.id)!.filter((i) => i.ruleId === "fa-ezafe");
    onGold.total += gold.length;
    const classify = (t: Token) => {
      const form = norm(t.form);
      if (form.endsWith("هٔ")) return "written";
      if (!form.endsWith("ه") || t.words.length > 1) return "none";
      if (!ezafeAfter(s, lastWord(t))) return "none";
      return isAttested(form) ? "unwrittenAttested" : "unwrittenOther";
    };
    const tokenAt = (offset: number) =>
      s.tokens.find((t) => t.start <= offset && offset < t.end);
    for (const t of s.tokens) {
      const kind = classify(t);
      if (kind === "written") {
        written.sites++;
        if (ezafeAfter(s, lastWord(t))) written.proxyAgrees++;
        else {
          const w = s.words.get(lastWord(t))!;
          const next = s.words.get(lastWord(t) + 1);
          const key = `${w.upos}:${w.deprel} → next ${next ? `${next.upos}:${next.deprel}${next.head === w.id ? "(child)" : next.head < w.id ? "(left head)" : ""}` : "end"}`;
          missedPatterns[key] = (missedPatterns[key] ?? 0) + 1;
          if (ex.proxyDisagrees.length < 200) ex.proxyDisagrees.push(`${key}: ${context(s.text, t.start, t.end)}`);
        }
      } else if (kind === "unwrittenAttested" || kind === "unwrittenOther") {
        const flagged = gold.some((i) => i.offset < t.end && i.offset + i.length > t.start);
        if (kind === "unwrittenAttested") {
          unwritten.attested++;
          unwritten.attestedFlaggedOnGold += +flagged;
          ex.unwrittenAttested.push(`${flagged ? "flagged" : "silent"}: ${context(s.text, t.start, t.end)}`);
        } else {
          unwritten.other++;
          unwritten.otherFlaggedOnGold += +flagged;
          ex.unwrittenOther.push(`${flagged ? "flagged" : "silent"}: ${context(s.text, t.start, t.end)}`);
        }
      }
    }
    for (const i of gold) {
      const t = tokenAt(i.offset);
      const kind = t ? classify(t) : "none";
      if (kind === "unwrittenAttested") onGold.unwrittenAttested++;
      else if (kind === "unwrittenOther") onGold.unwrittenOther++;
      else {
        onGold.noTreeEzafe++;
        ex.goldFlagsNoTreeEzafe.push(`${s.id}: ${context(s.text, i.offset, i.offset + i.length, i.replacements[0])}`);
      }
    }
    // Written marks removed.
    if (!/هٔ|ۀ/.test(s.text)) continue;
    const c = corrupt(s.text, (ch, k) =>
      ch === "ۀ" ? "ه" : ch === HAMZA_ABOVE && s.text[k - 1] === "ه" ? "" : ch,
    );
    const issues = (await check(c.text)).filter((i) => i.ruleId === "fa-ezafe");
    const sites = s.tokens.filter((t) => classify(t) === "written");
    for (const r of score(s.text, c, sites, issues)) {
      written.caught += +(r.touching.length > 0);
      written.restored += +r.restored;
      if (!r.restored) ex.strippedMissed.push(`${r.touching.length ? "wrong form" : "missed"}: ${context(s.text, r.token.start, r.token.end)}`);
    }
    for (const i of issues) {
      stripped.cards++;
      const [gs] = goldSpan(c, i.offset, i.offset + i.length, s.text);
      const t = tokenAt(gs);
      const kind = t ? classify(t) : "none";
      if (kind === "written")
        norm(i.replacements[0] ?? "") === norm(t!.form)
          ? stripped.writtenRight++
          : stripped.writtenWrongForm++;
      else if (kind === "unwrittenAttested") stripped.unwrittenAttested++;
      else if (kind === "unwrittenOther") stripped.unwrittenOther++;
      else stripped.noTreeEzafe++;
    }
  }
  return {
    note:
      "The treebank has no ezafe annotation: written ezafe is هٔ in the text (no ۀ or ه‌ی in PerDT); unwritten ezafe is estimated from the tree. 'attested' = the word is written with هٔ somewhere in PerDT (train+dev+test), which leaves out pronounced-h words like راه and گروه.",
    writtenMarks: {
      ...written,
      proxyCoverage: pct(written.proxyAgrees, written.sites),
      recallCaught: pct(written.caught, written.sites),
      recallRestored: pct(written.restored, written.sites),
      proxyMissPatterns: Object.fromEntries(
        Object.entries(missedPatterns).sort((a, b) => b[1] - a[1]).slice(0, 12),
      ),
    },
    writersMarkingRate: {
      writtenSites: written.sites,
      unwrittenTreeEzafeAttested: unwritten.attested,
      unwrittenTreeEzafeOther: unwritten.other,
      /** Of ه-final ezafe sites (attested words), the share written هٔ. */
      writtenShareAttested: pct(written.sites, written.sites + unwritten.attested),
      writtenShareAll: pct(written.sites, written.sites + unwritten.attested + unwritten.other),
    },
    faEzafeOnGold: {
      ...onGold,
      per1000Words: Math.round((10000 * onGold.total) / wordCount) / 10,
      fireRateAtUnwrittenAttested: pct(unwritten.attestedFlaggedOnGold, unwritten.attested),
      fireRateAtUnwrittenOther: pct(unwritten.otherFlaggedOnGold, unwritten.other),
    },
    faEzafeOnStripped: {
      ...stripped,
      precisionStrict: pct(stripped.writtenRight, stripped.cards),
      precisionCountingUnwrittenTreeEzafe: pct(
        stripped.writtenRight + stripped.unwrittenAttested + stripped.unwrittenOther,
        stripped.cards,
      ),
    },
    examples: {
      unwrittenAttested: spread(ex.unwrittenAttested, EXAMPLES * 3),
      unwrittenOther: spread(ex.unwrittenOther, EXAMPLES * 3),
      goldFlagsNoTreeEzafe: spread(ex.goldFlagsNoTreeEzafe, EXAMPLES * 2),
      strippedMissed: spread(ex.strippedMissed, EXAMPLES * 2),
      proxyDisagrees: spread(ex.proxyDisagrees, EXAMPLES * 2),
    },
  };
}

// ── 4. Tanvin ──────────────────────────────────────────────────────────────
async function tanvin() {
  const t = { sites: 0, caught: 0, restored: 0, restoredByAutoFix: 0, cards: 0, cardsRight: 0, cardsElsewhere: 0 };
  const onGold = goldIssues.size
    ? sentences.flatMap((s) =>
        goldIssues
          .get(s.id)!
          .filter((i) => i.ruleId === "fa-tanvin")
          .map((i) => `${s.id}: ${context(s.text, i.offset, i.offset + i.length, i.replacements[0])}`),
      )
    : [];
  const missed: string[] = [],
    elsewhere: string[] = [];
  for (const s of sentences) {
    if (!s.text.includes(TANVIN)) continue;
    const c = corrupt(s.text, (ch) => (ch === TANVIN ? "" : ch));
    const issues = await check(c.text);
    const sites = s.tokens.filter((tok) => tok.form.includes(TANVIN));
    const auto = score(s.text, c, sites, issues, (i) => !!i.autoFix);
    score(s.text, c, sites, issues).forEach((r, k) => {
      t.sites++;
      t.caught += +(r.touching.length > 0);
      t.restored += +r.restored;
      t.restoredByAutoFix += +auto[k].restored;
      if (!r.restored)
        missed.push(`«${r.token.form}» got ${r.touching.map((i) => `${i.ruleId} → ${i.replacements[0]}`).join(", ") || "nothing"}`);
    });
    for (const i of issues.filter((i) => i.ruleId === "fa-tanvin")) {
      t.cards++;
      const [gs, ge] = goldSpan(c, i.offset, i.offset + i.length, s.text);
      if (norm(i.replacements[0] ?? "") === norm(s.text.slice(gs, ge))) t.cardsRight++;
      else {
        t.cardsElsewhere++;
        elsewhere.push(context(c.text, i.offset, i.offset + i.length, i.replacements[0]));
      }
    }
  }
  return {
    ...t,
    recallCaught: pct(t.caught, t.sites),
    recallRestored: pct(t.restored, t.sites),
    recallRestoredByAutoFix: pct(t.restoredByAutoFix, t.sites),
    precision: pct(t.cardsRight, t.cards),
    faTanvinOnGold: onGold.length,
    examples: {
      missed: spread(missed, EXAMPLES * 2),
      cardsElsewhere: spread(elsewhere, EXAMPLES),
      /** Words the writers left without tanvin. */
      onGold: spread(onGold, EXAMPLES * 2),
    },
  };
}

const result = {
  label: args.label,
  src: path.resolve(args.src!),
  data: `UD_Persian-PerDT @${(await readFile(`${DATA}/REVISION`, "utf8").catch(() => "?")).trim().replace(/^UD /, "")}, ${args.split}`,
  misalignedSentencesSkipped: parsed.misaligned,
  falseAlarms,
  halfSpaces: [await halfSpaces("space"), await halfSpaces("deleted")],
  ezafe: await ezafe(),
  tanvin: await tanvin(),
  contextModel,
  /** Checks the context model had not answered in time, asked again. */
  pendingChecks,
  /** Checks it never answered (scored without its cards). */
  unansweredChecks,
  seconds: Math.round((Date.now() - t0) / 1000),
};

const out = args.out ?? `bench/results/ud-orthography-${args.label}.json`;
await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(result, null, 2));

// ── Summary ────────────────────────────────────────────────────────────────
const fa = result.falseAlarms;
console.log(`\n${result.label}: ${result.data}, ${fa.sentences} sentences, ${fa.words} words (${result.seconds}s)`);
console.log(`\n1. Flags on gold text: ${fa.flags} (${Math.round((10000 * fa.flags) / fa.words) / 10} per 1,000 words), ${fa.sentencesFlagged} sentences`);
for (const [rule, e] of Object.entries(fa.byRule))
  console.log(`   ${rule.padEnd(28)} ${String(e.count).padStart(5)}  ${e.per1000Words}/1k  autoFix ${e.autoFix}`);
console.log(`\n2. Half-spaces`);
for (const h of result.halfSpaces)
  console.log(
    `   ${h.variant}: ${h.halfSpaceWords} words, caught ${h.recallCaught}%, restored ${h.recallRestored}% (as you type ${h.recallRestoredByAutoFix}%), spacing-card precision ${h.spacingCardPrecision}% of ${h.counts.spacingCards}\n` +
      Object.entries(h.byKind)
        .map(([k, b]) => `      ${k.padEnd(16)} ${b.words} words, restored ${b.recallRestored}%`)
        .join("\n"),
  );
const ez = result.ezafe;
console.log(
  `\n3. Ezafe: ${ez.writtenMarks.sites} written هٔ; tree estimate covers ${ez.writtenMarks.proxyCoverage}%` +
    `\n   writers wrote هٔ at ${ez.writersMarkingRate.writtenShareAttested}% of ه-final ezafe sites (attested words; ${ez.writersMarkingRate.unwrittenTreeEzafeAttested} left unwritten)` +
    `\n   stripped: restored ${ez.writtenMarks.recallRestored}%, precision ${ez.faEzafeOnStripped.precisionStrict}% strict, ${ez.faEzafeOnStripped.precisionCountingUnwrittenTreeEzafe}% counting unwritten tree ezafe` +
    `\n   on gold: ${ez.faEzafeOnGold.total} fa-ezafe cards (${ez.faEzafeOnGold.per1000Words}/1k words); fires at ${ez.faEzafeOnGold.fireRateAtUnwrittenAttested}% of unwritten attested sites; ${ez.faEzafeOnGold.noTreeEzafe} where the tree shows no ezafe`,
);
const tv = result.tanvin;
console.log(
  `\n4. Tanvin: ${tv.sites} words; restored ${tv.restored} (${tv.recallRestored}%, as you type ${tv.restoredByAutoFix}); precision ${tv.cardsRight}/${tv.cards}; fa-tanvin on gold ${tv.faTanvinOnGold}`,
);
console.log(
  `\n  Context model ${result.contextModel ? "on" : "off"}; asked again ${result.pendingChecks} times, unanswered ${result.unansweredChecks}`,
);
console.log(`\n  Full results: ${out}`);
