import { chromium } from "playwright";
import { expect } from "playwright/test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { startServer } from "../scripts/serve.mjs";
import { openAssistant } from "./ui-helpers.mjs";

// The Persian interface: every page and the in-page assistant render right to
// left, in Persian, without overflow, and switch back to English live.
const profile = await mkdtemp(path.join(tmpdir(), "vira-persian-ui-"));
const server = await startServer(0);
const extension = path.resolve(process.env.VIRA_EXTENSION_PATH || "dist");
const browser = process.env.VIRA_BROWSER === "helium" ? "helium" : "chromium";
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
  /^(?:Vira|API|URL|OpenAI|Google|Gemini|DeepSeek|OpenRouter|Groq|Mistral|Ollama|OLLAMA_ORIGINS|Anthropic|Claude|Code|Codex|CLI|AI|Node\.js|Node|Terminal|Homebrew|PATH|Downloads|Command|macOS|Windows|Linux|Chrome|Helium|GitHub|English|Alt|Esc|Ctrl|Shift|Enter|Backspace|Tab|Cmd|EN|FA|GPL|UTF|Harper|Hunspell|LingoTweaker|LanguageTool|Lilak|nspell|Haiku|GPT-?|Luna|Sonnet|Opus|SCOWL|grammai|npm|OpenAI|Anthropic|US|UK|PNG|ZIP|Apache|LGPL|URL|https?|[A-Z]|[a-z]{1,2}|[\w.-]+\.(?:zip|js|mjs|json|txt|html))$/;
async function englishLeftovers(page) {
  const text = await page.evaluate(() => {
    const parts = [];
    const walk = (root) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const element = node.parentElement;
        if (!element || element.closest("code, pre, kbd, script, style"))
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
  await expect(options.locator("html")).toHaveAttribute("dir", "ltr");
  // Persian as the writing language offers to switch Vira's own language too.
  await expect(options.locator("#ui-language-hint")).toBeHidden();
  await options.locator("#language-mode").selectOption("fa");
  await expect(options.locator("#ui-language-hint")).toBeVisible();
  await options.getByRole("button", { name: "Show Vira in فارسی too" }).click();
  await expect(options.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(options.locator("#ui-language-hint")).toBeHidden();
  await options.locator("#language-mode").selectOption("auto");
  await expect(options.locator("#ui-language")).toHaveValue("fa");
  await checkPage(options, "options");
  pass(
    "choosing Persian as the writing language offers to switch Vira to Persian, right to left",
  );

  for (const name of ["popup", "sidepanel", "help"]) {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${id}/${name}.html`);
    if (name === "popup")
      await page.setViewportSize({ width: 380, height: 640 });
    await checkPage(page, name);
    await page.close();
  }
  pass("popup, side panel and help are Persian and right to left");

  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const editor = page.getByRole("textbox", {
    name: "Writing editor",
    exact: true,
  });
  const q = page.locator("vira-assistant");
  await editor.fill("من دیروز به بازارر رفتم.");
  await expect(q.locator(".underline").first()).toBeVisible();
  await expect(q).toHaveAttribute("dir", "rtl");
  await openAssistant(page, editor, q);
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

  await options.bringToFront();
  await options.locator("#ui-language").selectOption("en");
  await expect(options.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(
    options.getByRole("heading", { name: "Writing preferences" }),
  ).toBeVisible();
  await page.bringToFront();
  await expect(q).toHaveAttribute("dir", "ltr");
  await expect(q.getByRole("tab", { name: "Suggestions" })).toBeVisible();
  pass("switching back to English updates open pages and the assistant live");

  assert.deepEqual(errors, []);
  pass("no browser errors");
  console.log(`\n${checks} Persian interface checks passed (${browser}).`);
} finally {
  await context.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(profile, { recursive: true, force: true });
}
