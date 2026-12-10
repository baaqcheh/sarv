/**
 * Documents stay on this device only (the browser's or app's storage); the
 * server never sees them. "Export everything" is the backup.
 */
import type { JSONContent } from "@tiptap/core";

export interface DocMeta {
  id: string;
  title: string;
  updated: number;
}

const INDEX = "barg.docs";
const prefix = "barg.doc.";

export function listDocs(): DocMeta[] {
  try {
    const list = JSON.parse(localStorage.getItem(INDEX) ?? "[]") as DocMeta[];
    return list.sort((a, b) => b.updated - a.updated);
  } catch {
    return [];
  }
}

function saveIndex(list: DocMeta[]) {
  localStorage.setItem(INDEX, JSON.stringify(list));
}

export function loadDoc(id: string): JSONContent | undefined {
  try {
    return JSON.parse(localStorage.getItem(prefix + id) ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
}

export function saveDoc(id: string, content: JSONContent, title: string) {
  localStorage.setItem(prefix + id, JSON.stringify(content));
  const list = listDocs().filter((doc) => doc.id !== id);
  list.push({ id, title, updated: Date.now() });
  saveIndex(list);
}

export function createDoc(content?: JSONContent, title = ""): string {
  const id = crypto.randomUUID();
  saveDoc(
    id,
    content ?? { type: "doc", content: [{ type: "paragraph" }] },
    title,
  );
  return id;
}

export function deleteDoc(id: string) {
  localStorage.removeItem(prefix + id);
  saveIndex(listDocs().filter((doc) => doc.id !== id));
}

/** Every document, for the backup file. */
export function exportAll() {
  return {
    barg: 1,
    exported: new Date().toISOString(),
    documents: listDocs().map((meta) => ({
      ...meta,
      content: loadDoc(meta.id),
    })),
  };
}

export function importAll(data: any): number {
  // "vira": a backup saved before Barg was renamed from Vira.
  const version = data?.barg ?? data?.vira;
  if (version !== 1 || !Array.isArray(data.documents))
    throw new Error("format");
  let count = 0;
  for (const doc of data.documents)
    if (doc?.content?.type === "doc") {
      createDoc(doc.content, String(doc.title ?? ""));
      count++;
    }
  return count;
}

/** Ask the browser not to clear documents when space runs low. */
export function keepStorage() {
  void navigator.storage?.persist?.().catch(() => {});
}

export function titleOf(text: string) {
  const line = text.trim().split("\n")[0]?.trim() ?? "";
  return line.length > 60 ? `${line.slice(0, 57)}…` : line;
}
