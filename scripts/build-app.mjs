// Builds Barg, the app (website, iOS, Android) → app/www, and its test
// server → app/server-dist. Reuses the extension build's packaged assets.
import { build } from "esbuild";
import {
  cp,
  mkdir,
  rm,
  access,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";

const out = "app/www";
try {
  await access("dist/lt.wasm");
} catch {
  throw new Error("Run `npm run build` first: the app reuses its assets.");
}
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp("app/static", out, { recursive: true });
for (const item of [
  "lt.wasm",
  "fa.aff",
  "fa.dic",
  "persian.pack.gz",
  "ort",
  "speech",
  "tinyfix",
  "fonts",
  "fonts.css",
  "licenses",
  "brand",
  "icons",
])
  await cp(`dist/${item}`, `${out}/${item}`, { recursive: true });
await cp("public/SOURCE.txt", `${out}/source.txt`);

const common = {
  bundle: true,
  target: ["chrome120", "safari16"],
  sourcemap: true,
  legalComments: "none",
  minify: process.env.NODE_ENV === "production",
  define: {
    process: "undefined",
    BARG_SERVER: JSON.stringify(
      process.env.BARG_SERVER ??
        process.env.VIRA_SERVER ??
        "http://localhost:8787",
    ),
  },
};
// The pages, as modules so export code loads only when used.
const pages = await build({
  metafile: true,
  ...common,
  entryPoints: ["app/src/main.ts", "app/src/login.ts"],
  outdir: out,
  format: "esm",
  splitting: true,
  chunkNames: "chunks/[name]-[hash]",
});
// The workers are the extension's own.
const workers = await build({
  metafile: true,
  ...common,
  entryPoints: ["src/grammar-worker.ts", "src/speech-worker.ts"],
  // Workers are always read as UTF-8: Persian keys (the ezafe model) stay
  // as written instead of \uXXXX escapes, half the size.
  charset: "utf8",
  outdir: out,
  format: "iife",
});
// Every library inside the app's scripts, with its licence text.
const packages = new Map();
for (const input of [
  ...Object.keys(pages.metafile.inputs),
  ...Object.keys(workers.metafile.inputs),
]) {
  const match = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input);
  if (match) packages.set(match[1], true);
}
const notices = [];
for (const root of [...packages.keys()].sort()) {
  const info = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  const file = (await readdir(root)).find((name) => /^licen[cs]e/i.test(name));
  const text = file ? await readFile(join(root, file), "utf8") : "";
  notices.push(
    `${info.name} ${info.version} (${info.license ?? "see text"})\n${"=".repeat(60)}\n${text.trim() || `Licence: ${info.license}`}\n`,
  );
}
await writeFile(
  `${out}/licenses/app-libraries.txt`,
  `Libraries bundled in Barg's app scripts, with their licences.\n\n${notices.join("\n")}`,
);
console.log(
  `${notices.length} bundled libraries listed in licenses/app-libraries.txt`,
);

// The test server and the owner's tool, for Node 22.
await build({
  entryPoints: ["app/server/server.ts", "app/server/owner.ts"],
  outdir: "app/server-dist",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
});
console.log("Built Barg app → app/www, server → app/server-dist");
