// Builds Sarv, the app (website, iOS, Android) → app/www, and its test
// server → app/server-dist. Reuses the extension build's packaged assets.
//
// SARV_STATIC=1 builds the static website instead → app/web: no server, no
// sign-in, AI with the visitor's own key. Every URL is relative, so it works
// under any path (GitHub Pages). app/web-static is copied on top of
// app/static: the editor page (write.html), the landing page and the rest.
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

const STATIC = process.env.SARV_STATIC === "1";
const out = STATIC ? "app/web" : "app/www";
// The static website's shared Claude (worker/): its address, set at build
// time. Empty leaves the mode out of the website entirely.
const SHARED_AI_URL = sharedAiUrl(process.env.SARV_SHARED_AI_URL ?? "");
function sharedAiUrl(value) {
  if (!value.trim()) return "";
  const url = new URL(value.trim());
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local))
    throw new Error("SARV_SHARED_AI_URL must be an https:// address.");
  if (url.search || url.hash || url.username || url.password)
    throw new Error("SARV_SHARED_AI_URL is a plain address, without ?, # or a login.");
  return url.href.replace(/\/+$/, "");
}
try {
  await access("dist/lt.wasm");
} catch {
  throw new Error("Run `npm run build` first: the app reuses its assets.");
}
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp("app/static", out, { recursive: true });
if (STATIC) {
  // No sign-in page, and no editor without the content policy at the root
  // (the landing page takes its place).
  await rm(`${out}/login.html`, { force: true });
  await rm(`${out}/index.html`, { force: true });
  await cp("app/web-static", out, { recursive: true });
  // The editor may call the shared Claude's worker.
  if (SHARED_AI_URL) {
    const page = `${out}/write.html`;
    const html = await readFile(page, "utf8");
    const allowed = html.replace(
      "connect-src 'self'",
      `connect-src 'self' ${new URL(SHARED_AI_URL).origin}`,
    );
    if (allowed === html) throw new Error("write.html has no connect-src.");
    await writeFile(page, allowed);
  }
  // The installed web app opens the editor.
  try {
    await access("app/web-static/manifest.webmanifest");
  } catch {
    const manifest = JSON.parse(
      await readFile("app/static/manifest.webmanifest", "utf8"),
    );
    await writeFile(
      `${out}/manifest.webmanifest`,
      `${JSON.stringify({ ...manifest, start_url: "write.html", scope: "./" }, null, 2)}\n`,
    );
  }
  // GitHub Pages serves the files as they are.
  await writeFile(`${out}/.nojekyll`, "");
}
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
  // The public website ships no source maps: they would carry the server
  // build's text, which the website leaves out.
  sourcemap: !STATIC,
  legalComments: "none",
  minify: process.env.NODE_ENV === "production",
  // Drops the branches SARV_STATIC turns off (the server's sign-in, quota
  // and messages), so the website's files hold only what it uses.
  minifySyntax: STATIC || process.env.NODE_ENV === "production",
  define: {
    process: "undefined",
    SARV_STATIC: JSON.stringify(STATIC),
    SARV_SHARED_AI_URL: JSON.stringify(STATIC ? SHARED_AI_URL : ""),
    SARV_SERVER: JSON.stringify(
      process.env.SARV_SERVER ??
        process.env.VIRA_SERVER ??
        "http://localhost:8787",
    ),
  },
};
// The pages, as modules so export code loads only when used.
const pages = await build({
  metafile: true,
  ...common,
  entryPoints: STATIC
    ? ["app/src/main.ts"]
    : ["app/src/main.ts", "app/src/login.ts"],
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
  `Libraries bundled in Sarv's app scripts, with their licences.\n\n${notices.join("\n")}`,
);
console.log(
  `${notices.length} bundled libraries listed in licenses/app-libraries.txt`,
);

if (STATIC) {
  console.log(
    `Built Sarv static website → app/web${SHARED_AI_URL ? ` (shared Claude: ${SHARED_AI_URL})` : ""}`,
  );
  process.exit(0);
}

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
console.log("Built Sarv app → app/www, server → app/server-dist");
