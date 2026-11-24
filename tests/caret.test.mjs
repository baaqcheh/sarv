// Caret offsets in contenteditable, in a real browser.
import { chromium } from "playwright";
import { build } from "esbuild";
import assert from "node:assert/strict";
const bundle = await build({
  stdin: { contents: 'export { caretOffset, editorText } from "./src/editor-text";', resolveDir: process.cwd(), loader: "ts" },
  bundle: true, write: false, format: "iife", globalName: "ET",
});
const browser = await chromium.launch({ channel: "chromium" });
const page = await browser.newPage();
await page.setContent('<div id="e" contenteditable></div>');
await page.addScriptTag({ content: bundle.outputFiles[0].text });
const cases = [
  // [html, path to caret node from root as child indexes, offset, expected]
  ["<div>abc</div><div><br></div>", [1], 0, 4],
  ["abc<br><br>", [], 2, 4],
  ["abc<br>def", [2], 1, 5],
  ["abc", [0], 3, 3],
  ["<p>سلام</p><p>دنیا</p>", [1, 0], 0, 5],
];
for (const [html, path, offset, expected] of cases) {
  const got = await page.evaluate(({ html, path, offset }) => {
    const root = document.querySelector("#e");
    root.innerHTML = html;
    let node = root;
    for (const i of path) node = node.childNodes[i];
    return { at: ET.caretOffset(root, node, offset), text: ET.editorText(root) };
  }, { html, path, offset });
  assert.equal(got.at, expected, `${html} → ${JSON.stringify(got)}`);
}
await browser.close();
console.log(`${cases.length} caret checks passed.`);
