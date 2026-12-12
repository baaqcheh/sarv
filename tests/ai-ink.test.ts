// AI ink: a hue per AI word, and words that write themselves on as AI text
// arrives. The rewrite sheet's word diff.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getSchema, type JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { EditorState } from "@tiptap/pm/state";
import { AiText, AI_META, aiContent } from "../app/src/authorship";
import {
  AiInk,
  ARRIVAL_MS,
  WORD_MS,
  aiInkKey,
  hueOf,
  inkDecorations,
  stepFor,
  wordsOf,
} from "../app/src/ai-ink";
import { changedShare, wordDiff } from "../app/src/word-diff";

const schema = getSchema([StarterKit, AiText]);
const ai = (text: string): JSONContent => ({
  type: "text",
  text,
  marks: [{ type: "aiText", attrs: { by: "Claude" } }],
});
const plain = (text: string): JSONContent => ({ type: "text", text });
const doc = (...content: JSONContent[]) =>
  schema.nodeFromJSON({
    type: "doc",
    content: [{ type: "paragraph", content }],
  });

test("words keep the half-space and their punctuation", () => {
  const text = "می‌روم، به  خانه.";
  assert.deepEqual(
    wordsOf(text).map(({ start, end }) => text.slice(start, end)),
    ["می‌روم،", "به", "خانه."],
  );
});

test("only AI words are inked, each a turn further along the spectrum", () => {
  const node = doc(plain("من "), ai("این را نوشتم"), plain(" و تو"));
  const found = inkDecorations(node, null).find();
  assert.deepEqual(
    found.map((deco) => node.textBetween(deco.from, deco.to)),
    ["این", "را", "نوشتم"],
  );
  assert.deepEqual(
    found.map((deco) => (deco as any).type.attrs.style),
    [0, 1, 2].map((index) => `--h:${hueOf(index)}`),
  );
  assert.notEqual(hueOf(0), hueOf(1));
});

test("a long arrival still ends in time", () => {
  assert.equal(stepFor(1), 0);
  assert.ok(stepFor(10) > 0);
  const long = 2000;
  assert.ok(stepFor(long) * (long - 1) + WORD_MS <= ARRIVAL_MS + 1);
});

test("AI text put in place arrives word by word, the rest stays still", () => {
  const plugin = AiInk.config.addProseMirrorPlugins!.call({} as any)[0];
  let state = EditorState.create({
    doc: doc(plain("سلام دنیا")),
    plugins: [plugin],
  });
  const content = schema.nodeFromJSON({
    type: "paragraph",
    content: aiContent([{ type: "text", text: "درود بر جهان" }], "Claude"),
  });
  state = state.apply(
    state.tr.replaceWith(1, 10, content.content).setMeta(AI_META, true),
  );
  const ink = aiInkKey.getState(state)!;
  assert.ok(ink.arrival);
  const arriving = ink.decorations
    .find()
    .filter((deco) => (deco as any).type.attrs.class.includes("ai-arrive"));
  assert.equal(arriving.length, 3);
  assert.match((arriving[2] as any).type.attrs.style, /--delay:\d+ms/);
  // The writer's typing afterwards is not an arrival.
  state = state.apply(state.tr.insertText("!", state.doc.content.size - 1));
  assert.equal(
    aiInkKey.getState(state)!.arrival!.id,
    ink.arrival!.id,
    "typing keeps the arrival it is in",
  );
});

test("the word diff keeps, takes out and puts in words in order", () => {
  const parts = wordDiff("من دیروز به خانه رفتم", "من امروز به مدرسه رفتم");
  assert.deepEqual(parts, [
    { kind: "same", text: "من " },
    { kind: "removed", text: "دیروز " },
    { kind: "added", text: "امروز " },
    { kind: "same", text: "به " },
    { kind: "removed", text: "خانه " },
    { kind: "added", text: "مدرسه " },
    { kind: "same", text: "رفتم" },
  ]);
  // The kept and added parts give the new text back.
  assert.equal(
    parts
      .filter((part) => part.kind !== "removed")
      .map((part) => part.text)
      .join(""),
    "من امروز به مدرسه رفتم",
  );
  assert.equal(changedShare(parts), 2 / 5);
  assert.deepEqual(wordDiff("", "تازه"), [{ kind: "added", text: "تازه" }]);
});

// The PDF preview's page arithmetic and print rules.
import {
  cssString,
  pageCount,
  pageGeometry,
  pageRules,
} from "../app/src/preview";
import { DEFAULT_PRINT } from "../src/shared";

test("pages: geometry, count and the print rules that match them", () => {
  const a4 = pageGeometry(DEFAULT_PRINT);
  assert.equal(Math.round(a4.width), 794);
  assert.equal(Math.round(a4.height), 1123);
  assert.ok(Math.abs(a4.textWidth - (a4.width - 2 * a4.margin)) < 1e-9);
  assert.equal(pageCount(500, 500, 100), 1);
  assert.equal(pageCount(1100, 500, 100), 2);
  assert.equal(pageCount(0, 500, 100), 1);
  assert.equal(cssString('a "b" \\ c\nd'), '"a \\"b\\" \\\\ c d"');
  const rules = pageRules(DEFAULT_PRINT, "عنوان", '"Sarv Vazirmatn",serif');
  assert.match(rules, /size:210mm 297mm;margin:22mm/);
  assert.match(rules, /@top-center\{content:"عنوان";font-family:"Sarv Vazirmatn",serif/);
  assert.match(rules, /counter\(page, persian\)/);
  // Browsers without margin boxes get the page alone.
  const bare = pageRules(DEFAULT_PRINT, "عنوان", "serif", false);
  assert.doesNotMatch(bare, /top-center\{content:"|counter\(page/);
});
