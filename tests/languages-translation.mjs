import {
  openAssistant,
  translateFromPanel,
  useEnglishInterface,
} from "./ui-helpers.mjs";
import { chromium } from "playwright";
import { expect } from "playwright/test";
import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { startServer } from "../scripts/serve.mjs";
const profile = await mkdtemp(path.join(tmpdir(), "quill-languages-"));
execFileSync(
  process.execPath,
  [
    "scripts/install-native.mjs",
    "--browser-root",
    profile,
    "--install-dir",
    path.join(profile, "bridge"),
  ],
  { stdio: "pipe" },
);
const server = await startServer(0);
const browser = process.env.BARG_BROWSER === "helium" ? "helium" : "chromium";
const ext = path.resolve("dist");
const context = await chromium.launchPersistentContext(profile, {
  ...(browser === "helium"
    ? { executablePath: "/Applications/Helium.app/Contents/MacOS/Helium" }
    : { channel: "chromium" }),
  headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  viewport: { width: 1440, height: 1000 },
});
context.setDefaultTimeout(20000);
const errors = [],
  external = [];
context.on("weberror", (e) => errors.push(e.error().message));
context.on("request", (r) => {
  if (/^https?:/.test(r.url()) && new URL(r.url()).hostname !== "127.0.0.1")
    external.push(r.url());
});
let checks = 0;
const pass = (t) => {
  checks++;
  console.log("PASS", t);
};
try {
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker"));
  const id = new URL(worker.url()).hostname;
  await useEnglishInterface(worker);
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const options = await context.newPage();
  await options.goto(`chrome-extension://${id}/options.html`);
  await page.bringToFront();
  const tabId = await worker.evaluate(
    async () =>
      (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id,
  );
  if (browser === "helium") await page.waitForTimeout(2500);
  const state = () =>
    options.evaluate(
      (id) => chrome.runtime.sendMessage({ type: "GET_STATE", tabId: id }),
      tabId,
    );
  const draft = page.getByRole("textbox", {
    name: "ویرایشگر نوشتن",
    exact: true,
  });
  const q = page.locator("barg-assistant");
  await draft.click();
  await expect
    .poll(async () => {
      const s = await state();
      return s && !s.checking && !s.checkError;
    })
    .toBeTruthy();
  // Barg is Persian-only: every text is checked by the Persian checker.
  const update = async (text, language = "fa") => {
    const before = (await state()).version;
    const start = performance.now();
    await draft.fill(text);
    await expect
      .poll(
        async () => {
          const s = await state();
          return (
            s?.version > before &&
            !s.checking &&
            !s.checkError &&
            (!language || s.language === language)
          );
        },
        { timeout: 20000, intervals: [10] },
      )
      .toBeTruthy();
    return { state: await state(), ms: performance.now() - start };
  };
  const ZWNJ = "\u200c";
  let r = await update("من دیروز به بازارر رفتم و کتاب ها را خریدم.", "fa");
  assert(
    r.state.issues.some(
      (i) => i.original === "بازارر" && i.replacements[0] === "بازار",
    ),
    JSON.stringify(r.state.issues),
  );
  assert(r.state.issues.some((i) => i.replacements[0] === `کتاب${ZWNJ}ها`));
  pass("Persian spelling and half-space rules are checked locally");
  // Click the underline first: the open panel can sit over the first line.
  const spelling = r.state.issues.find((i) => i.original === "بازارر");
  await q
    .getByRole("button", {
      name: `${spelling.shortMessage}: ${spelling.original}`,
      exact: true,
    })
    .click();
  await q
    .getByRole("button", { name: "Accept suggestion", exact: true })
    .click();
  assert((await draft.inputValue()).includes("به بازار رفتم"));
  pass("Persian corrections apply exact spans");
  const clean = (
    await update(`ما فردا در تهران همدیگر را می${ZWNJ}بینیم.`, "fa")
  ).state;
  assert.deepEqual(clean.issues, []);
  r = await update("We need neseccary changes.", "fa");
  assert.deepEqual(r.state.issues, [], JSON.stringify(r.state.issues));
  r = await update("من نمیتونم login شم", "fa");
  assert.deepEqual(
    r.state.issues.map((i) => [i.original, i.replacements[0]]),
    [["نمیتونم", `نمی${ZWNJ}تونم`]],
    JSON.stringify(r.state.issues),
  );
  pass(
    "English text is not checked as English, and Latin words inside Persian are left alone",
  );
  r = await update("😀 اين كتاب خوب است.", "fa");
  const arabic = r.state.issues.find((i) => i.original === "اين");
  assert(arabic);
  assert.equal(arabic.offset, "😀 ".length);
  pass("Persian UTF-16 positions remain correct after emoji");
  const times = [];
  const examples = [
    "این یک مثال است.",
    "من می خواهم بروم.",
    "ما فردا در تهران همدیگر را می‌بینیم.",
    "بازارر شلوغ بود.",
  ];
  for (let n = 0; n < 12; n++)
    times.push((await update(examples[n % 4], "fa")).ms);
  assert.deepEqual(external, []);
  pass(
    "12 Persian live updates use the local engine and produce no external browser requests",
  );
  await options.locator("#persian-register").selectOption("formal");
  await expect
    .poll(
      async () =>
        await options.evaluate(
          async () =>
            (await chrome.storage.local.get("settings")).settings
              .persianRegister,
        ),
    )
    .toBe("formal");
  await options.reload();
  await expect(options.locator("#persian-register")).toHaveValue("formal");
  await options.locator("#persian-register").selectOption("auto");
  await page.bringToFront();
  pass("the Persian writing style persists in settings");
  const aiTimes = [];
  for (const [provider, text, target, pattern] of [
    [
      "claude",
      "ما فردا ساعت ۳ بعدازظهر در تهران همدیگر را می‌بینیم.",
      "en",
      /tomorrow.*3.*Tehran/i,
    ],
    ["claude", "Is this really necessary?", "fa", /(لازم|ضروری)/],
  ]) {
    await options.evaluate(async (p) => {
      const { settings = {} } = await chrome.storage.local.get("settings");
      await chrome.storage.local.set({
        settings: { ...settings, aiProvider: p },
      });
    }, provider);
    await update(text);
    await openAssistant(page, draft, q);
    const start = performance.now();
    await translateFromPanel(q);
    await expect
      .poll(() => draft.inputValue(), { timeout: 60000 })
      .not.toBe(text);
    aiTimes.push({ provider, ms: performance.now() - start });
    assert.match(await draft.inputValue(), pattern);
    assert((await state()).canUndo);
    await draft.focus();
    await page.keyboard.press("Alt+KeyZ");
    assert.equal(await draft.inputValue(), text);
  }
  pass(
    "one-click Claude translation replaces both directions directly and undo restores the original",
  );
  await options.evaluate(async () => {
    const { settings = {} } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({
      settings: { ...settings, aiProvider: "codex" },
    });
  });
  const selected = "ما فردا در تهران همدیگر را می‌بینیم.";
  const prefix = "جملهٔ اول. ";
  const suffix = " جملهٔ آخر.";
  await update(prefix + selected + suffix);
  await draft.evaluate(
    (node, args) => {
      node.focus();
      node.setSelectionRange(args.start, args.start + args.length);
      document.dispatchEvent(new Event("selectionchange"));
    },
    { start: prefix.length, length: selected.length },
  );
  const start = performance.now();
  await translateFromPanel(q);
  await expect
    .poll(() => draft.inputValue(), { timeout: 60000 })
    .not.toBe(prefix + selected + suffix);
  aiTimes.push({ provider: "codex", ms: performance.now() - start });
  const translated = await draft.inputValue();
  assert(translated.startsWith(prefix));
  assert(translated.endsWith(suffix));
  assert.match(translated, /tomorrow/i);
  pass(
    "selected text takes priority; real Codex/Luna translation preserves surrounding text",
  );
  await q
    .getByRole("button", { name: "Undo last correction", exact: true })
    .click();
  assert.equal(await draft.inputValue(), prefix + selected + suffix);
  pass("translation undo restores the original selected passage");
  assert.deepEqual(errors, []);
  pass("language and translation flows have no uncaught browser errors");
  const sorted = [...times].sort((a, b) => a - b);
  const report = {
    browser,
    checks,
    localPersian: {
      samples: times.length,
      medianMs: sorted[Math.floor(sorted.length / 2)],
      p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1],
      maxMs: sorted.at(-1),
    },
    translations: aiTimes,
    errors,
    date: new Date().toISOString(),
  };
  await mkdir("artifacts", { recursive: true });
  await writeFile(
    `artifacts/languages-translation-${browser}.json`,
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  await context.close();
  server.close();
  await rm(profile, { recursive: true, force: true });
}
