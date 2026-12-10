import { chromium } from "playwright";
import { expect } from "playwright/test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { startServer } from "../scripts/serve.mjs";
import { openAssistant, useEnglishInterface } from "./ui-helpers.mjs";

// Barg's interface is Persian by default, with no language switcher: every
// page, the writing room and the in-page assistant render right to left, in
// Persian, without overflow. The hidden English test locale still switches
// pages and the assistant live.
const profile = await mkdtemp(path.join(tmpdir(), "barg-persian-ui-"));
const server = await startServer(0);
const extension = path.resolve(process.env.BARG_EXTENSION_PATH || "dist");
const browser = process.env.BARG_BROWSER === "helium" ? "helium" : "chromium";
const context = await chromium.launchPersistentContext(profile, {
  ...(browser === "helium"
    ? { executablePath: "/Applications/Helium.app/Contents/MacOS/Helium" }
    : { channel: "chromium" }),
  headless: true,
  args: [
    `--disable-extensions-except=${extension}`,
    `--load-extension=${extension}`,
  ],
  viewport: { width: 1280, height: 950 },
});
context.setDefaultTimeout(20000);
const errors = [];
context.on("weberror", (e) => errors.push(e.error().message));
let checks = 0;
const pass = (name) => {
  console.log("PASS", name);
  checks++;
};
// Words that legitimately stay Latin in a Persian interface.
const allowedLatin =
  /^(?:Barg|API|URL|OpenAI|Google|Gemini|DeepSeek|OpenRouter|Groq|Mistral|Ollama|OLLAMA_ORIGINS|Anthropic|Claude|Code|Codex|CLI|AI|Node\.js|Node|Terminal|Homebrew|PATH|Downloads|Command|macOS|Windows|Linux|Chrome|Web|Store|Helium|GitHub|English|Alt|Esc|Ctrl|Shift|Enter|Backspace|Tab|Cmd|EN|FA|GPL|UTF|Harper|Hunspell|LingoTweaker|LanguageTool|Lilak|nspell|Haiku|GPT-?|Luna|Sonnet|Opus|SCOWL|grammai|npm|OpenAI|Anthropic|US|UK|PNG|ZIP|Apache|LGPL|URL|https?|[A-Z]|[a-z]{1,2}|[\w.-]+\.(?:zip|js|mjs|json|txt|html))$/;
async function englishLeftovers(page) {
  const text = await page.evaluate(() => {
    const parts = [];
    const walk = (root) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const element = node.parentElement;
        if (
          !element ||
          element.closest(
            "code, pre, kbd, script, style, textarea, [contenteditable]",
          )
        )
          continue;
        const style = getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden") continue;
        if (element.closest("[hidden], .visually-hidden, option")) continue;
        parts.push(node.textContent);
      }
      for (const host of root.querySelectorAll("*"))
        if (host.shadowRoot) walk(host.shadowRoot);
    };
    walk(document.body);
    for (const node of document.querySelectorAll("[aria-label],[title]"))
      parts.push(node.getAttribute("aria-label") ?? "", node.title ?? "");
    return parts.join(" ");
  });
  return [
    ...new Set(
      (text.match(/[A-Za-z][A-Za-z.'’-]*/g) ?? []).filter(
        (word) => !allowedLatin.test(word),
      ),
    ),
  ];
}
async function checkPage(page, name) {
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "fa");
  const leftovers = await englishLeftovers(page);
  assert.deepEqual(leftovers, [], `${name} still shows English: ${leftovers}`);
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    `${name} overflows horizontally`,
  );
  await page.screenshot({
    path: `artifacts/persian-ui-${name}.png`,
    fullPage: true,
  });
}
try {
  await mkdir("artifacts", { recursive: true });
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker"));
  const id = new URL(worker.url()).hostname;
  const options = context.pages()[0] || (await context.newPage());
  await options.goto(`chrome-extension://${id}/options.html`);
  await expect(
    options.getByRole("heading", { name: "ترجیحات نوشتن" }),
  ).toBeVisible();
  // The removed language settings stay gone; the Persian writing style remains.
  for (const removed of [
    "#language-mode",
    "#ui-language",
    "#ui-language-hint",
    "#dialect",
  ])
    assert.equal(await options.locator(removed).count(), 0, removed);
  await expect(options.locator("#persian-register")).toBeVisible();
  await checkPage(options, "options");
  pass(
    "settings are Persian and right to left by default, with no language switcher",
  );

  for (const name of ["popup", "sidepanel", "help", "privacy"]) {
    const page = await context.newPage();
    if (name === "popup")
      await page.setViewportSize({ width: 380, height: 640 });
    await page.goto(`chrome-extension://${id}/${name}.html`);
    await checkPage(page, name);
    await page.close();
  }
  pass("popup, side panel, help and privacy are Persian and right to left");

  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await checkPage(page, "writing-room");
  pass("the writing room is Persian and right to left");

  const editor = page.getByRole("textbox", {
    name: "ویرایشگر نوشتن",
    exact: true,
  });
  const q = page.locator("barg-assistant");
  await editor.fill("من دیروز به بازارر رفتم.");
  await expect(q.locator(".underline").first()).toBeVisible();
  await expect(q).toHaveAttribute("dir", "rtl");
  await openAssistant(page, editor, q);
  await expect(q.getByRole("tab", { name: "پیشنهادها" })).toBeVisible();
  const panelText = await q.locator(".panel").innerText();
  assert.match(panelText, /بازار/);
  const leftovers = await englishLeftovers(page);
  assert.deepEqual(
    leftovers.filter((word) => panelText.includes(word)),
    [],
    `assistant still shows English: ${leftovers}`,
  );
  await page.screenshot({ path: "artifacts/persian-ui-assistant.png" });
  pass("the in-page assistant renders in Persian, right to left");

  // The hidden English locale (for development and tests) applies live.
  await useEnglishInterface(worker);
  await options.bringToFront();
  await expect(options.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(
    options.getByRole("heading", { name: "Writing preferences" }),
  ).toBeVisible();
  await page.bringToFront();
  await expect(q).toHaveAttribute("dir", "ltr");
  await expect(q.getByRole("tab", { name: "Suggestions" })).toBeVisible();
  pass(
    "the hidden English test locale updates open pages and the assistant live",
  );

  assert.deepEqual(errors, []);
  pass("no browser errors");
  console.log(`\n${checks} Persian interface checks passed (${browser}).`);
} finally {
  await context.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(profile, { recursive: true, force: true });
}
