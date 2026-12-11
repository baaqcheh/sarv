/**
 * The website without a server (SARV_STATIC): rewriting and translation with
 * the visitor's own API key, sent from the browser straight to the provider
 * they pick. Loaded only by the static build.
 *
 * Without a key of their own, and when the build sets SARV_SHARED_AI_URL,
 * visitors can use Sarv's shared Claude instead: a Cloudflare Worker
 * (worker/) that holds one key and a daily ceiling for everyone. Their own
 * key always wins.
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
import { t } from "../../src/i18n";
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

const KEY_PREFIX = "sarv.aiKey.";
const REMEMBER = "sarv.aiKey.remember";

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

/** A key and a model, or the shared Claude: rewriting can start. */
export function ready(settings: Settings) {
  if (usesShared(settings)) return true;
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

// ---------- Sarv's shared Claude ----------

/** The worker's address, set at build time; "" when this build has none. */
export const SHARED_URL = SARV_SHARED_AI_URL;
const SHARED_OFF = "sarv.sharedAi.off";
const SHARED_SEEN = "sarv.sharedAi.seen";

/** The shared Claude exists in this build and the visitor has not turned it off. */
export function sharedChosen() {
  return !!SHARED_URL && store("local")?.getItem(SHARED_OFF) !== "1";
}

function setSharedChosen(on: boolean) {
  if (on) store("local")?.removeItem(SHARED_OFF);
  else store("local")?.setItem(SHARED_OFF, "1");
}

/** Rewriting goes through the shared Claude: no key of their own, and the
 * shared mode on. A key of their own always wins. */
export function usesShared(settings: Settings) {
  return !hasKey(settings) && sharedChosen();
}

/** Whether the visitor has read what the shared mode sends where. */
export function sharedIntroSeen() {
  return store("local")?.getItem(SHARED_SEEN) === "1";
}

export function markSharedIntroSeen() {
  store("local")?.setItem(SHARED_SEEN, "1");
}

export interface Quota {
  remaining: number;
  limit: number;
  resetAt: string;
  /** This visitor's share of the day (the worker's per-visitor cap). */
  clientRemaining?: number;
  clientLimit?: number;
}

let lastQuota: Quota | undefined;

function readQuota(data: any): Quota | undefined {
  return typeof data?.remaining === "number" &&
    typeof data?.limit === "number" &&
    typeof data?.resetAt === "string"
    ? {
        remaining: data.remaining,
        limit: data.limit,
        resetAt: data.resetAt,
        ...(typeof data.clientRemaining === "number" &&
        typeof data.clientLimit === "number"
          ? { clientRemaining: data.clientRemaining, clientLimit: data.clientLimit }
          : {}),
      }
    : undefined;
}

/** Why the shared Claude can't be used until the day turns, as last seen:
 * the day's ceiling for everyone, or this visitor's share. "" when it can. */
export function sharedUsedUp(): string {
  if (!lastQuota || Date.parse(lastQuota.resetAt) <= Date.now()) return "";
  if (lastQuota.remaining === 0) return t("sharedAi.limitReached");
  if (lastQuota.clientRemaining === 0)
    return t("sharedAi.clientLimit", { limit: lastQuota.clientLimit ?? 0 });
  return "";
}

/** Today's remaining uses for everyone; null when the worker can't say. */
export async function sharedQuota(): Promise<Quota | null> {
  if (!SHARED_URL) return null;
  try {
    const response = await fetch(`${SHARED_URL}/v1/quota`, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(8000),
    });
    const quota = readQuota(await response.json());
    if (!response.ok || !quota) return null;
    lastQuota = quota;
    return quota;
  } catch {
    return null;
  }
}

function sharedError(status: number, data: any) {
  switch (data?.error) {
    case "daily_limit":
      return t("sharedAi.limitReached");
    case "client_limit":
      return t("sharedAi.clientLimit", {
        limit: typeof data.clientLimit === "number" ? data.clientLimit : 0,
      });
    case "region":
      return t("sharedAi.region");
    case "too_long":
      return t("sharedAi.tooLong", {
        max: typeof data.maxChars === "number" ? data.maxChars : 6000,
      });
    case "body_too_large":
      return t("sharedAi.tooLong", { max: 6000 });
    case "refused":
      return t("sharedAi.refused");
    case "busy":
    case "timeout":
      return t("sharedAi.busy");
    case "unavailable":
    case "not_configured":
      return t("sharedAi.unavailable");
  }
  return status === 429 ? t("sharedAi.busy") : t("sharedAi.failed");
}

/** Rewrite or translate with the shared Claude; `null` when cancelled. Only
 * the fields the worker allows are sent: it builds the prompt itself. */
export async function runShared(
  settings: Settings,
  request: TransformRequest,
  signal: AbortSignal,
): Promise<{ text: string; note: string } | null> {
  let verses: { text: string; poet: string }[] | undefined;
  if (request.style === "poetic" && settings.ganjoor) {
    try {
      const found = await findVerses(request.text, signal);
      verses = found
        .filter((verse) => verse.text.length <= 300 && verse.poet.length <= 60)
        .slice(0, 5)
        .map(({ text, poet }) => ({ text, poet }));
    } catch {}
    if (signal.aborted) return null;
  }
  const body = {
    operation: request.operation,
    text: request.text,
    ...(request.operation === "translate"
      ? { targetLanguage: request.targetLanguage }
      : { style: request.style }),
    ...(request.register ? { register: request.register } : {}),
    ...(request.englishInLatin ? { englishInLatin: true } : {}),
    ...(verses?.length ? { verses } : {}),
  };
  let response: Response;
  try {
    response = await fetch(`${SHARED_URL}/v1/write`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "omit",
      referrerPolicy: "no-referrer",
      // The worker gives Anthropic 120 seconds; wait a little longer.
      signal: AbortSignal.any([signal, AbortSignal.timeout(135_000)]),
    });
  } catch (error) {
    if (signal.aborted) return null;
    throw new Error(
      (error as Error).name === "TimeoutError"
        ? t("sharedAi.busy")
        : t("sharedAi.offline"),
    );
  }
  const data = await response.json().catch(() => ({}));
  if (signal.aborted) return null;
  lastQuota = readQuota(data) ?? lastQuota;
  if (!response.ok || typeof data?.text !== "string" || !data.text)
    throw new Error(sharedError(response.status, data));
  return {
    text: data.text,
    note:
      lastQuota?.clientRemaining !== undefined
        ? t("sharedAi.noteYours", { remaining: lastQuota.clientRemaining })
        : t("sharedAi.note", { remaining: lastQuota?.remaining ?? 0 }),
  };
}

/** The shared Claude's part of the «هوش مصنوعی» settings. */
function sharedSettings(settings: Settings): Node[] {
  const toggle = el("input", { type: "checkbox", checked: sharedChosen() });
  const state = el("p", { className: "muted small", "aria-live": "polite" });
  const update = async () => {
    if (hasKey(settings)) {
      state.textContent = t("sharedAi.ownKeyWins");
      return;
    }
    if (!sharedChosen()) {
      state.textContent = "";
      return;
    }
    const quota = await sharedQuota();
    state.textContent = !quota
      ? t("sharedAi.quotaUnknown")
      : quota.clientRemaining !== undefined
        ? t("sharedAi.remainingYours", {
            clientRemaining: quota.clientRemaining,
            clientLimit: quota.clientLimit ?? 0,
            remaining: quota.remaining,
            limit: quota.limit,
          })
        : t("sharedAi.remaining", {
            remaining: quota.remaining,
            limit: quota.limit,
          });
  };
  toggle.onchange = () => {
    setSharedChosen(toggle.checked);
    // Turning it on in settings is reading the note right below.
    if (toggle.checked) markSharedIntroSeen();
    void update();
  };
  void update();
  return [
    el("label", { className: "checks" }, toggle, t("sharedAi.option")),
    el("p", { className: "muted small note" }, t("sharedAi.optionHelp")),
    state,
  ];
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
    ...(SHARED_URL ? sharedSettings(settings) : []),
    el(
      "p",
      { className: "muted small note" },
      SHARED_URL
        ? t("sharedAi.ownKeyNote")
        : "بازنویسی و ترجمه با کلید API خودتان انجام می‌شود. متنی که می‌فرستید از مرورگر شما مستقیم به سرویسی می‌رود که این‌جا انتخاب می‌کنید و تابع شرایط همان سرویس است؛ «سرو» سروری ندارد و آن را نمی‌بیند.",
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
