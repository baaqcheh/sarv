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

  // Nothing to suggest yet: the panel is a slim strip beside the page.
  await expect(page.locator("#app")).toHaveClass(/panel-quiet/);
  await expect(page.locator(".panel-strip")).toBeVisible();
  const panelWidth = async () =>
    (await page.locator(".panel").boundingBox()).width;
  await expect.poll(panelWidth).toBeLessThan(80);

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
  // With cards, the panel opens out again once typing pauses; there is no
  // filter for a kind no rule finds, nor for kinds with nothing found.
  await expect(page.locator("#app")).not.toHaveClass(/panel-quiet/);
  await expect.poll(panelWidth).toBeGreaterThan(250);
  assert.equal(
    await page.locator(".panel .tabs button", { hasText: "گیرایی" }).count(),
    0,
  );
  pass("the panel folds when empty and opens with cards; empty filters hidden");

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
  // The reply, without the words it took out (shown struck through).
  const replyText = () =>
    result.evaluate((node) => {
      const copy = node.cloneNode(true);
      copy.querySelectorAll("del").forEach((del) => del.remove());
      return copy.textContent;
    });
  await expect.poll(replyText).toBe(REPLY);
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
  // AI's text carries the authorship mark (softer ink), naming who wrote it.
  await expect(page.locator(".editor .ai-text")).toHaveText(REPLY);
  await expect(page.locator(".editor .ai-text")).toHaveAttribute(
    "data-ai",
    /Anthropic/,
  );
  pass("rewrite with the visitor's key replaces the text, marked as AI's");

  // The selection bar: up once a selection settles, gone when it collapses,
  // and a tone sends one request through the same sheet.
  const bar = page.locator(".selection-bar");
  await editor.click();
  await expect(bar).toBeHidden();
  await page.keyboard.press("ControlOrMeta+a");
  await expect(bar).toBeVisible();
  const barBox = await bar.boundingBox();
  const textBox = await editor.boundingBox();
  assert.ok(
    barBox.y + barBox.height <= textBox.y + 4,
    "the bar sits above the selected text",
  );
  await page.keyboard.press("ArrowLeft");
  await expect(bar).toBeHidden();
  await page.keyboard.press("ControlOrMeta+a");
  await expect(bar).toBeVisible();
  await bar.getByRole("button", { name: "رسمی و کتابی" }).click();
  await expect(sheet).toBeVisible();
  await expect(bar).toBeHidden();
  await expect(
    sheet.getByRole("button", { name: "رسمی و کتابی" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect.poll(replyText).toBe(REPLY);
  assert.equal(anthropicCalls.length, 2);
  assert.ok(JSON.stringify(anthropicCalls[1].body).includes(REPLY));
  await shot(page, "selection-bar-rewrite");
  await closeSheet(page);
  await expect.poll(() => editorText(page)).toContain(REPLY);
  pass("selection bar shows, hides and sends one rewrite through the sheet");

  // Settings apply as they are chosen, and the view menu has the same.
  await page.getByRole("button", { name: "تنظیمات" }).click();
  await sheet.getByRole("button", { name: "تیره" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await sheet.getByRole("button", { name: /^وزیرمتن/ }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.documentElement.style.getPropertyValue("--font"),
      ),
    )
    .toContain("Vazirmatn");
  await sheet.getByRole("button", { name: "صدا", exact: true }).click();
  await expect(
    sheet.getByRole("button", { name: "صدا", exact: true }),
  ).toHaveAttribute("aria-current", "true");
  await shot(page, "settings-quick");
  await closeSheet(page);
  await page.getByRole("button", { name: "نمایش", exact: true }).click();
  const viewMenu = page.locator(".view-menu");
  await expect(
    viewMenu.getByRole("button", { name: "تیره" }),
  ).toHaveAttribute("aria-pressed", "true");
  await viewMenu.getByRole("button", { name: "همهٔ تنظیمات" }).click();
  await expect(viewMenu).toBeHidden();
  await expect(sheet).toBeVisible();
  await closeSheet(page);
  pass("settings apply at once; theme and typeface in the view menu too");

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
  // Who wrote what is saved with the document.
  await expect(page.locator(".editor .ai-text")).toHaveText(REPLY);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  pass("documents persist across a reload, authorship and settings too");
  // Back to the usual look for what follows.
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("sarv.settings"));
    localStorage.setItem(
      "sarv.settings",
      JSON.stringify({ ...saved, theme: "system", font: "estedad" }),
    );
  });
  await page.reload();
  await editor.waitFor();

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
  assert.equal(anthropicCalls.length, 2);
  await closeSheet(page);
  pass("after clearing, rewrite asks for a key again");

  // iA-style writing. Last on this page: these change the document.
  // A letter typed inside AI's text is the writer's.
  const aiText = page.locator(".editor .ai-text").first();
  const box = await aiText.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.type("ژ");
  const authorship = await page.evaluate(() => ({
    ai: [...document.querySelectorAll(".editor .ai-text")]
      .map((node) => node.textContent)
      .join(""),
    text: document.querySelector(".editor").textContent,
  }));
  assert.ok(authorship.text.includes("ژ"), "the letter was typed");
  assert.ok(!authorship.ai.includes("ژ"), "a typed letter is not AI's");
  assert.ok(authorship.ai.length > 10, "the rest stays AI's");
  pass("typing inside AI text makes that letter the writer's");

  // «## » makes a heading, with its mark hanging beside it.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("ControlOrMeta+ArrowDown");
  await page.keyboard.press("Enter");
  await page.keyboard.type("## عنوان تازه");
  const heading = page.locator(".editor h2", { hasText: "عنوان تازه" });
  await expect(heading).toBeVisible();
  // The mark is the heading's own attribute, drawn by CSS: no widget where
  // its text starts (see the IME check below).
  await expect(heading).toHaveAttribute("data-md", "##");
  const hang = await heading.evaluate((node) => {
    const style = getComputedStyle(node, "::before");
    return {
      content: style.content,
      whiteSpace: style.whiteSpace,
      display: style.display,
    };
  });
  assert.equal(hang.content, '"##"');
  assert.equal(hang.whiteSpace, "nowrap");
  assert.notEqual(hang.display, "none");
  assert.equal(await heading.locator("[contenteditable=false]").count(), 0);
  pass("typing ## makes a heading with a visible hanging mark");

  // A phone keyboard composes each word (IME): at the start of a new
  // heading or list item, all of it must land, not only its first letter.
  const cdp = await page.context().newCDPSession(page);
  const compose = async (word) => {
    for (let i = 1; i <= word.length; i++)
      await cdp.send("Input.imeSetComposition", {
        text: word.slice(0, i),
        selectionStart: i,
        selectionEnd: i,
      });
    await cdp.send("Input.insertText", { text: word });
  };
  await page.keyboard.press("Enter");
  await page.keyboard.type("## ");
  await compose("سلام");
  await expect(page.locator(".editor h2").last()).toHaveText("سلام");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- ");
  await compose("یک");
  await expect(page.locator(".editor li").last()).toHaveText("یک");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await cdp.detach();
  pass("a composed word at the start of a heading or list item lands whole");

  // The quiet footer: words, reading time and the writer's own share.
  const footer = page.locator(".write-footer");
  await expect(footer).toContainText("واژه");
  await expect(footer).toContainText("نوشتهٔ خودتان");
  pass("footer shows the word count and own share");

  // Focus mode from the view menu: only the page; Escape leaves it.
  await page.getByRole("button", { name: "نمایش", exact: true }).click();
  await page
    .locator(".view-menu")
    .getByRole("button", { name: "جمله" })
    .click();
  const app = page.locator("#app");
  await expect(app).toHaveClass(/focusing/);
  await expect(editor).toHaveClass(/focus-sentence/);
  await expect(page.locator(".panel")).toBeHidden();
  await expect(page.locator(".sidebar")).toBeHidden();
  await expect(page.locator(".format-bar")).toBeHidden();
  await shot(page, "focus-sentence");
  await page.keyboard.press("Escape");
  await expect(app).not.toHaveClass(/focusing/);
  await expect(editor).not.toHaveClass(/focus-sentence/);
  await expect(page.locator(".panel")).toBeVisible();
  pass("focus mode hides the side panels; Escape leaves it");

  // Typewriter scrolling from the view menu: on pads the page, off undoes it.
  const viewButton = page.getByRole("button", { name: "نمایش", exact: true });
  const typewriter = page
    .locator(".view-menu label", { hasText: "ماشین تحریر" })
    .locator("input");
  const pagePadding = () =>
    page.locator(".page").evaluate((node) => node.style.paddingBottom);
  await viewButton.click();
  await typewriter.check();
  await expect.poll(pagePadding).not.toBe("");
  await page.keyboard.press("Escape");
  await viewButton.click();
  await expect(typewriter).toBeChecked();
  await typewriter.uncheck();
  await expect.poll(pagePadding).toBe("");
  await page.keyboard.press("Escape");
  await expect(page.locator(".view-menu")).toBeHidden();
  pass("typewriter scrolling turns on and off from the view menu");

  // The PDF preview: the text on pages beside the editor, page settings
  // that change the pages, and the same text ready for the print dialog.
  await page.getByRole("button", { name: "پیش‌نمایش PDF" }).first().click();
  const preview = page.locator(".preview");
  await expect(preview).toBeVisible();
  await expect(preview.locator(".pv-slot").first()).toBeVisible();
  const firstBlock = (
    await page.locator(".editor > *").first().textContent()
  ).trim();
  await expect(preview.locator(".pv-sheet .pv-doc").first()).toContainText(
    firstBlock,
  );
  const pagesAt = async () => preview.locator(".pv-slot").count();
  const a4 = await pagesAt();
  await preview.getByRole("button", { name: "صفحه", exact: true }).click();
  await preview.getByRole("button", { name: "A5" }).click();
  await expect.poll(pagesAt).toBeGreaterThanOrEqual(a4);
  await preview.getByRole("button", { name: "A4" }).click();
  await page.evaluate(() => dispatchEvent(new Event("beforeprint")));
  await expect(page.locator("#print-root .pv-doc")).toContainText(firstBlock);
  assert.match(
    await page.locator("#print-page").textContent(),
    /size:210mm 297mm/,
  );
  await shot(page, "preview");
  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();
  pass("PDF preview shows pages, takes page settings and prepares the print");

  // A Markdown file opens as a new, formatted document.
  await page.locator(".sidebar-head input[type=file]").setInputFiles({
    name: "یادداشت.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# عنوان فایل\n\n- یک\n- دو\n"),
  });
  await expect(page.locator(".editor h1")).toHaveText(/عنوان فایل/);
  await expect(page.locator(".editor li")).toHaveCount(2);
  await expect(page.locator(".doc-title")).toHaveText("عنوان فایل");
  pass("a Markdown file opens as a new document");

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
