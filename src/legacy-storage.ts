/**
 * Dast was called Vira until December 2026. Page storage saved under the old
 * name (settings, documents, the sign-in token, the server address and the
 * interface language) moves to the new names.
 *
 * Only for storage that belongs to Dast: the app's own pages and the
 * extension's pages. Never call it from code a content script runs, where
 * localStorage belongs to the website.
 *
 * It runs on every start, so keys an old tab wrote after an earlier run, or
 * keys a failed run left behind, move later. It never deletes an old key it
 * could not move, and of two copies of a document it keeps the newer one.
 */
const OLD = /^vira([.-])/;
const OLD_INDEX = "vira.docs";
const INDEX = "dast.docs";
const DOC = /^vira\.doc\.(.+)$/;

interface Entry {
  id: string;
  title?: string;
  updated?: number;
}

export function renamedKey(key: string) {
  return key.replace(OLD, "dast$1");
}

function index(storage: Storage, key: string): Entry[] {
  try {
    const list = JSON.parse(storage.getItem(key) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function migrateLegacyStorage(storage?: Storage) {
  try {
    storage ??= globalThis.localStorage;
    if (!storage) return;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && OLD.test(key)) keys.push(key);
    }
    if (!keys.length) return;
    const oldDocs = new Map(index(storage, OLD_INDEX).map((e) => [e.id, e]));
    const docs = new Map(index(storage, INDEX).map((e) => [e.id, e]));
    let listed = false;
    // Documents first, one key at a time, so a full storage never holds two
    // copies of every document. A failed write stops the run and keeps the
    // remaining old keys for next time.
    for (const key of keys) {
      if (key === OLD_INDEX) continue;
      const value = storage.getItem(key);
      const target = renamedKey(key);
      const existing = storage.getItem(target);
      const id = DOC.exec(key)?.[1];
      if (value === null) continue;
      if (existing === null || existing === value) {
        if (existing === null) storage.setItem(target, value);
      } else if (id !== undefined) {
        // Both names hold this document: keep whichever was saved last.
        const older =
          (oldDocs.get(id)?.updated ?? 0) <= (docs.get(id)?.updated ?? 0);
        if (!older) storage.setItem(target, value);
      } else {
        // Settings, token or language set again under the new name: the new
        // value is the current one.
      }
      if (id !== undefined) {
        const entry = oldDocs.get(id);
        const current = docs.get(id);
        if (entry && (entry.updated ?? 0) > (current?.updated ?? 0))
          docs.set(id, entry);
        else if (!current) docs.set(id, entry ?? { id, title: "", updated: 0 });
        listed = true;
      }
      storage.removeItem(key);
    }
    const oldIndex = storage.getItem(OLD_INDEX) !== null;
    if (oldIndex)
      for (const [id, entry] of oldDocs)
        if (!docs.has(id) && storage.getItem(`dast.doc.${id}`) !== null)
          docs.set(id, entry);
    if (oldIndex || listed)
      storage.setItem(INDEX, JSON.stringify([...docs.values()]));
    storage.removeItem(OLD_INDEX);
  } catch {
    // Storage blocked or full: the old keys left stay, to move next time.
  }
}
