/**
 * Live dictation's words, shown at the caret while the person speaks. They
 * are drawn over the document, not written into it: nothing is saved,
 * checked or added to undo until the finished text is inserted.
 */
import type { Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

interface Draft {
  pos: number;
  stable: string;
  text: string;
}

const key = new PluginKey<Draft | null>("sarvDictationDraft");

function render({ stable, text }: Draft, spaced: boolean) {
  const box = document.createElement("span");
  box.className = "dictation-draft";
  // The pill already says that dictation is on; the words would be read
  // twice, once here and once when they are written.
  box.setAttribute("aria-hidden", "true");
  const settled = stable && text.startsWith(stable) ? stable : "";
  const changing = document.createElement("span");
  changing.className = "changing";
  changing.textContent = text.slice(settled.length);
  box.append(`${spaced ? " " : ""}${settled}`, changing);
  return box;
}

/** Shows the words heard so far at `at` (which follows edits) until
 * `remove`. */
export function dictationDraft(editor: Editor, at: number) {
  // Only the document dictation started in shows the words. Opening another
  // document builds a new state with the same plugins, which runs `init`
  // again; that state gets no draft, so the words never appear in it.
  let made = false;
  const plugin = new Plugin<Draft | null>({
    key,
    state: {
      init: () => {
        if (made) return null;
        made = true;
        return { pos: at, stable: "", text: "" };
      },
      apply(tr, draft) {
        if (!draft) return null;
        const next = tr.getMeta(key) as Omit<Draft, "pos"> | undefined;
        return { ...draft, ...next, pos: tr.mapping.map(draft.pos, -1) };
      },
    },
    props: {
      // While words are shown, the empty editor's placeholder is not.
      attributes: (state): Record<string, string> =>
        key.getState(state)?.text ? { class: "dictating" } : {},
      decorations(state) {
        const draft = key.getState(state);
        if (!draft?.text) return null;
        const pos = Math.min(draft.pos, state.doc.content.size);
        const before = state.doc.textBetween(Math.max(0, pos - 1), pos);
        const spaced = !!before && !/\s/.test(before);
        return DecorationSet.create(state.doc, [
          Decoration.widget(pos, () => render(draft, spaced), {
            side: -1,
            key: `${spaced}|${draft.stable}|${draft.text}`,
            ignoreSelection: true,
          }),
        ]);
      },
    },
  });
  editor.registerPlugin(plugin);
  return {
    update(stable: string, text: string) {
      if (editor.isDestroyed) return;
      editor.view.dispatch(
        editor.state.tr
          .setMeta(key, { stable, text })
          .setMeta("addToHistory", false),
      );
    },
    remove() {
      if (!editor.isDestroyed) editor.unregisterPlugin(key);
    },
  };
}
