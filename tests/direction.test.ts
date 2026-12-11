import assert from "node:assert/strict";
import test from "node:test";
import { textDirection } from "../app/src/direction";

test("a block's direction comes from its first letter", () => {
  assert.equal(textDirection("سلام دنیا", "ltr"), "rtl");
  assert.equal(textDirection("hello سلام", "rtl"), "ltr");
  assert.equal(textDirection("۱۲، hello", "rtl"), "ltr");
  assert.equal(textDirection("2024: سال", "ltr"), "rtl");
});

test("a block with no letters follows the interface", () => {
  assert.equal(textDirection("", "rtl"), "rtl");
  assert.equal(textDirection("۱۲", "rtl"), "rtl");
  assert.equal(textDirection("12 — !", "rtl"), "rtl");
  assert.equal(textDirection("", "ltr"), "ltr");
});
