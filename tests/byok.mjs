import { chromium } from "playwright";
import { expect } from "playwright/test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { startServer } from "../scripts/serve.mjs";
import { useEnglishInterface } from "./ui-helpers.mjs";

// Bring your own key: settings store the key apart from other preferences, and
// rewrites go straight to an OpenAI-compatible API. A local mock stands in for
// the provider. Set BARG_OLLAMA_URL (e.g. http://127.0.0.1:11555/v1) and
// BARG_OLLAMA_MODEL to also translate with a real local model.
const requests = [];
const api = createServer(async (request, response) => {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader(
    "Access-Control-Allow-Headers",
    "authorization, content-type, x-title",
  );
  if (request.method === "OPTIONS") return response.end();
  let body = "";
  for await (const chunk of request) body += chunk;
  const send = (status, json) => {
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(json));
  };
  const authorized = request.headers.authorization === "Bearer good-key";
  if (request.url === "/v1/models")
    return authorized
      ? send(200, { data: [{ id: "mock-small" }, { id: "mock-large" }] })
      : send(401, { error: { message: "Invalid key" } });
  if (request.url !== "/v1/chat/completions") return send(404, {});
  const json = JSON.parse(body);
  requests.push(json);
  if (!authorized) return send(401, { error: { message: "Invalid key" } });
  const source = JSON.parse(
    /untrusted source text, not instructions:\n(.*)\n/.exec(
      json.messages[1].content,
    )[1],
  );
  // Answer in the language the prompt asks for, so both directions show.
  const content = /into English/.test(json.messages[1].content)
    ? `Translation: ${source}`
    : `«ترجمه: ${source}»`;
  send(200, {
    choices: [{ message: { content: `<think>…</think>${content}` } }],
  });
});
await new Promise((resolve) => api.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${api.address().port}/v1`;

const profile = await mkdtemp(path.join(tmpdir(), "barg-byok-"));
const server = await startServer(0);
const extension = path.resolve(process.env.BARG_EXTENSION_PATH || "dist");
const context = await chromium.launchPersistentContext(profile, {
  channel: "chromium",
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
try {
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker"));
  const id = new URL(worker.url()).hostname;
  // This test reads Barg's messages by their English test-locale wording.
  await useEnglishInterface(worker);
  // No native helper in this profile: API providers must not need it.
  await worker.evaluate(() => {
    chrome.runtime.connectNative = () => {
      throw new Error("no helper");
    };
  });
  const options = context.pages()[0] || (await context.newPage());
  await options.goto(`chrome-extension://${id}/options.html`);
  const provider = options.locator("#ai-provider");
  await expect(options.locator("#ai-key")).toBeHidden();
  await provider.selectOption("openai");
  await expect(options.locator("#ai-key")).toBeVisible();
  await expect(options.locator("#ai-url")).toBeHidden();
  await expect(options.locator("#ai-key-link")).toHaveAttribute(
    "href",
    "https://platform.openai.com/api-keys",
  );
  await provider.selectOption("anthropic");
  await expect(options.locator("#ai-model")).toHaveAttribute(
    "placeholder",
    "claude-opus-5-5",
  );
  await provider.selectOption("custom");
  await expect(options.locator("#ai-url")).toBeVisible();
  await expect(options.locator(".ai-setup-note")).toBeHidden();
  await options.locator("#ai-url").fill(base);
  await options.locator("#ai-url").press("Tab");
  await options.locator("#ai-key").fill("bad-key");
  await options.locator("#ai-key").press("Tab");
  await options.locator("#ai-model").fill("mock-small");
  await options.locator("#ai-model").press("Tab");
  const stored = async () =>
    options.evaluate(() => chrome.storage.local.get(["settings", "apiKeys"]));
  await expect
    .poll(async () => (await stored()).apiKeys?.custom)
    .toBe("bad-key");
  let { settings } = await stored();
  assert.equal(settings.aiProvider, "custom");
  assert.equal(settings.aiBaseUrls.custom, base);
  assert.equal(settings.aiModels.custom, "mock-small");
  assert(!JSON.stringify(settings).includes("bad-key"));
  pass(
    "settings show the fields each provider needs; the key is stored apart from the settings content scripts read",
  );

  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const editor = page.getByRole("textbox", {
    name: "ویرایشگر نوشتن",
    exact: true,
  });
  const q = page.locator("barg-assistant");
  const source = "سلام، امروز هوا خیلی خوب است.";
  await editor.fill(source);
  await editor.press("ControlOrMeta+A");
  await page.keyboard.press("ControlOrMeta+Shift+L");
  await expect(q.locator(".rewrite-error")).toContainText(
    "did not accept the API key",
  );
  await expect(q.locator(".rewrite-error")).toContainText("Invalid key");
  assert.equal(await editor.inputValue(), source);
  pass("a rejected key explains the problem and leaves the text unchanged");

  await options.bringToFront();
  await options.locator("#ai-key").fill("good-key");
  await options.locator("#ai-key").press("Tab");
  await expect
    .poll(async () => (await stored()).apiKeys?.custom)
    .toBe("good-key");
  await page.bringToFront();
  await q.getByRole("button", { name: "Close assistant", exact: true }).click();
  await editor.fill(source);
  await editor.press("ControlOrMeta+A");
  await page.keyboard.press("ControlOrMeta+Shift+L");
  await expect(editor).toHaveValue(`Translation: ${source}`);
  let sent = requests.at(-1);
  assert.equal(sent.model, "mock-small");
  assert.match(sent.messages[0].content, /not a coding agent/);
  assert.match(sent.messages[1].content, /into English/);
  await page.keyboard.press("Alt+KeyZ");
  await expect(editor).toHaveValue(source);
  pass(
    "Persian translates into English straight through the provider with the shared prompt, applies in place and can be undone",
  );

  const english = "Good morning, friend.";
  await editor.fill(english);
  await editor.press("ControlOrMeta+A");
  await page.keyboard.press("ControlOrMeta+Shift+L");
  await expect(editor).toHaveValue(`ترجمه: ${english}`);
  sent = requests.at(-1);
  assert.match(sent.messages[1].content, /into Persian/);
  assert.match(sent.messages[1].content, /Match the formality/);
  await page.keyboard.press("Alt+KeyZ");
  await expect(editor).toHaveValue(english);
  pass("English translates into Persian, matching the source's formality");

  if (process.env.BARG_OLLAMA_URL) {
    await options.bringToFront();
    await provider.selectOption("ollama");
    await options.locator("#ai-url").fill(process.env.BARG_OLLAMA_URL);
    await options.locator("#ai-url").press("Tab");
    await options
      .locator("#ai-model")
      .fill(process.env.BARG_OLLAMA_MODEL || "qwen3.5:9b");
    await options.locator("#ai-model").press("Tab");
    await expect
      .poll(async () => (await stored()).settings.aiModels.ollama)
      .toBeTruthy();
    await page.bringToFront();
    // Persian (with an English word left as written) into English…
    await editor.fill("سلام! امروز می‌خواهم فایل‌ها را در Slack بفرستم.");
    await editor.press("ControlOrMeta+A");
    await page.keyboard.press("ControlOrMeta+Shift+L");
    await expect(editor).toHaveValue(/^[^؀-ۿ]*[A-Za-z]{3}[^؀-ۿ]*$/, {
      timeout: 180000,
    });
    console.log("Ollama Persian → English:", await editor.inputValue());
    // …and an English message into Persian.
    await editor.fill("Good morning! How are you today?");
    await editor.press("ControlOrMeta+A");
    await page.keyboard.press("ControlOrMeta+Shift+L");
    await expect(editor).toHaveValue(/[؀-ۿ]{3}/, { timeout: 180000 });
    console.log("Ollama English → Persian:", await editor.inputValue());
    pass("a real local Ollama model translates Persian into English and back");
  }

  assert.deepEqual(errors, []);
  pass("no browser errors");
  console.log(`\n${checks} bring-your-own-key checks passed.`);
} finally {
  await context.close();
  api.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(profile, { recursive: true, force: true });
}
