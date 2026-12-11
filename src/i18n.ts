import { assistant } from "./locales/assistant";
import { help } from "./locales/help";
import { pages } from "./locales/pages";
import { migrateLegacyStorage } from "./legacy-storage";

export type UiLanguage = "en" | "fa";
export type UiLanguagePreference = "auto" | UiLanguage;

const messages = {
  en: { ...assistant.en, ...pages.en, ...help.en },
  fa: { ...assistant.fa, ...pages.fa, ...help.fa },
};
export type MessageKey = keyof typeof messages.en;

// Extension pages remember the last language so their first paint is already
// translated; settings in chrome.storage remain the source of truth. Content
// scripts share the website's localStorage, so they never use the cache.
const CACHE_KEY = "sarv-ui-language";
function cacheStorage(): Storage | undefined {
  try {
    return globalThis.location?.protocol === "chrome-extension:"
      ? globalThis.localStorage
      : undefined;
  } catch {
    return undefined;
  }
}
function cached(): UiLanguage | undefined {
  try {
    const storage = cacheStorage();
    if (storage) migrateLegacyStorage(storage);
    const value = storage?.getItem(CACHE_KEY);
    return value === "en" || value === "fa" ? value : undefined;
  } catch {
    return undefined;
  }
}

export function resolveUiLanguage(
  preference: UiLanguagePreference = "auto",
): UiLanguage {
  // Sarv's interface is Persian. The English strings remain for development
  // and automated tests, which set the hidden "en" preference.
  return preference === "en" ? "en" : "fa";
}

let current: UiLanguage = cached() ?? resolveUiLanguage();

export function uiLanguage(): UiLanguage {
  return current;
}

export function uiDirection(language = current): "ltr" | "rtl" {
  return language === "fa" ? "rtl" : "ltr";
}

/** Returns true when the language changed. */
export function setUiLanguage(preference: UiLanguagePreference): boolean {
  const next = resolveUiLanguage(preference);
  try {
    cacheStorage()?.setItem(CACHE_KEY, next);
  } catch {
    /* Storage can be unavailable; settings still apply. */
  }
  if (next === current) return false;
  current = next;
  return true;
}

/** Message text with `{name}` placeholders replaced. */
export function t(
  key: MessageKey,
  vars: Record<string, string | number> = {},
): string {
  return messages[current][key].replace(/\{(\w+)\}/g, (match, name) =>
    name in vars ? formatValue(vars[name]) : match,
  );
}

function formatValue(value: string | number) {
  return typeof value === "number" ? formatNumber(value) : value;
}

/** Persian uses Persian digits. */
export function formatNumber(value: number): string {
  return value.toLocaleString(current === "fa" ? "fa-IR" : "en-US");
}

/**
 * Translate static markup: `data-i18n="key"` sets the text, and
 * `data-i18n-attr="title:key;aria-label:key"` sets attributes.
 */
export function applyI18n(root: ParentNode = document): void {
  for (const node of root.querySelectorAll<HTMLElement>("[data-i18n]"))
    node.textContent = t(node.dataset.i18n as MessageKey);
  for (const node of root.querySelectorAll<HTMLElement>("[data-i18n-attr]"))
    for (const pair of node.dataset.i18nAttr!.split(";")) {
      const [attribute, key] = pair.split(":").map((part) => part.trim());
      if (attribute && key) node.setAttribute(attribute, t(key as MessageKey));
    }
}

/** Language and direction for an extension page's document. */
export function localizeDocument(): void {
  document.documentElement.lang = current;
  document.documentElement.dir = uiDirection();
  applyI18n();
}
