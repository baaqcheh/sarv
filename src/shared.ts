import type { Category, Issue } from "./engine";
import type { WritingLanguage } from "./language";
import { t, type UiLanguagePreference } from "./i18n";
import type { ApiProviderId } from "./ai-providers";
import { DEFAULT_FONT, type FontId } from "./fonts";
export interface CustomPrompt {
  id: string;
  name: string;
  instruction: string;
}
export interface Settings {
  theme: "system" | "light" | "dark";
  /** Typeface for Sarv's own interface. */
  font: FontId;
  customPrompts: CustomPrompt[];
  enabled: boolean;
  disabledSites: string[];
  dictionary: string[];
  /** Formal or colloquial Persian; auto follows each text's own register. */
  persianRegister: "auto" | "formal" | "casual";
  /** The poetic tone looks up real couplets on Ganjoor. */
  ganjoor: boolean;
  /** English words Persian has not adopted are written in English letters:
   * a card when typed in Persian letters, and directly in dictation. */
  englishInLatin: boolean;
  /** Typos Sarv is sure of are fixed once the word is finished; each fix
   * can be changed back. Everything else stays a card. */
  fixAsYouType: boolean;
  /** Sarv's interface is Persian; "en" is a hidden setting for tests. */
  uiLanguage: UiLanguagePreference;
  categories: Record<Category, boolean>;
  /** CLIs through the local helper, or an API with the user's own key. */
  aiProvider: "auto" | "claude" | "codex" | ApiProviderId;
  /** Model for the helper's CLIs. */
  aiModel: string;
  /** Model per API provider. */
  aiModels: Partial<Record<ApiProviderId, string>>;
  /** Address per API provider, when it differs from the preset. */
  aiBaseUrls: Partial<Record<ApiProviderId, string>>;
  /** The web editor (iA Writer style): Markdown marks drawn beside the text. */
  showMarkdown: boolean;
  /** Text AI wrote shows in its own ink. */
  showAi: boolean;
  /** That ink: a spectrum, a hue per word (after iA Writer), or soft grey. */
  aiInk: "spectrum" | "soft";
  /** Dim all but the current sentence or paragraph. */
  focusMode: "off" | "sentence" | "paragraph";
  /** Keep the caret line near the middle of the page while typing. */
  typewriter: boolean;
  /** Focus mode turns typewriter scrolling on until it ends. */
  typewriterInFocus: boolean;
  /** The PDF: page, margins and type, shown in the preview pane. */
  print: PrintSettings;
}
export interface PrintSettings {
  page: "A4" | "A5" | "Letter";
  margin: "narrow" | "normal" | "wide";
  /** "same": the writing face. */
  font: FontId | "same";
  /** In points. */
  size: number;
  leading: number;
  justify: boolean;
  /** The title atop every page but the first. */
  header: boolean;
  numbers: boolean;
}
export const DEFAULT_PRINT: PrintSettings = {
  page: "A4",
  margin: "normal",
  font: "same",
  size: 12,
  leading: 1.9,
  justify: true,
  header: true,
  numbers: true,
};
export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  font: DEFAULT_FONT,
  customPrompts: [],
  enabled: true,
  aiProvider: "auto",
  aiModel: "",
  aiModels: {},
  aiBaseUrls: {},
  disabledSites: [],
  dictionary: [],
  persianRegister: "auto",
  ganjoor: true,
  englishInLatin: false,
  fixAsYouType: true,
  uiLanguage: "auto",
  categories: {
    correctness: true,
    clarity: true,
    engagement: true,
    delivery: true,
  },
  showMarkdown: true,
  showAi: true,
  aiInk: "spectrum",
  focusMode: "off",
  typewriter: false,
  typewriterInFocus: true,
  print: DEFAULT_PRINT,
};
/** Settings live in the extension's storage, or the page's in the apps. */
const extensionStorage = () =>
  typeof chrome !== "undefined" ? chrome.storage?.local : undefined;
async function readStored(): Promise<Partial<Settings> | undefined> {
  const storage = extensionStorage();
  if (storage)
    return (await storage.get("settings")).settings as Partial<Settings>;
  try {
    return (
      JSON.parse(localStorage.getItem("sarv.settings") ?? "null") ?? undefined
    );
  } catch {
    return undefined;
  }
}
async function writeStored(settings: Settings) {
  const storage = extensionStorage();
  if (storage) await storage.set({ settings });
  else localStorage.setItem("sarv.settings", JSON.stringify(settings));
}
export async function getSettings(): Promise<Settings> {
  const settings = await readStored();
  return {
    ...DEFAULT_SETTINGS,
    ...settings,
    categories: { ...DEFAULT_SETTINGS.categories, ...settings?.categories },
    print: { ...DEFAULT_PRINT, ...settings?.print },
  };
}
export async function updateSettings(
  patch: Partial<Settings>,
): Promise<Settings> {
  const settings = { ...(await getSettings()), ...patch };
  await writeStored(settings);
  return settings;
}
export type RewriteStyle =
  | "custom"
  | "rephrase"
  | "confident"
  | "simple"
  | "improve"
  | "concise"
  | "formal"
  | "colloquial"
  | "polite"
  | "official"
  | "friendly"
  | "poetic"
  | "fix"
  | "translate-auto"
  | "translate-en"
  | "translate-fa";
export function isTranslation(style?: RewriteStyle) {
  return typeof style === "string" && style.startsWith("translate-");
}
export interface RewriteView {
  phase: "loading" | "ready" | "error";
  style: RewriteStyle;
  scope: "selection" | "field";
  customPromptId?: string;
  original?: string;
  result?: string;
  provider?: string;
  model?: string;
  targetLanguage?: WritingLanguage;
  error?: string;
}
export interface Snapshot {
  editorId: string;
  version: number;
  issues: Issue[];
  words: number;
  score: number;
  tone: string;
  readingMinutes: number;
  enabled: boolean;
  limited: boolean;
  checking?: boolean;
  checkError?: string;
  language?: WritingLanguage;
  tabId?: number;
  frameId?: number;
  canUndo?: boolean;
  rewrite?: RewriteView;
}
export function categoryLabel(category: Category | "all"): string {
  return t(`category.${category}`);
}
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text?: string,
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
}

export function undoButton(available: boolean, undo: () => void) {
  const button = el("button", "icon undo-control");
  button.type = "button";
  button.title = button.ariaLabel = t("assistant.undoLast");
  button.disabled = !available;
  button.innerHTML =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m8 4-5 5 5 5M3 9h11a7 7 0 0 1 0 14"/></svg>';
  button.onclick = undo;
  return button;
}
