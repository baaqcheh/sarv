/// <reference lib="webworker" />
/**
 * Persian speech to text on the user's computer, in its own worker so a
 * long transcription never holds up spelling checks.
 *
 * Model: Shenava Koochik v1.0 (Apache-2.0), the browser export, pinned to one
 * Hugging Face revision and checked against the SHA-256 recorded here, not
 * one read from the same server. It is downloaded once, on request, and kept
 * in this extension's cache; audio never leaves the computer.
 */
import * as ort from "onnxruntime-web/webgpu";
import {
  FRAMES,
  SAMPLE_RATE,
  WINDOW_SAMPLES,
  ctcDecode,
  logMel,
  toHalf,
} from "./speech-features";
import { tidyTranscript } from "./speech-tidy";
import { EnglishWords, latinTranscript } from "./english-words";

const REVISION = "9c0d63563596d2fdd071554c0b0c5807c6ac448c";
const HUGGING_FACE_URL = `https://huggingface.co/Reza2kn/Shenava-Koochik-v1.0-ONNX-fp16/resolve/${REVISION}/shenava_koochik_1_0_ctc_fixed2005_len_att70_13_fp16_full_io_embedded.onnx`;
/** The apps fetch the same file from Dast's own server (`?model=`); the
 * size and SHA-256 below are checked wherever it comes from. */
const mirror =
  typeof self !== "undefined" && "location" in self
    ? new URL(self.location.href).searchParams.get("model")
    : null;
export const MODEL_URL = mirror
  ? new URL(mirror, self.location.href).href
  : HUGGING_FACE_URL;
const MODEL_SHA256 =
  "17ed7b16604823bb0dcccb32363f4bd8a183fc57bfb67bca58be6603c44ef9de";
const MODEL_BYTES = 230075609;
const CACHE = "dast-speech-v1";
/** Stored under one name wherever it came from (its hash is checked). */
const CACHE_KEY = HUGGING_FACE_URL;
/** Where the model was kept while Dast was called Vira (until December 2026). */
const LEGACY_CACHE = "vira-speech-v1";
let renamed: Promise<void> | undefined;
/** The model cache, with a model downloaded under the old name moved into it. */
function openCache() {
  renamed ??= (async () => {
    try {
      if (!(await caches.has(LEGACY_CACHE))) return;
      const old = await (await caches.open(LEGACY_CACHE)).match(CACHE_KEY);
      const cache = await caches.open(CACHE);
      if (old && !(await cache.match(CACHE_KEY)))
        await cache.put(CACHE_KEY, old);
      await caches.delete(LEGACY_CACHE);
    } catch {
      // Not moved (storage full?): try again when the worker next starts.
    }
  })();
  return renamed.then(() => caches.open(CACHE));
}

const base = new URL("./", self.location.href).href;
// The runtime's own files ship with Dast: the default is a CDN, which the
// extension's security policy blocks, and it cannot start helper threads.
ort.env.wasm.wasmPaths = `${base}ort/`;
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;

let session: ort.InferenceSession | undefined;
let backend = "";
let idle: ReturnType<typeof setTimeout> | undefined;
let sidecars:
  | { filters: Float32Array; tokens: string[]; blank: number }
  | undefined;

async function loadSidecars() {
  if (sidecars) return sidecars;
  const [filters, vocab] = await Promise.all([
    fetch(`${base}speech/mel-filters.json`).then((r) => r.json()),
    fetch(`${base}speech/tokens.json`).then((r) => r.json()),
  ]);
  sidecars = {
    filters: new Float32Array((filters as number[][]).flat()),
    tokens: vocab.tokens,
    blank: vocab.blank_id,
  };
  return sidecars;
}

async function cachedModel(): Promise<ArrayBuffer | undefined> {
  const response = await (await openCache()).match(CACHE_KEY);
  return response ? response.arrayBuffer() : undefined;
}

async function hex(data: ArrayBuffer) {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

let downloading: Promise<void> | undefined;
function download(progress: (loaded: number, total: number) => void) {
  downloading ??= (async () => {
    const response = await fetch(MODEL_URL, { credentials: "omit" });
    if (!response.ok || !response.body)
      throw new Error(`download ${response.status}`);
    const bytes = new Uint8Array(MODEL_BYTES);
    let loaded = 0;
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (loaded + value.length > MODEL_BYTES) throw new Error("size");
      bytes.set(value, loaded);
      loaded += value.length;
      progress(loaded, MODEL_BYTES);
    }
    if (loaded !== MODEL_BYTES) throw new Error("size");
    if ((await hex(bytes.buffer)) !== MODEL_SHA256) throw new Error("hash");
    await (
      await openCache()
    ).put(
      CACHE_KEY,
      new Response(bytes, {
        headers: { "Content-Type": "application/octet-stream" },
      }),
    );
  })().finally(() => {
    downloading = undefined;
  });
  return downloading;
}

async function getSession() {
  clearTimeout(idle);
  // The model takes a few hundred megabytes of memory: free it when unused.
  idle = setTimeout(() => {
    void session?.release();
    session = undefined;
  }, 120000);
  if (session) return session;
  const model = await cachedModel();
  if (!model) throw new Error("missing");
  for (const provider of ["webgpu", "wasm"]) {
    if (provider === "webgpu" && !("gpu" in navigator)) continue;
    try {
      session = await ort.InferenceSession.create(new Uint8Array(model), {
        executionProviders: [provider],
      });
      backend = provider;
      return session;
    } catch {
      // No usable GPU: fall back to the CPU.
    }
  }
  throw new Error("runtime");
}

/** Window ends at the quietest moment of the last three seconds. */
function windows(audio: Float32Array): Float32Array[] {
  const out: Float32Array[] = [];
  let start = 0;
  while (audio.length - start > WINDOW_SAMPLES) {
    let cut = start + WINDOW_SAMPLES;
    const step = SAMPLE_RATE / 10;
    let quietest = Infinity;
    for (
      let at = start + WINDOW_SAMPLES - 3 * SAMPLE_RATE;
      at + step <= start + WINDOW_SAMPLES;
      at += step / 2
    ) {
      let energy = 0;
      for (let i = at; i < at + step; i++) energy += audio[i] * audio[i];
      if (energy < quietest) [quietest, cut] = [energy, at + step / 2];
    }
    out.push(audio.subarray(start, cut));
    start = cut;
  }
  if (audio.length - start > SAMPLE_RATE / 5) out.push(audio.subarray(start));
  return out;
}

let english: Promise<EnglishWords> | undefined;
/** English words in Persian letters (the englishInLatin setting). */
function loadEnglish() {
  return (english ??= fetch(`${base}tinyfix/english.tsv`)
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

async function transcribe(audio: Float32Array, englishInLatin = false) {
  const model = await getSession();
  const { filters, tokens, blank } = await loadSidecars();
  const parts: string[] = [];
  for (const piece of windows(audio)) {
    const { features, frames } = logMel(piece, filters);
    const result = await model.run({
      processed_signal: new ort.Tensor("float16", toHalf(features), [
        1,
        80,
        FRAMES,
      ]),
      processed_signal_length: new ort.Tensor(
        "int64",
        BigInt64Array.from([BigInt(frames)]),
        [1],
      ),
    });
    const logits = result.logits;
    const [, steps, vocab] = logits.dims as number[];
    const usable = Math.min(
      Number((result.encoded_lengths.data as BigInt64Array)[0]),
      steps,
    );
    const data = await logits.getData();
    parts.push(ctcDecode(data as Uint16Array, usable, vocab, tokens, blank));
  }
  const text = tidyTranscript(parts.filter(Boolean).join(" "));
  if (!englishInLatin) return text;
  // Without the table the words stay in Persian letters, as before.
  const table = await loadEnglish().catch(() => undefined);
  return table ? latinTranscript(text, table) : text;
}

self.onmessage = async ({ data }) => {
  const reply = (message: object) =>
    self.postMessage({ id: data.id, ...message });
  try {
    if (data.type === "status") {
      const model = await (await openCache()).match(CACHE_KEY);
      reply({ ok: true, ready: !!model, downloading: !!downloading, backend });
    } else if (data.type === "download") {
      await download((loaded, total) =>
        self.postMessage({ type: "progress", loaded, total }),
      );
      reply({ ok: true });
    } else if (data.type === "delete") {
      void session?.release();
      session = undefined;
      await renamed;
      await caches.delete(CACHE);
      await caches.delete(LEGACY_CACHE);
      reply({ ok: true });
    } else if (data.type === "transcribe") {
      const started = performance.now();
      const text = await transcribe(
        data.audio as Float32Array,
        data.englishInLatin === true,
      );
      reply({
        ok: true,
        text,
        backend,
        seconds: (performance.now() - started) / 1000,
      });
    }
  } catch (error) {
    reply({ ok: false, error: String((error as Error)?.message ?? error) });
  }
};
