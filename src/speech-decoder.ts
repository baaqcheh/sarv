/**
 * CTC prefix beam search with a word language model, for Vira's speech model.
 *
 * Greedy decoding takes the likeliest token at each step. This keeps the best
 * few transcripts instead, and scores each word as it completes with a
 * Persian word n-gram model, so «متشنج» beats «متشنق» and a split «کنترل گری»
 * loses to «کنترل‌گری» when the text says so. Plain TypeScript, no platform
 * APIs: the same decoder serves the browser, the website and, ported or via
 * WASM, the phone apps.
 */
export interface LanguageModel {
  /** Natural-log probability of `word` after the two previous words. */
  score(previous2: string, previous1: string, word: string): number;
}

export interface BeamOptions {
  beam?: number;
  /** Weight of the language model. */
  alpha?: number;
  /** Bonus per word, balancing the model's preference for fewer words. */
  beta?: number;
  /** Tokens per step considered, best first. */
  topK?: number;
  /** Skip tokens this much less likely (natural log) than the step's best. */
  prune?: number;
}

interface Beam {
  /** Collapsed token ids. */
  tokens: number[];
  /** Log probability ending in blank / in the last token. */
  blank: number;
  token: number;
  /** Language model score of the completed words. */
  lm: number;
  /** Completed words, and the word being spelled. */
  words: string[];
  partial: string;
  /** Completed words that are words, not lone punctuation. */
  count: number;
}

const logAdd = (a: number, b: number) => {
  if (a === -Infinity) return b;
  if (b === -Infinity) return a;
  const m = Math.max(a, b);
  return m + Math.log(Math.exp(a - m) + Math.exp(b - m));
};

/**
 * @param logProbs log-softmax output, steps × vocab, row-major
 */
export function beamSearch(
  logProbs: ArrayLike<number>,
  steps: number,
  vocab: number,
  tokens: string[],
  blank: number,
  lm: LanguageModel | null,
  options: BeamOptions = {},
): string {
  const {
    beam: width = 12,
    alpha = 0.5,
    beta = 1.0,
    topK = 12,
    prune = 10,
  } = options;
  const special = tokens.map((piece) => /^<.*>$/.test(piece));
  const wordStart = tokens.map((piece) => piece.startsWith("▁"));
  const piece = tokens.map((p) => p.replace(/▁/g, ""));
  const total = (b: Beam) =>
    logAdd(b.blank, b.token) + alpha * b.lm + beta * b.count;
  // The model writes punctuation into words («داشتن،»): the language model
  // sees the bare word, and a lone mark is not a word.
  const bare = (word: string) => word.replace(/[^\u0621-\u06FF]|[\u060C\u061B\u061F\u06D4]/g, "");
  const context = (words: string[], back: number) => {
    for (let i = words.length - 1, seen = 0; i >= 0; i--) {
      const w = bare(words[i]);
      if (!w) continue;
      if (++seen === back) return w;
    }
    return "<s>";
  };
  const wordScore = (words: string[], word: string) => {
    if (!lm) return 0;
    const w = word === "</s>" ? word : bare(word);
    return w ? lm.score(context(words, 2), context(words, 1), w) : 0;
  };
  const wordCount = (words: string[]) =>
    words.reduce((n, w) => n + (bare(w) ? 1 : 0), 0);

  let beams = new Map<string, Beam>();
  beams.set("", {
    tokens: [],
    blank: 0,
    token: -Infinity,
    lm: 0,
    words: [],
    partial: "",
    count: 0,
  });
  const order: number[] = new Array(vocab);
  for (let t = 0; t < steps; t++) {
    const row = t * vocab;
    for (let v = 0; v < vocab; v++) order[v] = v;
    order.sort((a, b) => logProbs[row + b] - logProbs[row + a]);
    const best = logProbs[row + order[0]];
    const candidates = order
      .slice(0, topK)
      .filter((v) => logProbs[row + v] >= best - prune);
    const next = new Map<string, Beam>();
    const get = (key: string, from: Beam, tokensNext: number[]) => {
      let b = next.get(key);
      if (!b) {
        b = {
          tokens: tokensNext,
          blank: -Infinity,
          token: -Infinity,
          lm: from.lm,
          words: from.words,
          partial: from.partial,
          count: from.count,
        };
        next.set(key, b);
      }
      return b;
    };
    for (const [key, b] of beams) {
      const p = logAdd(b.blank, b.token);
      for (const v of candidates) {
        const lp = logProbs[row + v];
        if (v === blank) {
          const same = get(key, b, b.tokens);
          same.blank = logAdd(same.blank, p + lp);
          continue;
        }
        const last = b.tokens[b.tokens.length - 1];
        if (v === last) {
          // Repeat without a blank between: the same token continues.
          const same = get(key, b, b.tokens);
          same.token = logAdd(same.token, b.token + lp);
          // After a blank: the token appears again.
          if (b.blank === -Infinity) continue;
        }
        const extended = [...b.tokens, v];
        const childKey = key ? `${key},${v}` : `${v}`;
        const existed = next.has(childKey);
        const child = get(childKey, b, extended);
        if (!existed && !special[v]) {
          // A token starting with «▁» completes the previous word.
          if (wordStart[v] && b.partial) {
            child.words = [...b.words, b.partial];
            child.lm = b.lm + wordScore(b.words, b.partial);
            child.count = b.count + (bare(b.partial) ? 1 : 0);
            child.partial = piece[v];
          } else child.partial = b.partial + piece[v];
        }
        child.token = logAdd(
          child.token,
          (v === last ? b.blank : p) + lp,
        );
      }
    }
    beams = new Map(
      [...next.entries()]
        .sort((a, b) => total(b[1]) - total(a[1]))
        .slice(0, width),
    );
  }
  // Score the last word and the sentence end.
  let winner: Beam | null = null,
    winnerScore = -Infinity;
  for (const b of beams.values()) {
    const words = b.partial ? [...b.words, b.partial] : b.words;
    const lmScore =
      b.lm +
      (b.partial ? wordScore(b.words, b.partial) : 0) +
      (lm ? wordScore(words, "</s>") : 0);
    const score =
      logAdd(b.blank, b.token) + alpha * lmScore + beta * wordCount(words);
    if (score > winnerScore) [winner, winnerScore] = [{ ...b, words }, score];
  }
  return winner ? winner.words.join(" ") : "";
}

/**
 * A word trigram model with stupid backoff, from counts.
 * `unknown` is the log probability given to a word the model has not seen.
 */
export function countsModel(
  counts: {
    total: number;
    unigrams: Map<string, number>;
    bigrams: Map<string, number>;
    trigrams: Map<string, number>;
  },
  unknown = -14,
): LanguageModel {
  const back = Math.log(0.4);
  const { total, unigrams, bigrams, trigrams } = counts;
  return {
    score(a, b, w) {
      const tri = trigrams.get(`${a} ${b} ${w}`);
      if (tri) return Math.log(tri / bigrams.get(`${a} ${b}`)!);
      const bi = bigrams.get(`${b} ${w}`);
      if (bi) return back + Math.log(bi / (unigrams.get(b) ?? bi));
      const uni = unigrams.get(w);
      if (uni) return 2 * back + Math.log(uni / total);
      return unknown;
    },
  };
}
