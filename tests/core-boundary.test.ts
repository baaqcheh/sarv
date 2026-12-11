// The apps (web, iOS, Android) import these modules directly, so they must not
// reach for extension-only APIs. Extension code stays in its own files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

export const CORE = [
  "ai-providers",
  "editor-text",
  "engine",
  "english-words",
  "fonts",
  "ganjoor",
  "grammar-worker",
  "i18n",
  "language",
  "legacy-storage",
  "lookalike",
  "lt-engine",
  "lt-issues",
  "persian",
  "persian-ezafe",
  "persian-loanwords",
  "persian-register",
  "persian-spelling",
  "persian-tanvin",
  "prose",
  "provider-errors",
  "shared",
  "speech-decoder",
  "speech-features",
  "speech-stream",
  "speech-tidy",
  "speech-worker",
  "statistics",
  "wrong-word",
];

for (const name of CORE)
  test(`${name} uses no extension API`, () => {
    const source = readFileSync(`src/${name}.ts`, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    // shared.ts may use the extension's storage when it is there.
    const uses = source.match(/\bchrome\.[a-zA-Z]+/g) ?? [];
    const allowed = name === "shared" ? ["chrome.storage"] : [];
    assert.deepEqual(
      uses.filter((use) => !allowed.includes(use)),
      [],
    );
    const imports = [...source.matchAll(/from "\.\/([\w-]+)"/g)].map(
      (match) => match[1],
    );
    for (const imported of imports)
      assert.ok(
        CORE.includes(imported),
        `${name} imports ${imported}, which is not core`,
      );
  });
