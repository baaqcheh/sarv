/**
 * Export to Markdown, Word (.docx), PDF (the system's print dialog, which
 * keeps Persian letters joined) and plain text. All on the device.
 */
import type { JSONContent } from "@tiptap/core";

type Mark = { type: string; attrs?: Record<string, any> };

const persian = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;

// ---------- Markdown ----------

function escapeMarkdown(text: string) {
  return text.replace(/([\\`*_[\]#<>|~])/g, "\\$1");
}

/** A code span whose fence is longer than any backtick run inside it. */
function codeSpan(text: string) {
  const longest = Math.max(
    0,
    ...(text.match(/`+/g) ?? []).map((run) => run.length),
  );
  const fence = "`".repeat(longest + 1);
  const pad = /^`|`$/.test(text) ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}

function inlineMarkdown(nodes: JSONContent[] = []): string {
  return nodes
    .map((node) => {
      if (node.type === "hardBreak") return "  \n";
      if (node.type !== "text") return "";
      const marks = (node.marks ?? []) as Mark[];
      const has = (type: string) => marks.some((mark) => mark.type === type);
      const raw = node.text ?? "";
      // Delimiters hug the words; spaces at either end stay outside them.
      const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw)!;
      let text = has("code") ? codeSpan(core) : escapeMarkdown(core);
      if (core) {
        if (has("bold")) text = `**${text}**`;
        if (has("italic")) text = `*${text}*`;
        if (has("strike")) text = `~~${text}~~`;
        const link = marks.find((mark) => mark.type === "link");
        if (link) {
          const href = String(link.attrs?.href ?? "").replace(
            /[<>\s]/g,
            encodeURIComponent,
          );
          text = `[${text}](<${href}>)`;
        }
      }
      return lead + text + trail;
    })
    .join("");
}

/** A paragraph line that Markdown would read as a list or heading. */
function escapeLineStart(line: string) {
  return (
    line
      .replace(/^(\s*)([-+])(?=\s|$)/, "$1\\$2")
      // Persian and Arabic-Indic digits too: markdown-io.ts reads «۱.» as a
      // list number.
      .replace(/^(\s*)([0-9۰-۹٠-٩]{1,9})([.)])(?=\s|$)/, "$1$2\\$3")
      .replace(/^(\s*)(=+|-+)(\s*)$/, "$1\\$2$3")
  );
}

function indentLines(text: string, pad: string) {
  return text
    .split("\n")
    .map((line) => (line ? pad + line : line))
    .join("\n");
}

function blockMarkdown(node: JSONContent): string {
  switch (node.type) {
    case "paragraph":
      return inlineMarkdown(node.content)
        .split("\n")
        .map(escapeLineStart)
        .join("\n");
    case "heading":
      return `${"#".repeat(node.attrs?.level ?? 1)} ${inlineMarkdown(node.content)}`;
    case "blockquote":
      return (node.content ?? [])
        .map((child) => blockMarkdown(child))
        .join("\n\n")
        .split("\n")
        .map((line) => (line ? `> ${line}` : ">"))
        .join("\n");
    case "codeBlock": {
      const code = (node.content ?? []).map((t) => t.text ?? "").join("");
      const longest = Math.max(
        2,
        ...(code.match(/`+/g) ?? []).map((run) => run.length),
      );
      const fence = "`".repeat(longest + 1);
      return `${fence}\n${code}\n${fence}`;
    }
    case "horizontalRule":
      return "---";
    case "bulletList":
    case "orderedList":
      return (node.content ?? [])
        .map((item, index) => {
          const marker =
            node.type === "orderedList"
              ? `${(node.attrs?.start ?? 1) + index}. `
              : "- ";
          // Later blocks of an item line up with its first word.
          const pad = " ".repeat(marker.length);
          const body = (item.content ?? [])
            .map((child) => blockMarkdown(child))
            .join("\n\n");
          return marker + indentLines(body, pad).slice(pad.length);
        })
        .join("\n");
    default:
      return inlineMarkdown(node.content);
  }
}

export function toMarkdown(doc: JSONContent) {
  return `${(doc.content ?? [])
    .map((node) => blockMarkdown(node))
    .join("\n\n")
    .trim()}\n`;
}

// ---------- Plain text ----------

export function toText(doc: JSONContent): string {
  const walk = (node: JSONContent): string =>
    node.type === "text"
      ? (node.text ?? "")
      : node.type === "hardBreak"
        ? "\n"
        : (node.content ?? [])
            .map(walk)
            .join(
              [
                "doc",
                "bulletList",
                "orderedList",
                "listItem",
                "blockquote",
              ].includes(node.type ?? "")
                ? "\n"
                : "",
            );
  return `${walk(doc).trim()}\n`;
}

// ---------- Word ----------

export async function toDocx(doc: JSONContent): Promise<Blob> {
  const docx = await import("docx");
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } =
    docx;
  const headings = [
    HeadingLevel.HEADING_1,
    HeadingLevel.HEADING_2,
    HeadingLevel.HEADING_3,
    HeadingLevel.HEADING_4,
  ];
  const font = { ascii: "Calibri", hAnsi: "Calibri", cs: "Vazirmatn" };

  /** Persian and Latin in separate runs, so Word orders and shapes each. */
  function runs(nodes: JSONContent[] = []) {
    const out: InstanceType<typeof TextRun>[] = [];
    for (const node of nodes) {
      if (node.type === "hardBreak") {
        out.push(new TextRun({ text: "", break: 1 }));
        continue;
      }
      if (node.type !== "text") continue;
      const marks = (node.marks ?? []) as Mark[];
      const has = (type: string) => marks.some((m) => m.type === type);
      for (const piece of (node.text ?? "").match(
        /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿‌\s]+|[^؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿‌]+/g,
      ) ?? []) {
        const rtl = persian.test(piece);
        out.push(
          new TextRun({
            text: piece,
            rightToLeft: rtl,
            bold: has("bold"),
            boldComplexScript: has("bold"),
            italics: has("italic"),
            italicsComplexScript: has("italic"),
            strike: has("strike"),
            underline: has("underline") ? {} : undefined,
            font,
            size: 24,
            sizeComplexScript: 26,
          }),
        );
      }
    }
    return out;
  }

  const paragraphs: InstanceType<typeof Paragraph>[] = [];
  const rtlOf = (node: JSONContent) => {
    const text = toText(node);
    const first = text.match(/[A-Za-z؀-ۿ]/)?.[0];
    return !first || persian.test(first);
  };
  // Each numbered list counts from its own start.
  const lists: number[] = [];
  interface ListPlace {
    ordered: boolean;
    level: number;
    list: number;
    /** A later paragraph of the same item: indented, not numbered. */
    continued: boolean;
  }
  function add(node: JSONContent, list?: ListPlace) {
    switch (node.type) {
      case "heading":
        paragraphs.push(
          new Paragraph({
            heading: headings[Math.min(3, (node.attrs?.level ?? 1) - 1)],
            bidirectional: rtlOf(node),
            alignment: rtlOf(node) ? AlignmentType.RIGHT : AlignmentType.LEFT,
            children: runs(node.content),
          }),
        );
        break;
      case "bulletList":
      case "orderedList": {
        const ordered = node.type === "orderedList";
        const number = ordered ? lists.push(node.attrs?.start ?? 1) - 1 : -1;
        for (const item of node.content ?? [])
          (item.content ?? []).forEach((child, index) =>
            add(child, {
              ordered,
              level: Math.min(3, (list?.level ?? -1) + 1),
              list: ordered ? number : (list?.list ?? -1),
              continued: index > 0,
            }),
          );
        break;
      }
      case "blockquote":
        for (const child of node.content ?? []) add(child);
        break;
      case "horizontalRule":
        paragraphs.push(new Paragraph({ thematicBreak: true }));
        break;
      default: {
        const rtl = rtlOf(node);
        paragraphs.push(
          new Paragraph({
            bidirectional: rtl,
            alignment: rtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
            ...(!list
              ? {}
              : list.continued
                ? { indent: { start: 720 * (list.level + 1) } }
                : list.ordered
                  ? {
                      numbering: {
                        reference: `numbers-${list.list}`,
                        level: list.level,
                      },
                    }
                  : { bullet: { level: list.level } }),
            spacing: { after: 160, line: 360 },
            children: runs(node.content),
          }),
        );
      }
    }
  }
  for (const node of doc.content ?? []) add(node);
  const document = new Document({
    numbering: {
      config: lists.map((start, index) => ({
        reference: `numbers-${index}`,
        levels: [0, 1, 2, 3].map((level) => ({
          level,
          format: "decimal" as const,
          text: `%${level + 1}.`,
          alignment: AlignmentType.START,
          start: level ? 1 : start,
          style: {
            paragraph: { indent: { start: 720 * (level + 1), hanging: 360 } },
          },
        })),
      })),
    },
    sections: [{ properties: {}, children: paragraphs }],
  });
  return Packer.toBlob(document);
}

// ---------- Saving ----------

/** Downloads on the web; in the apps, a file shared from the app's cache. */
export async function saveFile(blob: Blob, name: string) {
  const native = !!(globalThis as any).Capacitor?.isNativePlatform?.();
  if (native) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([
      import("@capacitor/filesystem"),
      import("@capacitor/share"),
    ]);
    const { uri } = await Filesystem.writeFile({
      path: name,
      data: await toBase64(blob),
      directory: Directory.Cache,
    });
    try {
      await Share.share({ title: name, files: [uri] });
    } catch (error) {
      // Closing the share sheet is not a failure.
      if (!/cancel/i.test(String((error as Error)?.message))) throw error;
    }
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function toBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function fileName(title: string, extension: string) {
  const base =
    title
      .replace(/[\\/:*?"<>|\n\r]+/g, " ")
      .trim()
      .slice(0, 60) || "سرو";
  return `${base}.${extension}`;
}
