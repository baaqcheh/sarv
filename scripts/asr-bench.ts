// Persian speech-to-text benchmark for Vira's on-device model.
//
//   npx tsx scripts/asr-bench.ts --logits         # run the model once, cache its output
//   npx tsx scripts/asr-bench.ts --split dev      # score decoders on the tuning clips
//   npx tsx scripts/asr-bench.ts --split test     # final score on held-out clips
//
// Clips come from C1Tech/Persian-ASR-Benchmark (bench/data/asr/eval, not
// committed). Decoders are compared on the same cached model output, so a
// decoding idea is measured without rerunning the model.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import * as ort from "onnxruntime-web";
import { logMel, toHalf, ctcDecode, FRAMES, WINDOW_SAMPLES, fromHalf } from "../src/speech-features";
import { tidyTranscript } from "../src/speech-tidy";
import { beamSearch, countsModel, type LanguageModel } from "../src/speech-decoder";

/** The word n-gram counts built by bench/lm (not committed). */
function loadLm(file = "bench/data/lm/lm.tsv"): LanguageModel | null {
  if (!existsSync(file)) return null;
  const unigrams = new Map<string, number>(), bigrams = new Map<string, number>(), trigrams = new Map<string, number>();
  let total = 1, starts = 0;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const [n, gram, count] = line.split("\t");
    if (n === "#total") total = Number(gram);
    else if (n === "1") unigrams.set(gram, Number(count));
    else if (n === "2") { bigrams.set(gram, Number(count)); if (gram.startsWith("<s> ")) starts += Number(count); }
    else if (n === "3") trigrams.set(gram, Number(count));
  }
  unigrams.set("<s>", starts);
  return countsModel({ total, unigrams, bigrams, trigrams });
}

const D = "bench/data/asr";
const args = process.argv.slice(2);
const split = args.includes("--split") ? args[args.indexOf("--split") + 1] : "dev";
const clips: { file: string; text: string; split: string }[] = JSON.parse(readFileSync(`${D}/eval/clips.json`, "utf8"));
const vocab = JSON.parse(readFileSync(`${D}/tokens.json`, "utf8"));
/** --model rizeh scores Shenava Rizeh (32M) from bench/data/asr/rizeh. */
const model = args.includes("--model") ? args[args.indexOf("--model") + 1] : "";
const MODEL_FILE = model ? `${D}/${model}/model.onnx` : `${D}/model.onnx`;
const LOGITS = model ? `${D}/eval/logits-${model}` : `${D}/eval/logits`;

function wav(file: string) {
  const b = readFileSync(file);
  let o = 12;
  while (b.toString("ascii", o, o + 4) !== "data") o += 8 + b.readUInt32LE(o + 4);
  const n = b.readUInt32LE(o + 4) / 2;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = b.readInt16LE(o + 8 + 2 * i) / 32768;
  return out;
}

/** The benchmark's normalisation: no punctuation, diacritics or half-spaces, Persian letters. */
export function normalize(s: string) {
  return s
    .replace(/[‌‏‎]/g, " ")
    .replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[ۀة]/g, "ه").replace(/[أإ]/g, "ا")
    .replace(/[ً-ْٰ]/g, "")
    .replace(/[.,،؛:!?؟«»"()\-–—…]/g, " ")
    .replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
}
function edits<T>(a: T[], b: T[]) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

if (args.includes("--logits")) {
  mkdirSync(LOGITS, { recursive: true });
  const filters = new Float32Array((JSON.parse(readFileSync(`${D}/mel_filters.json`, "utf8")) as number[][]).flat());
  ort.env.wasm.numThreads = 6;
  const session = await ort.InferenceSession.create(readFileSync(MODEL_FILE), { executionProviders: ["wasm"] });
  for (const clip of clips) {
    const out = `${LOGITS}/${clip.file}.bin`;
    if (existsSync(out)) continue;
    const audio = wav(`${D}/eval/${clip.file}`).subarray(0, WINDOW_SAMPLES);
    const { features, frames } = logMel(audio, filters);
    const result = await session.run({
      processed_signal: new ort.Tensor("float16", toHalf(features), [1, 80, FRAMES]),
      processed_signal_length: new ort.Tensor("int64", BigInt64Array.from([BigInt(frames)]), [1]),
    });
    const [, steps, v] = result.logits.dims as number[];
    const usable = Math.min(Number((result.encoded_lengths.data as BigInt64Array)[0]), steps);
    // Log-probabilities as float32, usable steps only.
    const half = result.logits.data as Uint16Array;
    const lp = new Float32Array(usable * v);
    for (let t = 0; t < usable; t++) {
      let max = -Infinity;
      for (let k = 0; k < v; k++) max = Math.max(max, fromHalf(half[t * v + k]));
      let sum = 0;
      for (let k = 0; k < v; k++) sum += Math.exp(fromHalf(half[t * v + k]) - max);
      const log = max + Math.log(sum);
      for (let k = 0; k < v; k++) lp[t * v + k] = fromHalf(half[t * v + k]) - log;
    }
    writeFileSync(out, Buffer.from(lp.buffer));
    process.stdout.write(".");
  }
  console.log("\ncached");
  process.exit(0);
}

export function loadLogProbs(file: string) {
  const buf = readFileSync(`${LOGITS}/${file}.bin`);
  const lp = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  return { lp, steps: lp.length / vocab.tokens.length, vocab: vocab.tokens.length };
}

/** Decoders to compare: each maps cached log-probabilities to text. */
const decoders: Record<string, (file: string) => string> = {
  greedy: (file) => {
    const { lp, steps, vocab: v } = loadLogProbs(file);
    return ctcDecode(lp, steps, v, vocab.tokens, vocab.blank_id, false);
  },
  "greedy+tidy": (file) => tidyTranscript(decoders.greedy(file)),
};
const beamArgs = (name: string) => {
  const m = /alpha=([\d.]+),beta=([-\d.]+)/.exec(name);
  return m ? { alpha: Number(m[1]), beta: Number(m[2]) } : {};
};
let lm: LanguageModel | null | undefined;
for (const name of (args.includes("--beams") ? args[args.indexOf("--beams") + 1] : "").split(";").filter(Boolean))
  decoders[name] = (file) => {
    lm ??= loadLm();
    const { lp, steps, vocab: v } = loadLogProbs(file);
    return beamSearch(lp, steps, v, vocab.tokens, vocab.blank_id, name.startsWith("beam+lm") ? lm : null, beamArgs(name));
  };
/** Also scored with «می»/«نمی» and «ها» joined, as references write them
 * either way (میشه / می‌شه): what is left are real recognition errors. */
const joined = (words: string[]) =>
  words.join(" ").replace(/(^| )(ن?می) /g, "$1$2").replace(/ (ها|های|هایی)(?= |$)/g, "$1").split(" ");
const only = args.includes("--decoder") ? [args[args.indexOf("--decoder") + 1]] : Object.keys(decoders);
const chosen = clips.filter((c) => c.split === split);
for (const name of only) {
  let e = 0, n = 0, ce = 0, cn = 0, je = 0, jn = 0;
  for (const clip of chosen) {
    const hyp = normalize(decoders[name](clip.file));
    const ref = normalize(clip.text);
    e += edits(ref, hyp); n += ref.length;
    const jr = joined(ref), jh = joined(hyp);
    je += edits(jr, jh); jn += jr.length;
    const rc = [...ref.join(" ")], hc = [...hyp.join(" ")];
    ce += edits(rc, hc); cn += rc.length;
  }
  console.log(`${name.padEnd(16)} ${split}: WER ${((100 * e) / n).toFixed(2)}%  joined-WER ${((100 * je) / jn).toFixed(2)}%  CER ${((100 * ce) / cn).toFixed(2)}%  (${chosen.length} clips, ${n} words)`);
}
