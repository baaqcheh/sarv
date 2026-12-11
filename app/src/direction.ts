/**
 * Each block's direction, from its first letter: Persian (or any right to
 * left script) reads right to left, Latin letters left to right. A block with
 * no letters (an empty line, or only digits and punctuation) continues the
 * line before it, and the first follows the interface, instead of the
 * browser's left to right default for `dir="auto"`. So in a Persian document
 * an empty new line, its placeholder and its caret sit on the right.
 */
import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

const LETTER = /\p{L}/u;
const RIGHT_TO_LEFT =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}]/u;

/** "rtl" or "ltr" from the first letter of `text`, else `fallback`. */
export function textDirection(
  text: string,
  fallback: "rtl" | "ltr",
): "rtl" | "ltr" {
  const letter = LETTER.exec(text)?.[0];
  if (!letter) return fallback;
  return RIGHT_TO_LEFT.test(letter) ? "rtl" : "ltr";
}

function interfaceDirection(): "rtl" | "ltr" {
  return document.documentElement.dir === "ltr" ? "ltr" : "rtl";
}

function decorate(doc: Node) {
  // A block with no letters continues the line before it (a new line after
  // English stays left to right); the first one follows the interface.
  let previous = interfaceDirection();
  const found: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isBlock) return false;
    const dir = textDirection(node.textContent, previous);
    if (node.isTextblock) previous = dir;
    found.push(Decoration.node(pos, pos + node.nodeSize, { dir }));
    return !node.isTextblock;
  });
  return DecorationSet.create(doc, found);
}

const key = new PluginKey<DecorationSet>("sarvDirection");

export const BlockDirection = Extension.create({
  name: "blockDirection",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_, state) => decorate(state.doc),
          apply: (tr, set) => (tr.docChanged ? decorate(tr.doc) : set),
        },
        props: {
          decorations: (state) => key.getState(state),
        },
      }),
    ];
  },
});
