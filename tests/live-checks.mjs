import { chromium } from "playwright";
import { expect } from "playwright/test";
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { startServer } from "../scripts/serve.mjs";
import { useEnglishInterface } from "./ui-helpers.mjs";
const browser = process.env.VIRA_BROWSER === "helium" ? "helium" : "chromium";
const profile = await mkdtemp(path.join(tmpdir(), "quill-live-"));
const extension = path.resolve("dist");
const server = await startServer(0);
const base = `http://127.0.0.1:${server.address().port}/`;
const context = await chromium.launchPersistentContext(profile, {
  ...(browser === "helium"
    ? { executablePath: "/Applications/Helium.app/Contents/MacOS/Helium" }
    : { channel: "chromium" }),
  headless: true,
  args: [
    `--disable-extensions-except=${extension}`,
    `--load-extension=${extension}`,
  ],
});
const errors = [];
const requests = [];
context.on("weberror", (e) => errors.push(e.error().message));
context.on("request", (r) => {
  if (/^https?:/.test(r.url()) && new URL(r.url()).hostname !== "127.0.0.1")
    requests.push(r.url());
});
let checks = 0;
const pass = (label) => {
  checks++;
  console.log("PASS", label);
};
try {
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker"));
  const id = new URL(worker.url()).hostname;
  await useEnglishInterface(worker);
  const page = await context.newPage();
  await page.goto(base);
  const probe = await context.newPage();
  await probe.goto(`chrome-extension://${id}/options.html`);
  await page.bringToFront();
  const tabId = await worker.evaluate(
    async () =>
      (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id,
  );
  const state = () =>
    probe.evaluate(
      (tabId) => chrome.runtime.sendMessage({ type: "GET_STATE", tabId }),
      tabId,
    );
  // A fresh Helium profile reloads its initial HTTP tab during startup.
  // Settle that first-run navigation before timing or entering a test draft.
  if (browser === "helium") await page.waitForTimeout(2500);
  const draft = page.getByRole("textbox", {
    name: "ویرایشگر نوشتن",
    exact: true,
  });
  const coldStart = performance.now();
  await draft.click();
  await expect
    .poll(
      async () => {
        const s = await state();
        return s && !s.checking && !s.checkError && s.issues.length > 0;
      },
      { timeout: 15000, intervals: [10] },
    )
    .toBeTruthy();
  const coldUiMs = performance.now() - coldStart;
  const update = async (text) => {
    const version = (await state())?.version ?? -1;
    const t = performance.now();
    await draft.fill(text);
    await expect
      .poll(
        async () => {
          const s = await state();
          return s?.version > version && !s.checking && !s.checkError;
        },
        { timeout: 15000, intervals: [10] },
      )
      .toBeTruthy();
    return { s: await state(), ms: performance.now() - t };
  };
  // Arabic yeh, a dictionary typo, two missing half-spaces, a joined
  // preposition and a Latin question mark; the Latin word stays unmarked.
  const ZWNJ = "\u200c";
  const text = "ا\u064aن کتاپ را می خواهم.  کتاب ها درمورد Slack است ? \n";
  let { s } = await update(text);
  for (const [original, replacement, ruleId] of [
    ["ا\u064aن", "این", "fa-arabic-letters"],
    ["کتاپ", "کتاب", "fa-spelling"],
    ["می خواهم", `می${ZWNJ}خواهم`, "fa-zwnj-mi"],
    ["کتاب ها", `کتاب${ZWNJ}ها`, "fa-zwnj-suffix"],
    ["درمورد", "در مورد", "fa-joined-word"],
    ["?", "؟", undefined],
  ])
    assert(
      s.issues.some(
        (i) =>
          i.original === original &&
          i.replacements[0] === replacement &&
          (!ruleId || i.ruleId === ruleId),
      ),
      `${original} → ${replacement}`,
    );
  assert.equal(s.issues.length, 6, JSON.stringify(s.issues));
  assert(!s.issues.some((i) => /Slack/.test(i.original)));
  pass(
    "all reported Persian spelling/half-space/punctuation mistakes appear together through real extension messages",
  );
  const quill = page.locator("vira-assistant");
  await quill
    .getByRole("button", { name: "غلط املایی احتمالی: کتاپ", exact: true })
    .click();
  await quill
    .getByRole("button", { name: "Accept suggestion", exact: true })
    .click();
  assert.equal(await draft.inputValue(), text.replace("کتاپ", "کتاب"));
  pass(
    "actual spelling highlight accepts the full word without changing surrounding text",
  );
  await update("یک جملهٔ درست برای شروع.");
  const latencies = [];
  const samples = [
    "آیا این واقعاً کتاپ است؟",
    "ما می خواهیم بیاییم.",
    "کتاب ها روی میز است.",
    "ا\u064aن مدرسع خوب است.",
    "درمورد پروژه حرف زدیم.",
  ];
  for (let n = 0; n < 20; n++) {
    const r = await update(samples[n % samples.length]);
    latencies.push(r.ms);
  }
  pass("20 successive live updates finish without errors or stale state");
  for (const clean of [
    `ما فردا در تهران همدیگر را می${ZWNJ}بینیم.`,
    "این کتاب خیلی خوب است.",
    "فایل را در Slack آپلود کردم و لینکش را برایت فرستادم.",
    "واژهٔ قزلباغچه ناشناخته است. قزلباغچه را دیدم.",
    "با سلام و احترام، گزارش جلسهٔ هفتهٔ گذشته پیوست این نامه است.",
  ]) {
    const { s } = await update(clean);
    assert.deepEqual(s.issues, [], clean);
  }
  pass(
    "correct Persian, loanwords, Latin words and repeated unknown words remain clean",
  );
  const emoji = "👩🏽‍💻 ما به تغییرات بزرک نیاز داریم.";
  s = (await update(emoji)).s;
  assert.equal(
    s.issues.find((i) => i.original === "بزرک").offset,
    emoji.indexOf("بزرک"),
  );
  await quill
    .getByRole("button", { name: "غلط املایی احتمالی: بزرک", exact: true })
    .click();
  await quill
    .getByRole("button", { name: "Accept suggestion", exact: true })
    .click();
  assert.equal(await draft.inputValue(), emoji.replace("بزرک", "بزرگ"));
  pass(
    "emoji and skin-tone sequences preserve replacement positions in actual textarea",
  );
  await page.evaluate(() => {
    window.quillFrames = [];
    window.quillRecording = true;
    const frame = (t) => {
      window.quillFrames.push(t);
      if (window.quillRecording) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  const difficult = await update("واژهٔ شبلقمرتسک ناشناخته است.");
  const frames = await page.evaluate(() => {
    window.quillRecording = false;
    return window.quillFrames;
  });
  const gaps = frames.slice(1).map((t, i) => t - frames[i]);
  const maxFrameGapMs = Math.max(0, ...gaps);
  assert(frames.length >= 3);
  assert(maxFrameGapMs < 200, `page frame gap ${maxFrameGapMs} ms`);
  pass(
    "difficult dictionary lookup leaves page animation/input thread responsive",
  );
  // While the old check runs, edits and a field switch invalidate its result.
  await draft.fill("واژهٔ قژپطلغفک ناشناخته است.");
  await page.waitForTimeout(180);
  await draft.fill("این آخرین متن درست است.");
  await expect
    .poll(
      async () => {
        const s = await state();
        return !s?.checking && s?.words === 5 && s?.issues.length === 0;
      },
      { timeout: 15000, intervals: [10] },
    )
    .toBeTruthy();
  assert.equal(await draft.inputValue(), "این آخرین متن درست است.");
  pass("late results cannot replace the suggestions for a newer draft");
  // Nested contenteditable fixture, using the same DOM shape as common social editors.
  await page.evaluate(() => {
    const e = document.createElement("div");
    e.contentEditable = "true";
    e.setAttribute("role", "textbox");
    e.setAttribute("aria-label", "Social editor");
    e.setAttribute("data-gramm", "false");
    e.dir = "rtl";
    e.innerHTML =
      '<div data-block="true"><span>👩🏽‍💻 آیا این واقعاً </span><span>کتاپ است؟</span></div><div data-block="true"><span>ما می خواهیم در Slack بنویسیم.</span></div>';
    document.body.prepend(e);
  });
  const rich = page.getByRole("textbox", {
    name: "Social editor",
    exact: true,
  });
  await rich.click();
  await quill
    .getByRole("button", { name: "غلط املایی احتمالی: کتاپ", exact: true })
    .waitFor();
  await quill
    .getByRole("button", { name: `نیم${ZWNJ}فاصله: می خواهیم`, exact: true })
    .waitFor();
  await quill
    .getByRole("button", { name: "غلط املایی احتمالی: کتاپ", exact: true })
    .click();
  await quill
    .getByRole("button", { name: "Accept suggestion", exact: true })
    .click();
  assert((await rich.innerText()).includes("کتاب است؟"));
  assert((await rich.innerText()).includes("ما می خواهیم در Slack"));
  assert.equal(await rich.locator("[data-block]").count(), 2);
  pass(
    "nested social contenteditable detects and fixes spelling while preserving blocks",
  );
  // Controlled editors such as X commit DOM changes without a bubbling input.
  // A prefilled static contenteditable fixture alone cannot catch this regression.
  await rich.evaluate((node) => {
    node.addEventListener("input", (event) => event.stopPropagation());
    node.replaceChildren(document.createTextNode("این مدرسع خوب است."));
  });
  await quill
    .getByRole("button", { name: "غلط املایی احتمالی: مدرسع", exact: true })
    .waitFor();
  pass("controlled DOM commits without input events refresh live suggestions");
  await rich.evaluate((node) => node.replaceChildren());
  await expect
    .poll(async () => (await state())?.issues.length, { intervals: [10] })
    .toBe(0);
  await expect
    .poll(async () => (await state())?.words, { intervals: [10] })
    .toBe(0);
  pass("programmatic editor clearing removes stale suggestions and statistics");
  const sorted = [...latencies].sort((a, b) => a - b);
  const report = {
    browser,
    version: context.browser()?.version(),
    checks,
    coldUiMs,
    liveUi: {
      samples: latencies.length,
      medianMs: sorted[Math.floor(sorted.length / 2)],
      p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1],
      maxMs: sorted.at(-1),
    },
    difficultWordUiMs: difficult.ms,
    maxFrameGapMs,
    errors,
    externalRequests: requests,
    date: new Date().toISOString(),
  };
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  pass("no browser errors and no external text requests");
  report.checks = checks;
  await mkdir("artifacts", { recursive: true });
  await writeFile(
    `artifacts/live-checks-${browser}.json`,
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  await context.close();
  server.close();
  await rm(profile, { recursive: true, force: true });
}
