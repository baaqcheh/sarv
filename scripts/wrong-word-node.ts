// The context model (src/wrong-word.ts) in Node, for tests, evals and the
// benchmark: the packaged bundle from public/tinyfix, scored by ONNX Runtime
// Web's WebAssembly build, as in the browser.
import { readFileSync } from "node:fs";
import { EnglishWords } from "../src/english-words";
import type { WrongWordFinder } from "../src/lt-engine";
import * as ort from "onnxruntime-web";
import {
  BUNDLE_FILES,
  Lexicon,
  cachedScorer,
  feeds,
  findWrongWords,
  readBundle,
  wordKey,
  type Scorer,
} from "../src/wrong-word";

// TINYFIX_FOLDER: another bundle, to compare models.
const FOLDER = process.env.TINYFIX_FOLDER ?? "public/tinyfix/";
ort.env.wasm.numThreads = 1;

function read(name: string) {
  const bytes = readFileSync(FOLDER + name);
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  );
}

export function loadLexicon() {
  return new Lexicon(
    readBundle({
      manifest: read(BUNDLE_FILES.manifest),
      vocab: read(BUNDLE_FILES.vocab),
      protected: read(BUNDLE_FILES.protected),
      neighbors: read(BUNDLE_FILES.neighbors),
      neighborKinds: read(BUNDLE_FILES.neighborKinds),
      suggestable: read(BUNDLE_FILES.suggestable),
    }),
  );
}

/** Scores rows in batches of `batch`, as the grammar worker does. */
export async function nodeScorer(batch = 256): Promise<Scorer> {
  const session = await ort.InferenceSession.create(
    readFileSync(FOLDER + BUNDLE_FILES.model),
  );
  return async (rows) => {
    const width = rows[0].candidates.length;
    const scores = new Float32Array(rows.length * width);
    for (let start = 0; start < rows.length; start += batch) {
      const inputs = Object.fromEntries(
        Object.entries(feeds(rows.slice(start, start + batch))).map(
          ([name, { data, dims }]) => [
            name,
            new ort.Tensor("int64", data, dims),
          ],
        ),
      );
      const output = await session.run(inputs);
      scores.set(output.scores.data as Float32Array, start * width);
    }
    return scores;
  };
}

let finder: Promise<WrongWordFinder> | undefined;
/** For createLtChecker's third argument. */
export function loadWrongWords() {
  return (finder ??= (async () => {
    const lexicon = loadLexicon();
    const score = cachedScorer(await nodeScorer(), lexicon.manifest.candidates);
    return Object.assign(
      (text: string) => findWrongWords(lexicon, text, score),
      { common: (word: string) => lexicon.ids.has(wordKey(word)) },
    );
  })());
}

let english: EnglishWords | undefined;
/** For createLtChecker's fourth argument. */
export async function loadEnglish() {
  return (english ??= new EnglishWords(
    readFileSync(FOLDER + "english.tsv", "utf8"),
  ));
}
