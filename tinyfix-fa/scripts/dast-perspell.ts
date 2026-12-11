// Dast's first suggestion for each one-for-one PerSpell mistake, to compare with tinyfix-fa.
// Run from the repository root: npx tsx tinyfix-fa/scripts/dast-perspell.ts > tinyfix-fa/artifacts/dast-perspell.tsv
// Output: typed, intended, Dast's first suggestion (empty when Dast did not flag the word).
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createLtChecker } from "../../src/lt-engine";

const [wasm, pack, aff, dic] = await Promise.all([
  readFile("node_modules/lingotweaker-wasm/web/lt_wasm_bg.wasm"),
  readFile("node_modules/lingotweaker-data-fa/packs/fa.pack.gz"),
  readFile("node_modules/dictionary-fa/index.aff", "utf8"),
  readFile("node_modules/dictionary-fa/index.dic", "utf8"),
]);
const checker = createLtChecker("fa", async () => ({ wasm: Uint8Array.from(wasm).buffer, pack: gunzipSync(pack), dictionary: { aff, dic } }));
const lines = (await readFile("bench/data/perspell.tsv", "utf8")).split("\n");
const out: string[] = [];
for (const line of lines) {
  const [, typed, fixed] = line.split("\t");
  if (!typed || !fixed) continue;
  const a = typed.split(" "), b = fixed.split(" ");
  if (a.length !== b.length) continue;
  const issues = await checker.check(typed, {});
  let offset = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      const issue = issues.find((x: any) => x.offset < offset + a[i].length && x.offset + x.length > offset);
      out.push([a[i], b[i], issue?.replacements?.[0] ?? ""].join("\t"));
    }
    offset += a[i].length + 1;
  }
}
console.log(out.join("\n"));
