/**
 * The selection bar: select some text and a small bar comes up beside it,
 * with formatting and one-tap rewrites. It shows once the selection has
 * settled (the mouse is up, or the keys have stopped), and goes when the
 * selection collapses, the writer types, or something else takes over.
 */
import type { Editor } from "@tiptap/core";
import { el } from "./dom";

export interface BarButton {
  content: string | Node;
  /** Spoken and shown on hover; the visible text may be shorter. */
  title: string;
  run: () => void;
  /** For toggles such as bold: drawn pressed while it holds. */
  active?: () => boolean;
  className?: string;
}

export interface SelectionBar {
  element: HTMLElement;
  /** After every transaction: show, move or hide the bar. */
  update: (docChanged: boolean) => void;
  hide: () => void;
  get visible(): boolean;
}

/** Keys moving the selection settle after this long without another. */
const SETTLE_MS = 220;
const GAP = 10;

export function createSelectionBar(options: {
  editor: () => Editor | null;
  /** The positioned box the bar is placed in. */
  container: HTMLElement;
  /** The scrolling page: the bar follows the text as it scrolls. */
  scroller: HTMLElement;
  /** Something else (a sheet, a menu, dictation) has the writer's eye. */
  blocked: () => boolean;
  label: string;
  groups: BarButton[][];
}): SelectionBar {
  const toggles: { node: HTMLElement; active: () => boolean }[] = [];
  const element = el("div", {
    className: "selection-bar",
    role: "toolbar",
    "aria-label": options.label,
    hidden: true,
  });
  options.groups.forEach((group, index) => {
    if (index)
      element.append(el("span", { className: "gap", "aria-hidden": "true" }));
    for (const item of group) {
      const node = el(
        "button",
        {
          type: "button",
          title: item.title,
          "aria-label": item.title,
          className: item.className ?? "",
        },
        item.content,
      );
      // The selection must outlive the click.
      node.onmousedown = (event) => event.preventDefault();
      node.onclick = () => {
        acting = true;
        try {
          item.run();
        } finally {
          acting = false;
        }
        if (!item.active) hide();
        else paint();
      };
      if (item.active) {
        node.setAttribute("aria-pressed", "false");
        toggles.push({ node, active: item.active });
      }
      element.append(node);
    }
  });

  let dragging = false;
  /** A button of the bar is at work: its own changes keep the bar up. */
  let acting = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const coarse = matchMedia("(pointer: coarse)");

  function hide() {
    clearTimeout(timer);
    if (element.hidden) return;
    element.hidden = true;
    element.classList.remove("below");
  }

  function paint() {
    for (const { node, active } of toggles)
      node.setAttribute("aria-pressed", String(active()));
  }

  /** The selection's box on screen, or null when there is none to follow. */
  function selectionBox(): DOMRect | null {
    const editor = options.editor();
    if (!editor || editor.state.selection.empty) return null;
    const { from, to } = editor.state.selection;
    const view = editor.view;
    const dom = getSelection();
    if (dom?.rangeCount && view.dom.contains(dom.anchorNode)) {
      const rect = dom.getRangeAt(0).getBoundingClientRect();
      if (rect.width || rect.height) return rect;
    }
    try {
      const a = view.coordsAtPos(from);
      const b = view.coordsAtPos(to);
      const left = Math.min(a.left, b.left);
      const top = Math.min(a.top, b.top);
      return new DOMRect(
        left,
        top,
        Math.max(a.right, b.right) - left,
        Math.max(a.bottom, b.bottom) - top,
      );
    } catch {
      return null;
    }
  }

  function place() {
    const box = selectionBox();
    const page = options.scroller.getBoundingClientRect();
    // Scrolled out of sight: nothing to point at.
    if (!box || box.bottom < page.top || box.top > page.bottom) {
      hide();
      return;
    }
    const was = element.hidden;
    element.hidden = false;
    paint();
    const frame = options.container.getBoundingClientRect();
    const { width, height } = element.getBoundingClientRect();
    // On touch screens the system's own menu sits above the selection.
    const roomAbove = box.top - Math.max(page.top, frame.top) > height + GAP;
    const below = coarse.matches || !roomAbove;
    const top = below
      ? Math.min(box.bottom + GAP, page.bottom - height - GAP)
      : box.top - height - GAP;
    const centre = box.left + box.width / 2;
    const left = Math.min(
      Math.max(centre - width / 2, frame.left + 8),
      frame.right - width - 8,
    );
    element.style.top = `${Math.round(top - frame.top)}px`;
    element.style.left = `${Math.round(left - frame.left)}px`;
    element.classList.toggle("below", below);
    // Arrive only when it was away, not on every move.
    if (was) {
      element.classList.remove("arrive");
      void element.offsetWidth;
      element.classList.add("arrive");
    }
  }

  function schedule(delay: number) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const editor = options.editor();
      if (
        !editor ||
        dragging ||
        options.blocked() ||
        editor.state.selection.empty ||
        !(editor.view.hasFocus() || element.contains(document.activeElement))
      )
        hide();
      else place();
    }, delay);
  }

  // Dragging a selection: wait for the mouse to come up.
  addEventListener(
    "pointerdown",
    (event) => {
      const editor = options.editor();
      if (editor?.view.dom.contains(event.target as Node)) {
        dragging = true;
        hide();
      }
    },
    true,
  );
  addEventListener("pointerup", () => {
    if (!dragging) return;
    dragging = false;
    schedule(0);
  });
  addEventListener("pointercancel", () => {
    dragging = false;
  });
  options.scroller.addEventListener(
    "scroll",
    () => {
      if (!element.hidden) place();
    },
    { passive: true },
  );
  addEventListener("resize", () => {
    if (!element.hidden) place();
  });
  // Leaving the editor (and not for the bar itself) takes the bar along.
  addEventListener("focusout", (event) => {
    const editor = options.editor();
    if (!editor || element.hidden) return;
    const next = event.relatedTarget as Node | null;
    if (next && (element.contains(next) || editor.view.dom.contains(next)))
      return;
    if (
      editor.view.dom.contains(event.target as Node) ||
      element.contains(event.target as Node)
    )
      hide();
  });

  return {
    element,
    update(docChanged) {
      const editor = options.editor();
      // Typing over the selection, or a change from elsewhere: step aside.
      if (
        !editor ||
        (docChanged && !acting) ||
        editor.state.selection.empty
      ) {
        hide();
        return;
      }
      if (dragging) return;
      if (element.hidden) schedule(SETTLE_MS);
      else {
        paint();
        schedule(SETTLE_MS);
      }
    },
    hide,
    get visible() {
      return !element.hidden;
    },
  };
}
