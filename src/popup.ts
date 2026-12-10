import { initializePageTheme } from "./theme";
import { getSettings, updateSettings, type Settings } from "./shared";
import { t } from "./i18n";

type Category = keyof Settings["categories"];
const enabled = document.querySelector<HTMLInputElement>("#enabled")!;
const siteEnabled = document.querySelector<HTMLInputElement>("#site-enabled")!;
const siteLabel = document.querySelector<HTMLElement>("#current-site")!;
const categoryToggles = [
  ...document.querySelectorAll<HTMLInputElement>(".category-toggle"),
];
const status = document.querySelector<HTMLElement>("#status")!;
let settings: Settings;
let domain = "";
let saveQueue = Promise.resolve();

function showStatus(message: string, error = false): void {
  status.textContent = message;
  status.classList.toggle("error", error);
  status.classList.toggle("visually-hidden", !error);
}

function render(): void {
  enabled.checked = settings.enabled;
  siteEnabled.checked =
    Boolean(domain) && !settings.disabledSites.includes(domain);
  siteEnabled.disabled = !domain;
  for (const toggle of categoryToggles)
    toggle.checked = settings.categories[toggle.dataset.category as Category];
}

function save(patch: Partial<Settings>): void {
  settings = { ...settings, ...patch };
  render();
  saveQueue = saveQueue.then(async () => {
    try {
      await updateSettings(patch);
      showStatus(t("pages.saved"));
    } catch {
      showStatus(t("popup.saveError"), true);
    }
  });
}

async function initialize(): Promise<void> {
  enabled.disabled = siteEnabled.disabled = true;
  for (const toggle of categoryToggles) toggle.disabled = true;
  try {
    const [stored, tabs] = await Promise.all([
      getSettings(),
      chrome.tabs.query({ active: true, currentWindow: true }),
    ]);
    settings = stored;
    const tab = tabs[0];
    try {
      const url = new URL(tab?.url ?? "");
      if (url.protocol === "https:" || url.protocol === "http:")
        domain = url.hostname;
    } catch {
      /* Tabs such as a new tab page have no checkable hostname. */
    }
    siteLabel.textContent = domain || t("popup.openSite");
    enabled.disabled = false;
    for (const toggle of categoryToggles) toggle.disabled = false;
    render();
  } catch {
    showStatus(t("popup.loadError"), true);
  }
}

enabled.addEventListener("change", () => save({ enabled: enabled.checked }));
siteEnabled.addEventListener("change", () => {
  if (!domain) return;
  const disabledSites = settings.disabledSites.filter(
    (site) => site !== domain,
  );
  if (!siteEnabled.checked) disabledSites.push(domain);
  save({ disabledSites });
});
for (const toggle of categoryToggles) {
  toggle.addEventListener("change", () =>
    save({
      categories: {
        ...settings.categories,
        [toggle.dataset.category as Category]: toggle.checked,
      },
    }),
  );
}
document.querySelector<HTMLAnchorElement>("#writing-room")!.href =
  chrome.runtime.getURL("demo.html");
void initialize();

void initializePageTheme();

// Dictation in the page's text field: the popup closes so the page shows it.
const dictate = document.querySelector<HTMLButtonElement>("#dictate")!;
const dictateHelp = document.querySelector<HTMLElement>("#dictate-help")!;
const dictateKeys = document.querySelector<HTMLElement>("#dictate-keys")!;
// The shortcut as the user has it, which they may have changed or removed.
chrome.commands
  .getAll()
  .then((commands) => {
    const key = commands.find((c) => c.name === "dictate")?.shortcut;
    if (key) dictateKeys.textContent = key;
    else dictateKeys.hidden = true;
  })
  .catch(() => {});
let reloadTab: number | undefined;
dictate.addEventListener("click", async () => {
  if (reloadTab !== undefined) {
    await chrome.tabs.reload(reloadTab);
    window.close();
    return;
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const result = tab?.id
    ? await chrome.runtime
        .sendMessage({ type: "DICTATE_IN_TAB", tabId: tab.id })
        .catch(() => null)
    : null;
  if (result?.ok) {
    window.close();
    return;
  }
  dictateKeys.hidden = true;
  if (result?.error === "unavailable")
    dictateHelp.textContent = t("popup.dictateUnavailable");
  else if (result?.error === "reload" && tab?.id) {
    // Pages open from before Barg was installed or updated have no Barg yet.
    reloadTab = tab.id;
    dictateHelp.textContent = t("popup.dictateReload");
  } else dictateHelp.textContent = t("popup.dictateNoField");
  dictate.classList.add("shake");
  setTimeout(() => dictate.classList.remove("shake"), 500);
});
