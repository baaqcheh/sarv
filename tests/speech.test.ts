import assert from "node:assert/strict";
import test from "node:test";
import {
  ctcDecode,
  fromHalf,
  toHalf,
  logMel,
  FRAMES,
} from "../src/speech-features";
import { tidyTranscript } from "../src/speech-tidy";

test("speech features: half floats, CTC decoding and transcript tidying", () => {
  for (const value of [0, 1, -2.5, 0.000123, 1234.5])
    assert.ok(
      Math.abs(fromHalf(toHalf(Float32Array.of(value))[0]) - value) <=
        Math.abs(value) * 1e-3 + 1e-6,
    );
  // Steps: «▁سل», «سل» (repeat), blank, «ام», blank, «▁دو»; blank = 3.
  const tokens = ["▁سل", "ام", "▁دو", "<blank>"];
  const steps = [0, 0, 3, 1, 3, 2];
  const logits = steps.flatMap((best) =>
    tokens.map((_, v) => (v === best ? 5 : 0)),
  );
  assert.equal(ctcDecode(logits, steps.length, 4, tokens, 3, false), "سلام دو");
  assert.equal(
    tidyTranscript("حتما می کنیم ، نمی شه ."),
    "حتما می‌کنیم، نمی‌شه.",
  );
  const { features, frames } = logMel(
    new Float32Array(16000),
    new Float32Array(80 * 257),
  );
  assert.equal(frames, 101);
  assert.equal(features.length, 80 * FRAMES);
});
