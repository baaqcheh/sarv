/**
 * Typewriter scrolling, as in iA Writer: while the writer types, the line
 * with the caret stays a little above the middle of the page and the text
 * moves instead. Only typing moves the page; a click, a drag with the mouse,
 * a suggestion accepted from the panel or a document being opened leave it
 * where it is.
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

/** Where the caret line sits, from the top of the visible page. */
export const TYPEWRITER_LINE = 0.45;

/** Keys and input count as typing for this long; what follows later
 * (a check finishing, dictation's words) is not the writer's. */
const TYPING_WINDOW = 400;

/** Each editor state gets its own token, so a new state (another document
 * opened) is told apart from an edit in the same one. */
const key = new PluginKey<object>("sarvTypewriter");

/** The element that scrolls the editor: the nearest scrolling ancestor
 * (`.page` in the app), else the page itself. */
function scroller(dom: HTMLElement): HTMLElement {
  for (let node = dom.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (/(auto|scroll)/.test(overflowY)) return node;
  }
  return (document.scrollingElement as HTMLElement) ?? document.body;
}

function reducedMotion() {
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** The scroll that puts the caret line at TYPEWRITER_LINE, in pixels. */
export function typewriterDelta(
  caretTop: number,
  caretBottom: number,
  boxTop: number,
  boxHeight: number,
): number {
  return (caretTop + caretBottom) / 2 - (boxTop + boxHeight * TYPEWRITER_LINE);
}

/** What outlives ProseMirror's plugin views, which are rebuilt whenever a
 * plugin is added or removed (live dictation does both): the padding and
 * whether the writer is typing or holding the mouse button. */
class Scroller {
  view: EditorView | null = null;
  enabled: boolean;
  typedAt = -Infinity;
  pointer = false;
  /** The state just scrolled for, so ProseMirror's own scroll to the
   * caret is skipped for it. */
  scrolledFor: EditorState | null = null;
  private found: HTMLElement | null = null;
  private padding = "";
  private padded = false;
  private resize: ResizeObserver | null = null;
  private listening = false;

  constructor(enabled: boolean) {
    this.enabled = enabled;
  }

  release = () => {
    this.pointer = false;
  };

  /** Found once the editor is on the page; until then nothing scrolls. */
  private get box(): HTMLElement | null {
    const dom = this.view?.dom;
    if (!this.found && dom?.isConnected) {
      this.found = scroller(dom);
      this.padding = this.found.style.paddingBottom;
    }
    return this.found;
  }

  attach(view: EditorView) {
    this.view = view;
    if (!this.listening) {
      this.listening = true;
      addEventListener("pointerup", this.release);
      addEventListener("pointercancel", this.release);
    }
  }

  /** Room under the text, so the last line can reach the caret line.
   * True when it was just turned on. */
  pad(on = this.enabled): boolean {
    const box = this.box;
    if (on === this.padded || !box) return false;
    this.padded = on;
    if (on) {
      const fit = () => {
        box.style.paddingBottom = `${Math.round(box.clientHeight * (1 - TYPEWRITER_LINE))}px`;
      };
      fit();
      if (typeof ResizeObserver !== "undefined") {
        this.resize = new ResizeObserver(fit);
        this.resize.observe(box);
      }
    } else {
      this.resize?.disconnect();
      this.resize = null;
      box.style.paddingBottom = this.padding;
    }
    return on;
  }

  /** Moves the page so the caret line sits at TYPEWRITER_LINE. */
  center() {
    const { view, box } = this;
    if (!view || !box) return;
    let caret: { top: number; bottom: number };
    try {
      caret = view.coordsAtPos(view.state.selection.head);
    } catch {
      return;
    }
    const page = box === document.scrollingElement;
    const top = page ? 0 : box.getBoundingClientRect().top;
    const height = page ? innerHeight : box.clientHeight;
    const delta = typewriterDelta(caret.top, caret.bottom, top, height);
    if (Math.abs(delta) < 2) return;
    box.scrollBy({ top: delta, behavior: reducedMotion() ? "auto" : "smooth" });
    this.scrolledFor = view.state;
  }

  update(view: EditorView, previous: EditorState) {
    this.view = view;
    const { state } = view;
    // Just turned on: bring the caret line to its place once.
    if (this.pad()) return this.center();
    if (!this.enabled || this.pointer) return;
    // A new state for the same plugins: a document was opened, not typed.
    if (key.getState(state) !== key.getState(previous)) return;
    if (performance.now() - this.typedAt > TYPING_WINDOW) return;
    if (state.doc === previous.doc && state.selection.eq(previous.selection))
      return;
    this.center();
  }

  destroy() {
    removeEventListener("pointerup", this.release);
    removeEventListener("pointercancel", this.release);
    this.listening = false;
    this.pad(false);
  }
}

interface TypewriterStorage {
  /** `scroller.enabled` says whether it is on; change it with the
   * commands. (No getter here: TipTap copies the storage object, which
   * would freeze a getter at its first value.) */
  scroller: Scroller;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    typewriter: {
      /** `quiet`: no onChange, for a change the writer did not ask for
       * (focus mode turning it on). */
      setTypewriter: (on: boolean, quiet?: boolean) => ReturnType;
      toggleTypewriter: () => ReturnType;
    };
  }
  interface Storage {
    typewriter: TypewriterStorage;
  }
}

export interface TypewriterOptions {
  /** On from the start (the saved setting). */
  enabled: boolean;
  /** Called after the writer turns it on or off, to save the setting. */
  onChange: (on: boolean) => void;
}

export const Typewriter = Extension.create<
  TypewriterOptions,
  TypewriterStorage
>({
  name: "typewriter",
  addOptions() {
    return { enabled: false, onChange: () => {} };
  },
  addStorage() {
    return { scroller: new Scroller(this.options.enabled) };
  },
  addCommands() {
    return {
      setTypewriter:
        (on, quiet = false) =>
        ({ tr, dispatch }) => {
          const { scroller } = this.storage;
          if (dispatch && on !== scroller.enabled) {
            scroller.enabled = on;
            // Dispatched even with no steps, so the view pads the page.
            tr.setMeta("addToHistory", false);
            // After the transaction is in, so onChange may dispatch too.
            if (!quiet) queueMicrotask(() => this.options.onChange(on));
          }
          return true;
        },
      toggleTypewriter:
        () =>
        ({ commands }) =>
          commands.setTypewriter(!this.storage.scroller.enabled),
    };
  },
  addKeyboardShortcuts() {
    return {
      "Mod-Shift-t": () => this.editor.commands.toggleTypewriter(),
    };
  },
  onDestroy() {
    this.storage.scroller.destroy();
  },
  addProseMirrorPlugins() {
    const { scroller } = this.storage;
    const typed = () => {
      scroller.typedAt = performance.now();
      return false;
    };
    return [
      new Plugin<object>({
        key,
        state: {
          init: () => ({}),
          apply: (_tr, token) => token,
        },
        view(view) {
          scroller.attach(view);
          return {
            update: (view, previous) => scroller.update(view, previous),
          };
        },
        props: {
          // These run before ProseMirror handles the key, so Enter and
          // Backspace count as typing by the time the view updates.
          handleDOMEvents: {
            keydown: typed,
            beforeinput: typed,
            compositionend: typed,
            pointerdown: () => {
              scroller.pointer = true;
              scroller.typedAt = -Infinity;
              return false;
            },
          },
          // Skip ProseMirror's jump to the caret when the page was just
          // moved for it; any other scroll to the caret still happens.
          handleScrollToSelection: (view) =>
            scroller.scrolledFor === view.state,
        },
      }),
    ];
  },
});
