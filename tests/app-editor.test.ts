// The app's editor maps checker offsets to document positions. These run the
// same code on documents with formatting, lists, line breaks and emoji.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { EditorState } from "@tiptap/pm/state";
import { textMap } from "../app/src/text-map";
import { locate } from "../app/src/issues";
import type { Issue } from "../src/engine";

const schema = getSchema([StarterKit]);
const doc = (json: object) => schema.nodeFromJSON(json);
const text = (value: string, marks?: string[]) => ({
  type: "text",
  text: value,
  ...(marks ? { marks: marks.map((type) => ({ type })) } : {}),
});
const para = (...content: object[]) => ({ type: "paragraph", content });

function issue(offset: number, original: string): Issue {
  return {
    id: "x",
    ruleId: "rule",
    offset,
    length: original.length,
    original,
    replacements: [],
    message: "",
    shortMessage: "",
    category: "correctness",
    kind: "spelling",
  };
}

const sample = doc({
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [text("عنوان")] },
    para(text("این "), text("کتاب", ["bold"]), text(" ها 😀 خوب")),
    para(text("خط اول"), { type: "hardBreak" }, text("خط دوم")),
    {
      type: "bulletList",
      content: [
        { type: "listItem", content: [para(text("مورد یک"))] },
        { type: "listItem", content: [para(text("مورد دو"))] },
      ],
    },
    para(),
    para(text("پایان")),
  ],
});

test("plain text has one line per block and hard breaks as new lines", () => {
  assert.equal(
    textMap(sample).text,
    "عنوان\nاین کتاب ها 😀 خوب\nخط اول\nخط دوم\nمورد یک\nمورد دو\n\nپایان",
  );
});

test("every word maps back to the same text in the document", () => {
  const map = textMap(sample);
  for (const word of [
    "عنوان",
    "کتاب",
    "ها",
    "خوب",
    "دوم",
    "یک",
    "دو",
    "پایان",
    "😀",
  ]) {
    const offset = map.text.indexOf(word);
    const range = map.range(offset, word.length);
    assert.ok(range, word);
    assert.equal(sample.textBetween(range!.from, range!.to), word, word);
    assert.equal(map.toOffset(range!.from), offset, word);
  }
});

test("a range across formatting inside one paragraph maps whole", () => {
  const map = textMap(sample);
  const phrase = "این کتاب ها";
  const range = map.range(map.text.indexOf(phrase), phrase.length);
  assert.equal(sample.textBetween(range!.from, range!.to), phrase);
});

test("a range across two blocks is refused", () => {
  const map = textMap(sample);
  const offset = map.text.indexOf("عنوان");
  assert.equal(map.range(offset, "عنوان\nاین".length), null);
});

test("results computed before an edit land on the same words after it", () => {
  const map = textMap(sample);
  const state = EditorState.create({ doc: sample });
  // The writer types at the start of the first paragraph while checking.
  const tr = state.tr.insertText("سلام ", map.toPos(map.text.indexOf("این")));
  const found = locate(
    sample,
    [
      issue(map.text.indexOf("پایان"), "پایان"),
      issue(map.text.indexOf("کتاب"), "کتاب"),
    ],
    tr.mapping,
    tr.doc,
  );
  assert.equal(found.length, 2);
  for (const item of found)
    assert.equal(tr.doc.textBetween(item.from, item.to), item.original);
});

test("results for words edited during the check are dropped", () => {
  const map = textMap(sample);
  const offset = map.text.indexOf("پایان");
  const range = map.range(offset, 5)!;
  const tr = EditorState.create({ doc: sample }).tr.insertText(
    "آخر",
    range.from,
    range.to,
  );
  assert.deepEqual(
    locate(sample, [issue(offset, "پایان")], tr.mapping, tr.doc),
    [],
  );
});
