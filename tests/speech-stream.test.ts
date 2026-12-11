import assert from "node:assert/strict";
import test from "node:test";
import { SAMPLE_RATE, WINDOW_SAMPLES } from "../src/speech-features";
import {
  MIN_PIECE,
  SpeechStream,
  windows,
  type Partial,
} from "../src/speech-stream";

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Speech-like audio: tones in bursts with short quiet gaps, varied so
 * every window has a different quietest moment. */
function speechLike(seconds: number) {
  const audio = new Float32Array(Math.round(seconds * SAMPLE_RATE));
  for (let i = 0; i < audio.length; i++) {
    const t = i / SAMPLE_RATE;
    const burst = Math.sin(t * 2.3) * Math.sin(t * 0.71) > -0.2 ? 1 : 0.02;
    audio[i] = burst * 0.3 * Math.sin(2 * Math.PI * 180 * t + Math.sin(t * 7));
  }
  return audio;
}

/** Where a piece is in the recording, and its samples. */
const where = (piece: Float32Array) =>
  `${piece.byteOffset / 4}+${piece.length}`;

function harness(options: { delay?: number; interval?: number } = {}) {
  const partials: Partial[] = [];
  let running = 0;
  let most = 0;
  const stream = new SpeechStream({
    interval: options.interval ?? 0,
    async run(piece) {
      running++;
      most = Math.max(most, running);
      await sleep(options.delay ?? 1);
      running--;
      return `[${where(piece)}]`;
    },
    partial: (text) => partials.push(text),
  });
  return { stream, partials, most: () => most };
}

async function feed(stream: SpeechStream, audio: Float32Array, pause = 0) {
  for (let at = 0; at < audio.length; at += 4096) {
    stream.push(audio.subarray(at, at + 4096));
    await sleep(pause);
  }
}

test("windows: cut where the one-shot transcription always cut", () => {
  assert.deepEqual(windows(new Float32Array(MIN_PIECE)), []);
  assert.equal(windows(new Float32Array(SAMPLE_RATE * 5)).length, 1);
  const long = speechLike(55);
  const pieces = windows(long);
  assert.equal(pieces.length, 3);
  let at = 0;
  for (const piece of pieces) {
    assert.equal(piece.byteOffset / 4, at);
    assert.ok(piece.length <= WINDOW_SAMPLES);
    at += piece.length;
  }
  assert.equal(at, long.length);
});

for (const seconds of [4, 19, 47, 90])
  test(`live dictation of ${seconds} s ends with the one-shot pieces`, async () => {
    const audio = speechLike(seconds);
    const { stream, partials, most } = harness();
    await feed(stream, audio, 0);
    const parts = await stream.finish();
    assert.deepEqual(
      parts,
      windows(audio).map((piece) => `[${where(piece)}]`),
    );
    assert.equal(most(), 1, "one model run at a time");
    assert.ok(partials.length > 0, "text appears while speaking");
    // Finished words never change, and the tail is never more than a window.
    let previous = "";
    for (const { committed, tail } of partials) {
      assert.ok(committed.startsWith(previous));
      previous = committed;
      const [, length] = /\+(\d+)\]$/.exec(tail || "+0]") ?? [];
      assert.ok(Number(length ?? 0) <= WINDOW_SAMPLES + 4096);
    }
  });

test("live dictation hears the same samples as the one-shot transcription", async () => {
  const audio = speechLike(45);
  const heard = new Map<string, Float32Array>();
  const stream = new SpeechStream({
    interval: 0,
    async run(piece) {
      heard.set(where(piece), piece.slice());
      await sleep(1);
      return where(piece);
    },
    partial: () => {},
  });
  await feed(stream, audio, 0);
  const parts = await stream.finish();
  const expected = windows(audio);
  assert.deepEqual(parts, expected.map(where));
  for (const piece of expected)
    assert.deepEqual(heard.get(where(piece)), piece);
});

test("finishing while an update runs waits for it", async () => {
  const audio = speechLike(30);
  const { stream, most } = harness({ delay: 15 });
  await feed(stream, audio, 1);
  const parts = await stream.finish();
  assert.deepEqual(
    parts,
    windows(audio).map((piece) => `[${where(piece)}]`),
  );
  assert.equal(most(), 1);
});

test("updates wait for the interval and for new audio", async () => {
  const { stream, partials } = harness({ interval: 10_000 });
  await feed(stream, speechLike(6), 0);
  await sleep(20);
  // One update at once; the next would wait ten seconds.
  assert.equal(partials.length, 1);
  stream.cancel();
});

test("nothing is reported after cancelling", async () => {
  const { stream, partials } = harness({ delay: 10 });
  stream.push(speechLike(3));
  stream.cancel();
  await sleep(40);
  assert.equal(partials.length, 0);
  stream.push(speechLike(3));
  await sleep(20);
  assert.equal(partials.length, 0);
});

test("a failed update does not end the stream", async () => {
  let calls = 0;
  const partials: Partial[] = [];
  const stream = new SpeechStream({
    interval: 0,
    async run() {
      if (++calls === 1) throw new Error("busy GPU");
      return "سلام";
    },
    partial: (text) => partials.push(text),
  });
  stream.push(speechLike(2));
  await sleep(5);
  stream.push(speechLike(2));
  await sleep(5);
  assert.deepEqual(await stream.finish(), ["سلام"]);
  assert.ok(partials.some((text) => text.tail === "سلام"));
});

test("the text keeps up when the model is slower than the audio", async () => {
  // The model blocks the thread it runs on, as it does in the worker;
  // meanwhile the audio queues up and must all be heard by the next update.
  let pushed = 0;
  let most = 0;
  const started = Date.now();
  /** Audio recorded by now, at a piece every 5 ms. */
  const recorded = () =>
    Math.min(120, Math.floor((Date.now() - started) / 5)) * 1600;
  const stream = new SpeechStream({
    interval: 0,
    async run(piece) {
      const until = Date.now() + 40;
      while (Date.now() < until);
      return String(piece.byteOffset / 4 + piece.length);
    },
    partial({ tail }) {
      most = Math.max(most, recorded() - Number(tail));
    },
  });
  const piece = new Float32Array(1600).fill(0.1);
  // A piece every 5 ms, each its own task, as messages reach a worker:
  // pieces due while the model ran all wait in the queue.
  let queued = 0;
  await new Promise<void>((done) => {
    const producer = setInterval(() => {
      const due = Math.min(120, Math.floor((Date.now() - started) / 5));
      for (; queued < due; queued++)
        setImmediate(() => {
          stream.push(piece);
          pushed += piece.length;
          if (pushed === piece.length * 120) done();
        });
      if (queued === 120) clearInterval(producer);
    }, 5);
  });
  await stream.finish();
  // Never more behind than what arrives during about two model runs.
  assert.ok(most <= 1600 * 24, `fell ${most} samples behind`);
});

test("cancelling stops an update that is catching up", async () => {
  // A device that fell behind: 90 s queued, so the update has several
  // finished windows to hear. Cancelling must not hear the rest of them.
  let runs = 0;
  const stream = new SpeechStream({
    interval: 0,
    async run() {
      runs++;
      await sleep(10);
      return "";
    },
    partial: () => {},
  });
  stream.push(speechLike(90));
  await sleep(15);
  stream.cancel();
  const atCancel = runs;
  await sleep(80);
  assert.ok(runs <= atCancel, `${runs - atCancel} runs after cancelling`);
  assert.ok(windows(speechLike(90)).length > 2);
});
