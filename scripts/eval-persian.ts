// Runs the full Persian checker over text that is known to be correct and
// reports what it flags, grouped by rule. On correct text every flag is a
// false alarm, so lower is better.
//
//   npx tsx scripts/eval-persian.ts file.txt [more.txt ...] [--register=auto|formal|casual] [--examples=8]
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import { createLtChecker } from "../src/lt-engine";
import { loadWrongWords } from "./wrong-word-node";
import type { Issue } from "../src/engine";

const args = process.argv.slice(2);
const option = (name: string, fallback: string) =>
  args.find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
const files = args.filter((arg) => !arg.startsWith("--"));
const register = option("register", "auto") as "auto" | "formal" | "casual";
const examples = Number(option("examples", "8"));

const [wasm, pack, aff, dic] = await Promise.all([
  readFile("node_modules/lingotweaker-wasm/web/lt_wasm_bg.wasm"),
  readFile("node_modules/lingotweaker-data-fa/packs/fa.pack.gz"),
  readFile("node_modules/dictionary-fa/index.aff", "utf8"),
  readFile("node_modules/dictionary-fa/index.dic", "utf8"),
]);
const checker = createLtChecker("fa", async () => ({
  wasm: Uint8Array.from(wasm).buffer,
  pack: gunzipSync(pack),
  dictionary: { aff, dic },
}), process.argv.includes("--no-context-model") ? undefined : loadWrongWords);

const byRule = new Map<string, { count: number; samples: string[] }>();
let words = 0;
for (const file of files) {
  const text = await readFile(file, "utf8");
  // Check paragraph by paragraph, as an editor would see them.
  for (const paragraph of text.split(/\n\s*\n|\n/).filter((p) => p.trim())) {
    words += paragraph.split(/\s+/).filter(Boolean).length;
    const issues: Issue[] = await checker.check(paragraph, {
      persianRegister: register,
    });
    for (const issue of issues) {
      const entry = byRule.get(issue.ruleId) ?? { count: 0, samples: [] };
      entry.count++;
      if (entry.samples.length < examples) {
        const before = paragraph.slice(
          Math.max(0, issue.offset - 25),
          issue.offset,
        );
        const after = paragraph.slice(
          issue.offset + issue.length,
          issue.offset + issue.length + 25,
        );
        entry.samples.push(
          `${path.basename(file)}: …${before}[${issue.original} → ${issue.replacements[0] ?? "∅"}]${after}…`.replace(
            /\n/g,
            " ",
          ),
        );
      }
      byRule.set(issue.ruleId, entry);
    }
  }
}
const total = [...byRule.values()].reduce((sum, entry) => sum + entry.count, 0);
console.log(
  `${files.length} files · ${words} words · ${total} flags · ${((total / words) * 1000).toFixed(1)} per 1,000 words (register: ${register})\n`,
);
for (const [rule, entry] of [...byRule].sort(
  (a, b) => b[1].count - a[1].count,
)) {
  console.log(`${String(entry.count).padStart(5)}  ${rule}`);
  for (const sample of entry.samples) console.log(`         ${sample}`);
}
