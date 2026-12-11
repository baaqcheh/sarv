import { chromium } from "playwright";
import { expect } from "playwright/test";
import { build } from "esbuild";
import {
  mkdtemp,
  readFile,
  writeFile,
  rm,
  mkdir,
  realpath,
} from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { startServer } from "../scripts/serve.mjs";
import { useEnglishInterface } from "./ui-helpers.mjs";
const bundle = await build({
  entryPoints: ["tests/fixtures/draft-editor.jsx"],
  bundle: true,
  format: "iife",
  write: false,
  define: { "process.env.NODE_ENV": '"development"', global: "globalThis" },
});
const css = await readFile("node_modules/draft-js/dist/Draft.css", "utf8");
const extension = await realpath(
  path.resolve(process.env.DAST_EXTENSION_PATH || "dist"),
);
const profile = await mkdtemp(path.join(tmpdir(), "quill-real-draft-"));
const bridge = path.join(profile, "bridge");
execFileSync(process.execPath, [
  "scripts/install-native.mjs",
  "--extension-path",
  extension,
  "--browser-root",
  profile,
  "--install-dir",
  bridge,
]);
const provider = path.join(bridge, "fixture-claude");
await writeFile(
  provider,
  `#!${process.execPath}\nlet source='';process.stdin.on('data',c=>source+=c);process.stdin.on('end',()=>setTimeout(()=>console.log(JSON.stringify({structured_output:{text:source.includes('be on time')?'ما فردا در تهران همدیگر را می‌بینیم.\\nلطفاً سر وقت بیایید.':'ما فردا در تهران همدیگر را می‌بینیم.'}})),250));\n`,
  { mode: 0o700 },
);
const config = JSON.parse(
  await readFile(path.join(bridge, "config.json"), "utf8"),
);
config.providers.claude = provider;
await writeFile(path.join(bridge, "config.json"), JSON.stringify(config));
const server = await startServer(0);
const browser = process.env.DAST_BROWSER === "helium" ? "helium" : "chromium";
const context = await chromium.launchPersistentContext(profile, {
  ...(browser === "helium"
    ? { executablePath: "/Applications/Helium.app/Contents/MacOS/Helium" }
    : { channel: "chromium" }),
  headless: true,
  args: [
    `--disable-extensions-except=${extension}`,
    `--load-extension=${extension}`,
  ],
  viewport: { width: 1400, height: 1000 },
});
context.setDefaultTimeout(15000);
const errors = [];
context.on("weberror", (e) => errors.push(e.error().message));
let checks = 0;
const pass = (name) => {
  checks++;
  console.log("PASS", name);
};
try {
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker"));
  await useEnglishInterface(worker);
  const page = await context.newPage();
  await page.route("**/draft-fixture.js", (r) =>
    r.fulfill({
      contentType: "text/javascript",
      body: bundle.outputFiles[0].text,
    }),
  );
  await page.route("**/draft-fixture", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: `<!doctype html><style>${css}body{font:18px/1.5 Arial;padding:60px}.editor{border:1px solid #ccc;padding:20px;width:650px;min-height:200px}output{display:block;margin-top:30px;white-space:pre-wrap}</style><div id="root"></div><script src="/draft-fixture.js"></script>`,
    }),
  );
  await page.goto(
    `http://127.0.0.1:${server.address().port}/draft-fixture${process.env.DAST_DRAFT_BASELINE ? "#legacy" : ""}`,
  );
  if (browser === "helium") await page.waitForTimeout(2000);
  const editor = page.getByRole("textbox", {
    name: "Draft editor",
    exact: true,
  });
  const q = page.locator("dast-assistant");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+A");
  await expect(q.locator(".selection-actions")).toBeVisible();
  await q
    .locator(".selection-actions")
    .getByRole("button", { name: "Translate", exact: true })
    .click();
  await expect(editor).toHaveText("ما فردا در تهران همدیگر را می‌بینیم.");
  const state = await page.evaluate(() => ({
    model: draftFixture.text(),
    dom: document.querySelector("[contenteditable=true]").innerText,
    selection: draftFixture.selection(),
    logs: draftFixture.logs(),
  }));

  await expect(q.locator(".selection-actions")).toBeHidden();
  assert.equal(
    state.model,
    state.dom,
    "translated DOM must match the actual Draft EditorState",
  );
  pass("translation updates the actual controlled Draft.js model");

  if (!process.env.DAST_DRAFT_BASELINE) {
    // Undo must be a controlled editor transaction as well.
    await page.keyboard.press("Alt+KeyZ");
    await expect(page.locator("#model")).toHaveText(
      "We will meet tomorrow in Tehran.",
    );
    await expect(editor).toHaveText("We will meet tomorrow in Tehran.");
    await page.keyboard.press("ControlOrMeta+A");
    await q
      .locator(".selection-actions")
      .getByRole("button", { name: "Translate", exact: true })
      .click();
    await expect(page.locator("#model")).toHaveText(
      "ما فردا در تهران همدیگر را می‌بینیم.",
    );
    await expect(q.locator(".selection-actions")).toBeHidden();
    await page.keyboard.press("ControlOrMeta+Z");
    await expect(page.locator("#model")).toHaveText(
      "We will meet tomorrow in Tehran.",
    );
    await expect(editor).toHaveText("We will meet tomorrow in Tehran.");
    await page.keyboard.press("ControlOrMeta+Shift+Z");
    await expect(page.locator("#model")).toHaveText(
      "ما فردا در تهران همدیگر را می‌بینیم.",
    );
    await expect(editor).toHaveText("ما فردا در تهران همدیگر را می‌بینیم.");
    pass(
      "Quill Undo and native keyboard Undo/Redo update both Draft state and rendered content",
    );
  }
  await page.keyboard.press("Backspace");
  await expect(editor).toHaveText("ما فردا در تهران همدیگر را می‌بینیم");
  await expect(page.locator("#model")).toHaveText(
    "ما فردا در تهران همدیگر را می‌بینیم",
  );
  pass(
    "Backspace deletes from the real Draft.js state immediately after translation",
  );
  await page.keyboard.type("!");
  await expect(editor).toHaveText("ما فردا در تهران همدیگر را می‌بینیم!");
  await expect(page.locator("#model")).toHaveText(
    "ما فردا در تهران همدیگر را می‌بینیم!",
  );
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.press("Backspace");
  await expect(page.locator("#model")).toHaveText("");
  await page.keyboard.type("هنوز قابل ویرایش است.");
  await expect(editor).toHaveText("هنوز قابل ویرایش است.");
  await expect(page.locator("#model")).toHaveText("هنوز قابل ویرایش است.");
  pass("typing and select-all/delete remain synchronized with Draft.js");
  const source = "We will meet tomorrow in Tehran.\nPlease be on time.";
  await page.evaluate((text) => draftFixture.reset(text), source);
  await expect(page.locator("#model")).toHaveText(source);
  await editor.click();
  await page.keyboard.press("ControlOrMeta+A");
  await q
    .locator(".selection-actions")
    .getByRole("button", { name: "Translate", exact: true })
    .click();
  await expect(page.locator("#model")).toHaveText(
    "ما فردا در تهران همدیگر را می‌بینیم.\nلطفاً سر وقت بیایید.",
  );
  assert.equal(
    await editor.innerText(),
    "ما فردا در تهران همدیگر را می‌بینیم.\nلطفاً سر وقت بیایید.",
  );
  await page.keyboard.press("Backspace");
  await expect(page.locator("#model")).toHaveText(
    "ما فردا در تهران همدیگر را می‌بینیم.\nلطفاً سر وقت بیایید",
  );
  assert.equal(
    await editor.innerText(),
    "ما فردا در تهران همدیگر را می‌بینیم.\nلطفاً سر وقت بیایید",
  );
  pass(
    "multi-paragraph translation retains Draft blocks and remains deletable",
  );

  const full = "جملهٔ اول. We will meet tomorrow in Tehran. جملهٔ آخر.";
  await page.evaluate((text) => draftFixture.reset(text), full);
  await expect(page.locator("#model")).toHaveText(full);
  await editor.click();
  await editor.evaluate((node) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let leaf;
    while ((leaf = walker.nextNode())) {
      const start = leaf.textContent.indexOf(
        "We will meet tomorrow in Tehran.",
      );
      if (start < 0) continue;
      const range = document.createRange();
      range.setStart(leaf, start);
      range.setEnd(leaf, start + "We will meet tomorrow in Tehran.".length);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
      break;
    }
  });
  await q
    .locator(".selection-actions")
    .getByRole("button", { name: "Translate", exact: true })
    .click();
  const partial = "جملهٔ اول. ما فردا در تهران همدیگر را می‌بینیم. جملهٔ آخر.";
  await expect(page.locator("#model")).toHaveText(partial);
  await expect(editor).toHaveText(partial);
  await page.keyboard.press("Backspace");
  const deleted = "جملهٔ اول. ما فردا در تهران همدیگر را می‌بینیم جملهٔ آخر.";
  await expect(page.locator("#model")).toHaveText(deleted);
  await expect(editor).toHaveText(deleted);
  pass(
    "selected-passage translation preserves surrounding content and places a working caret after the replacement",
  );

  await page.evaluate(() => draftFixture.reset("این کتاپ خوب است."));
  await expect(page.locator("#model")).toHaveText("این کتاپ خوب است.");
  await editor.click();
  await q.getByRole("button", { name: /: کتاپ$/ }).click();
  await q
    .getByRole("button", { name: "Accept suggestion", exact: true })
    .click();
  await expect(page.locator("#model")).toHaveText("این کتاب خوب است.");
  await expect(editor).toHaveText("این کتاب خوب است.");
  await page.keyboard.press("Backspace");
  await expect(page.locator("#model")).toHaveText("این کتا خوب است.");
  await expect(editor).toHaveText("این کتا خوب است.");
  pass(
    "ordinary spelling corrections also remain editable in the real controlled editor",
  );

  // No Persian rule offers an empty replacement; removing the space before a
  // full stop is the closest deletion-shaped fix.
  await page.evaluate(() => draftFixture.reset("این خوب است ."));
  await expect(page.locator("#model")).toHaveText("این خوب است .");
  await editor.click();
  await q.getByRole("button", { name: /:\s+\.$/ }).click();
  await q
    .getByRole("button", { name: "Accept suggestion", exact: true })
    .click();
  await expect(page.locator("#model")).toHaveText("این خوب است.");
  await expect(editor).toHaveText("این خوب است.");
  await page.keyboard.press("Backspace");
  await expect(page.locator("#model")).toHaveText("این خوب است");
  await expect(editor).toHaveText("این خوب است");
  pass(
    "whitespace removals apply through Draft's controlled transactions without native DOM mutations",
  );

  await page.evaluate(() => {
    draftFixture.reset("We will meet tomorrow in Tehran.");
    draftFixture.blockPastes(true);
  });
  await expect(page.locator("#model")).toHaveText(
    "We will meet tomorrow in Tehran.",
  );
  await editor.click();
  await page.keyboard.press("ControlOrMeta+A");
  await q
    .locator(".selection-actions")
    .getByRole("button", { name: "Translate", exact: true })
    .click();
  await expect(
    q.getByRole("button", { name: "Use this translation", exact: true }),
  ).toBeVisible();
  await expect(page.locator("#model")).toHaveText(
    "We will meet tomorrow in Tehran.",
  );
  await expect(editor).toHaveText("We will meet tomorrow in Tehran.");
  await q.getByRole("button", { name: "Close assistant", exact: true }).click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.press("Backspace");
  await expect(page.locator("#model")).toHaveText("");
  await expect(editor).toHaveText("");
  await page.keyboard.type("هنوز قابل ویرایش است.");
  await expect(page.locator("#model")).toHaveText("هنوز قابل ویرایش است.");
  await expect(editor).toHaveText("هنوز قابل ویرایش است.");
  pass(
    "a rejected controlled paste leaves both model and DOM untouched and the editor stays deletable",
  );
  assert.deepEqual(errors, []);
  await mkdir("artifacts", { recursive: true });
  await writeFile(
    `artifacts/real-draft-${browser}${process.env.DAST_DRAFT_BASELINE ? "-legacy" : ""}.json`,
    JSON.stringify(
      { browser, checks, errors, date: new Date().toISOString() },
      null,
      2,
    ),
  );
} catch (error) {
  console.log("ERRORS", errors);
  for (const page of context.pages())
    console.log(page.url(), await page.locator("body").innerText());
  throw error;
} finally {
  await context.close();
  server.close();
  await rm(profile, { recursive: true, force: true });
}
