import test from "node:test";
import assert from "node:assert/strict";
import { coupletWith, findVerses, keywords } from "../src/ganjoor";

test("Ganjoor lookups send a few content words and return whole couplets", async () => {
  // Longest first; ties keep their order. Verbs and common words are left out.
  assert.deepEqual(
    keywords("امروز باران بهاری بارید و من می‌خواهم به باغ بروم."),
    ["باران", "بهاری", "بارید"],
  );
  const poem = {
    fullTitle: "حافظ » غزلیات » غزل شمارهٔ ۱",
    fullUrl: "/hafez/ghazal/sh1",
    plainText: "مصرع یک\nمصرع دو\nباران بیامد\nمصرع چهار",
  };
  assert.deepEqual(coupletWith(poem, "باران"), {
    text: "باران بیامد / مصرع چهار",
    poet: "حافظ",
    source: "غزلیات » غزل شمارهٔ ۱",
    url: "https://ganjoor.net/hafez/ghazal/sh1",
  });
  const urls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    urls.push(url);
    return new Response(JSON.stringify([poem]));
  }) as typeof fetch;
  try {
    const verses = await findVerses("باران بهاری");
    // Two words × four poets, the same couplet only once.
    assert.equal(urls.length, 8);
    assert(
      urls.every((url) => !url.includes("%D8%A8%D9%87%D8%A7%D8%B1%DB%8C%20")),
    );
    assert.equal(verses.length, 1);
    globalThis.fetch = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    assert.deepEqual(await findVerses("باران بهاری"), []);
  } finally {
    globalThis.fetch = original;
  }
});
