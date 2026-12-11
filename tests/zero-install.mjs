import { chromium } from "playwright";
import { expect } from "playwright/test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { startServer } from "../scripts/serve.mjs";

// No helper installation, no Java/LanguageTool, no user account or AI calls.
const profile = await mkdtemp(path.join(tmpdir(), "dast-zero-install-"));
const server = await startServer(0);
const extension = path.resolve(process.env.DAST_EXTENSION_PATH || "dist");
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
  viewport: { width: 1280, height: 950 },
});
context.setDefaultTimeout(30000);
const requests = [],
  errors = [],
  timings = [];
context.on("request", (r) => {
  if (/^https?:/.test(r.url())) requests.push(r.url());
});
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
  await worker.evaluate(() => {
    globalThis.__nativeCalls = 0;
    chrome.runtime.connectNative = () => {
      globalThis.__nativeCalls++;
      throw new Error("No native host in a fresh install");
    };
  });
  const page = context.pages()[0] || (await context.newPage());
  if (browser === "helium") await page.waitForTimeout(2000);
  const base = `http://127.0.0.1:${server.address().port}/`;
  try {
    await page.goto(base);
  } catch (e) {
    if (
      browser !== "helium" ||
      !/ERR_ABORTED|interrupted.*about:blank/.test(String(e))
    )
      throw e;
    await page.waitForTimeout(1000);
    await page.goto(base);
  }
  const options = await context.newPage();
  await options.goto(`chrome-extension://${id}/options.html`);
  await page.bringToFront();
  const editor = page.getByRole("textbox", {
    name: "ویرایشگر نوشتن",
    exact: true,
  });
  const q = page.locator("dast-assistant");
  await editor.fill("من دیروز به بازارر رفتم.");
  await expect(q.locator(".underline").first()).toBeVisible();
  await expect(q).toHaveAttribute("dir", "rtl");
  pass(
    "Persian checking works immediately in a fresh extension profile, with a Persian interface",
  );
  const tabId = await worker.evaluate(
    async () =>
      (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id,
  );
  const state = () =>
    options.evaluate(
      (id) => chrome.runtime.sendMessage({ type: "GET_STATE", tabId: id }),
      tabId,
    );
  // Browser is now offline and all HTTP requests, including loopback, count.
  const initialRequests = requests.length;
  await context.setOffline(true);
  // Dast is Persian-only: every text is checked by the Persian checker.
  const update = async (text, language = "fa") => {
    const before = (await state())?.version ?? 0;
    const start = performance.now();
    await editor.fill(text);
    await expect
      .poll(
        async () => {
          const s = await state();
          return s?.version > before && !s.checking && s.language === language
            ? s
            : null;
        },
        { timeout: 30000, intervals: [50] },
      )
      .toBeTruthy();
    const s = await state();
    assert(!s.checkError, JSON.stringify(s));
    timings.push({
      length: text.length,
      ms: Math.round(performance.now() - start),
    });
    return s;
  };
  const ZWNJ = "\u200c";
  let s = await update("من دیروز به بازارر رفتم و کتاب ها را خریدم.", "fa");
  assert(
    s.issues.some(
      (i) => i.original === "بازارر" && i.replacements[0] === "بازار",
    ),
    JSON.stringify(s),
  );
  assert(
    s.issues.some(
      (i) => i.original === "کتاب ها" && i.replacements[0] === `کتاب${ZWNJ}ها`,
    ),
    JSON.stringify(s),
  );
  assert(await worker.evaluate(() => chrome.offscreen.hasDocument()));
  pass(
    "Persian spelling and half-space rules initialize offline from packaged assets, with no native software",
  );
  // Highlights in a right-to-left field sit on the words, starting at the right edge.
  await editor.evaluate((node) => (node.dir = "rtl"));
  s = await update("بازارر خوب است.", "fa");
  const issue = s.issues.find((i) => i.original === "بازارر");
  const underline = q.getByRole("button", {
    name: `${issue.shortMessage}: ${issue.original}`,
    exact: true,
  });
  await expect(underline).toBeVisible();
  const [line, field] = await Promise.all([
    underline.boundingBox(),
    editor.boundingBox(),
  ]);
  assert(
    field.x + field.width - (line.x + line.width) < 40,
    JSON.stringify({ line, field }),
  );
  await underline.click();
  await q.getByRole("button", { name: "پذیرفتن پیشنهاد", exact: true }).click();
  assert.equal(await editor.inputValue(), "بازار خوب است.");
  await q
    .getByRole("button", { name: "واگرد آخرین اصلاح", exact: true })
    .click();
  assert.equal(await editor.inputValue(), "بازارر خوب است.");
  await editor.focus();
  await page.keyboard.press("End");
  await page.keyboard.press("Backspace");
  assert.equal(await editor.inputValue(), "بازارر خوب است");
  pass(
    "right-to-left highlights align with Persian words, corrections replace the exact span and Undo works",
  );
  await editor.evaluate((node) => (node.dir = ""));
  s = await update("اين كتاب خيلي خوب است ?", "fa");
  assert.deepEqual(
    s.issues
      .filter((i) => i.ruleId === "fa-arabic-letters")
      .map((i) => i.replacements[0]),
    ["این", "کتاب", "خیلی"],
  );
  assert(
    s.issues.some((i) => i.replacements.includes("؟")),
    JSON.stringify(s),
  );
  pass("Arabic letters and Latin punctuation in Persian text are corrected");
  s = await update("😀 من می خواهم بروم.", "fa");
  assert.equal(
    s.issues.find((i) => i.ruleId === "fa-zwnj-mi").offset,
    "😀 من ".length,
  );
  pass("actual browser ranges remain exact after emoji in Persian text");
  assert.deepEqual(
    (await update(`ما فردا در تهران همدیگر را می${ZWNJ}بینیم.`, "fa")).issues,
    [],
  );
  s = await update("We need neseccary changes.", "fa");
  assert.deepEqual(s.issues, [], JSON.stringify(s.issues));
  pass(
    "a purely English sentence is not checked as English and gets no issues",
  );
  const pairs = (issues) => issues.map((i) => [i.original, i.replacements[0]]);
  const mixed = ["من نمیتونم login شم", `من نمیتونم لاگ${ZWNJ}این شم`];
  for (const text of mixed) {
    s = await update(text, "fa");
    assert.deepEqual(
      pairs(s.issues),
      [["نمیتونم", `نمی${ZWNJ}تونم`]],
      JSON.stringify(s.issues),
    );
  }
  await options.locator("#persian-register").selectOption("formal");
  for (const text of mixed) {
    s = await update(text + " ", "fa");
    assert.deepEqual(
      pairs(s.issues),
      [
        ["نمیتونم", `نمی${ZWNJ}توانم`],
        ["شم", "شوم"],
      ],
      JSON.stringify(s.issues),
    );
  }
  await options.locator("#persian-register").selectOption("auto");
  pass(
    "Latin words like login and Persian-letter loanwords like لاگ‌این are left alone; only real mistakes are flagged, in Automatic and Formal styles",
  );
  const casualText = `می${ZWNJ}خوام فردا برم خونه.`;
  assert.deepEqual((await update(casualText, "fa")).issues, []);
  await options.locator("#persian-register").selectOption("formal");
  s = await update(casualText + " ", "fa");
  assert.deepEqual(
    s.issues.map((i) => [i.original, i.replacements[0]]),
    [
      [`می${ZWNJ}خوام`, `می${ZWNJ}خواهم`],
      ["خونه", "خانه"],
    ],
    JSON.stringify(s.issues),
  );
  await options.locator("#persian-register").selectOption("auto");
  pass(
    "casual Persian is accepted automatically and the Formal writing style suggests formal words",
  );
  await options.evaluate(async () => {
    const { settings } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({
      settings: { ...settings, dictionary: ["بازارر"] },
    });
  });
  assert.deepEqual((await update("بازارر خوب است.", "fa")).issues, []);
  pass("the bundled checker honors the user's personal dictionary");
  await options.evaluate(async () => {
    const { settings } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({
      settings: { ...settings, dictionary: [] },
    });
  });
  // A discarded offscreen document must recreate cleanly on concurrent requests.
  await worker.evaluate(() => chrome.offscreen.closeDocument());
  const concurrent = await options.evaluate(async () =>
    Promise.all([
      chrome.runtime.sendMessage({
        type: "CHECK_TEXT",
        text: "بازارر خوب است.",
      }),
      chrome.runtime.sendMessage({
        type: "CHECK_TEXT",
        text: "او نمی داند.",
      }),
      chrome.runtime.sendMessage({
        type: "CHECK_TEXT",
        text: "من نمیتونم login شم",
      }),
    ]),
  );
  assert(
    concurrent.every((r) => r.ok),
    JSON.stringify(concurrent),
  );
  assert(concurrent[0].issues.some((i) => i.replacements[0] === "بازار"));
  assert(
    concurrent[1].issues.some((i) => i.replacements[0] === `نمی${ZWNJ}داند`),
  );
  assert.deepEqual(
    concurrent[2].issues.map((i) => i.replacements[0]),
    [`نمی${ZWNJ}تونم`],
    JSON.stringify(concurrent[2]),
  );
  pass(
    "offscreen restart and concurrent Persian checks work without duplicate initialization",
  );
  const help = await context.newPage();
  await help.goto(`chrome-extension://${id}/help.html`);
  await expect(
    help.getByRole("heading", { name: "نصب کنید. بنویسید." }),
  ).toBeVisible();
  assert(!(await help.locator("#ai").evaluate((n) => n.open)));
  assert(
    !/brew|Node\.js|install languagetool|install-languages/.test(
      await help.locator("body").innerText(),
    ),
  );
  assert.equal(await help.locator("#german-command").count(), 0);
  await help.evaluate(() =>
    Object.defineProperty(navigator, "platform", { get: () => "Win32" }),
  );
  await help.reload();
  await expect(
    help.getByRole("heading", { name: "غلط‌یاب شما از پیش آماده است." }),
  ).toBeVisible();
  pass(
    "default help confirms checking is ready and keeps optional AI installation out of the grammar setup",
  );
  assert.equal(await worker.evaluate(() => globalThis.__nativeCalls), 0);
  assert.deepEqual(requests.slice(initialRequests), []);
  assert.deepEqual(errors, []);
  pass(
    "zero native-host calls, zero network requests and zero browser errors during offline checking",
  );
  await mkdir("artifacts", { recursive: true });
  await writeFile(
    `artifacts/zero-install-${browser}.json`,
    JSON.stringify(
      { checks, timings, network: requests.slice(initialRequests), errors },
      null,
      2,
    ),
  );
  console.log(`\n${checks} zero-install checks passed (${browser}).`);
} finally {
  await context.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(profile, { recursive: true, force: true });
}
