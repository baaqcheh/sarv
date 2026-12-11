// Focus mode: which sentence is current, and which part of the document the
// plugin lights for a selection, in Persian, English and mixed text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import {
  focusKey,
  focusModeOf,
  focusPlugin,
  sentenceRange,
  type FocusMode,
} from "../app/src/focus";
import { typewriterDelta } from "../app/src/typewriter";

const ZWNJ = "‌";

/** The sentence around the caret marked `|` in `text`. */
function around(marked: string): string {
  const offset = marked.indexOf("|");
  const text = marked.replace("|", "");
  const [start, end] = sentenceRange(text, offset);
  return text.slice(start, end);
}

test("Persian sentences end at . ؟ ! and …", () => {
  assert.equal(around("سلام. حال| شما خوب است؟ ممنون!"), "حال شما خوب است؟");
  assert.equal(around("سلام. حال شما خوب است؟ ممن|ون!"), "ممنون!");
  assert.equal(around("س|لام. حال شما"), "سلام.");
  assert.equal(around("صبر کن… بعد| بگو"), "بعد بگو");
  assert.equal(around("چرا؟! نمی‌|دانم"), "نمی‌دانم");
  assert.equal(around("جملهٔ اول۔ جملهٔ| دوم"), "جملهٔ دوم");
});

test("English sentences, and mixed text", () => {
  assert.equal(around("One. Tw|o? Three!"), "Two?");
  assert.equal(around("Wait... what| now"), "what now");
  assert.equal(around("این Sarv است. It| works."), "It works.");
  assert.equal(around("It works. این| خوب است"), "این خوب است");
});

test("a half-space never splits a sentence", () => {
  const text = `می${ZWNJ}خواهم بروم. کتاب${ZWNJ}ها را| می${ZWNJ}آورم.`;
  assert.equal(around(text), `کتاب${ZWNJ}ها را می${ZWNJ}آورم.`);
  assert.equal(around(`می${ZWNJ}|خواهم بروم`), `می${ZWNJ}خواهم بروم`);
});

test("numbers and addresses keep their dots", () => {
  assert.equal(around("قیمت ۳.۵ میلیون| است. بعدی"), "قیمت ۳.۵ میلیون است.");
  assert.equal(around("Pi is 3.14 ro|ughly. Next"), "Pi is 3.14 roughly.");
  assert.equal(around("نسخهٔ 2.0.1 آم|د"), "نسخهٔ 2.0.1 آمد");
  assert.equal(around("see sarv.app no|w"), "see sarv.app now");
});

test("closing quotes after the stop belong to the sentence", () => {
  assert.equal(around("گفت «بیا.» بعد| رفت"), "بعد رفت");
  assert.equal(around("گفت «بی|ا.» بعد رفت"), "گفت «بیا.»");
  assert.equal(around('He said "go." The|n left'), "Then left");
  assert.equal(around("(تمام شد.) بعد|ی"), "بعدی");
});

test("the caret right after a stop stays in its sentence", () => {
  assert.equal(around("اول. دوم.|"), "دوم.");
  assert.equal(around("اول.| دوم."), "اول.");
  assert.equal(around("اول. |دوم."), "دوم.");
  // Spaces after the last stop still belong to it, until a word starts.
  assert.equal(around("اول. |"), "اول.");
});

test("new lines (hard breaks) end sentences", () => {
  assert.equal(around("خط اول\nخط| دوم"), "خط دوم");
  assert.equal(around("خط اول.|\nخط دوم"), "خط اول.");
  assert.equal(around("بی نقطه|\nبعدی"), "بی نقطه");
});

test("empty and blank text give an empty range at the caret", () => {
  assert.deepEqual(sentenceRange("", 0), [0, 0]);
  assert.deepEqual(sentenceRange("   ", 2), [2, 2]);
  assert.deepEqual(sentenceRange("a\n\nb", 2), [2, 2]);
  // Offsets past the text are clamped.
  assert.deepEqual(sentenceRange("سلام", 99), [0, 4]);
});

// ---------- The plugin ----------

const schema = getSchema([StarterKit]);
const text = (value: string) => ({ type: "text", text: value });
const para = (...content: object[]) => ({ type: "paragraph", content });
const doc = schema.nodeFromJSON({
  type: "doc",
  content: [
    para(text("اول. دوم است.")),
    para(text("خط یک"), { type: "hardBreak" }, text("خط دو. بعد")),
    {
      type: "bulletList",
      content: [
        { type: "listItem", content: [para(text("مورد یک"))] },
        { type: "listItem", content: [para(text("مورد دو"))] },
      ],
    },
    {
      type: "blockquote",
      content: [para(text("نقل یک")), para(text("نقل دو"))],
    },
  ],
});

/** Position of the first `needle` in the document, plus `shift`. */
function at(needle: string, shift = 0): number {
  let found = -1;
  doc.descendants((node, pos) => {
    if (found >= 0) return false;
    const index = node.isText ? node.text!.indexOf(needle) : -1;
    if (index >= 0) found = pos + index + shift;
    return true;
  });
  assert.ok(found >= 0, needle);
  return found;
}

function stateAt(pos: number, mode: FocusMode = "off") {
  const state = EditorState.create({ doc, plugins: [focusPlugin(() => mode)] });
  return state.apply(
    state.tr.setSelection(TextSelection.create(state.doc, pos)),
  );
}

/** What is lit: the text of an inline decoration, or the node's type. */
function lit(state: EditorState): string[] {
  const set = focusKey.getState(state)!.decorations;
  return set.find().map((d) => {
    const node = state.doc.nodeAt(d.from);
    const inline = !node || d.to - d.from !== node.nodeSize || node.isText;
    return inline
      ? state.doc.textBetween(d.from, d.to, undefined, "\n")
      : `${node!.type.name}:${node!.textContent}`;
  });
}

test("sentence mode lights the sentence with the caret", () => {
  assert.deepEqual(lit(stateAt(at("دوم", 1), "sentence")), ["دوم است."]);
  assert.deepEqual(lit(stateAt(at("اول", 2), "sentence")), ["اول."]);
  // A hard break ends a sentence; the text after it maps back correctly.
  assert.deepEqual(lit(stateAt(at("خط دو", 4), "sentence")), ["خط دو."]);
  assert.deepEqual(lit(stateAt(at("بعد", 2), "sentence")), ["بعد"]);
  assert.deepEqual(lit(stateAt(at("خط یک", 1), "sentence")), ["خط یک"]);
});

test("paragraph mode lights the block, or the list item", () => {
  assert.deepEqual(lit(stateAt(at("دوم", 1), "paragraph")), [
    "paragraph:اول. دوم است.",
  ]);
  assert.deepEqual(lit(stateAt(at("مورد دو", 2), "paragraph")), [
    "listItem:مورد دو",
  ]);
  // Each quoted paragraph is its own paragraph.
  assert.deepEqual(lit(stateAt(at("نقل دو", 2), "paragraph")), [
    "paragraph:نقل دو",
  ]);
});

test("the mode switches with meta, and follows the caret", () => {
  let state = stateAt(at("دوم", 1));
  assert.equal(focusModeOf(state), "off");
  assert.deepEqual(lit(state), []);
  state = state.apply(state.tr.setMeta(focusKey, "sentence"));
  assert.equal(focusModeOf(state), "sentence");
  assert.deepEqual(lit(state), ["دوم است."]);
  state = state.apply(
    state.tr.setSelection(TextSelection.create(state.doc, at("مورد یک", 1))),
  );
  assert.deepEqual(lit(state), ["مورد یک"]);
  state = state.apply(state.tr.setMeta(focusKey, "paragraph"));
  assert.deepEqual(lit(state), ["listItem:مورد یک"]);
  // Typing keeps the lit part in step with the text.
  state = state.apply(state.tr.insertText("نو ", at("مورد یک")));
  assert.deepEqual(lit(state), ["listItem:نو مورد یک"]);
  state = state.apply(state.tr.setMeta(focusKey, "off"));
  assert.equal(focusModeOf(state), "off");
  assert.deepEqual(lit(state), []);
});

test("a new editor state starts in the saved mode", () => {
  const state = stateAt(at("دوم", 1), "sentence");
  assert.equal(focusModeOf(state), "sentence");
  assert.deepEqual(lit(state), ["دوم است."]);
});

test("typewriter puts the caret line at 45% of the page", () => {
  // Page from 100 to 900; the caret line (at 600–620) should be at 460.
  assert.equal(typewriterDelta(600, 620, 100, 800), 150);
  assert.equal(typewriterDelta(450, 470, 100, 800), 0);
  assert.ok(typewriterDelta(200, 220, 100, 800) < 0);
});
