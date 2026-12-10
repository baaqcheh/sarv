import { build } from "esbuild";
import { mkdir, rm, cp, readFile, writeFile } from "node:fs/promises";
await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });
await cp("public", "dist", { recursive: true });
await import("./prepare-languages.mjs");
await build({
  entryPoints: [
    "src/background.ts",
    "src/content.ts",
    "src/popup.ts",
    "src/options.ts",
    "src/sidepanel.ts",
    "src/help.ts",
    "src/grammar-offscreen.ts",
    "src/speech-worker.ts",
  ],
  outdir: "dist",
  bundle: true,
  format: "iife",
  target: "chrome120",
  define: {
    process: "undefined",
  },
  sourcemap: true,
  legalComments: "none",
});
// Workers are always read as UTF-8: Persian keys (the ezafe model) stay as
// written instead of \uXXXX escapes, half the size.
await build({
  entryPoints: ["src/grammar-worker.ts"],
  outdir: "dist",
  bundle: true,
  format: "iife",
  target: "chrome120",
  define: {
    process: "undefined",
  },
  sourcemap: true,
  legalComments: "none",
  charset: "utf8",
});
// ONNX Runtime Web's WebAssembly files (MIT) for on-device speech to text.
await mkdir("dist/ort", { recursive: true });
for (const file of [
  "ort-wasm-simd-threaded.jsep.mjs",
  "ort-wasm-simd-threaded.jsep.wasm",
])
  await cp(`node_modules/onnxruntime-web/dist/${file}`, `dist/ort/${file}`);
const demo = await readFile("dist/demo.html", "utf8");
await writeFile(
  "dist/demo.html",
  demo.replace("</body>", '<script src="content.js" defer></script></body>'),
);
await (await import("./package-helper.mjs")).packageHelper();
console.log("Built Chrome/Helium extension and local helper → dist/");
