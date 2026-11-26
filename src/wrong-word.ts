/**
 * Real words in the wrong place: a small context model (tinyfix-fa) reads the
 * words around each word and says when a neighbouring word one slip away fits
 * far better (مردم ابران → ایران). Results are only ever offered as cards.
 *
 * A port of tinyfix-fa's text.py, orthography.py, lexicon.py and engine.py,
 * which adapt tinyfix-ar (MIT, see public/licenses/tinyfix-ar-MIT.txt). The model is
 * injected as a scorer so this module stays free of any runtime; the Python
 * fixture in tests/fixtures/tinyfix-golden.json checks that both agree.
 */

export const PAD = 0;
export const UNK = 1;
const START = 3;
/** Any Latin word without its own row (tinyfix-fa's <lat>). */
const FOREIGN = 4;
const NUMBER_TOKEN = "<num>";
const ZWNJ = "‌";
const TYPED_KIND = 0;

const PERSIAN_LETTERS =
  "ءآأؤإئابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهیة";
const DIACRITICS = /[ؐ-ًؚ-ٰٟۖ-ۭ]/gu;
const LOOKALIKES: Record<string, string> = {
  "ي": "ی",
  "ى": "ی",
  "ې": "ی",
  "ك": "ک",
  "ە": "ه",
  "ۀ": "ه",
  "ٱ": "ا",
  "‍": "",
  "­": "",
};
const LOOKALIKE = /[يىېكەۀٱ‍­]/gu;
const EASTERN_DIGITS = /[٠-٩۰-۹]/gu;

const WORD = `[${PERSIAN_LETTERS}]+(?:${ZWNJ}[${PERSIAN_LETTERS}]+)*`;
// Python's \d and \w are Unicode-aware; so are \p{Nd}, \p{L} and \p{N} here.
// Python's \s is str.isspace, which differs from JavaScript's: it leaves out
// U+FEFF (a byte-order mark is a token) and includes U+001C-001F and U+0085.
const PYTHON_SPACE =
  "\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const TOKEN = new RegExp(
  `${WORD}|[A-Za-z]+|\\p{Nd}+(?:[.,٫٬/]\\p{Nd}+)*|[^${PYTHON_SPACE}\\p{L}\\p{N}_${ZWNJ}]`,
  "gu",
);
const PERSIAN_WORD = new RegExp(`^${WORD}$`, "u");

function normalizeCluster(cluster: string): string {
  return cluster
    .normalize("NFKC")
    .replace(DIACRITICS, "")
    .replace(/ـ/g, "")
    .replace(LOOKALIKE, (letter) => LOOKALIKES[letter])
    .replace(EASTERN_DIGITS, (digit) =>
      String((digit.codePointAt(0)! - 0x0660) % (0x06f0 - 0x0660)),
    );
}

/** A word normalized as the tokenizer does, half-spaces kept. */
export function normalizeWord(word: string): string {
  return [...word.matchAll(/\P{M}\p{M}*|\p{M}+/gsu)]
    .map((cluster) => normalizeCluster(cluster[0]))
    .join("");
}

/** A word as the model reads it, for matching against the user's dictionary. */
export function wordKey(word: string): string {
  return normalizeWord(word).replaceAll(ZWNJ, "").toLocaleLowerCase("fa");
}

export interface Token {
  /** As the model reads it: normalized, or <num> and <lat>. */
  text: string;
  /** UTF-16 range in the original text. */
  start: number;
  end: number;
}

/**
 * Tokens as tinyfix-fa's tokenize() makes them, with their place in the
 * original text. Normalization runs per letter and its marks, because NFKC
 * joins a letter with a following mark (ا with maddah becomes آ).
 */
export function tokenize(text: string): Token[] {
  let normalized = "";
  // For each normalized code unit: the original range it came from.
  const from: number[] = [];
  const to: number[] = [];
  for (const cluster of text.matchAll(/\P{M}\p{M}*|\p{M}+/gsu)) {
    const output = normalizeCluster(cluster[0]);
    for (let i = 0; i < output.length; i++) {
      from.push(cluster.index!);
      to.push(cluster.index! + cluster[0].length);
    }
    normalized += output;
  }
  const tokens: Token[] = [];
  for (const match of normalized.matchAll(TOKEN)) {
    const raw = match[0];
    const start = from[match.index!];
    const end = to[match.index! + raw.length - 1];
    const text = /^\p{Nd}/u.test(raw)
      ? NUMBER_TOKEN
      : /^[A-Za-z]/.test(raw)
        ? raw.toLowerCase()
        : raw;
    tokens.push({ text, start, end });
  }
  return tokens;
}

export function isPersianWord(token: string): boolean {
  return PERSIAN_WORD.test(token);
}

// ---------- orthography.py ----------

export type SlipKind = "sound_alike" | "dots" | "keyboard" | "typo";
export const KIND_IDS: Record<SlipKind, number> = {
  sound_alike: 1,
  dots: 2,
  keyboard: 3,
  typo: 4,
};
const KIND_NAMES = ["typed", "sound_alike", "dots", "keyboard", "typo"];

function pairsWithin(groups: string[]): Set<string> {
  const pairs = new Set<string>();
  for (const group of groups)
    for (const a of group) for (const b of group) if (a !== b) pairs.add(a + b);
  return pairs;
}
const SOUND_PAIRS = pairsWithin([
  "زذضظ",
  "سثص",
  "تط",
  "هح",
  "قغ",
  "اع",
]);
const DOT_PAIRS = pairsWithin([
  "بپتثنی",
  "جچحخ",
  "دذ",
  "رزژ",
  "سش",
  "صض",
  "طظ",
  "عغ",
  "فق",
  "کگ",
]);
const KEYBOARD_PAIRS = (() => {
  const rows = [
    "ضصثقفغعهخحجچ",
    "شسیبلاتنمکگ",
    "ظطزرذدپو",
  ];
  const pairs = new Set<string>();
  const add = (a: string, b: string) => {
    pairs.add(a + b);
    pairs.add(b + a);
  };
  rows.forEach((row, r) => {
    [...row].forEach((letter, i) => {
      if (i + 1 < row.length) add(letter, row[i + 1]);
      const below = rows[r + 1];
      if (below)
        for (const offset of [-1, 0])
          if (i + offset >= 0 && i + offset < below.length)
            add(letter, below[i + offset]);
    });
  });
  return pairs;
})();

const PREFIXES = "بنمو";
const SUFFIXES = "یمتشنهدوا";
const HAMZA_STYLE: Record<string, string> = {
  "أ": "ا",
  "إ": "ا",
  "آ": "ا",
  "ؤ": "و",
  "ئ": "ی",
  "ء": "",
  [ZWNJ]: "",
};
const styleKey = (word: string) =>
  word.replace(/[أإآؤئء‌]/g, (c) => HAMZA_STYLE[c]);

type Edit = ["substitute" | "swap" | "delete" | "insert", number, string, string];

/** The single edit that turns first into second, or undefined. */
function edit(first: string, second: string): Edit | undefined {
  if (first === second || Math.abs(first.length - second.length) > 1) return;
  if (first.length === second.length) {
    const differences: number[] = [];
    for (let i = 0; i < first.length; i++)
      if (first[i] !== second[i]) differences.push(i);
    if (differences.length === 1) {
      const i = differences[0];
      return ["substitute", i, first[i], second[i]];
    }
    if (differences.length === 2 && differences[1] === differences[0] + 1) {
      const [a, b] = differences;
      if (first[a] === second[b] && first[b] === second[a])
        return ["swap", a, first.slice(a, b + 1), second.slice(a, b + 1)];
    }
    return;
  }
  if (first.length > second.length) {
    for (let i = 0; i < first.length; i++)
      if (first.slice(0, i) + first.slice(i + 1) === second)
        return ["delete", i, first[i], ""];
    return;
  }
  for (let i = 0; i < second.length; i++)
    if (second.slice(0, i) + second.slice(i + 1) === first)
      return ["insert", i, "", second[i]];
}

const samePair = (a: string, b: string, pair: string) =>
  (a === pair[0] && b === pair[1]) || (a === pair[1] && b === pair[0]);

function isGrammarOrRegister(first: string, second: string): boolean {
  if (styleKey(first) === styleKey(second)) return true;
  const found = edit(first, second);
  if (!found) return false;
  const [operation, index, removed, added] = found;
  const letter = removed || added;
  const shorter = Math.min(first.length, second.length);
  if (operation === "delete" || operation === "insert") {
    if (index >= shorter && SUFFIXES.includes(letter)) return true;
    if (index === shorter - 1 && letter === "ی") return true;
    if (index === 0 && PREFIXES.includes(letter)) return true;
    const joined = first.length > second.length ? first : second;
    return joined.slice(Math.max(0, index - 1), index + 2).includes(ZWNJ);
  }
  if (operation === "substitute") {
    const next = first.slice(index + 1, index + 2);
    if (samePair(removed, added, "او") && (next === "ن" || next === "م"))
      return true;
    const last = index === first.length - 1;
    if (
      last &&
      ["هد", "هر", "ند", "یه"].some((pair) =>
        samePair(removed, added, pair),
      )
    )
      return true;
    if (last && SUFFIXES.includes(removed) && SUFFIXES.includes(added)) return true;
    if (index === 0 && PREFIXES.includes(removed) && PREFIXES.includes(added)) return true;
    if (index === first.length - 2 && samePair(removed, added, "یه")) return true;
  }
  return false;
}

/** The kind of slip that turns intended into typed, or undefined when it is not one. */
export function classify(typed: string, intended: string): SlipKind | undefined {
  if (isGrammarOrRegister(typed, intended)) return;
  const found = edit(typed, intended);
  if (!found) return;
  const [operation, , removed, added] = found;
  if (operation === "substitute") {
    if (SOUND_PAIRS.has(removed + added)) return "sound_alike";
    if (DOT_PAIRS.has(removed + added)) return "dots";
    if (KEYBOARD_PAIRS.has(removed + added)) return "keyboard";
  }
  return "typo";
}

// ---------- lexicon.py ----------

const MAX_NEIGHBORS = 8;
const UNKNOWN_PREFIXES = ["نمی", "می", "ب", "ن"];
const UNKNOWN_SUFFIXES = [
  "های",
  "ها",
  "ان",
  "ات",
  "ین",
  "ند",
  "ید",
  "یم",
  "ی",
  "ه",
  "م",
  "ت",
  "ش",
  "د",
];

/** The class a word outside the vocabulary is read as: its prefix and ending. */
export function unknownClass(word: string): string {
  const bare = word.replaceAll(ZWNJ, "");
  const prefix =
    UNKNOWN_PREFIXES.find((p) => bare.startsWith(p) && bare.length - p.length >= 3) ?? "";
  const stem = bare.slice(prefix.length);
  const suffix =
    UNKNOWN_SUFFIXES.find((s) => stem.endsWith(s) && stem.length - s.length >= 2) ?? "";
  return `<unk:${prefix}-${suffix}>`;
}

const isTarget = (word: string) => word.length >= 2 && isPersianWord(word);

type Table = Record<string, number>;
export interface Manifest {
  left_window: number;
  right_window: number;
  /** Ids that end a sentence; the context stops at them (v3 and later). */
  sentence_ends?: number[];
  candidates: number;
  vocabulary: number;
  thresholds: Record<"common" | "rare", Record<string, number | null>> & {
    /** Absent when the run was tuned without its own table for inflected
     * words; they then use the common and rare tables, as in Python. */
    inflected?: Record<string, number | null>;
  };
  inflections: {
    suffixes: string[];
    vowel_endings: string[];
    min_stem_letters: number;
    stem_max_row: number;
    guarded_min_row: number;
  };
}

export interface Bundle {
  manifest: Manifest;
  vocab: string;
  protected: string;
  neighbors: Uint32Array;
  neighborKinds: Uint8Array;
  suggestable: Uint8Array;
}

export interface ModelInputs {
  left: number[];
  right: number[];
  candidates: number[];
  kinds: number[];
}

export interface Judged extends ModelInputs {
  position: number;
  rare: boolean;
  inflected: boolean;
}

/** Scores each row's candidates: [rows × candidates], row-major. */
export type Scorer = (rows: ModelInputs[]) => Promise<Float32Array>;

/** The model's int64 inputs for a batch of rows: data and shape, by input name. */
export function feeds(rows: ModelInputs[]) {
  const names = ["left", "right", "candidates", "kinds"] as const;
  return Object.fromEntries(
    names.map((name) => {
      const width = rows[0][name].length;
      const data = new BigInt64Array(rows.length * width);
      rows.forEach((row, r) =>
        row[name].forEach((value, c) => (data[r * width + c] = BigInt(value))),
      );
      return [name, { data, dims: [rows.length, width] }];
    }),
  ) as Record<(typeof names)[number], { data: BigInt64Array; dims: number[] }>;
}

/** The files of an exported bundle (tinyfix-fa/src/tinyfix_fa/export.py). Its
 * manifest.json ships as model.json: Chrome rejects a package with a second
 * file named manifest.json. */
export const BUNDLE_FILES = {
  manifest: "model.json",
  vocab: "vocab.txt",
  protected: "protected.txt",
  neighbors: "neighbors.u32",
  neighborKinds: "neighbor_kinds.u8",
  suggestable: "suggestable.u8",
  model: "model.onnx",
} as const;

/** A bundle from its files' bytes. The arrays are little-endian, as exported. */
export function readBundle(files: Record<Exclude<keyof typeof BUNDLE_FILES, "model">, ArrayBuffer>): Bundle {
  const text = (buffer: ArrayBuffer) => new TextDecoder().decode(buffer);
  const view = new DataView(files.neighbors);
  const neighbors = new Uint32Array(files.neighbors.byteLength / 4);
  for (let i = 0; i < neighbors.length; i++) neighbors[i] = view.getUint32(i * 4, true);
  return {
    manifest: JSON.parse(text(files.manifest)),
    vocab: text(files.vocab),
    protected: text(files.protected),
    neighbors,
    neighborKinds: new Uint8Array(files.neighborKinds),
    suggestable: new Uint8Array(files.suggestable),
  };
}

export class Lexicon {
  readonly words: string[];
  readonly ids = new Map<string, number>();
  readonly protectedWords: Set<string>;
  readonly manifest: Manifest;
  private readonly bundle: Bundle;
  private readonly suggestableIds = new Map<string, number>();
  private readonly alphabet: string[];
  private readonly thresholds: { common: Table; rare: Table; inflected?: Table };

  constructor(bundle: Bundle) {
    this.bundle = bundle;
    this.manifest = bundle.manifest;
    this.words = bundle.vocab.split("\n").slice(0, -1);
    if (this.words.length !== this.manifest.vocabulary)
      throw new Error("tinyfix vocabulary does not match its manifest");
    this.words.forEach((word, id) => this.ids.set(word, id));
    this.protectedWords = new Set(bundle.protected.split("\n").filter(Boolean));
    const letters = new Set<string>();
    this.words.forEach((word, id) => {
      if (!bundle.suggestable[id]) return;
      this.suggestableIds.set(word, id);
      for (const letter of word) letters.add(letter);
    });
    this.alphabet = [...letters];
    const decode = (table: Record<string, number | null>) =>
      Object.fromEntries(
        Object.entries(table).map(([kind, value]) => [kind, value ?? Infinity]),
      );
    const tables = this.manifest.thresholds;
    this.thresholds = {
      common: decode(tables.common),
      rare: decode(tables.rare),
      inflected: tables.inflected ? decode(tables.inflected) : undefined,
    };
  }

  modelToken(token: string): number {
    const id = this.ids.get(token);
    if (id !== undefined) return id;
    if (isPersianWord(token)) return this.ids.get(unknownClass(token)) ?? UNK;
    // Common English words have rows of their own (since v3); others read as <lat>.
    return /^[a-z]+$/.test(token) ? FOREIGN : UNK;
  }

  private isKnownStem(word: string): boolean {
    const id = this.ids.get(word);
    return (
      id !== undefined &&
      id < this.manifest.inflections.stem_max_row &&
      !!this.bundle.suggestable[id]
    );
  }

  /** A common word with a pronoun or casual ending (موفقیتت, اتاقا, پیداس). */
  isInflected(token: string): boolean {
    const rules = this.manifest.inflections;
    if ((this.ids.get(token) ?? rules.guarded_min_row) < rules.guarded_min_row)
      return false;
    for (const suffix of rules.suffixes) {
      if (!token.endsWith(suffix)) continue;
      let stem = token.slice(0, -suffix.length);
      if (stem.endsWith(ZWNJ)) stem = stem.slice(0, -1);
      if (stem.replaceAll(ZWNJ, "").length < rules.min_stem_letters) continue;
      const vowel = rules.vowel_endings.some((ending) => stem.endsWith(ending));
      if ((suffix === "ا" && vowel) || (suffix === "س" && !vowel)) continue;
      if (this.isKnownStem(stem)) return true;
    }
    return false;
  }

  /** Suggestable words one slip away, by kind and then by how common they are. */
  private nearby(word: string): [number[], number[]] {
    const variants = new Set<string>();
    for (let i = 0; i <= word.length; i++) {
      if (i < word.length) variants.add(word.slice(0, i) + word.slice(i + 1));
      if (i + 1 < word.length)
        variants.add(word.slice(0, i) + word[i + 1] + word[i] + word.slice(i + 2));
      for (const letter of this.alphabet) {
        variants.add(word.slice(0, i) + letter + word.slice(i));
        if (i < word.length) variants.add(word.slice(0, i) + letter + word.slice(i + 1));
      }
    }
    const found: [number, number][] = [];
    for (const variant of variants) {
      if (variant === word) continue;
      const id = this.suggestableIds.get(variant);
      if (id === undefined) continue;
      const kind = classify(word, variant);
      if (kind) found.push([KIND_IDS[kind], id]);
    }
    found.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const top = found.slice(0, MAX_NEIGHBORS);
    return [top.map(([, id]) => id), top.map(([kind]) => kind)];
  }

  /** The typed word's model id, its candidates and their kinds, or undefined when it is not judged. */
  candidates(token: string): { typed: number; neighbors: number[]; kinds: number[] } | undefined {
    if (!isTarget(token) || this.protectedWords.has(token)) return;
    const id = this.ids.get(token);
    let neighbors: number[];
    let kinds: number[];
    if (id !== undefined) {
      const at = id * MAX_NEIGHBORS;
      neighbors = [...this.bundle.neighbors.subarray(at, at + MAX_NEIGHBORS)];
      kinds = [...this.bundle.neighborKinds.subarray(at, at + MAX_NEIGHBORS)];
    } else {
      [neighbors, kinds] = this.nearby(token);
      while (neighbors.length < MAX_NEIGHBORS) {
        neighbors.push(PAD);
        kinds.push(0);
      }
    }
    if (neighbors[0] === PAD) return;
    return { typed: this.modelToken(token), neighbors, kinds };
  }

  threshold(kind: string, rare: boolean, inflected: boolean): number {
    const table =
      inflected && this.thresholds.inflected
        ? this.thresholds.inflected
        : rare
          ? this.thresholds.rare
          : this.thresholds.common;
    return table[kind] ?? table.default ?? Infinity;
  }
}

// ---------- engine.py ----------

/**
 * The word as the model knows it. Its training text (HPLT) has every
 * half-space removed (خانهها for خانه‌ها), so the vocabulary has none.
 */
export const modelForm = (token: string) => token.replaceAll(ZWNJ, "");

const CLUSTER = /\P{M}\p{M}*|\p{M}+/gsu;

/**
 * The model's pick written as the writer wrote the rest of the word. Letters
 * outside the change keep their half-spaces, short vowels, tatweel and ۀ; a
 * letter next to the change loses its vowel mark. می‌گشند with the pick میکشند gives می‌کشند.
 */
export function inTypedForm(typed: string, best: string): string {
  const parts = [...typed.matchAll(CLUSTER)].map((match) => ({
    text: match[0],
    letters: modelForm(normalizeCluster(match[0])),
  }));
  const bare = parts.map((part) => part.letters).join("");
  let prefix = 0;
  while (prefix < bare.length && bare[prefix] === best[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < Math.min(bare.length, best.length) - prefix &&
    bare[bare.length - 1 - suffix] === best[best.length - 1 - suffix]
  )
    suffix++;
  // The changed letters: [prefix, end) of the typed word, `middle` in the pick.
  const end = bare.length - suffix;
  const middle = best.slice(prefix, best.length - suffix);
  let result = "";
  let placed = false;
  const place = () => {
    if (!placed) result += middle;
    placed = true;
  };
  // A vowel mark on a letter beside the change may no longer fit it.
  const plain = (part: (typeof parts)[number]) =>
    /\p{M}/u.test(part.text) ? part.letters : part.text;
  let at = 0;
  for (const part of parts) {
    const from = at;
    const to = (at += part.letters.length);
    if (from === to) {
      // A half-space, tatweel or lone mark: kept outside the change.
      if (from <= prefix) result += part.text;
      else if (from >= end) {
        place();
        result += part.text;
      }
    } else if (to < prefix) result += part.text;
    else if (to === prefix) result += plain(part);
    else if (from > end) {
      place();
      result += part.text;
    } else if (from === end) {
      place();
      result += plain(part);
    } else {
      result += bare.slice(from, Math.max(from, prefix));
      place();
      result += bare.slice(Math.max(from, end), to);
    }
  }
  place();
  // Joiners around deleted letters must not pile up or dangle at the ends.
  result = result
    .replace(/\u200c{2,}/g, ZWNJ)
    .replace(/^[\u200c\u0640]+|[\u200c\u0640]+$/g, "");
  // Whatever the writer's form, the card must read as exactly the pick.
  const read = tokenize(result);
  return read.length === 1 &&
    read[0].start === 0 &&
    read[0].end === result.length &&
    modelForm(read[0].text) === best
    ? result
    : best;
}

/**
 * The words around `position` within its sentence (tinyfix-fa text.sentence_window):
 * up to `left` before, where a sentence start reads as <s>, and up to `right` after,
 * through the mark that ends the sentence. Both are left-padded; the right side is
 * reversed so the nearest word comes last. With no sentence marks it is a plain window.
 */
export function sentenceWindow(
  ids: number[],
  position: number,
  left: number,
  right: number,
  ends: Set<number>,
): [number[], number[]] {
  let before = [START, ...ids]
    .slice(Math.max(0, position + 1 - left), position + 1)
    .map((id) => (ends.has(id) ? START : id));
  const cut = before.lastIndexOf(START);
  if (cut > 0) before = before.slice(cut);
  let after = ids.slice(position + 1, position + 1 + right);
  const end = after.findIndex((id) => ends.has(id));
  if (end >= 0) after = after.slice(0, end + 1);
  return [
    [...Array(left - before.length).fill(PAD), ...before],
    [...Array(right - after.length).fill(PAD), ...after.reverse()],
  ];
}

/** Model inputs for every judged word, reading the words around it as typed. */
export function modelInputs(lexicon: Lexicon, typed: string[]): Judged[] {
  const tokens = typed.map(modelForm);
  const { left_window: leftWindow, right_window: rightWindow } = lexicon.manifest;
  const ids = tokens.map((token) => lexicon.modelToken(token));
  const ends = new Set(lexicon.manifest.sentence_ends ?? []);
  const judged: Judged[] = [];
  tokens.forEach((token, position) => {
    const found = lexicon.candidates(token);
    if (!found) return;
    const [left, right] = sentenceWindow(ids, position, leftWindow, rightWindow, ends);
    judged.push({
      position,
      rare: !lexicon.ids.has(token),
      inflected: lexicon.isInflected(token),
      left,
      right,
      candidates: [found.typed, ...found.neighbors],
      kinds: [TYPED_KIND, ...found.kinds],
    });
  });
  return judged;
}

export interface Judgement {
  position: number;
  typed: string;
  best: string;
  margin: number;
  kind: string;
  changes: boolean;
  /** Other candidates scored within NEAR_TIE of the best, best first. */
  close: string[];
}

/** Candidates this close to the best are about as likely as it. */
const NEAR_TIE = 1;

/** How far the best neighbour beats the typed word, for every judged word. */
export async function judge(
  lexicon: Lexicon,
  tokens: string[],
  score: Scorer,
): Promise<Judgement[]> {
  tokens = tokens.map(modelForm);
  return judgeRows(lexicon, tokens, modelInputs(lexicon, tokens), score);
}

async function judgeRows(
  lexicon: Lexicon,
  tokens: string[],
  rows: Judged[],
  score: Scorer,
): Promise<Judgement[]> {
  if (!rows.length) return [];
  const width = lexicon.manifest.candidates;
  const scores = await score(rows);
  return rows.map((row, r) => {
    const at = r * width;
    const value = (c: number) => (row.candidates[c] === PAD ? -1e4 : scores[at + c]);
    let best = 1;
    for (let c = 2; c < width; c++) if (value(c) > value(best)) best = c;
    // In float32, as numpy computes it, so a margin on a threshold decides alike.
    const margin = Math.fround(value(best) - value(0));
    const kind = KIND_NAMES[row.kinds[best]];
    return {
      position: row.position,
      typed: tokens[row.position],
      best: lexicon.words[row.candidates[best]],
      margin,
      kind,
      changes: margin >= lexicon.threshold(kind, row.rare, row.inflected),
      close: row.candidates
        .map((id, c) => ({ id, c }))
        .filter(({ id, c }) => c > 0 && id !== PAD && value(best) - value(c) < NEAR_TIE)
        .sort((a, b) => value(b.c) - value(a.c))
        .map(({ id }) => lexicon.words[id]),
    };
  });
}

/**
 * Remembers scores by their full model input, so a long draft is scored once
 * and later checks only score the words whose surroundings changed. The model
 * is dynamically quantized, so a row's scores move slightly (a margin by up to
 * about 0.1) with the rest of its batch: a cached row keeps the scores of the
 * batch that first computed it.
 */
export function cachedScorer(score: Scorer, width: number, limit = 20000): Scorer {
  const cache = new Map<string, Float32Array>();
  return async (rows) => {
    const keys = rows.map(
      (row) => `${row.left}|${row.right}|${row.candidates}|${row.kinds}`,
    );
    const out = new Float32Array(rows.length * width);
    const missing: number[] = [];
    keys.forEach((key, r) => {
      const row = cache.get(key);
      if (!row) return missing.push(r);
      // Recently used rows stay longest.
      cache.delete(key);
      cache.set(key, row);
      out.set(row, r * width);
    });
    if (missing.length) {
      const fresh = await score(missing.map((r) => rows[r]));
      missing.forEach((r, m) => {
        const row = fresh.slice(m * width, (m + 1) * width);
        out.set(row, r * width);
        cache.delete(keys[r]);
        cache.set(keys[r], row);
      });
      while (cache.size > limit) cache.delete(cache.keys().next().value!);
    }
    return out;
  };
}

export interface WrongWord {
  offset: number;
  length: number;
  original: string;
  replacement: string;
  margin: number;
  /** Other replacements the model finds about as likely, best first. */
  close: string[];
}

/** Endings written after a half-space (خصمانه‌ای، کتاب‌ها). */
const HALF_SPACE_ENDINGS = new Set([
  "ای", "ی", "ها", "های", "هایی", "هایش", "هایم", "هایت", "هایمان", "هایتان",
  "هایشان", "ام", "ات", "اش", "ایم", "اید", "اند", "است", "تر", "ترین",
]);

/**
 * The stem and ending of an unknown word written with a half-space before a
 * common ending, when the stem is one the model judges. The model knows
 * خصمانه far better than خصمانهای, so خسمانه‌ای is judged as خسمانه.
 */
function endingSplit(lexicon: Lexicon, token: string) {
  const at = token.lastIndexOf(ZWNJ);
  if (at <= 0) return;
  const ending = token.slice(at + 1);
  const stem = modelForm(token.slice(0, at));
  if (!HALF_SPACE_ENDINGS.has(ending) || lexicon.ids.has(modelForm(token))) return;
  if (!lexicon.candidates(stem)) return;
  return { stem, ending };
}

/** Words the model would change, as ranges of the original text. */
export async function findWrongWords(
  lexicon: Lexicon,
  text: string,
  score: Scorer,
): Promise<WrongWord[]> {
  const tokens = tokenize(text);
  const typed = tokens.map((token) => token.text);
  const judgements = await judge(lexicon, typed, score);
  // An unknown word with an ending is judged again by its stem, in the same
  // place: the context is unchanged, only the candidates differ.
  const splits = new Map(
    typed.flatMap((token, position) => {
      const split = endingSplit(lexicon, token);
      return split ? [[position, split] as const] : [];
    }),
  );
  if (splits.size) {
    const stems = typed.map((token, position) => splits.get(position)?.stem ?? modelForm(token));
    const rows = modelInputs(lexicon, stems).filter((row) => splits.has(row.position));
    const byStem = await judgeRows(lexicon, stems, rows, score);
    for (const judgement of byStem) {
      const { ending } = splits.get(judgement.position)!;
      const index = judgements.findIndex((j) => j.position === judgement.position);
      if (index >= 0 && judgements[index].changes) continue;
      const withEnding = {
        ...judgement,
        best: judgement.best + ending,
        close: judgement.close.map((word) => word + ending),
      };
      if (index >= 0) judgements[index] = withEnding;
      else judgements.push(withEnding);
    }
  }
  // One presentation form can stand for several words (ﷺ): such a range is
  // never replaced by one of them.
  const spans = new Map<string, number>();
  for (const { start, end } of tokens)
    spans.set(`${start}:${end}`, (spans.get(`${start}:${end}`) ?? 0) + 1);
  return judgements
    .filter((judgement) => {
      const { start, end } = tokens[judgement.position];
      return judgement.changes && spans.get(`${start}:${end}`) === 1;
    })
    .sort((a, b) => a.position - b.position)
    .map((judgement) => {
      const { start, end } = tokens[judgement.position];
      const original = text.slice(start, end);
      return {
        offset: start,
        length: end - start,
        original,
        replacement: inTypedForm(original, judgement.best),
        margin: judgement.margin,
        close: judgement.close.map((word) => inTypedForm(original, word)),
      };
    });
}
