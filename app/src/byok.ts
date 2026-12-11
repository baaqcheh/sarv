/**
 * The website without a server (DAST_STATIC): rewriting and translation with
 * the visitor's own API key, sent from the browser straight to the provider
 * they pick. Loaded only by the static build.
 *
 * The key is kept apart from everything else: never in settings, backups or
 * exports. By default it lives in sessionStorage (this tab, until it closes);
 * with «کلید را روی این دستگاه نگه دار» it lives in localStorage.
 */
import {
  PROVIDERS,
  ProviderError,
  listModels,
  transform,
  type ApiProviderId,
  type ProviderConfig,
} from "../../src/ai-providers";
import { providerErrorMessage } from "../../src/provider-errors";
import { findVerses } from "../../src/ganjoor";
import type { Settings } from "../../src/shared";
import type { TransformRequest } from "../../native/prompts.mjs";
import { el } from "./dom";

/** API providers that answer a web page directly (CORS checked). */
export const WEB_PROVIDERS: ApiProviderId[] = [
  "anthropic",
  "openai",
  "gemini",
  "deepseek",
  "openrouter",
  "groq",
  "mistral",
];

/** On the website the cheap Claude model is the default, not the extension's. */
const WEB_DEFAULT_MODEL: Partial<Record<ApiProviderId, string>> = {
  anthropic: "claude-haiku-5-5",
};

const KEY_PREFIX = "dast.aiKey.";
const REMEMBER = "dast.aiKey.remember";

export function webProvider(settings: Settings): ApiProviderId {
  const id = settings.aiProvider as ApiProviderId;
  return WEB_PROVIDERS.includes(id) ? id : "anthropic";
}

export function defaultModel(provider: ApiProviderId) {
  return WEB_DEFAULT_MODEL[provider] ?? PROVIDERS[provider].defaultModel ?? "";
}

function store(kind: "local" | "session"): Storage | null {
  try {
    return kind === "local" ? localStorage : sessionStorage;
  } catch {
    return null;
  }
}

export function remembers() {
  return store("local")?.getItem(REMEMBER) === "1";
}

export function getKey(provider: ApiProviderId) {
  return (
    store("session")?.getItem(KEY_PREFIX + provider) ||
    store("local")?.getItem(KEY_PREFIX + provider) ||
    ""
  );
}

export function setKey(provider: ApiProviderId, key: string) {
  clearKey(provider);
  if (!key.trim()) return;
  store(remembers() ? "local" : "session")?.setItem(
    KEY_PREFIX + provider,
    key.trim(),
  );
}

export function clearKey(provider: ApiProviderId) {
  store("session")?.removeItem(KEY_PREFIX + provider);
  store("local")?.removeItem(KEY_PREFIX + provider);
}

/** Moves every saved key to the chosen storage. */
export function setRemember(remember: boolean) {
  const keys = WEB_PROVIDERS.map((id) => [id, getKey(id)] as const);
  if (remember) store("local")?.setItem(REMEMBER, "1");
  else store("local")?.removeItem(REMEMBER);
  for (const [id, key] of keys) if (key) setKey(id, key);
}

function config(settings: Settings): ProviderConfig {
  const provider = webProvider(settings);
  return {
    provider,
    apiKey: getKey(provider),
    model: settings.aiModels[provider]?.trim() || defaultModel(provider),
  };
}

/** A key for the chosen service (a model may still be missing). */
export function hasKey(settings: Settings) {
  return !!getKey(webProvider(settings));
}

/** The shared message, without the API-address advice: the website has no
 * such field. */
function errorMessage(error: unknown, provider: ApiProviderId) {
  return error instanceof ProviderError && error.code === "UNREACHABLE"
    ? `ارتباط با ${PROVIDERS[provider].label} برقرار نشد. اتصال اینترنت را بررسی کنید و دوباره امتحان کنید.`
    : providerErrorMessage(error, provider);
}

/** A key and a model: rewriting can start. */
export function ready(settings: Settings) {
  const current = config(settings);
  return !!current.apiKey && !!current.model;
}

export function providerLabel(settings: Settings) {
  return PROVIDERS[webProvider(settings)].label;
}

/** Rewrite or translate; `null` when cancelled. */
export async function run(
  settings: Settings,
  request: TransformRequest,
  signal: AbortSignal,
): Promise<string | null> {
  const current = config(settings);
  try {
    if (request.style === "poetic" && settings.ganjoor) {
      const verses = await findVerses(request.text, signal);
      if (signal.aborted) return null;
      if (verses.length) request = { ...request, verses };
    }
    return await transform(current, request, signal);
  } catch (error) {
    if (signal.aborted || (error as ProviderError).code === "CANCELLED")
      return null;
    throw new Error(errorMessage(error, current.provider));
  }
}

/** The «هوش مصنوعی» section of the settings sheet. */
export function aiSettings(
  settings: Settings,
  save: (patch: Partial<Settings>) => Promise<void>,
  reopen: () => void,
): Node[] {
  const provider = webProvider(settings);
  const preset = PROVIDERS[provider];
  const providerSelect = el(
    "select",
    { id: "ai-provider" },
    ...WEB_PROVIDERS.map((id) =>
      el(
        "option",
        { value: id, selected: id === provider },
        PROVIDERS[id].label,
      ),
    ),
  );
  providerSelect.onchange = async () => {
    await save({ aiProvider: providerSelect.value as ApiProviderId });
    reopen();
  };
  const saved = !!getKey(provider);
  // The saved key is never put back into the page.
  const key = el("input", {
    type: "password",
    autocomplete: "off",
    spellcheck: false,
    dir: "ltr",
    placeholder: saved
      ? "کلید ذخیره شده است؛ برای عوض کردن، کلید تازه بگذارید"
      : "کلید API",
  });
  const keyState = el(
    "p",
    { className: "muted small", "aria-live": "polite" },
    saved ? "کلید این سرویس ذخیره شده است." : "هنوز کلیدی نگذاشته‌اید.",
  );
  key.onchange = () => {
    if (!key.value.trim()) return;
    setKey(provider, key.value);
    key.value = "";
    key.placeholder = "کلید ذخیره شده است؛ برای عوض کردن، کلید تازه بگذارید";
    keyState.textContent = "کلید ذخیره شد.";
  };
  const models = el("datalist", { id: "ai-models" });
  const model = el("input", {
    type: "text",
    dir: "ltr",
    spellcheck: false,
    autocomplete: "off",
    value: settings.aiModels[provider] ?? "",
    placeholder: defaultModel(provider) || "نام مدل (لازم است)",
  });
  model.setAttribute("list", "ai-models");
  model.onchange = () =>
    void save({
      aiModels: { ...settings.aiModels, [provider]: model.value.trim() },
    });
  const listButton = el("button", { type: "button" }, "فهرست مدل‌ها");
  listButton.onclick = async () => {
    const apiKey = getKey(provider);
    if (!apiKey) {
      keyState.textContent = "اول کلید را بگذارید.";
      return;
    }
    listButton.disabled = true;
    try {
      const ids = await listModels({ provider, apiKey });
      models.replaceChildren(...ids.map((id) => el("option", { value: id })));
      keyState.textContent = `${ids.length.toLocaleString("fa-IR")} مدل پیدا شد؛ در کادر مدل یکی را انتخاب کنید.`;
    } catch (error) {
      keyState.textContent = errorMessage(error, provider);
    } finally {
      listButton.disabled = false;
    }
  };
  const remember = el("input", { type: "checkbox", checked: remembers() });
  remember.onchange = () => setRemember(remember.checked);
  const clear = el("button", { type: "button" }, "پاک کردن کلید");
  clear.onclick = () => {
    clearKey(provider);
    reopen();
  };
  const ganjoor = el("input", { type: "checkbox", checked: settings.ganjoor });
  ganjoor.onchange = () => void save({ ganjoor: ganjoor.checked });
  const nodes: (Node | null)[] = [
    el("h3", { id: "ai-settings" }, "هوش مصنوعی"),
    el(
      "p",
      { className: "muted small note" },
      "بازنویسی و ترجمه با کلید API خودتان انجام می‌شود. متنی که می‌فرستید از مرورگر شما مستقیم به سرویسی می‌رود که این‌جا انتخاب می‌کنید و تابع شرایط همان سرویس است؛ «دست» سروری ندارد و آن را نمی‌بیند.",
    ),
    el(
      "label",
      { className: "field" },
      el("span", {}, "سرویس"),
      providerSelect,
    ),
    el("label", { className: "field" }, el("span", {}, "کلید API"), key),
    keyState,
    preset.keyUrl
      ? el(
          "p",
          { className: "small" },
          el(
            "a",
            {
              href: preset.keyUrl,
              target: "_blank",
              rel: "noopener noreferrer",
            },
            `ساختن کلید در سایت ${preset.label}`,
          ),
        )
      : null,
    el("label", { className: "field" }, el("span", {}, "مدل"), model, models),
    el(
      "label",
      { className: "checks" },
      remember,
      "کلید را روی این دستگاه نگه دار (بدون این، با بستن این زبانه پاک می‌شود)",
    ),
    el(
      "p",
      { className: "muted small note" },
      "هر کسی که به این مرورگر دسترسی دارد می‌تواند کلید نگه‌داشته‌شده را ببیند. فقط کلیدی را نگه دارید که سقف هزینه دارد.",
    ),
    el(
      "label",
      { className: "checks" },
      ganjoor,
      "لحن شاعرانه: یافتن بیت‌های واقعی در گنجور (چند واژهٔ کلیدی متن به ganjoor.net فرستاده می‌شود)",
    ),
    el("div", { className: "row" }, listButton, clear),
  ];
  return nodes.filter((node): node is Node => node !== null);
}
