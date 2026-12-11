/**
 * Markdown you can see, as in iA Writer: «##» before a heading, «-» or «۱.»
 * before list items, «>» before quotes, «**» around bold and so on, in a
 * quiet ink. They are drawn, not written into the document, so the
 * checker's text map, saving and export never see them. Block marks hang
 * outside the text column on the line's start side (the right margin for
 * Persian), so a heading's first letter lines up with the body text. They
 * are the block's own `data-md` attribute, drawn by CSS (::before), not a
 * widget: a non-editable node where the caret starts a line makes phone
 * keyboards (IME composition) keep only the first letter of a word.
 */
import { Extension, InputRule, wrappingInputRule } from "@tiptap/core";
import type { Node, NodeType } from "@tiptap/pm/model";
import {
  Plugin,
  PluginKey,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import { liftTarget } from "@tiptap/pm/transform";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { textDirection } from "./direction";

type Dir = "rtl" | "ltr";

/** One mark of Markdown, drawn at `pos`. */
export interface MarkdownWidget {
  pos: number;
  text: string;
  /** Negative: drawn before the caret at `pos`; positive: after it. */
  side: number;
  /** A block mark that hangs in the margin. */
  hang: boolean;
}

const INLINE: Record<string, string> = {
  bold: "**",
  italic: "*",
  strike: "~~",
  code: "`",
};

const PERSIAN = "۰۱۲۳۴۵۶۷۸۹";
const persianDigits = (n: number) =>
  String(n).replace(/\d/g, (d) => PERSIAN[Number(d)]);

/** The hanging mark of a text block: quote, list item and heading. */
function blockMark(doc: Node, pos: number, block: Node, dir: Dir) {
  const $pos = doc.resolve(pos + 1);
  const depth = $pos.depth;
  const parts: string[] = [];
  // Every quote around the block, lists in between too: a list inside a
  // quote still reads as quoted.
  let quotes = 0;
  for (let d = depth - 1; d > 0; d--)
    if ($pos.node(d).type.name === "blockquote") quotes++;
  if (quotes) parts.push(Array(quotes).fill(">").join(" "));
  const parent = depth > 1 ? $pos.node(depth - 1) : null;
  if (parent?.type.name === "listItem" && $pos.index(depth - 1) === 0) {
    const list = $pos.node(depth - 2);
    if (list.type.name === "orderedList") {
      const n = (Number(list.attrs.start) || 1) + $pos.index(depth - 2);
      parts.push(`${dir === "rtl" ? persianDigits(n) : n}.`);
    } else parts.push("-");
  }
  if (block.type.name === "heading")
    parts.push("#".repeat(Number(block.attrs.level) || 1));
  return parts.join(" ");
}

/**
 * Where typed text would land decides the side: a mark the caret would
 * carry on typing keeps its delimiter on the far side of the caret, so the
 * caret sits inside «**…|**» while typing bold, and outside «`…`|» after
 * code, which does not stretch.
 */
function inlineMarks(block: Node, start: number, out: MarkdownWidget[]) {
  interface Run {
    name: string;
    from: number;
    to: number;
  }
  const runs: Run[] = [];
  const open = new Map<string, Run>();
  block.forEach((child, offset) => {
    const at = start + offset;
    const names = new Set(
      child.marks.map((m) => m.type.name).filter((name) => name in INLINE),
    );
    for (const [name, run] of open)
      if (!names.has(name)) {
        runs.push(run);
        open.delete(name);
      }
    for (const name of names) {
      const run = open.get(name);
      if (run) run.to = at + child.nodeSize;
      else open.set(name, { name, from: at, to: at + child.nodeSize });
    }
  });
  runs.push(...open.values());
  const inclusive = (name: string) =>
    block.type.schema.marks[name]?.spec.inclusive !== false;
  const closes = runs
    .map((run) => ({ run, side: inclusive(run.name) ? 1 : -1 }))
    // Inner marks close first.
    .sort((a, b) => a.run.to - b.run.to || b.run.from - a.run.from);
  const opens = runs
    .map((run) => ({
      run,
      side: run.from === start && inclusive(run.name) ? -1 : 1,
    }))
    // Outer marks open first.
    .sort((a, b) => a.run.from - b.run.from || b.run.to - a.run.to);
  for (const { run, side } of closes)
    out.push({ pos: run.to, text: INLINE[run.name], side, hang: false });
  for (const { run, side } of opens)
    out.push({ pos: run.from, text: INLINE[run.name], side, hang: false });
}

function interfaceDirection(): Dir {
  return typeof document !== "undefined" &&
    document.documentElement.dir === "ltr"
    ? "ltr"
    : "rtl";
}

/** Every mark to draw in `doc`. Directions follow the same walk as
 * direction.ts, so numbers match the block's `dir`. */
export function markdownWidgets(
  doc: Node,
  fallback: Dir = interfaceDirection(),
): MarkdownWidget[] {
  const out: MarkdownWidget[] = [];
  let previous = fallback;
  doc.descendants((node, pos) => {
    if (!node.isBlock) return false;
    if (!node.isTextblock) return true;
    const dir = textDirection(node.textContent, previous);
    previous = dir;
    if (node.type.spec.code) return false;
    const hang = blockMark(doc, pos, node, dir);
    if (hang) out.push({ pos: pos + 1, text: hang, side: -1, hang: true });
    inlineMarks(node, pos + 1, out);
    return false;
  });
  return out.sort((a, b) => a.pos - b.pos || a.side - b.side);
}

function render(text: string) {
  return () => {
    const span = document.createElement("span");
    span.className = "md-mark md-inline";
    span.textContent = text;
    span.contentEditable = "false";
    span.setAttribute("aria-hidden", "true");
    return span;
  };
}

function decorate(doc: Node) {
  return DecorationSet.create(
    doc,
    markdownWidgets(doc).map(({ pos, text, side, hang }) => {
      if (hang) {
        // `pos` is just inside the block; the node starts one before it.
        const block = doc.nodeAt(pos - 1)!;
        return Decoration.node(
          pos - 1,
          pos - 1 + block.nodeSize,
          { "data-md": text },
          { markdown: text, hang: true },
        );
      }
      return Decoration.widget(pos, render(text), {
        side,
        markdown: text,
        // Same key, same DOM: no redraw on every keystroke.
        key: `md${side}${text}`,
        ignoreSelection: true,
        marks: [],
      });
    }),
  );
}

interface MarksState {
  show: boolean;
  set: DecorationSet;
}

export const markdownMarksKey = new PluginKey<MarksState>("sarvMarkdownMarks");

// Kept outside the plugin: opening another document builds a new state,
// which runs `init` again, and the choice must survive it.
let shown = true;

export function markdownMarksPlugin() {
  return new Plugin<MarksState>({
    key: markdownMarksKey,
    state: {
      init: (_, state) => ({ show: shown, set: decorate(state.doc) }),
      apply(tr, value) {
        const show = tr.getMeta(markdownMarksKey) as boolean | undefined;
        if (show === undefined && !tr.docChanged) return value;
        return { show: show ?? value.show, set: decorate(tr.doc) };
      },
    },
    props: {
      decorations: (state) => {
        const value = markdownMarksKey.getState(state);
        return value?.show ? value.set : null;
      },
      // CSS hides the browser's own bullets and numbers only while ours show.
      attributes: (state): Record<string, string> =>
        markdownMarksKey.getState(state)?.show ? { class: "md-marks" } : {},
    },
  });
}

/** Shows or hides the marks (the «نمایش نشانه‌های مارک‌داون» setting). */
export function setShowMarkdown(view: EditorView, show: boolean) {
  shown = show;
  view.dispatch(view.state.tr.setMeta(markdownMarksKey, show));
}

/**
 * Backspace at the very start of a heading makes it a paragraph, and at the
 * start of a quote lifts the line out, as deleting a visible «##» or «>»
 * would. ProseMirror joins a heading into the line before, and a quote into
 * a quote or list just before it; elsewhere it already lifts a quote. Lists
 * are lifted by StarterKit's ListKeymap.
 */
export function backspaceMarkdown(
  state: EditorState,
  dispatch?: (tr: Transaction) => void,
) {
  const { $from, empty } = state.selection;
  if (!empty || !$from.parent.isTextblock || $from.parentOffset > 0)
    return false;
  const block = $from.parent;
  const paragraph = state.schema.nodes.paragraph;
  if (block.type.name === "heading" && paragraph) {
    dispatch?.(
      state.tr.setBlockType($from.pos, $from.pos, paragraph).scrollIntoView(),
    );
    return true;
  }
  const depth = $from.depth;
  if (
    depth > 1 &&
    $from.node(depth - 1).type.name === "blockquote" &&
    $from.index(depth - 1) === 0
  ) {
    const range = $from.blockRange();
    const target = range && liftTarget(range);
    if (range == null || target == null) return false;
    dispatch?.(state.tr.lift(range, target).scrollIntoView());
    return true;
  }
  return false;
}

/** «۱. » (Persian or Arabic-Indic digits) starts a numbered list, as «1. »
 * does. */
export const PERSIAN_ORDERED_LIST = /^([۰-۹٠-٩]{1,9})\.\s$/;

const numberOf = (digits: string) =>
  Number(
    digits.replace(/[۰-۹٠-٩]/g, (d) =>
      String(d.charCodeAt(0) - (d >= "۰" ? 0x6f0 : 0x660)),
    ),
  );

export function persianOrderedListRule(type: NodeType): InputRule {
  return wrappingInputRule({
    find: PERSIAN_ORDERED_LIST,
    type,
    getAttributes: (match) => ({ start: numberOf(match[1]) }),
    joinPredicate: (match, node) =>
      node.childCount + Number(node.attrs.start) === numberOf(match[1]),
  });
}

export const MarkdownMarks = Extension.create<{ show: boolean }>({
  name: "markdownMarks",
  // Before the core and list keymaps, which would join the block instead.
  priority: 110,
  addOptions() {
    return { show: true };
  },
  addProseMirrorPlugins() {
    shown = this.options.show;
    return [markdownMarksPlugin()];
  },
  addKeyboardShortcuts() {
    return {
      Backspace: ({ editor }) =>
        editor.commands.undoInputRule() ||
        backspaceMarkdown(editor.state, editor.view.dispatch),
    };
  },
  addInputRules() {
    const type = this.editor.schema.nodes.orderedList;
    return type ? [persianOrderedListRule(type)] : [];
  },
});
