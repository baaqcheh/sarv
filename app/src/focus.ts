/**
 * Focus mode, as in iA Writer: everything but the paragraph or the sentence
 * being written is dimmed. Only classes are added (`focus-sentence` or
 * `focus-paragraph` on the editor, `is-current` on the lit part); the text,
 * the checker's text map and its underlines are untouched.
 */
import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export type FocusMode = "off" | "sentence" | "paragraph";

const NEXT: Record<FocusMode, FocusMode> = {
  off: "sentence",
  sentence: "paragraph",
  paragraph: "off",
};

/** Ends a sentence: . ! ? ؟ … and the Urdu/Arabic full stop ۔ */
const STOP = /[.!?؟…۔]/;
/** Closing quotes and brackets that belong to the sentence before them. */
const CLOSE = /[»"”’'›)\]}]/;
/** Spaces within a line; a new line is a boundary of its own. */
const SPACE = /[^\S\n]/;

/** Where each sentence after the first starts. A stop ends a sentence
 * only when a space or a new line follows it, so 3.5, ۳.۵ and site.com stay
 * whole. ZWNJ is not a space, so it never splits a word. */
function starts(text: string): number[] {
  const found = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") {
      found.push(i + 1);
      continue;
    }
    if (!STOP.test(text[i])) continue;
    let j = i;
    while (j < text.length && STOP.test(text[j])) j++;
    while (j < text.length && CLOSE.test(text[j])) j++;
    if (j === text.length || !/\s/.test(text[j])) {
      i = j - 1;
      continue;
    }
    let k = j;
    while (k < text.length && SPACE.test(text[k])) k++;
    // Before a new line the line ends it anyway; at the very end, spaces
    // after the last stop still belong to that sentence.
    if (k < text.length && text[k] !== "\n") found.push(k);
    i = k - 1;
  }
  return found;
}

/** The sentence around `offset` in a line of text, without the spaces
 * around it. A caret right after a stop is still in its sentence; after the
 * space that follows, it is in the next one. */
export function sentenceRange(text: string, offset: number): [number, number] {
  const at = Math.max(0, Math.min(offset, text.length));
  const all = starts(text);
  let index = 0;
  while (index + 1 < all.length && all[index + 1] <= at) index++;
  let start = all[index];
  let end = index + 1 < all.length ? all[index + 1] : text.length;
  while (end > start && /\s/.test(text[end - 1])) end--;
  while (start < end && /\s/.test(text[start])) start++;
  return start < end ? [start, end] : [at, at];
}

/** The part lit in paragraph mode: the textblock with the caret, or the
 * list item holding it so its bullet lights too. Not the whole list or
 * quote: each item and each quoted paragraph is a paragraph here. */
function currentBlock(state: EditorState): { from: number; to: number } | null {
  const { $head } = state.selection;
  if ($head.depth === 0) return null;
  let depth = $head.depth;
  for (let d = $head.depth; d > 0; d--)
    if ($head.node(d).isTextblock) {
      depth = d;
      break;
    }
  const parent = depth > 1 ? $head.node(depth - 1) : null;
  if (parent && /item/i.test(parent.type.name)) depth--;
  const from = $head.before(depth);
  return { from, to: from + $head.node(depth).nodeSize };
}

function currentSentence(
  state: EditorState,
): { from: number; to: number } | null {
  const { $head } = state.selection;
  const block = $head.parent;
  if (!block.isTextblock) return null;
  // Hard breaks (and any inline leaf) are one character, so offsets in
  // this text are offsets in the block.
  const text = block.textBetween(0, block.content.size, undefined, "\n");
  const [start, end] = sentenceRange(text, $head.parentOffset);
  if (start === end) return null;
  const base = $head.start();
  return { from: base + start, to: base + end };
}

/** The `is-current` decoration for `mode`, or none. */
export function focusDecorations(
  state: EditorState,
  mode: FocusMode,
): DecorationSet {
  if (mode === "off") return DecorationSet.empty;
  const attrs = { class: "is-current" };
  if (mode === "paragraph") {
    const block = currentBlock(state);
    return block
      ? DecorationSet.create(state.doc, [
          Decoration.node(block.from, block.to, attrs),
        ])
      : DecorationSet.empty;
  }
  const sentence = currentSentence(state);
  return sentence
    ? DecorationSet.create(state.doc, [
        Decoration.inline(sentence.from, sentence.to, attrs),
      ])
    : DecorationSet.empty;
}

interface FocusState {
  mode: FocusMode;
  decorations: DecorationSet;
}

export const focusKey = new PluginKey<FocusState>("sarvFocus");

/** The plugin; a transaction with `focusKey` meta set to a mode switches
 * it. `initial` is read whenever a new editor state is made (opening
 * another document), so the mode carries over. `changed` runs after a
 * switch is in the view, so it may dispatch. */
export function focusPlugin(
  initial: () => FocusMode = () => "off",
  changed: (mode: FocusMode, previous: FocusMode) => void = () => {},
) {
  return new Plugin<FocusState>({
    key: focusKey,
    state: {
      init: (_, state) => {
        const mode = initial();
        return { mode, decorations: focusDecorations(state, mode) };
      },
      apply(tr, value, _old, state) {
        const next = tr.getMeta(focusKey) as FocusMode | undefined;
        const mode = next ?? value.mode;
        if (mode === "off")
          return value.mode === "off"
            ? value
            : { mode, decorations: DecorationSet.empty };
        if (mode === value.mode && !tr.docChanged && !tr.selectionSet)
          return value;
        return { mode, decorations: focusDecorations(state, mode) };
      },
    },
    view: () => ({
      update(view, previous) {
        const mode = focusModeOf(view.state);
        const before = focusModeOf(previous);
        if (mode !== before) queueMicrotask(() => changed(mode, before));
      },
    }),
    props: {
      decorations: (state) => focusKey.getState(state)?.decorations,
      attributes: (state): Record<string, string> => {
        const mode = focusKey.getState(state)?.mode ?? "off";
        return mode === "off" ? {} : { class: `focus-${mode}` };
      },
    },
  });
}

/** The mode in `state`. */
export function focusModeOf(state: EditorState): FocusMode {
  return focusKey.getState(state)?.mode ?? "off";
}

export interface FocusOptions {
  /** The mode a new editor starts in (the saved setting). */
  mode: FocusMode;
  /** Called after the mode changes, to hide the panels, save the setting
   * and turn typewriter scrolling on. */
  onChange: (mode: FocusMode, previous: FocusMode) => void;
  /** Escape leaves focus mode only when this says so (no sheet open). */
  canLeave: () => boolean;
}

interface FocusStorage {
  /** The mode new editor states start in; read the current one with
   * `focusModeOf(editor.state)`. */
  mode: FocusMode;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    focusMode: {
      /** Dims all but the current sentence or paragraph, or nothing. */
      setFocusMode: (mode: FocusMode) => ReturnType;
      /** off → sentence → paragraph → off. */
      cycleFocusMode: () => ReturnType;
    };
  }
  interface Storage {
    focusMode: FocusStorage;
  }
}

export const Focus = Extension.create<FocusOptions, FocusStorage>({
  name: "focusMode",
  addOptions() {
    return { mode: "off", onChange: () => {}, canLeave: () => true };
  },
  addStorage() {
    return { mode: this.options.mode };
  },
  addCommands() {
    return {
      setFocusMode:
        (mode) =>
        ({ tr, dispatch }) => {
          if (dispatch) {
            tr.setMeta(focusKey, mode).setMeta("addToHistory", false);
            // For the next editor state (another document opened).
            this.storage.mode = mode;
          }
          return true;
        },
      cycleFocusMode:
        () =>
        ({ commands, state }) =>
          commands.setFocusMode(NEXT[focusModeOf(state)]),
    };
  },
  addKeyboardShortcuts() {
    return {
      "Mod-Shift-f": () => this.editor.commands.cycleFocusMode(),
      Escape: () =>
        focusModeOf(this.editor.state) !== "off" && this.options.canLeave()
          ? this.editor.commands.setFocusMode("off")
          : false,
    };
  },
  addProseMirrorPlugins() {
    return [
      focusPlugin(
        () => this.storage.mode,
        (mode, previous) => this.options.onChange(mode, previous),
      ),
    ];
  },
});
