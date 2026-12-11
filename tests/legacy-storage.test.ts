import { test } from "node:test";
import assert from "node:assert/strict";
import { migrateLegacyStorage } from "../src/legacy-storage";

class MemoryStorage {
  items = new Map<string, string>();
  full = false;
  get length() {
    return this.items.size;
  }
  key(index: number) {
    return [...this.items.keys()][index] ?? null;
  }
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.full) throw new Error("QuotaExceededError");
    this.items.set(key, value);
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
}

test("moves storage saved under the Vira name to the Sarv name", () => {
  const storage = new MemoryStorage();
  storage.setItem("vira.settings", '{"theme":"dark"}');
  storage.setItem("vira.docs", '[{"id":"a","title":"A","updated":5}]');
  storage.setItem("vira.doc.a", '{"type":"doc"}');
  storage.setItem("vira.token", "t");
  storage.setItem("vira-ui-language", "fa");
  storage.setItem("other", "kept");
  storage.setItem("viral.thing", "kept");
  migrateLegacyStorage(storage as unknown as Storage);
  assert.deepEqual(Object.fromEntries(storage.items), {
    other: "kept",
    "viral.thing": "kept",
    "sarv.settings": '{"theme":"dark"}',
    "sarv.doc.a": '{"type":"doc"}',
    "sarv.token": "t",
    "sarv-ui-language": "fa",
    "sarv.docs": '[{"id":"a","title":"A","updated":5}]',
  });
});

test("of two copies of a document, keeps the one saved last", () => {
  const storage = new MemoryStorage();
  storage.setItem(
    "sarv.docs",
    '[{"id":"a","title":"new","updated":9},{"id":"b","title":"B","updated":9}]',
  );
  storage.setItem("sarv.doc.a", "sarv a");
  storage.setItem("sarv.doc.b", "sarv b");
  storage.setItem("sarv.settings", "new");
  // An old tab still running Vira saved these afterwards.
  storage.setItem(
    "vira.docs",
    '[{"id":"a","title":"old","updated":3},{"id":"b","title":"B2","updated":12},{"id":"c","title":"C","updated":1}]',
  );
  storage.setItem("vira.doc.a", "vira a");
  storage.setItem("vira.doc.b", "vira b");
  storage.setItem("vira.doc.c", "vira c");
  storage.setItem("vira.settings", "old");
  migrateLegacyStorage(storage as unknown as Storage);
  assert.equal(storage.getItem("sarv.doc.a"), "sarv a");
  assert.equal(storage.getItem("sarv.doc.b"), "vira b");
  assert.equal(storage.getItem("sarv.doc.c"), "vira c");
  assert.equal(storage.getItem("sarv.settings"), "new");
  const list = JSON.parse(storage.getItem("sarv.docs")!);
  assert.deepEqual(
    list.map((d: { id: string; title: string }) => `${d.id}:${d.title}`).sort(),
    ["a:new", "b:B2", "c:C"],
  );
  assert.deepEqual(
    [...storage.items.keys()].filter((k) => k.startsWith("vira")),
    [],
  );
});

test("keeps the old keys when storage is full, and moves them later", () => {
  const storage = new MemoryStorage();
  storage.setItem("vira.docs", '[{"id":"a","title":"A","updated":1}]');
  storage.setItem("vira.doc.a", "text");
  storage.full = true;
  migrateLegacyStorage(storage as unknown as Storage);
  assert.equal(storage.getItem("vira.doc.a"), "text");
  assert.equal(storage.getItem("vira.docs") !== null, true);
  storage.full = false;
  migrateLegacyStorage(storage as unknown as Storage);
  assert.equal(storage.getItem("sarv.doc.a"), "text");
  assert.equal(storage.getItem("vira.doc.a"), null);
  assert.equal(JSON.parse(storage.getItem("sarv.docs")!)[0].title, "A");
});
