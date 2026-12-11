/**
 * Chrome allows one hidden page per extension. Dast's runs the local
 * grammar checker and records speech, so both callers share this creator.
 */
let creating: Promise<void> | undefined;
export async function ensureOffscreen() {
  creating ??= (async () => {
    if (!(await chrome.offscreen.hasDocument()))
      await chrome.offscreen.createDocument({
        url: "grammar-offscreen.html",
        reasons: [
          chrome.offscreen.Reason.WORKERS,
          chrome.offscreen.Reason.USER_MEDIA,
        ],
        justification:
          "Run the bundled Persian checker locally, and record speech for on-device dictation when the user asks.",
      });
  })().finally(() => {
    creating = undefined;
  });
  await creating;
}
