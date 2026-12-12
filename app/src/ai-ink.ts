/**
 * How AI text looks and arrives. Every word AI wrote gets its own hue, so a
 * run of AI text reads as a quiet spectrum across the page; the writer's
 * own words stay in plain ink. iA Writer draws AI text with "a colorful
 * gradient"; small steps per word make that gradient here. When AI text comes in (a rewrite or a
 * translation put in place), its words write themselves on one after
 * another, and the page follows them.
 *
 * Only decorations: the document and its text are untouched, so the
 * checker's offsets, the export and the authorship mark stay as they are.
 */
import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { AI_MARK, AI_META } from "./authorship";

/** Where the spectrum starts, and how far each word turns it, in degrees. */
export const HUE_START = 250;
export const HUE_STEP = 4;

/** The longest an arrival takes, however much text came in, in ms. */
export const ARRIVAL_MS = 1400;
/** The longest wait between two arriving words, in ms. */
const WORD_STEP_MS = 32;
/** One word's own write-on, in ms (matches app.css). */
export const WORD_MS = 620;

type Arrival = { from: number; to: number; words: number; id: number };
let arrivals = 0;

type InkState = {
  decorations: DecorationSet;
  arrival: Arrival | null;
};

export const aiInkKey = new PluginKey<InkState>("sarvAiInk");
/** Transaction meta that ends an arrival. */
const SETTLED = "sarvAiSettled";

/** Words in a text: runs of anything but whitespace (the half-space is
 * part of a word). Offsets are into the text. */
export function wordsOf(text: string) {
  const out: { start: number; end: number }[] = [];
  for (const match of text.matchAll(/\S+/gu))
    out.push({ start: match.index!, end: match.index! + match[0].length });
  return out;
}

/** The hue of the `index`th AI word in the document. */
export function hueOf(index: number) {
  return (HUE_START + index * HUE_STEP) % 360;
}

/** The wait before each arriving word, so a long arrival still ends in
 * ARRIVAL_MS. */
export function stepFor(words: number) {
  if (words <= 1) return 0;
  return Math.min(WORD_STEP_MS, (ARRIVAL_MS - WORD_MS) / (words - 1));
}

function isAi(node: Node) {
  return node.marks.some((mark) => mark.type.name === AI_MARK);
}

/** One decoration per AI word: its hue and, while it arrives, its delay. */
export function inkDecorations(doc: Node, arrival: Arrival | null) {
  const decorations: Decoration[] = [];
  let index = 0;
  let arriving = 0;
  const step = arrival ? stepFor(arrival.words) : 0;
  doc.descendants((node, pos) => {
    if (!node.isText) return true;
    if (!isAi(node)) return false;
    for (const { start, end } of wordsOf(node.text!)) {
      const from = pos + start;
      const to = pos + end;
      const arrives = !!arrival && from >= arrival.from && to <= arrival.to;
      const attrs: Record<string, string> = {
        class: arrives ? "ai-word ai-arrive" : "ai-word",
        style: `--h:${hueOf(index)}`,
      };
      if (arrives)
        attrs.style += `;--delay:${Math.round(arriving++ * step)}ms`;
      decorations.push(Decoration.inline(from, to, attrs));
      index++;
    }
    return false;
  });
  return DecorationSet.create(doc, decorations);
}

/** The range a transaction inserted, in its own document, or null. */
function insertedRange(tr: EditorState["tr"]) {
  let from = Infinity;
  let to = -Infinity;
  tr.mapping.maps.forEach((map, index) => {
    const rest = tr.mapping.slice(index + 1);
    map.forEach((_oldFrom, _oldTo, newFrom, newTo) => {
      if (newTo <= newFrom) return;
      from = Math.min(from, rest.map(newFrom, 1));
      to = Math.max(to, rest.map(newTo, -1));
    });
  });
  return to > from ? { from, to } : null;
}

function countWords(doc: Node, from: number, to: number) {
  return wordsOf(doc.textBetween(from, to, " ", " ")).length;
}

const reducedMotion = () =>
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;

export const AiInk = Extension.create({
  name: "aiInk",
  addProseMirrorPlugins() {
    return [
      new Plugin<InkState>({
        key: aiInkKey,
        state: {
          init: (_, { doc }) => ({
            decorations: inkDecorations(doc, null),
            arrival: null,
          }),
          apply(tr, value, _old, state) {
            let arrival = value.arrival;
            if (tr.getMeta(SETTLED)) arrival = null;
            else if (arrival && tr.docChanged) {
              const from = tr.mapping.map(arrival.from, 1);
              const to = tr.mapping.map(arrival.to, -1);
              arrival = to > from ? { ...arrival, from, to } : null;
            }
            if (tr.getMeta(AI_META) && tr.docChanged && !reducedMotion()) {
              const range = insertedRange(tr);
              if (range)
                arrival = {
                  ...range,
                  words: countWords(state.doc, range.from, range.to),
                  id: ++arrivals,
                };
            }
            if (!tr.docChanged && arrival === value.arrival) return value;
            return {
              decorations: inkDecorations(state.doc, arrival),
              arrival,
            };
          },
        },
        props: {
          decorations: (state) => aiInkKey.getState(state)?.decorations,
        },
        view(view) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          let shown: Arrival | null = null;
          return {
            update() {
              const arrival = aiInkKey.getState(view.state)?.arrival ?? null;
              const fresh = !!arrival && arrival.id !== shown?.id;
              shown = arrival;
              if (!arrival || !fresh) return;
              // The page follows the words in.
              const dom = view.domAtPos(arrival.from).node;
              const element = (
                dom.nodeType === 1 ? dom : dom.parentElement
              ) as HTMLElement | null;
              element?.scrollIntoView?.({
                block: "nearest",
                behavior: "smooth",
              });
              clearTimeout(timer);
              timer = setTimeout(
                () => {
                  if (aiInkKey.getState(view.state)?.arrival)
                    view.dispatch(
                      view.state.tr
                        .setMeta(SETTLED, true)
                        .setMeta("addToHistory", false),
                    );
                },
                stepFor(arrival.words) * Math.max(0, arrival.words - 1) +
                  WORD_MS +
                  80,
              );
            },
            destroy() {
              clearTimeout(timer);
            },
          };
        },
      }),
    ];
  },
});
