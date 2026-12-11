/** Open on demand with the same shortcut available to users. */
export async function openAssistant(page, editor, assistant) {
  await editor.focus();
  if (!(await assistant.locator(".panel").count())) {
    await page.keyboard.press("ControlOrMeta+Shift+Y");
    await assistant.locator(".panel").waitFor({ state: "visible" });
  }
}
export async function translateFromPanel(assistant) {
  await assistant.getByRole("tab", { name: "Translate", exact: true }).click();
  await assistant
    .getByRole("button", { name: "Translate", exact: true })
    .click();
}
/**
 * Dast's interface is Persian. Tests that find controls by their English
 * names switch on the hidden English interface first, before any page loads.
 */
export async function useEnglishInterface(worker) {
  await worker.evaluate(async () => {
    const { settings = {} } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({
      settings: { ...settings, uiLanguage: "en" },
    });
  });
}
