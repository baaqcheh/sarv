/**
 * Fixing as the writer types, in the app's editor (see src/fix-as-you-type.ts
 * for the extension). This plugin follows what the writer types in one go
 * and the fixes Sarv made, through every edit; main.ts makes the fixes after
 * each check.
 */
import { Extension } from "@tiptap/core";
import {
  Plugin,
  PluginKey,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as PMNode } from "@tiptap/pm/model";
import { madeFixCard } from "../../src/fix-as-you-type";
import type { Located } from "./issues";

interface Made {
  from: number;
  /** What the writer typed. */
  original: string;
  /** What Sarv wrote instead. */
  replacement: string;
}

interface FixState {
  /** What the writer has typed in one go, in document positions. */
  span: { from: number; to: number } | null;
  made: Made[];
  /** Words the writer changed back: never fixed again in this editor. */
  refused: Set<string>;
}

interface FixMeta {
  made?: Made[];
  refused?: string;
}

export const fixKey = new PluginKey<FixState>("sarv-fix-as-typed");

/** prosemirror-history's undo and redo carry this meta. */
const HISTORY = "history$";

/** Marks added or removed only, with no text changed: authorship taking
 * the AI mark off a typed letter, say. Checked by name: tests can load two
 * copies of prosemirror. */
function onlyMarks(tr: Transaction) {
  return tr.steps.every((step) =>
    /^(add|remove)(Node)?Mark$/.test(step.toJSON().stepType),
  );
}

/** A key typed at the caret (a letter, a space, Enter) or Backspace there. */
function followTyping(
  span: FixState["span"],
  tr: Transaction,
  state: EditorState,
): FixState["span"] {
  const step = tr.steps.length === 1 ? tr.steps[0] : null;
  if (
    // By name, not instanceof: tests can load two copies of prosemirror.
    step?.toJSON().stepType !== "replace" ||
    tr.getMeta("uiEvent") ||
    tr.getMeta(HISTORY) ||
    !state.selection.empty
  )
    return null;
  const { from, to, slice } = step as unknown as {
    from: number;
    to: number;
    slice: { size: number };
  };
  if (
    slice.size > 0 &&
    slice.size <= 2 &&
    state.selection.from === from + slice.size
  )
    return span && from === to && span.to === from
      ? { from: span.from, to: from + slice.size }
      : { from, to: from + slice.size };
  if (
    slice.size === 0 &&
    span &&
    to === span.to &&
    state.selection.from === from
  )
    return from >= span.from ? { from: span.from, to: from } : null;
  return null;
}

export const FixAsTyped = Extension.create({
  name: "sarvFixAsTyped",
  addProseMirrorPlugins() {
    return [
      new Plugin<FixState>({
        key: fixKey,
        state: {
          init: () => ({ span: null, made: [], refused: new Set() }),
          apply(tr, value, _old, state) {
            const meta = tr.getMeta(fixKey) as FixMeta | undefined;
            if (!tr.docChanged && !meta) return value;
            const refused = value.refused;
            if (meta?.refused) refused.add(meta.refused);
            const size = state.doc.content.size;
            const at = (from: number, word: string) =>
              from + word.length <= size &&
              state.doc.textBetween(from, from + word.length) === word;
            const made = value.made.flatMap((fix) => {
              const from = tr.mapping.map(fix.from, -1);
              // Undone: the writer wants the word as typed. One word may
              // begin the other (سلامم → سلام): the longer one decides.
              if (
                tr.getMeta(HISTORY) &&
                at(from, fix.original) &&
                (!at(from, fix.replacement) ||
                  fix.original.length > fix.replacement.length)
              ) {
                refused.add(fix.original);
                return [];
              }
              return at(from, fix.replacement) ? [{ ...fix, from }] : [];
            });
            const span =
              meta?.made || onlyMarks(tr)
                ? value.span && {
                    from: tr.mapping.map(value.span.from, -1),
                    to: tr.mapping.map(value.span.to, 1),
                  }
                : tr.docChanged
                  ? followTyping(value.span, tr, state)
                  : value.span;
            return {
              span,
              made: [...made, ...(meta?.made ?? [])].slice(-5),
              refused,
            };
          },
        },
      }),
    ];
  },
});

/** A word is finished by a space, a mark, or the end of its paragraph. */
function finished(doc: PMNode, pos: number) {
  const $pos = doc.resolve(pos);
  if ($pos.parentOffset === $pos.parent.content.size) return true;
  return /[\s\p{P}]/u.test(doc.textBetween(pos, pos + 1));
}

/**
 * The transaction that makes the sure fixes of words the writer has just
 * typed and finished, or null. Each fix is its own step in Undo.
 */
export function fixTransaction(
  state: EditorState,
  issues: Located[],
): Transaction | null {
  const fix = fixKey.getState(state);
  const span = fix?.span;
  const caret = state.selection;
  if (!fix || !span || !caret.empty) return null;
  const todo = issues
    .filter((issue) => {
      const replacement = issue.replacements[0];
      return (
        issue.autoFix &&
        replacement !== undefined &&
        replacement !== issue.original &&
        issue.from >= span.from &&
        issue.to < span.to &&
        issue.to < caret.from &&
        finished(state.doc, issue.to) &&
        state.doc.textBetween(issue.from, issue.to) === issue.original &&
        !fix.refused.has(issue.original)
      );
    })
    .sort((a, b) => a.from - b.from);
  // One fix per transaction, so each is its own step in Undo; the next
  // check makes the next one.
  const issue = todo[0];
  if (!issue) return null;
  const replacement = issue.replacements[0];
  const tr = closeHistory(state.tr).insertText(
    replacement,
    issue.from,
    issue.to,
  );
  const made = [{ from: issue.from, original: issue.original, replacement }];
  return tr.setMeta(fixKey, { made } satisfies FixMeta);
}

/** Cards for the fixes still in place, where nothing else is reported. */
export function fixCards(state: EditorState, issues: Located[]): Located[] {
  return (fixKey.getState(state)?.made ?? []).flatMap((fix) => {
    const to = fix.from + fix.replacement.length;
    if (
      issues.some((issue) => fix.from < issue.to && to > issue.from) ||
      state.doc.textBetween(fix.from, to) !== fix.replacement
    )
      return [];
    return [
      {
        ...madeFixCard({ ...fix, offset: 0 }),
        key: `fa-fixed:${fix.from}:${to}`,
        from: fix.from,
        to,
      },
    ];
  });
}

/** Changing a fix back: that word is not fixed again. */
export function refuse(tr: Transaction, word: string) {
  return tr.setMeta(fixKey, { refused: word } satisfies FixMeta);
}
