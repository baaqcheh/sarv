import { chromium } from "playwright";
import { expect } from "playwright/test";
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { startWebServer } from "../scripts/serve-web.mjs";

// The static website (app/web, from `npm run build:web`) as GitHub Pages
// serves it: under a path prefix, no server, no sign-in, AI with the
// visitor's own key. Every provider and Hugging Face is stubbed: nothing
// leaves this machine. SARV_WEB_SHOTS=<dir> saves screenshots.
const PREFIX = "/sarv/";
const KEY = "sk-ant-test-0000";
const REPLY = "این متن بازنویسی‌شده است.";
const shots = process.env.SARV_WEB_SHOTS;
if (shots) await mkdir(shots, { recursive: true });
const shot = (page, name) =>
  shots ? page.screenshot({ path: path.join(shots, `${name}.png`) }) : null;

const server = await startWebServer({ prefix: PREFIX });
const origin = `http://127.0.0.1:${server.address().port}`;
const base = origin + PREFIX;

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  acceptDownloads: true,
});
context.setDefaultTimeout(20000);

// Every request: the site's own files under the prefix, or a host this test
// stubs. Nothing else.
const STUBBED = new Set([
  "api.anthropic.com",
  "huggingface.co",
  "api.ganjoor.net",
  "sarv-shared-ai.timeis.workers.dev",
]);
const requests = [];
const strays = [];
context.on("request", (request) => {
  const url = new URL(request.url());
  requests.push(url.href);
  if (url.protocol === "data:" || url.protocol === "blob:") return;
  if (url.origin === origin) {
    if (!url.pathname.startsWith(PREFIX)) strays.push(url.href);
  } else if (!STUBBED.has(url.hostname)) strays.push(url.href);
});
const errors = [];
const watch = (page) => {
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    // The speech model download is aborted on purpose.
    const where = message.location()?.url ?? "";
    if (/huggingface\.co|hf\.co/.test(text + where)) return;
    errors.push(`console: ${text} (${where})`);
  });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
};
// Every file of the site itself loads (login.html is fetched on purpose).
context.on("response", (response) => {
  const url = new URL(response.url());
  if (url.origin !== origin || url.pathname === PREFIX + "login.html") return;
  if (response.status() >= 400)
    errors.push(`${response.status()} ${url.pathname}`);
});
await context.addInitScript(() => {
  window.__csp = [];
  document.addEventListener("securitypolicyviolation", (event) =>
    window.__csp.push(`${event.violatedDirective} ${event.blockedURI}`),
  );
});
const cspViolations = async (page) => page.evaluate(() => window.__csp);

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
};
const anthropicCalls = [];
await context.route("https://api.anthropic.com/**", async (route) => {
  const request = route.request();
  if (request.method() === "OPTIONS")
    return route.fulfill({ status: 204, headers: cors });
  anthropicCalls.push({
    url: request.url(),
    headers: await request.allHeaders(),
    body: request.postDataJSON(),
  });
  await route.fulfill({
    status: 200,
    headers: { ...cors, "content-type": "application/json" },
    body: JSON.stringify({
      id: "msg_test",
      type: "message",
      role: "assistant",
      model: "claude-haiku-5-5",
      content: [{ type: "text", text: REPLY }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 10 },
    }),
  });
});
const modelRequests = [];
await context.route(
  /^https:\/\/([a-z0-9-]+\.)*(huggingface\.co|hf\.co)\//,
  (route) => {
    modelRequests.push(route.request().url());
    return route.abort();
  },
);
await context.route("https://api.ganjoor.net/**", (route) => route.abort());
// baaqcheh's shared Claude (only in build:baaqcheh): never the real Worker.
const sharedCalls = [];
await context.route("https://sarv-shared-ai.timeis.workers.dev/**", (route) => {
  sharedCalls.push(route.request().url());
  return route.fulfill({
    status: 200,
    contentType: "application/json",
    headers: { "access-control-allow-origin": origin },
    body: JSON.stringify({
      remaining: 300,
      limit: 300,
      clientRemaining: 20,
      clientLimit: 20,
      resetAt: "2099-01-01T00:00:00.000Z",
    }),
  });
});

let checks = 0;
const pass = (name) => {
  console.log("PASS", name);
  checks++;
};
const editorText = (page) => page.locator(".editor").innerText();
const closeSheet = (page) =>
  page.locator('.sheet-head button[aria-label="بستن"]').click();
const keyStores = (page) =>
  page.evaluate(() => ({
    session: sessionStorage.getItem("sarv.aiKey.anthropic"),
    local: localStorage.getItem("sarv.aiKey.anthropic"),
  }));
/** Every localStorage value except the key's own entry. */
const otherStorage = (page) =>
  page.evaluate(() =>
    Object.keys(localStorage)
      .filter((name) => !name.startsWith("sarv.aiKey."))
      .map((name) => `${name}=${localStorage.getItem(name)}`)
      .join("\n"),
  );

try {
  const page = await context.newPage();
  watch(page);

  // Landing page under the prefix.
  const landing = await page.goto(base);
  assert.equal(landing.status(), 200);
  await expect(page).toHaveTitle("سرو");
  const start = page.getByRole("link", { name: "شروع نوشتن" });
  await expect(start).toHaveAttribute("href", "write.html");
  await shot(page, "landing");
  assert.equal((await page.request.get(base + "login.html")).status(), 404);
  // Every relative link and the manifest's files resolve under the prefix.
  const links = await page.evaluate(() =>
    [...document.querySelectorAll("a[href], link[href], img[src]")]
      .map((node) => node.href || node.src)
      .filter((href) => href.startsWith(location.origin)),
  );
  const manifestUrl = new URL("manifest.webmanifest", base).href;
  const manifest = await (await page.request.get(manifestUrl)).json();
  // The one link out of the prefix goes up to the baaqcheh home page.
  const home = new URL("../", base).href;
  assert.ok(links.includes(home), "no link to the baaqcheh home page");
  for (const href of [
    ...links.filter((href) => href !== home),
    manifestUrl,
    new URL(manifest.start_url, manifestUrl).href,
    ...(manifest.icons ?? []).map(
      (icon) => new URL(icon.src, manifestUrl).href,
    ),
  ]) {
    assert.ok(href.startsWith(base), `outside the prefix: ${href}`);
    assert.equal((await page.request.get(href)).status(), 200, href);
  }
  pass("landing page under the prefix, no login page");

  // The editor, with no sign-in.
  await start.click();
  await expect(page).toHaveURL(base + "write.html");
  const editor = page.locator(".editor");
  await editor.waitFor();
  assert.equal(await page.locator(".login, form[action]").count(), 0);
  pass("editor opens with no sign-in");

  // The checker: a sure typo is fixed as you type, a doubtful one is a card.
  await editor.click();
  await page.keyboard.type("ابنکه گفتی درست است. من دیروز به بازارر رفتم. ");
  await expect(page.locator(".card").first()).toBeVisible({ timeout: 30000 });
  await expect
    .poll(() => editorText(page), { timeout: 30000 })
    .toContain("اینکه گفتی");
  assert.ok(
    await page.locator(".card", { hasText: "بازارر" }).count(),
    "a card for بازارر",
  );
  await shot(page, "editor-card");
  pass("checker: card shown and sure typo fixed");

  // Rewrite with no key: the explanation and the settings button.
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.getByRole("button", { name: "بازنویسی و ترجمه" }).click();
  const sheet = page.locator(".sheet");
  // A build with baaqcheh's shared Claude (build:baaqcheh) explains that
  // first and offers the person's own key; a plain build asks for a key.
  const note = sheet.locator(".note").first();
  await expect(note).toBeVisible();
  const shared = (await note.textContent()).includes("سقف روزانه");
  if (shared) {
    await expect(note).toContainText("Anthropic");
    await sheet.getByRole("button", { name: "کلید خودم را می‌گذارم" }).click();
  } else {
    await expect(note).toContainText("کلید API خودتان");
    await sheet.getByRole("button", { name: "تنظیم هوش مصنوعی" }).click();
  }
  await expect(page.locator("#ai-settings")).toBeVisible();
  assert.equal(await sheet.locator("h3", { hasText: "حساب" }).count(), 0);
  pass("rewrite without a key explains and opens the AI settings");

  // Anthropic with a fake key: this tab only, never in settings.
  await page.locator("#ai-provider").selectOption("anthropic");
  const keyField = sheet.locator('input[type="password"]');
  await keyField.fill(KEY);
  await keyField.press("Tab");
  await expect(sheet).toContainText("کلید ذخیره شد.");
  assert.deepEqual(await keyStores(page), { session: KEY, local: null });
  assert.equal(await keyField.inputValue(), "");
  const other = await otherStorage(page);
  assert.ok(!other.includes(KEY), "key outside sarv.aiKey.*");
  assert.ok(/anthropic/.test(other), "provider choice saved in settings");
  await shot(page, "settings-ai");
  pass("key kept in sessionStorage only, not in settings");

  // Backup has the documents, not the key.
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    sheet.getByRole("button", { name: "پشتیبان از همهٔ نوشته‌ها" }).click(),
  ]);
  const backup = await readFile(await download.path(), "utf8");
  assert.ok(backup.includes("بازار"), "backup holds the document");
  assert.ok(!backup.includes(KEY), "backup holds the key");
  pass("backup without the key");
  await closeSheet(page);

  // Rewrite through the stubbed Anthropic API.
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.getByRole("button", { name: "بازنویسی و ترجمه" }).click();
  await sheet.getByRole("button", { name: "رسمی و کتابی" }).click();
  const result = sheet.locator(".result");
  await expect(result).toHaveText(REPLY);
  await expect(sheet).toContainText("با کلید خودتان");
  assert.equal(anthropicCalls.length, 1);
  const call = anthropicCalls[0];
  assert.equal(new URL(call.url).pathname, "/v1/messages");
  // The Anthropic SDK in package-lock (1.1.0) sends an API key as
  // `Authorization: Bearer`, not `x-api-key`. api.anthropic.com's CORS
  // preflight allows `authorization` (checked by hand, no key sent).
  assert.equal(call.headers["authorization"], `Bearer ${KEY}`);
  assert.equal(call.headers["x-api-key"], undefined);
  assert.equal(
    call.headers["anthropic-dangerous-direct-browser-access"],
    "true",
  );
  assert.equal(call.body.model, "claude-haiku-5-5");
  assert.ok(
    JSON.stringify(call.body).includes("بازارر") ||
      JSON.stringify(call.body).includes("بازار"),
  );
  await shot(page, "rewrite-result");
  await sheet.getByRole("button", { name: "جایگزین کن" }).click();
  await expect(sheet).toBeHidden();
  await expect.poll(() => editorText(page)).toContain(REPLY);
  assert.ok(!(await editorText(page)).includes("دیروز"));
  pass("rewrite with the visitor's key replaces the text");

  // Dictation: the model comes from Hugging Face (aborted here).
  await page.getByRole("button", { name: "نوشتن با صدا" }).click();
  await expect(sheet).toContainText("Hugging Face");
  await sheet.getByRole("button", { name: /دانلود مدل/ }).click();
  await expect(sheet).toContainText("دانلود کامل نشد");
  assert.ok(modelRequests.length, "a model request was made");
  for (const url of modelRequests)
    assert.match(new URL(url).hostname, /(^|\.)huggingface\.co$/);
  pass("speech model requested from huggingface.co");
  await closeSheet(page);

  // Reload: the document is still there, the key still in this tab.
  await page.waitForTimeout(1500);
  await page.reload();
  await editor.waitFor();
  await expect.poll(() => editorText(page)).toContain(REPLY);
  assert.deepEqual(await keyStores(page), { session: KEY, local: null });
  pass("documents persist across a reload");

  // «کلید را روی این دستگاه نگه دار» moves the key; «پاک کردن کلید» removes it.
  await page.getByRole("button", { name: "تنظیمات" }).click();
  const remember = sheet
    .locator("label.checks", { hasText: "روی این دستگاه" })
    .locator("input");
  await remember.check();
  assert.deepEqual(await keyStores(page), { session: null, local: KEY });
  await sheet.getByRole("button", { name: "پاک کردن کلید" }).click();
  await expect(sheet).toContainText("هنوز کلیدی نگذاشته‌اید.");
  assert.deepEqual(await keyStores(page), { session: null, local: null });
  pass("remember moves the key to localStorage; clearing removes it");
  await closeSheet(page);

  // Without a key again, rewrite explains instead of sending.
  await editor.click();
  await page.getByRole("button", { name: "بازنویسی و ترجمه" }).click();
  await expect(
    sheet.getByRole("button", {
      name: shared ? "کلید خودم را می‌گذارم" : "تنظیم هوش مصنوعی",
    }),
  ).toBeVisible();
  assert.equal(anthropicCalls.length, 1);
  await closeSheet(page);
  pass("after clearing, rewrite asks for a key again");

  assert.deepEqual(await cspViolations(page), []);
  await page.close();

  // A phone: no sideways scrolling on either page.
  const phone = await context.newPage();
  watch(phone);
  await phone.setViewportSize({ width: 390, height: 844 });
  const overflow = () =>
    phone.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
  await phone.goto(base);
  await expect(phone.getByRole("link", { name: "شروع نوشتن" })).toBeVisible();
  assert.ok((await overflow()) <= 0, "landing scrolls sideways");
  await shot(phone, "mobile-landing");
  await phone.goto(base + "write.html");
  await phone.locator(".editor").waitFor();
  assert.ok((await overflow()) <= 0, "editor scrolls sideways");
  await shot(phone, "mobile-editor");
  assert.deepEqual(await cspViolations(phone), []);
  pass("phone layout without sideways scrolling");

  assert.deepEqual(strays, [], "requests outside the site and the stubs");
  assert.deepEqual(errors, []);
  pass("no stray requests, console errors or policy violations");
  console.log(`${checks} checks passed`);
} catch (error) {
  console.error("errors:", errors);
  console.error("strays:", strays);
  throw error;
} finally {
  await browser.close();
  server.close();
}
