/**
 * Authorship, after iA Writer: text that came from AI carries the `aiText`
 * mark and shows in a softer ink. Whatever the writer puts in themselves
 * (typing, dictation, fix-as-you-type, an accepted suggestion) is theirs, so
 * the mark comes off every range a transaction inserts, except AI's own
 * insertions, undo and redo (which restore what was there), and AI text
 * copied inside Sarv and pasted or dragged back (it stays AI). Anything
 * else pasted is the writer's, even where it lands inside AI text.
 */
import { Mark, type Editor, type JSONContent } from "@tiptap/core";
import type { MarkType, Node } from "@tiptap/pm/model";
import { isHistoryTransaction } from "@tiptap/pm/history";
import {
  Plugin,
  PluginKey,
  type Selection,
  type Transaction,
} from "@tiptap/pm/state";

export const AI_MARK = "aiText";
/** Transaction meta for text that AI wrote. */
export const AI_META = "sarvAi";

export const AiText = Mark.create({
  name: AI_MARK,
  // Typing right after AI text is the writer's, not AI's.
  inclusive: false,
  addAttributes() {
    return {
      by: {
        default: "",
        parseHTML: (element) => safeBy(element.getAttribute("data-ai")),
        renderHTML: (attrs) => ({ "data-ai": attrs.by ?? "" }),
      },
    };
  },
  parseHTML() {
    // Only Sarv's own markup; a page's stray data-ai is not authorship.
    return [{ tag: "span.ai-text[data-ai]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", { ...HTMLAttributes, class: "ai-text" }, 0];
  },
  addProseMirrorPlugins() {
    return [authorshipPlugin(this.type)];
  },
});

/** A provider's name, as Sarv writes it («Anthropic (Claude)», «AI»), or
 * nothing: pasted HTML could put any address or id there. */
export function safeBy(value: string | null) {
  return value && /^[\p{L}\p{N} ().-]{1,40}$/u.test(value) ? value : "";
}

/** Who a paste belongs to, decided while ProseMirror reads the clipboard. */
type Pasted = "ai" | "writer";

/** Takes the AI mark off what the writer inserts. */
export function authorshipPlugin(type: MarkType) {
  // Plain text pasted inside AI text takes on its marks; HTML from outside
  // Sarv may carry span.ai-text. Neither is AI's. Only ProseMirror's own
  // clipboard (data-pm-slice: copied in Sarv) or a drag inside the editor
  // brings AI text along as AI's.
  let reading: Pasted | null = null;
  let pasted: Pasted | null = null;
  return new Plugin({
    key: new PluginKey("sarvAuthorship"),
    props: {
      transformPastedText(text) {
        reading = "writer";
        return text;
      },
      transformPastedHTML(html) {
        reading = /\bdata-pm-slice=/.test(html) ? "ai" : "writer";
        return html;
      },
      // Last, for every paste and drop; a drag inside the editor reads no
      // clipboard at all.
      transformPasted(slice) {
        pasted = reading ?? "ai";
        reading = null;
        return slice;
      },
    },
    appendTransaction(transactions, old, state) {
      const verdict = pasted;
      if (transactions.some(isPaste)) pasted = null;
      const ranges = humanRanges(transactions, old.selection, verdict);
      if (!ranges.length) return null;
      const tr = state.tr;
      for (const { from, to } of ranges)
        if (state.doc.rangeHasMark(from, to, type))
          tr.removeMark(from, to, type);
      // History joins this to the writer's edit, so one undo reverts both.
      return tr.steps.length ? tr : null;
    },
  });
}

type Range = { from: number; to: number };

function isPaste(tr: Transaction) {
  const event = tr.getMeta("uiEvent");
  return event === "paste" || event === "drop";
}

function isHuman(tr: Transaction, pasted: Pasted | null) {
  if (!tr.docChanged || tr.getMeta(AI_META) || isHistoryTransaction(tr))
    return false;
  // A paste nobody read (a test, or a script) is taken as before: AI's.
  return !isPaste(tr) || pasted === "writer";
}

/** Inserted ranges of the writer's own transactions, in the last document.
 * `selection` is the one before the first transaction. */
function humanRanges(
  transactions: readonly Transaction[],
  selection: Selection,
  pasted: Pasted | null,
): Range[] {
  let ranges: Range[] = [];
  for (const tr of transactions) {
    // Earlier ranges follow this transaction's edits.
    ranges = ranges
      .map(({ from, to }) => ({
        from: tr.mapping.map(from, 1),
        to: tr.mapping.map(to, -1),
      }))
      .filter(({ from, to }) => to > from);
    const before = selection;
    selection = tr.selection;
    if (!isHuman(tr, pasted)) continue;
    tr.mapping.maps.forEach((map, index) => {
      const rest = tr.mapping.slice(index + 1);
      map.forEach((oldFrom, oldTo, newFrom, newTo) => {
        if (newTo <= newFrom) return; // only deleted
        // Typing over a selected word replaces it: all of what is typed is
        // the writer's, even a letter the old word began or ended with.
        const overSelection =
          index === 0 &&
          !before.empty &&
          before.from === oldFrom &&
          before.to === oldTo;
        const changed = overSelection
          ? { from: newFrom, to: newTo }
          : narrow(tr, index, oldFrom, oldTo, newFrom, newTo);
        if (!changed) return;
        const from = rest.map(changed.from, 1);
        const to = rest.map(changed.to, -1);
        if (to > from) ranges.push({ from, to });
      });
    });
  }
  return ranges;
}

/** Plain text of `from`–`to` when it is only text inside one block, else
 * null (then positions and characters do not line up). */
function flatText(doc: Node, from: number, to: number) {
  const $from = doc.resolve(from);
  if (!$from.parent.isTextblock || to > $from.end()) return null;
  const text = doc.textBetween(from, to);
  return text.length === to - from ? text : null;
}

/** A replacement narrowed to the characters that really changed: a phone
 * keyboard rewrites the whole word it composes, and fixing one letter of an
 * AI word should make only that letter the writer's. */
function narrow(
  tr: Transaction,
  index: number,
  oldFrom: number,
  oldTo: number,
  newFrom: number,
  newTo: number,
): Range | null {
  // A plain replacement (not a wrap or lift, which moves content around a
  // gap). Checked by shape: tests can load two copies of prosemirror.
  const step = tr.steps[index] as { slice?: unknown; gapFrom?: number };
  if (!step.slice || step.gapFrom !== undefined || oldTo === oldFrom)
    return { from: newFrom, to: newTo };
  const before = flatText(tr.docs[index], oldFrom, oldTo);
  const after = flatText(tr.docs[index + 1] ?? tr.doc, newFrom, newTo);
  if (before === null || after === null) return { from: newFrom, to: newTo };
  let start = 0;
  while (
    start < before.length &&
    start < after.length &&
    before[start] === after[start]
  )
    start++;
  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end++;
  // Never split an emoji's surrogate pair between AI and the writer.
  if (start && /[\uD800-\uDBFF]/.test(after[start - 1])) start--;
  if (end && /[\uDC00-\uDFFF]/.test(after[after.length - end])) end--;
  const from = newFrom + start;
  const to = newTo - end;
  return to > from ? { from, to } : null;
}

/** `content` with the AI mark on every text node, for inserting AI text. */
export function aiContent(content: JSONContent[], by: string): JSONContent[] {
  return content.map((node) => ({
    ...node,
    ...(node.type === "text"
      ? {
          marks: [
            ...(node.marks ?? []).filter((mark) => mark.type !== AI_MARK),
            { type: AI_MARK, attrs: { by } },
          ],
        }
      : {}),
    ...(node.content ? { content: aiContent(node.content, by) } : {}),
  }));
}

/** Puts AI's text in place of `range`, marked as AI's (`by` names it, such
 * as the provider). One undo step, like any other replacement. */
export function insertAi(
  editor: Editor,
  range: Range,
  content: JSONContent[],
  by: string,
) {
  return editor
    .chain()
    .focus()
    .insertContentAt(range, aiContent(content, by))
    .setMeta(AI_META, true)
    .run();
}

const SPACE = /\s/u;

/** Letters from AI and in all, whitespace aside (the half-space is part of
 * a word, so it counts). `own` is the writer's share in percent. */
export function authorshipShare(doc: Node) {
  let ai = 0;
  let total = 0;
  doc.descendants((node) => {
    if (!node.isText) return true;
    let count = 0;
    for (const char of node.text!) if (!SPACE.test(char)) count++;
    total += count;
    if (node.marks.some((mark) => mark.type.name === AI_MARK)) ai += count;
    return false;
  });
  let own = total ? Math.round(((total - ai) / total) * 100) : 100;
  // Never «100٪» while some text is AI's, nor «0٪» while some is the
  // writer's: rounding must not hide either.
  if (ai && ai < total) own = Math.min(99, Math.max(1, own));
  return { ai, total, own };
}

/** `json` without the AI mark, for exports; other marks stay. Text that
 * only authorship kept apart joins again, so a bold word the writer fixed
 * one letter of exports as one «**…**», not two. */
export function stripAi(json: JSONContent): JSONContent {
  const { marks, content, ...rest } = json;
  const kept = marks?.filter((mark) => mark.type !== AI_MARK);
  return {
    ...rest,
    ...(kept?.length ? { marks: kept } : {}),
    ...(content ? { content: joinText(content.map(stripAi)) } : {}),
  };
}

function joinText(nodes: JSONContent[]) {
  const out: JSONContent[] = [];
  for (const node of nodes) {
    const last = out[out.length - 1];
    if (
      node.type === "text" &&
      last?.type === "text" &&
      JSON.stringify(last.marks ?? []) === JSON.stringify(node.marks ?? [])
    )
      out[out.length - 1] = { ...last, text: (last.text ?? "") + node.text };
    else out.push(node);
  }
  return out;
}
