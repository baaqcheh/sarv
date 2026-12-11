import { shortcutLabels } from "./shortcuts";
import { initializePageTheme } from "./theme";
import { FONTS, fontChoice, fontStack } from "./fonts";
import { promptManager } from "./prompt-manager";
import { rewriteStyles } from "./rewrite-ui";
import { getSettings, updateSettings, type Settings } from "./shared";
import { formatNumber, t, type MessageKey } from "./i18n";
import {
  PROVIDERS,
  isApiProvider,
  listModels,
  originPattern,
  type ApiProviderId,
  type ProviderConfig,
} from "./ai-providers";
import { getApiKeys, setApiKey } from "./api-keys";
import { providerErrorMessage } from "./provider-errors";

type Category = keyof Settings["categories"];
const enabled = document.querySelector<HTMLInputElement>("#enabled")!;
const ganjoor = document.querySelector<HTMLInputElement>("#ganjoor")!;
const englishInLatin =
  document.querySelector<HTMLInputElement>("#english-in-latin")!;
const fixAsYouType =
  document.querySelector<HTMLInputElement>("#fix-as-you-type")!;
const persianRegister =
  document.querySelector<HTMLSelectElement>("#persian-register")!;
const aiProvider = document.querySelector<HTMLSelectElement>("#ai-provider")!;
const aiModel = document.querySelector<HTMLInputElement>("#ai-model")!;
const aiTest = document.querySelector<HTMLButtonElement>("#ai-test")!;
const aiKey = document.querySelector<HTMLInputElement>("#ai-key")!;
const aiKeyLink = document.querySelector<HTMLAnchorElement>("#ai-key-link")!;
const aiUrl = document.querySelector<HTMLInputElement>("#ai-url")!;
const aiModelList =
  document.querySelector<HTMLDataListElement>("#ai-model-list")!;
let apiKeys: Partial<Record<ApiProviderId, string>> = {};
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

/** Show the fields the selected AI provider needs. */
function renderAi(): void {
  const provider = settings.aiProvider;
  const api = isApiProvider(provider);
  const preset = api ? PROVIDERS[provider] : undefined;
  for (const node of document.querySelectorAll<HTMLElement>(
    ".ai-api-row, .ai-api-note",
  ))
    node.hidden = !api;
  document.querySelector<HTMLElement>(".ai-url-row")!.hidden =
    provider !== "ollama" && provider !== "custom";
  document.querySelector<HTMLElement>(".ai-setup-note")!.hidden = api;
  document.querySelector<HTMLElement>(
    '[data-i18n="options.aiModel"]',
  )!.textContent = t(
    preset && !preset.defaultModel
      ? "options.aiModelRequired"
      : "options.aiModel",
  );
  document.querySelector<HTMLElement>(
    '[data-i18n="options.aiModelHelp"]',
  )!.textContent = t(api ? "options.aiModelApiHelp" : "options.aiModelHelp");
  document.querySelector<HTMLElement>(
    '[data-i18n="options.aiKeyHelp"]',
  )!.textContent = t(
    preset?.keyRequired === false
      ? "options.aiKeyOptional"
      : "options.aiKeyHelp",
  );
  aiKeyLink.hidden = !preset?.keyUrl;
  if (preset?.keyUrl) aiKeyLink.href = preset.keyUrl;
  aiModel.placeholder = !preset
    ? t("options.aiModelPlaceholder")
    : (preset.defaultModel ?? t("options.aiModelChoose"));
  aiUrl.placeholder = preset?.baseUrl || "https://example.com/v1";
  // Keep unfinished edits when another preference changes.
  if (document.activeElement !== aiModel)
    aiModel.value = api
      ? (settings.aiModels[provider] ?? "")
      : settings.aiModel;
  if (api && document.activeElement !== aiKey)
    aiKey.value = apiKeys[provider] ?? "";
  if (api && document.activeElement !== aiUrl)
    aiUrl.value = settings.aiBaseUrls[provider] ?? "";
}

function apiConfig(provider: ApiProviderId): ProviderConfig {
  return {
    provider,
    apiKey: apiKeys[provider],
    baseUrl: settings.aiBaseUrls[provider],
    model: settings.aiModels[provider],
  };
}

/** Test an API provider: ask for access to its address, then list models. */
async function testApi(provider: ApiProviderId): Promise<void> {
  const config = apiConfig(provider);
  const origin = originPattern(config);
  // Request access first, while the click still counts as a user gesture.
  if (origin && !(await chrome.permissions.request({ origins: [origin] })))
    throw new Error(
      t("options.aiPermissionDenied", { provider: PROVIDERS[provider].label }),
    );
  let models: string[];
  try {
    models = await listModels(config);
  } catch (error) {
    throw new Error(providerErrorMessage(error, provider));
  }
  aiModelList.replaceChildren(
    ...models.map((id) => Object.assign(new Option(), { value: id })),
  );
  const chosen =
    settings.aiModels[provider] || PROVIDERS[provider].defaultModel;
  aiStatus.textContent = [
    models.length
      ? t("options.aiApiConnected", {
          provider: PROVIDERS[provider].label,
          count: models.length,
        })
      : t("options.aiApiConnectedNoList", {
          provider: PROVIDERS[provider].label,
        }),
    chosen ? "" : t("options.aiModelChoose"),
  ]
    .filter(Boolean)
    .join(" ");
}

/** One card per typeface, each showing a sample line in its own face. */
const fontChoices = document.querySelector<HTMLElement>("#font-choices")!;
function renderFonts(): void {
  if (!fontChoices.childElementCount)
    for (const font of FONTS) {
      const card = document.createElement("label");
      card.className = "font-choice";
      card.style.setProperty("--choice-font", fontStack(font.id));
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "font";
      input.value = font.id;
      input.addEventListener("change", () => save({ font: font.id }));
      const name = document.createElement("strong");
      name.textContent = t(`font.${font.id}`);
      const note = document.createElement("small");
      note.textContent = t(`font.${font.id}Note`);
      const sample = document.createElement("span");
      sample.className = "font-sample";
      sample.textContent = t("options.fontSample");
      card.append(input, name, sample, note);
      fontChoices.append(card);
    }
  for (const input of fontChoices.querySelectorAll<HTMLInputElement>("input"))
    input.checked = input.value === fontChoice(settings.font).id;
}

function render(): void {
  document.querySelector<HTMLSelectElement>("#appearance")!.value =
    settings.theme;
  renderFonts();
  enabled.checked = settings.enabled;
  persianRegister.value = settings.persianRegister;
  ganjoor.checked = settings.ganjoor;
  englishInLatin.checked = settings.englishInLatin;
  fixAsYouType.checked = settings.fixAsYouType;
  aiProvider.value = settings.aiProvider;
  renderAi();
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
ganjoor.addEventListener("change", () => save({ ganjoor: ganjoor.checked }));
fixAsYouType.addEventListener("change", () =>
  save({ fixAsYouType: fixAsYouType.checked }),
);
englishInLatin.addEventListener("change", () =>
  save({ englishInLatin: englishInLatin.checked }),
);
persianRegister.addEventListener("change", () =>
  save({
    persianRegister: persianRegister.value as Settings["persianRegister"],
  }),
);
aiProvider.addEventListener("change", () => {
  const provider = aiProvider.value as Settings["aiProvider"];
  save({ aiProvider: provider });
  aiModelList.replaceChildren();
  aiStatus.textContent = !isApiProvider(provider)
    ? t("options.aiProviderSaved")
    : PROVIDERS[provider].keyRequired && !apiKeys[provider]
      ? t("options.aiApiNext")
      : t("options.aiApiNextNoKey");
  aiStatus.classList.remove("error");
});
aiModel.addEventListener("change", () => {
  aiModel.value = aiModel.value.trim();
  const provider = settings.aiProvider;
  if (isApiProvider(provider))
    save({ aiModels: { ...settings.aiModels, [provider]: aiModel.value } });
  else save({ aiModel: aiModel.value });
});
aiUrl.addEventListener("change", () => {
  aiUrl.value = aiUrl.value.trim();
  const provider = settings.aiProvider;
  if (isApiProvider(provider))
    save({
      aiBaseUrls: { ...settings.aiBaseUrls, [provider]: aiUrl.value },
    });
});
aiKey.addEventListener("change", async () => {
  const provider = settings.aiProvider;
  if (!isApiProvider(provider)) return;
  try {
    await setApiKey(provider, aiKey.value);
    apiKeys = await getApiKeys();
    showStatus(t("options.aiKeySaved"));
  } catch {
    showStatus(t("options.saveError"), true);
  }
});
aiTest.addEventListener("click", async () => {
  aiTest.disabled = true;
  aiStatus.classList.remove("error");
  aiStatus.textContent = t("options.aiChecking");
  if (isApiProvider(settings.aiProvider)) {
    try {
      await testApi(settings.aiProvider);
    } catch (error) {
      aiStatus.textContent =
        error instanceof Error ? error.message : t("options.aiCheckFailed");
      aiStatus.classList.add("error");
    } finally {
      aiTest.disabled = false;
    }
    return;
  }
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
    [settings, apiKeys] = await Promise.all([getSettings(), getApiKeys()]);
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
  "Undo Dast edit": "options.shortcut.undo",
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

// ---------- Dictation ----------
const voiceModel = document.querySelector<HTMLElement>("#voice-model-status")!;
const voiceMic = document.querySelector<HTMLElement>("#voice-mic-status")!;
const voiceDownload =
  document.querySelector<HTMLButtonElement>("#voice-download")!;
const voiceDelete = document.querySelector<HTMLButtonElement>("#voice-delete")!;
const voiceGrant = document.querySelector<HTMLButtonElement>("#voice-grant")!;
const voiceProgress = document.querySelector<HTMLElement>("#voice-progress")!;
async function microphoneState(): Promise<PermissionState> {
  try {
    return (
      await navigator.permissions.query({
        name: "microphone" as PermissionName,
      })
    ).state;
  } catch {
    return "prompt";
  }
}
async function renderVoice() {
  const status = await chrome.runtime
    .sendMessage({ type: "SPEECH_STATUS" })
    .catch(() => null);
  const ready = !!status?.ready;
  if (voiceProgress.hidden)
    voiceModel.textContent = ready
      ? t("options.voiceReady")
      : t("options.voiceMissing");
  voiceDownload.hidden = ready;
  voiceDelete.hidden = !ready;
  const mic = await microphoneState();
  voiceMic.textContent = t(
    mic === "granted"
      ? "options.voiceMicGranted"
      : mic === "denied"
        ? "options.voiceMicDenied"
        : "options.voiceMicPrompt",
  );
  voiceGrant.hidden = mic === "granted";
}
chrome.runtime.onMessage.addListener((message) => {
  if (message.type !== "SPEECH_PROGRESS" || voiceProgress.hidden) return;
  const share = message.loaded / message.total;
  voiceProgress.style.setProperty("--progress", String(share));
  voiceModel.textContent = t("options.voiceDownloading", {
    percent: formatNumber(Math.round(share * 100)),
  });
});
voiceDownload.addEventListener("click", async () => {
  voiceDownload.disabled = true;
  voiceProgress.hidden = false;
  voiceProgress.style.setProperty("--progress", "0");
  const result = await chrome.runtime
    .sendMessage({ type: "SPEECH_DOWNLOAD" })
    .catch(() => null);
  voiceProgress.hidden = true;
  voiceDownload.disabled = false;
  await renderVoice();
  if (!result?.ok) voiceModel.textContent = t("options.voiceFailed");
});
voiceDelete.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "SPEECH_DELETE" }).catch(() => {});
  await renderVoice();
});
// Chrome only asks for the microphone on a visible page: ask here, once.
voiceGrant.addEventListener("click", async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
  } catch {}
  await renderVoice();
});
void renderVoice();
if (location.hash === "#voice")
  document.querySelector("#voice")?.scrollIntoView({ block: "start" });
