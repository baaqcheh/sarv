import { chromium } from "playwright";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { startServer } from "./serve.mjs";

// Opens a separate Chromium window with the built extension loaded, the
// writing room, and Barg's settings. Your own Chrome profile is not touched.
// The profile in .try-profile keeps your Barg settings between runs.
const extension = path.resolve("dist");
const profile = path.resolve(".try-profile");
await mkdir(profile, { recursive: true });
// Chrome keeps the background script it compiled last time and, since the
// version number does not change between builds, can go on running it after
// a rebuild. Its service worker cache is dropped so every run uses this build.
await rm(path.join(profile, "Default", "Service Worker"), {
  recursive: true,
  force: true,
});
const server = await startServer(0);
const context = await chromium.launchPersistentContext(profile, {
  channel: "chromium",
  headless: false,
  viewport: null,
  args: [
    `--disable-extensions-except=${extension}`,
    `--load-extension=${extension}`,
    "--window-size=1400,950",
  ],
});
const worker =
  context.serviceWorkers()[0] || (await context.waitForEvent("serviceworker"));
const id = new URL(worker.url()).hostname;
const room = context.pages()[0] || (await context.newPage());
await room.goto(`http://127.0.0.1:${server.address().port}/`);
const settings = await context.newPage();
await settings.goto(`chrome-extension://${id}/options.html`);
await room.bringToFront();
console.log("Barg is open. Close the browser window to stop.");
context.on("close", () => {
  server.close();
  process.exit(0);
});
