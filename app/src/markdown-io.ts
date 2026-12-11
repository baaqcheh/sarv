/**
 * Markdown in: pasted or opened Markdown becomes the editor's JSON. It reads
 * back what `toMarkdown` (export.ts) writes, so a saved .md file opens as the
 * same document. Parsing is marked's lexer only (no HTML is ever made).
 */
import type { JSONContent } from "@tiptap/core";
import { Slice, type Schema } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import { Lexer, type Token, type Tokens } from "marked";

type Mark = { type: string; attrs?: Record<string, unknown> };

const PERSIAN_DIGITS = /[۰-۹٠-٩]/g;
// Persian and Arabic-Indic digits are each ten code points in a row.
const latinDigit = (d: string) =>
  String(d.charCodeAt(0) - (d >= "۰" ? 0x6f0 : 0x660));

/** Persian or Arabic-Indic digits to Latin ones. */
export function latinDigits(text: string) {
  return text.replace(PERSIAN_DIGITS, latinDigit);
}

/** «۲. مورد» numbers lists too: Markdown only knows Latin digits. Code
 * fences are left alone. */
function normalizeListNumbers(md: string) {
  let fence: string | null = null;
  return md
    .split("\n")
    .map((line) => {
      const open = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
      if (open) {
        if (!fence) fence = open;
        else if (open[0] === fence[0] && open.length >= fence.length)
          fence = null;
        return line;
      }
      if (fence) return line;
      return line.replace(
        /^(\s*(?:>\s*)*)([۰-۹٠-٩]{1,9})([.)])(?=\s)/,
        (_, lead, number, dot) => lead + latinDigits(number) + dot,
      );
    })
    .join("\n");
}

function sameMarks(a: Mark[] = [], b: Mark[] = []) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Joins neighbouring text with the same marks (escapes come apart) and
 * drops empty text, which ProseMirror refuses. */
function tidy(nodes: JSONContent[]) {
  const out: JSONContent[] = [];
  for (const node of nodes) {
    if (node.type === "text" && !node.text) continue;
    const last = out[out.length - 1];
    if (
      node.type === "text" &&
      last?.type === "text" &&
      sameMarks(last.marks as Mark[], node.marks as Mark[])
    )
      last.text += node.text!;
    else out.push(node);
  }
  return out;
}

function text(value: string, marks: Mark[]): JSONContent[] {
  // A single new line inside a paragraph is kept as a line break: pasted
  // notes keep the lines the writer sees.
  const out: JSONContent[] = [];
  value.split("\n").forEach((part, index) => {
    if (index) out.push({ type: "hardBreak" });
    if (part)
      out.push({
        type: "text",
        text: part,
        ...(marks.length ? { marks: marks.map((m) => ({ ...m })) } : {}),
      });
  });
  return out;
}

function safeHref(href: string) {
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(href.trim())?.[1];
  return !scheme || /^(https?|mailto|tel)$/i.test(scheme);
}

function inline(tokens: Token[] = [], marks: Mark[] = []): JSONContent[] {
  const out: JSONContent[] = [];
  const add = (type: string) => [...marks, { type }];
  for (const token of tokens) {
    switch (token.type) {
      case "text":
      case "escape": {
        const t = token as Tokens.Text;
        // Text inside a tight list item carries its own inline tokens.
        if (t.tokens?.length) out.push(...inline(t.tokens, marks));
        else out.push(...text(t.text, marks));
        break;
      }
      case "strong":
        out.push(...inline((token as Tokens.Strong).tokens, add("bold")));
        break;
      case "em":
        out.push(...inline((token as Tokens.Em).tokens, add("italic")));
        break;
      case "del":
        out.push(...inline((token as Tokens.Del).tokens, add("strike")));
        break;
      case "codespan":
        // Code takes no other marks in this schema.
        out.push(...text((token as Tokens.Codespan).text, [{ type: "code" }]));
        break;
      case "br":
        out.push({ type: "hardBreak" });
        break;
      case "link": {
        const link = token as Tokens.Link;
        // A bare address in the text stays text: the exporter writes links
        // as [text](<href>), and plain addresses must come back plain.
        if (!/^[[<]/.test(link.raw)) out.push(...text(link.raw, marks));
        // Only web, mail and phone links, or ones inside the page.
        else if (!safeHref(link.href)) out.push(...inline(link.tokens, marks));
        else
          out.push(
            ...inline(link.tokens, [
              ...marks,
              { type: "link", attrs: { href: link.href } },
            ]),
          );
        break;
      }
      case "image":
        out.push(...text((token as Tokens.Image).text, marks));
        break;
      default:
        // Inline HTML and anything unknown stays as the letters typed.
        out.push(...text(token.raw, marks));
    }
  }
  return out;
}

function paragraph(content: JSONContent[]): JSONContent {
  const tidied = tidy(content);
  return tidied.length
    ? { type: "paragraph", content: tidied }
    : { type: "paragraph" };
}

function rawParagraphs(raw: string): JSONContent[] {
  return raw
    .trim()
    .split(/\n{2,}/)
    .filter(Boolean)
    .map((part) => paragraph(text(part, [])));
}

function blocks(tokens: Token[]): JSONContent[] {
  const out: JSONContent[] = [];
  for (const token of tokens) {
    switch (token.type) {
      case "space":
      case "def":
        break;
      case "heading": {
        const heading = token as Tokens.Heading;
        const content = tidy(inline(heading.tokens));
        out.push({
          type: "heading",
          attrs: { level: Math.min(6, heading.depth) },
          ...(content.length ? { content } : {}),
        });
        break;
      }
      case "paragraph":
        out.push(paragraph(inline((token as Tokens.Paragraph).tokens)));
        break;
      case "text": {
        const t = token as Tokens.Text;
        out.push(paragraph(t.tokens ? inline(t.tokens) : text(t.text, [])));
        break;
      }
      case "blockquote": {
        const content = blocks((token as Tokens.Blockquote).tokens);
        out.push({
          type: "blockquote",
          content: content.length ? content : [{ type: "paragraph" }],
        });
        break;
      }
      case "code": {
        const code = (token as Tokens.Code).text;
        out.push({
          type: "codeBlock",
          ...(code ? { content: [{ type: "text", text: code }] } : {}),
        });
        break;
      }
      case "hr":
        out.push({ type: "horizontalRule" });
        break;
      case "list": {
        const list = token as Tokens.List;
        const items = list.items.map((item) => {
          const content = blocks(item.tokens);
          // A list item opens with a paragraph in this schema.
          if (content[0]?.type !== "paragraph")
            content.unshift({ type: "paragraph" });
          return { type: "listItem", content };
        });
        const start = Number(list.start) || 1;
        out.push(
          list.ordered
            ? {
                type: "orderedList",
                ...(start !== 1 ? { attrs: { start } } : {}),
                content: items,
              }
            : { type: "bulletList", content: items },
        );
        break;
      }
      default:
        // Tables, HTML blocks and the rest: the text as written, not lost.
        out.push(...rawParagraphs(token.raw));
    }
  }
  return out;
}

/** The editor's JSON for a Markdown text. */
export function parseMarkdown(md: string): JSONContent {
  const tokens = Lexer.lex(normalizeListNumbers(md.replace(/\r\n?/g, "\n")), {
    gfm: true,
  });
  const content = blocks(tokens);
  return {
    type: "doc",
    content: content.length ? content : [{ type: "paragraph" }],
  };
}

/**
 * Whether pasted text is Markdown worth reading as such. Careful on
 * purpose: «- » lines are how Persian prose writes dialogue, however many
 * there are, and a lone «*» is a footnote, so only clear structure counts.
 */
export function looksLikeMarkdown(input: string): boolean {
  const lines = input.replace(/\r\n?/g, "\n").split("\n");
  const count = (pattern: RegExp) =>
    lines.filter((line) => pattern.test(line)).length;
  if (count(/^#{1,6}[ \t]+\S/) >= 1) return true;
  if (count(/^\s{0,3}(```|~~~)/) >= 2) return true;
  if (count(/^\s{0,3}>[ \t]?\S/) >= 1 && lines.length > 1) return true;
  // «*» and «+» bullets, not «-»: see above.
  if (count(/^\s*[*+][ \t]+\S/) >= 2) return true;
  if (count(/^\s*[0-9۰-۹٠-٩]{1,9}[.)][ \t]+\S/) >= 2) return true;
  if ((input.match(/\*\*[^*\n]+\*\*/g) ?? []).length >= 2) return true;
  if (/\[[^\]\n]+\]\((<[^>\n]+>|[^)\s]+)\)/.test(input)) return true;
  return false;
}

/** Markdown as a slice to drop at the caret: a single line merges into the
 * line it lands in, and a list pasted on an empty line leaves no empty line
 * behind. */
export function markdownSlice(schema: Schema, md: string) {
  return Slice.maxOpen(schema.nodeFromJSON(parseMarkdown(md)).content);
}

/**
 * Whether a paste should be read as Markdown. Rich HTML from a web page or
 * a word processor is already formatted, and ProseMirror's own clipboard
 * (data-pm-slice: copied in Sarv) already holds the document as it was,
 * with who wrote what; reading its plain text again would turn «۱) …»
 * paragraphs into a list and drop the AI marks. So Markdown is read only
 * from plain text, or from code editors' and plain pages' HTML.
 */
export function pastesAsMarkdown(text: string, html: string) {
  if (!text || !looksLikeMarkdown(text)) return false;
  return !RICH_HTML.test(html) && !/\bdata-pm-slice=/.test(html);
}

const RICH_HTML =
  /<(h[1-6]|ul|ol|li|strong|b|em|i|s|del|a|blockquote|table)\b/i;

/** For `editorProps.handlePaste`: pastes Markdown as formatting. */
export function pasteMarkdown(view: EditorView, event: ClipboardEvent) {
  const data = event.clipboardData;
  const md = data?.getData("text/plain") ?? "";
  if (!pastesAsMarkdown(md, data?.getData("text/html") ?? "")) return false;
  if (view.state.selection.$from.parent.type.spec.code) return false;
  view.dispatch(
    view.state.tr
      .replaceSelection(markdownSlice(view.state.schema, md))
      .scrollIntoView()
      .setMeta("paste", true)
      .setMeta("uiEvent", "paste"),
  );
  return true;
}
