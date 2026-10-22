import { shortcutLabels } from "./shortcuts";
import { initializePageTheme } from "./theme";
import { promptManager } from "./prompt-manager";
import { rewriteStyles } from "./rewrite-ui";
import { getSettings, updateSettings, type Settings } from "./shared";
import { t, type MessageKey } from "./i18n";

type Category = keyof Settings["categories"];
const enabled = document.querySelector<HTMLInputElement>("#enabled")!;
const dialect = document.querySelector<HTMLSelectElement>("#dialect")!;
const uiLanguage = document.querySelector<HTMLSelectElement>("#ui-language")!;
const persianRegister =
  document.querySelector<HTMLSelectElement>("#persian-register")!;
const languageMode =
  document.querySelector<HTMLSelectElement>("#language-mode")!;
const aiProvider = document.querySelector<HTMLSelectElement>("#ai-provider")!;
const aiModel = document.querySelector<HTMLInputElement>("#ai-model")!;
const aiTest = document.querySelector<HTMLButtonElement>("#ai-test")!;
const aiStatus = document.querySelector<HTMLElement>("#ai-status")!;
const categoryToggles = [
  ...document.querySelectorAll<HTMLInputElement>(".category-toggle"),
];
const dictionaryForm =
  document.querySelector<HTMLFormElement>("#dictionary-form")!;
const dictionaryWord =
  document.querySelector<HTMLInputElement>("#dictionary-word")!;
const dictionaryList =
  document.querySelector<HTMLUListElement>("#dictionary-list")!;
const sitesList = document.querySelector<HTMLUListElement>("#sites-list")!;
const status = document.querySelector<HTMLElement>("#status")!;
let settings: Settings;
let saveQueue = Promise.resolve();
let statusTimer: ReturnType<typeof setTimeout> | undefined;

function showStatus(message: string, error = false): void {
  clearTimeout(statusTimer);
  status.textContent = message;
  status.classList.toggle("error", error);
  if (!error)
    statusTimer = setTimeout(() => {
      status.textContent = "";
    }, 3500);
}

function save(patch: Partial<Settings>, message = t("pages.saved")): void {
  settings = { ...settings, ...patch };
  render();
  saveQueue = saveQueue.then(async () => {
    try {
      await updateSettings(patch);
      showStatus(message);
    } catch {
      showStatus(t("options.saveError"), true);
    }
  });
}

function render(): void {
  document.querySelector<HTMLSelectElement>("#appearance")!.value =
    settings.theme;
  enabled.checked = settings.enabled;
  dialect.value = settings.dialect;
  languageMode.value = settings.languageMode;
  persianRegister.value = settings.persianRegister;
  uiLanguage.value = settings.uiLanguage;
  aiProvider.value = settings.aiProvider;
  // Keep an unfinished model edit when another preference changes.
  if (document.activeElement !== aiModel) aiModel.value = settings.aiModel;
  for (const toggle of categoryToggles)
    toggle.checked = settings.categories[toggle.dataset.category as Category];
  dictionaryList.replaceChildren();
  document.querySelector<HTMLElement>("#dictionary-empty")!.hidden =
    settings.dictionary.length > 0;
  for (const word of [...settings.dictionary].sort((a, b) =>
    a.localeCompare(b),
  )) {
    const item = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = word;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-word";
    remove.textContent = "×";
    remove.setAttribute("aria-label", t("options.removeWord", { word }));
    remove.addEventListener("click", () =>
      save(
        { dictionary: settings.dictionary.filter((entry) => entry !== word) },
        t("options.wordRemoved", { word }),
      ),
    );
    item.append(label, remove);
    dictionaryList.append(item);
  }
  const promptRoot = document.querySelector<HTMLElement>("#custom-prompts")!;
  promptRoot.replaceChildren(
    promptManager(settings.customPrompts, async () => {
      settings = await getSettings();
      render();
      showStatus(t("options.promptsUpdated"));
    }),
  );
  sitesList.replaceChildren();
  document.querySelector<HTMLElement>("#sites-empty")!.hidden =
    settings.disabledSites.length > 0;
  for (const domain of [...settings.disabledSites].sort()) {
    const item = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = domain;
    const resume = document.createElement("button");
    resume.type = "button";
    resume.className = "button";
    resume.textContent = t("options.resume");
    resume.setAttribute("aria-label", t("options.resumeOn", { domain }));
    resume.addEventListener("click", () =>
      save(
        {
          disabledSites: settings.disabledSites.filter(
            (site) => site !== domain,
          ),
        },
        t("options.resumed", { domain }),
      ),
    );
    item.append(label, resume);
    sitesList.append(item);
  }
}

enabled.addEventListener("change", () => save({ enabled: enabled.checked }));
dialect.addEventListener("change", () =>
  save({ dialect: dialect.value as Settings["dialect"] }),
);
uiLanguage.addEventListener("change", () =>
  save({ uiLanguage: uiLanguage.value as Settings["uiLanguage"] }),
);
persianRegister.addEventListener("change", () =>
  save({
    persianRegister: persianRegister.value as Settings["persianRegister"],
  }),
);
languageMode.addEventListener("change", () =>
  save({ languageMode: languageMode.value as Settings["languageMode"] }),
);
aiProvider.addEventListener("change", () => {
  save({ aiProvider: aiProvider.value as Settings["aiProvider"] });
  aiStatus.textContent = t("options.aiProviderSaved");
  aiStatus.classList.remove("error");
});
aiModel.addEventListener("change", () => {
  aiModel.value = aiModel.value.trim();
  save({ aiModel: aiModel.value });
});
aiTest.addEventListener("click", async () => {
  aiTest.disabled = true;
  aiStatus.classList.remove("error");
  aiStatus.textContent = t("options.aiChecking");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const response = (await Promise.race([
      chrome.runtime.sendMessage({ type: "AI_STATUS" }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(t("options.aiTimeout"))),
          15000,
        );
      }),
    ])) as
      | {
          ok: boolean;
          error?: string;
          providers?: {
            id: "claude" | "codex";
            available: boolean;
            version?: string;
          }[];
        }
      | undefined;
    if (!response?.ok)
      throw new Error(response?.error || t("options.aiNoBridge"));
    if (!Array.isArray(response.providers))
      throw new Error(t("options.aiInvalidResponse"));
    const providers = response.providers.filter(
      (provider) => provider.id === "claude" || provider.id === "codex",
    );
    const selected = settings.aiProvider;
    const available = providers.some(
      (provider) =>
        provider.available && (selected === "auto" || selected === provider.id),
    );
    aiStatus.replaceChildren();
    for (const id of ["claude", "codex"] as const) {
      const provider = providers.find((entry) => entry.id === id);
      const line = document.createElement("span");
      line.className = "ai-provider-result";
      const name = id === "claude" ? "Claude" : "Codex";
      // Pass the version as a string so its digits stay as reported.
      line.textContent = !provider?.available
        ? t("options.aiNotFound", { name })
        : provider.version
          ? t("options.aiDetectedVersion", {
              name,
              version: String(provider.version),
            })
          : t("options.aiDetected", { name });
      aiStatus.append(line);
    }
    const summary = document.createElement("span");
    summary.className = "ai-provider-result";
    summary.textContent = available
      ? t("options.aiReady")
      : selected === "auto"
        ? t("options.aiInstallAny")
        : t("options.aiInstallOne", {
            name: selected === "claude" ? "Claude Code" : "Codex",
          });
    aiStatus.append(summary);
    if (response.error) {
      const detail = document.createElement("span");
      detail.className = "ai-provider-result";
      detail.textContent = response.error;
      aiStatus.append(detail);
    }
    aiStatus.classList.toggle("error", !available);
  } catch (error) {
    aiStatus.textContent =
      error instanceof Error ? error.message : t("options.aiCheckFailed");
    aiStatus.classList.add("error");
  } finally {
    clearTimeout(timer);
    aiTest.disabled = false;
  }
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
dictionaryForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const word = dictionaryWord.value.trim().normalize("NFC");
  if (!word || /\s/.test(word)) {
    showStatus(t("options.oneWord"), true);
    dictionaryWord.focus();
    return;
  }
  if (
    settings.dictionary.some(
      (entry) => entry.toLocaleLowerCase() === word.toLocaleLowerCase(),
    )
  ) {
    showStatus(t("options.duplicateWord"));
    return;
  }
  save(
    { dictionary: [...settings.dictionary, word] },
    t("options.wordAdded", { word }),
  );
  dictionaryWord.value = "";
  dictionaryWord.focus();
});

async function initialize(): Promise<void> {
  const controls = [
    ...document.querySelectorAll<
      HTMLInputElement | HTMLSelectElement | HTMLButtonElement
    >("input, select, button"),
  ];
  controls.forEach((control) => {
    control.disabled = true;
  });
  try {
    settings = await getSettings();
    render();
    controls.forEach((control) => {
      control.disabled = false;
    });
  } catch {
    showStatus(t("options.loadError"), true);
  }
}

const promptStyles = document.createElement("style");
promptStyles.textContent = rewriteStyles;
document.head.append(promptStyles);
void initialize();

void initializePageTheme();

document
  .querySelector<HTMLSelectElement>("#appearance")!
  .addEventListener("change", (event) =>
    save({
      theme: (event.target as HTMLSelectElement).value as Settings["theme"],
    }),
  );
// shortcutLabels() names actions in English; show them in the interface
// language, falling back to the given label for any new shortcut.
const shortcutKeys: Record<string, MessageKey> = {
  Translate: "options.shortcut.translate",
  Rewrite: "options.shortcut.rewrite",
  "Open assistant": "options.shortcut.assistant",
  "Next / previous correction": "options.shortcut.navigate",
  "Accept correction": "options.shortcut.accept",
  "Dismiss correction": "options.shortcut.dismiss",
  "Undo Vira edit": "options.shortcut.undo",
  Close: "options.shortcut.close",
};
for (const [label, keys] of shortcutLabels()) {
  const row = document.createElement("div");
  row.className = "shortcut-row";
  const text = document.createElement("span");
  text.textContent = label in shortcutKeys ? t(shortcutKeys[label]) : label;
  const key = document.createElement("kbd");
  // Key combinations read left to right in every language.
  key.dir = "ltr";
  key.textContent = keys;
  row.append(text, key);
  document.querySelector("#keyboard-shortcuts")!.append(row);
}

chrome.storage.onChanged.addListener(async (changes) => {
  if (changes.settings) settings = await getSettings();
});
