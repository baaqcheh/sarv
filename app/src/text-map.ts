/**
 * The checker works on plain text; the editor on ProseMirror positions. This
 * maps between them: one line per block, hard breaks as "\n".
 */
import type { Node as PMNode } from "@tiptap/pm/model";

interface Segment {
  /** Offset in the plain text. */
  offset: number;
  /** Matching document position. */
  pos: number;
  length: number;
}

export interface TextMap {
  text: string;
  /** Plain-text offset → document position, or -1 between blocks. */
  toPos(offset: number): number;
  /** Document range for a plain-text range inside one block, or null. */
  range(offset: number, length: number): { from: number; to: number } | null;
  /** Plain-text offset of a document position. */
  toOffset(pos: number): number;
}

export function textMap(doc: PMNode): TextMap {
  const segments: Segment[] = [];
  let text = "";
  let first = true;
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (!first) text += "\n";
    first = false;
    node.forEach((child, childOffset) => {
      const at = pos + 1 + childOffset;
      if (child.isText) {
        segments.push({
          offset: text.length,
          pos: at,
          length: child.text!.length,
        });
        text += child.text;
      } else if (child.type.name === "hardBreak") {
        segments.push({ offset: text.length, pos: at, length: 1 });
        text += "\n";
      } else {
        // Inline atoms (none today) count as one object character.
        segments.push({ offset: text.length, pos: at, length: 1 });
        text += "￼";
      }
    });
    return false;
  });

  function find(offset: number, end = false) {
    // The segment holding the offset; an end offset may sit at its end.
    let low = 0;
    let high = segments.length - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      const segment = segments[middle];
      if (offset < segment.offset) high = middle - 1;
      else if (
        offset > segment.offset + segment.length ||
        (!end && offset === segment.offset + segment.length)
      )
        low = middle + 1;
      else return segment;
    }
    return undefined;
  }

  return {
    text,
    toPos(offset) {
      const segment = find(offset) ?? find(offset, true);
      return segment ? segment.pos + (offset - segment.offset) : -1;
    },
    range(offset, length) {
      const start = find(offset);
      const end = find(offset + length, true);
      if (!start || !end) return null;
      const from = start.pos + (offset - start.offset);
      const to = end.pos + (offset + length - end.offset);
      // Both ends in one block: the text between them is contiguous.
      if (doc.resolve(from).parent !== doc.resolve(to).parent) return null;
      return { from, to };
    },
    toOffset(pos) {
      for (const segment of segments)
        if (pos >= segment.pos && pos <= segment.pos + segment.length)
          return segment.offset + (pos - segment.pos);
      return -1;
    },
  };
}
