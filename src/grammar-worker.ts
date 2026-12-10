// Worker for every language checked by the bundled LingoTweaker engine. Each
// language loads its own data pack and dictionary on first use; the
// WebAssembly binary is shared.
import * as ort from "onnxruntime-web/webgpu";
import {
  createLtChecker,
  type LtLanguage,
  type WrongWordFinder,
} from "./lt-engine";
import { EnglishWords } from "./english-words";
import {
  BUNDLE_FILES,
  Lexicon,
  cachedScorer,
  feeds,
  findWrongWords,
  readBundle,
  wordKey,
  type Scorer,
} from "./wrong-word";

// The runtime's files ship with Barg (the default is a CDN, which the
// extension's security policy blocks); the speech worker uses the same ones.
ort.env.wasm.wasmPaths = new URL("ort/", self.location.href).href;
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;

/** Rows scored at once: bounds memory on a long draft. */
const BATCH = 256;
/** After a failed load, checks go on without the model this long. */
const RETRY_MS = 60000;
let wrongWords: Promise<WrongWordFinder> | undefined;
let failedAt = -Infinity;
/** One model run at a time: a session rejects overlapping runs. */
let runs: Promise<unknown> = Promise.resolve();
/** The context model for real words in the wrong place (tinyfix-fa, about
 * 12 MB, packaged with Barg). Loaded on the first Persian check. */
function loadWrongWords() {
  if (!wrongWords && performance.now() - failedAt < RETRY_MS)
    return Promise.reject(new Error("Context model unavailable."));
  return (wrongWords ??= (async () => {
    const fetchFile = async (name: string) => {
      const response = await fetch(`tinyfix/${name}`);
      if (!response.ok) throw new Error("Missing packaged context model.");
      return response.arrayBuffer();
    };
    const [
      manifest,
      vocab,
      protectedWords,
      neighbors,
      neighborKinds,
      suggestable,
      model,
    ] = await Promise.all(
      [
        BUNDLE_FILES.manifest,
        BUNDLE_FILES.vocab,
        BUNDLE_FILES.protected,
        BUNDLE_FILES.neighbors,
        BUNDLE_FILES.neighborKinds,
        BUNDLE_FILES.suggestable,
        BUNDLE_FILES.model,
      ].map(fetchFile),
    );
    const lexicon = new Lexicon(
      readBundle({
        manifest,
        vocab,
        protected: protectedWords,
        neighbors,
        neighborKinds,
        suggestable,
      }),
    );
    const session = await ort.InferenceSession.create(new Uint8Array(model), {
      executionProviders: ["wasm"],
    });
    const width = lexicon.manifest.candidates;
    const score: Scorer = async (rows) => {
      const scores = new Float32Array(rows.length * width);
      for (let start = 0; start < rows.length; start += BATCH) {
        const batch = rows.slice(start, start + BATCH);
        const inputs = Object.fromEntries(
          Object.entries(feeds(batch)).map(([name, { data, dims }]) => [
            name,
            new ort.Tensor("int64", data, dims),
          ]),
        );
        const run = runs.then(() => session.run(inputs));
        runs = run.catch(() => {});
        const output = await run;
        scores.set(output.scores.data as Float32Array, start * width);
      }
      return scores;
    };
    const cached = cachedScorer(score, width);
    return Object.assign(
      (text: string) => findWrongWords(lexicon, text, cached),
      { common: (word: string) => lexicon.ids.has(wordKey(word)) },
    );
  })().catch((error) => {
    wrongWords = undefined;
    failedAt = performance.now();
    throw error;
  }));
}

let english: Promise<EnglishWords> | undefined;
/** English words in Persian letters, for the englishInLatin setting. */
function loadEnglish() {
  return (english ??= fetch("tinyfix/english.tsv")
    .then((response) => {
      if (!response.ok) throw new Error("Missing English word table.");
      return response.text();
    })
    .then((table) => new EnglishWords(table))
    .catch((error) => {
      english = undefined;
      throw error;
    }));
}

const packs: Record<LtLanguage, string> = { fa: "persian.pack.gz" };
const dictionaries: Record<LtLanguage, string> = { fa: "fa" };

let wasm: Promise<ArrayBuffer> | undefined;
function loadWasm() {
  return (wasm ??= fetch("lt.wasm")
    .then((response) => {
      if (!response.ok) throw new Error("Missing packaged grammar assets.");
      return response.arrayBuffer();
    })
    .catch((error) => {
      wasm = undefined;
      throw error;
    }));
}

async function loadText(file: string) {
  const response = await fetch(file);
  if (!response.ok) throw new Error("Missing packaged dictionary.");
  return response.text();
}

async function loadDictionary(language: LtLanguage) {
  const [aff, dic] = await Promise.all([
    loadText(`${dictionaries[language]}.aff`),
    loadText(`${dictionaries[language]}.dic`),
  ]);
  return { aff, dic };
}

async function loadPack(language: LtLanguage) {
  const response = await fetch(packs[language]);
  if (!response.ok) throw new Error("Missing packaged grammar assets.");
  const compressed = await response.arrayBuffer();
  const bytes = new Uint8Array(compressed);
  return bytes[0] === 0x1f && bytes[1] === 0x8b
    ? new Uint8Array(
        await new Response(
          new Blob([compressed])
            .stream()
            .pipeThrough(new DecompressionStream("gzip")),
        ).arrayBuffer(),
      )
    : bytes;
}

const checkers = new Map<LtLanguage, ReturnType<typeof createLtChecker>>();
function checkerFor(language: LtLanguage) {
  let checker = checkers.get(language);
  if (!checker) {
    checker = createLtChecker(
      language,
      async () => {
        const [wasmBytes, pack, dictionary] = await Promise.all([
          loadWasm(),
          loadPack(language),
          loadDictionary(language),
        ]);
        return { wasm: wasmBytes, pack, dictionary };
      },
      loadWrongWords,
      loadEnglish,
    );
    checkers.set(language, checker);
  }
  return checker;
}

self.onmessage = async ({ data }) => {
  try {
    if (typeof data.text !== "string" || data.text.length > 20000)
      throw new Error("Invalid draft length.");
    if (data.language !== "fa") throw new Error("Unsupported language.");
    const { issues, pending } = await checkerFor(data.language).checkWithStatus(
      data.text,
      data.options,
    );
    self.postMessage({ id: data.id, ok: true, issues, pending });
  } catch {
    self.postMessage({
      id: data.id,
      ok: false,
      error: "Local checking could not start. Reload Barg and try again.",
    });
  }
};
