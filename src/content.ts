import type { Issue, Category } from "./engine";
import { textStatistics } from "./statistics";
import {
  getSettings,
  updateSettings,
  el,
  undoButton,
  categoryLabel,
  isTranslation,
  type Settings,
  type Snapshot,
} from "./shared";
import { styles } from "./content-style";
import { themeStyles, resolvedTheme } from "./theme";
import { lookalikeChange, type LetterKey } from "./lookalike";
import { fontStack, loadFont } from "./fonts";
import {
  dictationPane,
  dictationStyles,
  updateMeter,
  LEVEL_BARS,
  MIC_ICON,
  type DictationView,
} from "./dictation-ui";
import { shortcutLabels, shortcutAction } from "./shortcuts";
import {
  fixesToMake,
  followTyping,
  madeFixCards,
  type MadeFix,
  type TypedSpan,
} from "./fix-as-you-type";
import {
  caretOffset,
  editorText,
  editorRange,
  selectedOffsets,
} from "./editor-text";
import {
  rewritePane,
  translationPane,
  rewriteStyles,
  tabPill,
} from "./rewrite-ui";
import type { RewriteView, RewriteStyle } from "./shared";
import { createExtensionContext } from "./extension-context";
import type { WritingLanguage } from "./language";
import {
  formatNumber,
  setUiLanguage,
  t,
  uiDirection,
  uiLanguage,
  type MessageKey,
} from "./i18n";

type Editor = HTMLTextAreaElement | HTMLInputElement | HTMLElement;
interface Session {
  editor: Editor;
  id: string;
  version: number;
  text: string;
  issues: Issue[];
  dismissed: Set<string>;
  checking?: boolean;
  checkError?: string;
  language?: WritingLanguage;
  checkKey?: string;
  /** Asks left while the context model is still scoring this text. */
  pendingTries?: number;
  /** Fixing as the writer types: what they typed in one go, the caret
   * before the current input, the fixes made, and words changed back. */
  typed?: TypedSpan | null;
  caretBefore?: number | null;
  made: MadeFix[];
  refused: Set<string>;
  /** The last fix, while nothing has been typed since: Undo changes it back. */
  lastFix?: MadeFix & { after: string };
  /** The fix that Undo last changed back (a second Undo may restore it). */
  changedBack?: MadeFix;
  editing?: boolean;
  rewrite?: RewriteView & {
    requestId: string;
    source: string;
    offset: number;
    length: number;
  };
}
let settings: Settings;
let session: Session | null = null;
let panelOpen = false;
let compact = false;
let panelMode: "suggestions" | "rewrite" | "translate" | "voice" =
  "suggestions";
/** Dictation: what the voice pane shows, the meter, and where text goes. */
let dictation: DictationView | null = null;
let levels: number[] = [];
let caret: { editor: Editor; text: string; offset: number } | null = null;
let selection: {
  editor: Editor;
  text: string;
  offset: number;
  length: number;
} | null = null;
let filter: Category | "all" = "all";
let selected = 0;
let timer: ReturnType<typeof setTimeout>;
let checkRevision = 0;
let checkQueue: Promise<unknown> = Promise.resolve();
let wordTargets: Array<{
  issueId: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}> = [];
let wordPress: { editor: Editor; x: number; y: number; moved: boolean } | null =
  null;
let pointer: { x: number; y: number } | null = null;
let selectionDismissed = false;
let hoveredIssueId: string | undefined;
let cursorOverride: { editor: Editor; value: string; priority: string } | null =
  null;
let composing = false;
let listOpen = false;
// A message key, translated when announced so it follows the UI language.
let status: MessageKey | "" = "";
let undoState: {
  editor: Editor;
  before: string;
  after: string;
  original: string;
  issue: Issue;
} | null = null;
const sessions = new WeakMap<Editor, Session>();
const listeners = new AbortController();
const observers = new Set<WeakRef<MutationObserver | ResizeObserver>>();
const context = createExtensionContext(() => {
  clearTimeout(timer);
  checkRevision++;
  listeners.abort();
  for (const reference of observers) reference.deref()?.disconnect();
  observers.clear();
  session = null;
  selection = null;
  undoState = null;
  panelOpen = false;
  wordTargets = [];
  wordPress = null;
  clearWordHover();
  ui.replaceChildren();
  marks.replaceChildren();
  host.remove();
});
function listen<K extends keyof DocumentEventMap>(
  target: EventTarget,
  type: K,
  listener: (event: DocumentEventMap[K]) => void,
  options: AddEventListenerOptions | boolean = {},
) {
  target.addEventListener(
    type,
    (event) => {
      if (context.available()) listener(event as DocumentEventMap[K]);
    },
    {
      ...(typeof options === "boolean" ? { capture: options } : options),
      signal: listeners.signal,
    },
  );
}
function observe<T extends MutationObserver | ResizeObserver>(observer: T): T {
  for (const reference of observers)
    if (!reference.deref()) observers.delete(reference);
  observers.add(new WeakRef(observer));
  return observer;
}
function notify(message: unknown) {
  void context.call(() => chrome.runtime.sendMessage(message)).catch(() => {});
}
const host = document.createElement("sarv-assistant");
const shadow = host.attachShadow({ mode: "open" });
const style = el("style");
style.textContent = themeStyles + styles + rewriteStyles + dictationStyles;
shadow.append(style);
const marks = el("div");
const ui = el("div");
const hoverMarks = el("div");
hoverMarks.setAttribute("aria-hidden", "true");
shadow.append(marks, hoverMarks, ui);
const selectionActions = el("div", "selection-actions");
selectionActions.setAttribute("role", "toolbar");
shadow.append(selectionActions);
const mirror = el("div", "text-mirror");
mirror.setAttribute("aria-hidden", "true");
mirror.style.cssText =
  "position:fixed;visibility:hidden;pointer-events:none;white-space:pre-wrap;overflow:hidden;";
shadow.append(mirror);
/** Language, direction and module-level labels of the shadow UI. */
function applyLanguage() {
  host.lang = uiLanguage();
  host.dir = uiDirection();
  selectionActions.setAttribute("aria-label", t("assistant.selectionToolbar"));
}
applyLanguage();
/** Points from the original to the replacement in the reading direction. */
function arrow() {
  return uiDirection() === "rtl" ? "←" : "→";
}
function ensureHost() {
  if (!host.isConnected)
    (document.body || document.documentElement).append(host);
  // The chosen typeface, only once Sarv is in use on the page.
  if (settings) void loadFont(settings.font, chrome.runtime.getURL);
}
/**
 * What the last frame showed, so motion plays only when something changes:
 * the whole interface is rebuilt on every keystroke and scroll.
 */
const onScreen = {
  panel: false,
  panelAt: 0,
  cardAt: 0,
  tabAt: 0,
  card: "",
  cardIndex: 0,
  mode: "",
  pill: { tab: -1, from: -1, at: 0 },
  micEditor: null as Editor | null,
  micAt: 0,
  cardFrom: "",
  modeAt: 0,
  /** When each underline first appeared. */
  marks: new Map<string, number>(),
};
/**
 * Plays an entrance on a rebuilt node as if the node had stayed: a rebuild
 * in the middle of the animation picks up where the last one left off.
 */
const ENTRANCE = 600;
function play(node: HTMLElement, className: string, since: number) {
  const age = performance.now() - since;
  if (age > ENTRANCE) return;
  node.classList.add(className);
  node.style.setProperty("--age", `${Math.round(age)}ms`);
}
/** An underline's identity that survives typing earlier in the text. */
function markKeys(issues: Issue[]) {
  const seen = new Map<string, number>();
  return issues.map((issue) => {
    const base = `${issue.id.split(":")[0]}|${issue.original}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return `${base}|${n}`;
  });
}
function isField(e: unknown): e is Editor {
  if (
    !(e instanceof HTMLElement) ||
    e.closest(
      'sarv-assistant,[data-sarv="false"],[data-vira="false"],pre,code,[role="spinbutton"]',
    ) ||
    ["numeric", "decimal", "tel"].includes(e.getAttribute("inputmode") || "") ||
    e.getAttribute("aria-disabled") === "true" ||
    e.getAttribute("aria-readonly") === "true"
  )
    return false;
  if (e instanceof HTMLTextAreaElement || e instanceof HTMLInputElement) {
    if (e.disabled || e.readOnly || e.getAttribute("aria-readonly") === "true")
      return false;
    if (e instanceof HTMLInputElement && !["text", ""].includes(e.type))
      return false;
    if (
      /password|one-time|cc-|credit|card|username|email|address|tel|search/i.test(
        [e.autocomplete, e.name, e.id, e.getAttribute("aria-label")].join(" "),
      )
    )
      return false;
    // HTML type=text is also used for amounts, PINs and constrained number fields.
    const pattern = e.getAttribute("pattern") || "";
    if (
      pattern &&
      !/[a-zA-Z]/.test(pattern.replace(/\\d/g, "")) &&
      /[0-9]|\\d/.test(pattern)
    )
      return false;
    return true;
  }
  return (
    e.isContentEditable &&
    e.getAttribute("contenteditable") !== "false" &&
    e.getAttribute("aria-readonly") !== "true"
  );
}
function fieldFrom(target: EventTarget | null): Editor | null {
  if (!(target instanceof HTMLElement)) return null;
  const field = target.closest(
    'textarea,input,[contenteditable="true"],[contenteditable=""],[contenteditable="plaintext-only"]',
  );
  return isField(field) ? field : null;
}
function read(e: Editor): string {
  return e instanceof HTMLTextAreaElement || e instanceof HTMLInputElement
    ? e.value
    : editorText(e);
}
function enabled() {
  return (
    context.available() &&
    settings?.enabled &&
    !settings.disabledSites.includes(location.hostname)
  );
}
function visibleIssues() {
  return (session?.issues || []).filter((i) => !session!.dismissed.has(key(i)));
}
function key(i: Issue) {
  return `${i.ruleId}:${i.offset}:${i.original}`;
}
function filtered() {
  return visibleIssues().filter(
    (i) => filter === "all" || i.category === filter,
  );
}
function sendState() {
  if (!context.available() || !session) return;
  const stats = textStatistics(session.text.slice(0, 20000));
  const issues = visibleIssues();
  const state: Snapshot = {
    editorId: session.id,
    version: session.version,
    issues,
    words: stats.words,
    score: Math.max(
      0,
      100 -
        issues.reduce((n, i) => n + (i.category === "correctness" ? 7 : 3), 0),
    ),
    tone: stats.tone,
    readingMinutes: stats.readingMinutes,
    enabled: !!enabled(),
    limited: session.text.length > 20000,
    checking: session.checking,
    checkError: session.checkError,
    language: session.language,
    canUndo:
      !!undoState &&
      undoState.editor === session.editor &&
      read(session.editor) === undoState.after,
    rewrite: session.rewrite
      ? {
          phase: session.rewrite.phase,
          style: session.rewrite.style,
          customPromptId: session.rewrite.customPromptId,
          scope: session.rewrite.scope,
          original: session.rewrite.original,
          result: session.rewrite.result,
          provider: session.rewrite.provider,
          model: session.rewrite.model,
          error: session.rewrite.error,
          targetLanguage: session.rewrite.targetLanguage,
        }
      : undefined,
  };
  notify({ type: "SNAPSHOT", state });
}
function deactivate() {
  checkRevision++;
  // Words already spoken are kept: a transcription in progress finishes and
  // goes into its field, or is shown to copy if that field is gone.
  if (dictation?.phase !== "transcribing") cancelDictation(false);
  cancelRewrite(false);
  selection = null;
  selectionActions.replaceChildren();
  session = null;
  panelOpen = false;
  wordTargets = [];
  wordPress = null;
  clearWordHover();
  ui.replaceChildren();
  marks.replaceChildren();
  notify({ type: "CLEAR_STATE" });
}
function activate(editor: Editor) {
  if (!context.available()) return;
  if (session?.editor === editor) {
    schedule();
    return;
  }
  // Tell the background which frame the writer is in, for dictation started
  // from the toolbar or shortcut.
  notify({ type: "FRAME_ACTIVE" });
  let next = sessions.get(editor);
  if (!next) {
    next = {
      editor,
      id: crypto.randomUUID(),
      version: 0,
      text: "",
      issues: [],
      dismissed: new Set(),
      made: [],
      refused: new Set(),
    };
    sessions.set(editor, next);
    const own = next;
    listen(editor, "beforeinput", () => {
      if (!fixing) own.caretBefore = caretIn(editor);
    });
    listen(editor, "keydown", (event) => {
      // The browser would undo the fix together with the word typed before
      // it: Undo right after a fix changes only the fix back.
      const undo =
        (event.metaKey || event.ctrlKey) &&
        !event.shiftKey &&
        !event.altKey &&
        // By key position: a Persian layout gives «ظ» for Z.
        (event.code === "KeyZ" || event.key.toLowerCase() === "z");
      if (undo && changeBackLastFix(own)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    });
    listen(editor, "input", (event) => {
      if (!fixing) {
        own.lastFix = undefined;
        const type = (event as InputEvent).inputType ?? "";
        own.typed = followTyping(
          own.typed ?? null,
          type,
          own.caretBefore ?? null,
          caretIn(editor),
        );
        own.caretBefore = undefined;
        if (type === "historyUndo") noteChangedBack(own);
        else own.changedBack = undefined;
      }
      if (session?.editor === editor && !composing) schedule();
    });
    listen(editor, "scroll", position, { passive: true });
    listen(editor, "compositionstart", () => {
      checkRevision++;
      if (session?.editor === editor) session.checkKey = undefined;
      composing = true;
      clearTimeout(timer);
    });
    listen(editor, "compositionend", () => {
      composing = false;
      schedule();
    });
    observe(
      new ResizeObserver(() => {
        if (!context.available()) return;
        if (session?.editor === editor) position();
      }),
    ).observe(editor);
    if (
      !(
        editor instanceof HTMLTextAreaElement ||
        editor instanceof HTMLInputElement
      )
    ) {
      // Controlled editors can intercept paste/input and commit text through React
      // without an input event reaching document. Observe the actual DOM commit.
      observe(
        new MutationObserver(() => {
          if (!context.available()) return;
          if (
            session?.editor === editor &&
            !composing &&
            read(editor) !== session.text
          )
            schedule();
        }),
      ).observe(editor, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    }
  }
  cancelRewrite(false);
  clearWordHover();

  selection = null;
  session = next;
  selected = 0;
  status = "";
  undoState = null;
  run();
}
function schedule() {
  if (!context.available()) return;
  // Refocusing unchanged text must not cancel an in-flight check or redraw a form.
  if (
    session?.checkKey &&
    read(session.editor) === session.text &&
    !session.checkError
  )
    return;
  checkRevision++;
  clearTimeout(timer);
  timer = setTimeout(run, 150);
}
async function run() {
  if (!context.available() || !session || composing) return;
  if (!session.editor.isConnected || !isField(session.editor)) {
    deactivate();
    return;
  }
  const text = read(session.editor);
  const nextCheckKey = JSON.stringify([
    text,
    enabled(),
    settings.categories,
    settings.dictionary,
  ]);
  if (
    session.checkKey === nextCheckKey &&
    !session.checking &&
    !session.checkError
  ) {
    sendState();
    render();
    position();
    return;
  }
  const changed = text !== session.text;
  if (changed) {
    if (!undoState || undoState.after !== text) status = "";
    if (session.rewrite) {
      cancelRewrite(false);
      session.rewrite = undefined;
    }
    // Selection can already describe the newly committed DOM while this
    // debounced check still holds the previous draft. Keep that valid range.
    if (selection?.editor !== session.editor || selection.text !== text)
      selection = null;
    session.dismissed.clear();
    session.version++;
    session.text = text;
  }
  const current = session;
  current.checkKey = nextCheckKey;
  const revision = ++checkRevision;
  // Asking again for the context model's cards keeps the cards already shown.
  const refreshing = current.pendingTries !== undefined && !changed;
  if (!refreshing) {
    current.pendingTries = undefined;
    current.issues = [];
  }
  current.checkError = undefined;
  current.checking = !!enabled() && !refreshing;
  sendState();
  render();
  position();
  if (enabled()) {
    try {
      // During a cold start or a difficult spelling search, retain only the latest
      // pending draft for this frame instead of sending a backlog of old inputs.
      const request = checkQueue.then(() => {
        if (session !== current || revision !== checkRevision) return null;
        return context.call(() =>
          chrome.runtime.sendMessage({
            type: "CHECK_TEXT",
            text: text.slice(0, 20000),
          }),
        );
      });
      checkQueue = request.catch(() => {});
      const result = await request;
      if (
        session !== current ||
        revision !== checkRevision ||
        !current.editor.isConnected ||
        read(current.editor) !== text
      ) {
        // Typing went on during the check: its sure fixes still hold for
        // the words before the caret.
        if (session === current && result?.ok)
          fixAsTyped(current, text, result.issues);
        return;
      }
      if (result?.retryAfterMs) {
        current.language = result.language;
        sendState();
        render();
        position();
        // Only the local engine's bounded startup state retries automatically.
        // Typing replaces this timer, and context teardown cancels it as usual.
        timer = setTimeout(
          run,
          Math.min(3000, Math.max(500, result.retryAfterMs)),
        );
        return;
      }
      current.language = result?.language ?? current.language;
      if (!result?.ok)
        throw new Error(result?.error || t("error.checkUnavailable"));
      if (fixAsTyped(current, text, result.issues)) return;
      current.issues = withMadeFixes(current, text, result.issues);
      current.language = result.language;
      // The context model was still scoring a long draft: show these cards
      // and ask again for its own. Typing replaces this timer.
      const tries = current.pendingTries ?? 10;
      if (result.pending && tries > 0) {
        current.pendingTries = tries - 1;
        current.checkKey = undefined;
        timer = setTimeout(run, 1000);
      } else current.pendingTries = undefined;
    } catch (error) {
      if (session !== current || revision !== checkRevision) return;
      current.checkError =
        error instanceof Error ? error.message : t("error.checkUnavailable");
    }
  }
  if (session !== current || revision !== checkRevision) return;
  current.checking = false;
  selected = Math.min(selected, Math.max(0, filtered().length - 1));
  sendState();
  render();
  position();
}
function button(
  label: string,
  cls: string,
  action: (event: MouseEvent) => void,
  title?: string,
) {
  const b = el("button", cls, label);
  b.type = "button";
  if (title) {
    b.title = title;
    b.setAttribute("aria-label", title);
  }
  b.addEventListener("click", (event) => {
    if (context.available()) action(event);
  });
  return b;
}
function render() {
  const openDetails = [
    ...ui.querySelectorAll<HTMLDetailsElement>(".panel details[open]"),
  ].map((node) => ({
    className: node.className,
    label: node.querySelector("summary")?.textContent,
    issue: node.closest<HTMLElement>(".card")?.dataset.issueId,
  }));
  const focused = shadow.activeElement;
  const restore =
    focused instanceof HTMLButtonElement && focused.closest(".panel");
  const label = restore ? focused.ariaLabel || focused.textContent : null;
  renderSurface();
  for (const node of ui.querySelectorAll<HTMLDetailsElement>(
    ".panel details",
  )) {
    if (
      openDetails.some(
        (previous) =>
          previous.className === node.className &&
          previous.label === node.querySelector("summary")?.textContent &&
          previous.issue ===
            node.closest<HTMLElement>(".card")?.dataset.issueId,
      )
    )
      node.open = true;
  }
  if (restore && panelOpen) {
    const controls = [
      ...shadow.querySelectorAll<HTMLButtonElement>(
        ".panel button:not(:disabled)",
      ),
    ];
    (
      controls.find(
        (button) => (button.ariaLabel || button.textContent) === label,
      ) ??
      shadow.querySelector<HTMLButtonElement>(
        ".rewrite-box button:not(:disabled)",
      ) ??
      controls[0]
    )?.focus({ preventScroll: true });
  }
}
function renderSurface() {
  host.dataset.theme = resolvedTheme(settings?.theme ?? "system");
  host.style.setProperty("--font", fontStack(settings?.font));
  host.style.colorScheme = host.dataset.theme;
  const editingPrompt = shadow.activeElement;
  if (
    session &&
    enabled() &&
    panelOpen &&
    editingPrompt?.closest(".prompt-manager") &&
    (editingPrompt instanceof HTMLInputElement ||
      editingPrompt instanceof HTMLTextAreaElement)
  )
    return;
  wordTargets = [];
  ui.replaceChildren();
  marks.replaceChildren();
  if (!session || !enabled()) {
    selectionActions.replaceChildren();
    clearWordHover();
    // Dictated words whose field went away stay on screen to copy.
    if (dictation?.phase === "error" && dictation.text) {
      ensureHost();
      const panel = el("section", "panel standalone");
      panel.setAttribute("aria-label", t("dictation.title"));
      const head = el("div", "head");
      head.append(
        el("span", "title", t("dictation.title")),
        button(
          "×",
          "icon",
          () => {
            dictation = null;
            render();
          },
          t("assistant.close"),
        ),
      );
      panel.append(
        head,
        dictationPane(
          dictation,
          {
            download() {},
            grant() {},
            stop() {},
            cancel() {},
            retry() {
              dictation = null;
              render();
            },
            copy: (text) =>
              void navigator.clipboard.writeText(text).catch(() => {}),
          },
          levels,
        ),
      );
      ui.append(panel);
    }
    return;
  }
  ensureHost();
  const issues = visibleIssues();
  const announce = el(
    "span",
    "visually-hidden",
    session.rewrite?.phase === "loading"
      ? isTranslation(session.rewrite.style)
        ? t("rewrite.translating")
        : t("rewrite.rewriting")
      : status && t(status),
  );
  announce.setAttribute("role", "status");
  ui.append(announce);
  if (!panelOpen) {
    onScreen.panel = false;
    onScreen.pill.tab = -1;
    return;
  }
  const panel = el("section", "panel");
  if (!onScreen.panel) onScreen.panelAt = performance.now();
  onScreen.panel = true;
  play(panel, "enter", onScreen.panelAt);
  panel.setAttribute("aria-label", t("assistant.panel"));
  const head = el("div", "head");
  const logo = el("img", "brand-icon");
  logo.src = chrome.runtime.getURL("brand/icon.png");
  logo.alt = "";
  logo.width = logo.height = 26;
  head.append(logo, el("span", "title", t("assistant.title")));
  const tools = el("div", "head-actions");
  const mic = button(
    "",
    "icon mic-control",
    (event?: Event) => {
      if (event && !event.isTrusted) return;
      if (dictation?.phase === "recording") void stopDictation();
      else void startDictation();
    },
    dictation?.phase === "recording"
      ? t("dictation.stop")
      : t("dictation.start"),
  );
  mic.innerHTML = MIC_ICON;
  mic.setAttribute("aria-pressed", String(dictation?.phase === "recording"));
  tools.append(mic);
  tools.append(
    undoButton(!!undoState && read(session.editor) === undoState.after, () => {
      void undo();
    }),
    button(
      "⚙",
      "icon",
      () => notify({ type: "OPEN_SETTINGS" }),
      t("assistant.openSettings"),
    ),
    button("×", "icon", () => closePanel(), t("assistant.close")),
  );
  head.append(tools);
  panel.append(head);
  if (!compact) {
    const tabs = el("div", "rewrite-tabs");
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", t("assistant.tools"));
    for (const mode of ["suggestions", "rewrite", "translate"] as const) {
      const tab = button(
        mode === "suggestions"
          ? t("assistant.tab.suggestions")
          : mode === "rewrite"
            ? t("assistant.tab.rewrite")
            : t("assistant.tab.translate"),
        "rewrite-tab",
        () => {
          panelMode = mode;
          render();
          position();
        },
      );
      tab.setAttribute("role", "tab");
      tab.tabIndex = panelMode === mode ? 0 : -1;
      tab.setAttribute("aria-selected", String(panelMode === mode));
      tabs.append(tab);
    }
    tabPill(
      tabs,
      ["suggestions", "rewrite", "translate"].indexOf(panelMode),
      onScreen.pill,
    );
    panel.append(tabs);
  } else panel.classList.add("compact");
  if (onScreen.mode !== panelMode) onScreen.modeAt = performance.now();
  onScreen.mode = panelMode;
  if (panelMode === "voice" && dictation) {
    panel.append(
      dictationPane(
        dictation,
        {
          download: () => void downloadSpeechModel(),
          grant: () => notify({ type: "OPEN_VOICE_SETUP" }),
          stop: () => void stopDictation(),
          cancel: () => cancelDictation(),
          retry: () => {
            cancelDictation(false);
            void startDictation();
          },
          copy: (text) =>
            void navigator.clipboard.writeText(text).catch(() => {}),
        },
        levels,
      ),
    );
    panel.append(assistantFooter());
    ui.append(panel);
    return;
  }
  if (panelMode === "rewrite" || panelMode === "translate") {
    const callbacks = {
      generate: startRewrite,
      apply: applyRewrite,
      cancel: () => cancelRewrite(),
      promptsChanged: async () => {
        settings = await getSettings();
        render();
        position();
      },
    };
    panel.append(
      panelMode === "translate"
        ? translationPane(session.rewrite, callbacks, !!session.text.trim())
        : rewritePane(
            session.rewrite,
            callbacks,
            !!session.text.trim(),
            settings.customPrompts,
          ),
    );
    const pane = panel.lastElementChild;
    if (pane instanceof HTMLElement) play(pane, "pane-enter", onScreen.modeAt);
    panel.append(assistantFooter());
    ui.append(panel);
    return;
  }
  if (!compact && issues.length > 1) {
    const filters = el("div", "filters");
    for (const f of [
      "all",
      "correctness",
      "clarity",
      "engagement",
      "delivery",
    ] as const) {
      const count =
        f === "all"
          ? issues.length
          : issues.filter((i) => i.category === f).length;
      if (!count) continue;
      const b = button(
        t("assistant.filterChip", { category: categoryLabel(f), count }),
        "chip",
        () => {
          filter = f;
          selected = 0;
          render();
          position();
        },
      );
      b.setAttribute("aria-pressed", String(filter === f));
      filters.append(b);
    }
    panel.append(filters);
  }
  const shown = filtered();
  selected = Math.min(selected, Math.max(0, shown.length - 1));
  const heading = el("div", "section-title");
  heading.append(
    el(
      "span",
      "",
      session.checking
        ? t("assistant.checking")
        : session.checkError
          ? t("assistant.checkUnavailable")
          : t("assistant.suggestions"),
    ),
  );
  const nav = el("div", "nav");
  nav.append(
    el(
      "span",
      "count",
      shown.length
        ? t("assistant.position", {
            current: selected + 1,
            total: shown.length,
          })
        : formatNumber(0),
    ),
  );
  // ‹ and › are bidi-mirrored glyphs: right-to-left text flips them itself.
  const prev = button(
    "‹",
    "icon",
    () => navigateCorrection(-1),
    t("assistant.previous"),
  );
  const next = button(
    "›",
    "icon",
    () => navigateCorrection(1),
    t("assistant.next"),
  );
  prev.disabled = next.disabled = shown.length < 2;
  nav.append(prev, next);
  heading.append(nav);
  panel.append(heading);
  if (session.text.length > 20000)
    panel.append(
      el("p", "notice", t("assistant.limitNotice", { count: 20000 })),
    );
  const issue = shown[selected];
  if (issue) panel.append(card(issue));
  else {
    const empty = el("div", "empty");
    empty.append(
      el(
        "h3",
        "",
        session.checking
          ? t("assistant.checking")
          : session.checkError
            ? t("assistant.checkUnavailable")
            : issues.length
              ? t("assistant.emptyCategory")
              : t("assistant.empty"),
      ),
    );
    if (session.checkError)
      empty.append(
        el("p", "", session.checkError),
        button(t("assistant.retry"), "text-btn", () => schedule()),
      );
    panel.append(empty);
  }
  const actions = el("div", "suggestion-footer");
  actions.append(
    button(
      t("assistant.checkContext"),
      "text-btn context-check",
      () => startRewrite("fix"),
      t("assistant.checkContextTitle"),
    ),
  );
  if (compact)
    actions.append(
      button(
        t("assistant.allSuggestions", { count: issues.length }),
        "text-btn",
        () => {
          compact = false;
          render();
          position();
        },
      ),
    );
  else if (shown.length > 1)
    actions.append(
      button(
        listOpen ? t("assistant.hideList") : t("assistant.showAll"),
        "text-btn",
        () => {
          listOpen = !listOpen;
          render();
          position();
        },
      ),
    );
  panel.append(actions);
  if (listOpen && !compact) {
    const list = el("div", "list");
    shown.forEach((i, index) => {
      const b = button(
        `${i.original} ${arrow()} ${i.replacements[0] ?? t("assistant.review")}`,
        "list-item",
        () => {
          selected = index;
          listOpen = false;
          render();
          position();
        },
      );
      // Each side keeps its own direction; the arrow follows the interface.
      b.replaceChildren(
        el("span", "", i.original),
        ` ${arrow()} `,
        el("span", "", i.replacements[0] ?? t("assistant.review")),
      );
      list.append(b);
    });
    panel.append(list);
  }
  if (!compact) panel.append(assistantFooter());
  ui.append(panel);
}
// ---------- Dictation ----------
/**
 * One dictation at a time, aimed at the field where it began. `generation`
 * makes a start that was overtaken (cancel, a second click, another field)
 * drop its result, and the port tells the background when this page or
 * frame goes away so the microphone is released.
 */
interface DictationRun {
  generation: number;
  target: Editor;
  at: number;
  port?: chrome.runtime.Port;
  /** Where the words go, as the field read when dictation began. */
  anchor: { text: string; offset: number; length: number } | null;
}
let dictationRun: DictationRun | null = null;
let dictationGeneration = 0;
const measure = document.createElement("canvas").getContext("2d");
/** Width of the text in a one-line field, in pixels. */
function textWidth(editor: Editor) {
  const style = getComputedStyle(editor);
  const padding =
    parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) || 0;
  if (!(editor instanceof HTMLInputElement) || !measure)
    return editor.scrollWidth - padding;
  measure.font = style.font;
  return measure.measureText(editor.value).width;
}
/**
 * A small microphone inside the field, so dictation is one click away
 * without knowing a shortcut. Shown while the writer is in the field (or
 * dictating), at the end of the lines, clear of the corner resize handle. It
 * stays out of the way: never outside the field, where sites put their own
 * buttons, and hidden when text or the site's own controls reach its spot.
 */
function fieldMic(editor: Editor, rect: DOMRect) {
  const busy = !!dictationRun && dictationRun.target === editor;
  const focused =
    document.activeElement === editor ||
    editor.contains(document.activeElement) ||
    (document.activeElement === host && !!session && session.editor === editor);
  if (!busy && !focused) return null;
  const rtl = rightToLeft(editor);
  const small = rect.height < 56;
  const size = 28;
  const top = small
    ? rect.top + (rect.height - size) / 2
    : rect.bottom - size - 8;
  // Lines end on the left in RTL and on the right in LTR; keep clear of the
  // resize handle and scrollbar in that corner.
  const inset = small ? 6 : 22;
  const left = rtl ? rect.left + inset : rect.right - inset - size;
  if (rect.width < 120 || top < 0 || top + size > innerHeight) return null;
  // One-line fields: hide when the text runs under the microphone.
  if (small && !busy && textWidth(editor) > rect.width - size - 24) return null;
  // Something of the site's own (a clear or send button) sits there.
  const there = document.elementFromPoint(left + size / 2, top + size / 2);
  if (!busy && there && there !== editor && !editor.contains(there))
    return null;
  const recording = dictation?.phase === "recording" && busy;
  const mic = el("button", "field-mic");
  mic.type = "button";
  mic.title = mic.ariaLabel = recording
    ? t("dictation.stop")
    : t("dictation.start");
  mic.innerHTML = `${MIC_ICON}<span class="field-mic-label"></span>`;
  mic.querySelector(".field-mic-label")!.textContent = recording
    ? t("dictation.stop")
    : t("dictation.short");
  mic.setAttribute("aria-pressed", String(recording));
  // Keep the caret and focus in the field, and act only on a real click.
  mic.addEventListener("mousedown", (event) => event.preventDefault());
  mic.addEventListener("click", (event) => {
    if (!event.isTrusted) return;
    if (dictation?.phase === "recording") void stopDictation();
    else void startDictation();
  });
  mic.style.top = `${top}px`;
  // Anchored at the line end so its label opens toward the field's inside.
  if (rtl) mic.style.left = `${left}px`;
  else mic.style.right = `${innerWidth - left - size}px`;
  if (panelOpen && panelMode === "voice") mic.classList.add("active");
  // Rebuilt on every scroll and check: resume the entrance, never replay it.
  if (onScreen.micEditor !== editor) {
    onScreen.micEditor = editor;
    onScreen.micAt = performance.now();
  }
  play(mic, "enter", onScreen.micAt);
  if (recording && dictationRun)
    mic.style.setProperty(
      "--pulse-age",
      `${Math.round(performance.now() - dictationRun.at)}ms`,
    );
  return mic;
}
async function speech(type: string): Promise<any> {
  return (
    (await context.call(() => chrome.runtime.sendMessage({ type }))) ?? {
      ok: false,
      error: "runtime",
    }
  );
}
function showDictation(view: DictationView) {
  dictation = view;
  panelMode = "voice";
  panelOpen = true;
  compact = false;
  render();
  position();
}
function speechError(code: string) {
  return t(
    code === "too-short"
      ? "dictation.tooShort"
      : code === "no-microphone"
        ? "dictation.noMicrophone"
        : code === "hash" || code === "size"
          ? "dictation.badDownload"
          : code === "taken"
            ? "dictation.taken"
            : "dictation.failed",
  );
}
function endRun() {
  dictationRun?.port?.disconnect();
  dictationRun = null;
}
async function startDictation() {
  if (!session || dictationRun) return;
  rememberSelection(false);
  const generation = ++dictationGeneration;
  const target = session.editor;
  const text = read(target);
  const run: DictationRun = {
    generation,
    target,
    at: performance.now(),
    anchor:
      selection?.editor === target && selection.text === text
        ? { text, offset: selection.offset, length: selection.length }
        : caret?.editor === target && caret.text === text
          ? { text, offset: caret.offset, length: 0 }
          : null,
  };
  dictationRun = run;
  const current = () =>
    dictationRun === run && generation === dictationGeneration;
  const status = await speech("SPEECH_STATUS");
  if (!current()) return;
  if (!status.ok || !status.ready || status.microphone !== "granted") {
    endRun();
    if (!status.ok)
      return showDictation({
        phase: "error",
        message: speechError(status.error),
      });
    if (!status.ready) return showDictation({ phase: "setup" });
    return showDictation({
      phase: "permission",
      denied: status.microphone === "denied",
    });
  }
  levels = [];
  // Held open while dictating: if this page or frame goes away, the
  // background sees the port close and turns the microphone off.
  try {
    if (context.available())
      run.port = chrome.runtime.connect({ name: "dictation" });
  } catch {
    // The extension was reloaded: the start below fails and says so.
  }
  const started = await speech("SPEECH_START");
  // Overtaken: cancelDictation already told the recorder, and a second
  // cancel here could stop the next recording.
  if (!current()) return;
  if (!started.ok) {
    endRun();
    return showDictation(
      started.error === "mic-denied"
        ? { phase: "permission", denied: true }
        : { phase: "error", message: speechError(started.error) },
    );
  }
  run.at = performance.now();
  showDictation({ phase: "recording", seconds: 0 });
}
async function downloadSpeechModel() {
  showDictation({ phase: "setup", downloading: 0 });
  const result = await speech("SPEECH_DOWNLOAD");
  if (!result.ok)
    return showDictation({ phase: "setup", error: speechError(result.error) });
  void startDictation();
}
async function stopDictation() {
  const run = dictationRun;
  if (!run || dictation?.phase !== "recording") return;
  showDictation({ phase: "transcribing" });
  const result = await speech("SPEECH_STOP");
  if (dictationRun !== run || run.generation !== dictationGeneration) return;
  endRun();
  if (!result.ok || !result.text)
    return showDictation({
      phase: "error",
      message: speechError(result.ok ? "too-short" : result.error),
    });
  await insertDictation(result.text, run.target, run.anchor);
}
/** Stops listening and forgets the recording, wherever it is. */
function cancelDictation(show = true) {
  const run = dictationRun;
  const had = !!dictation || !!run;
  dictationGeneration++;
  endRun();
  if (run) void speech("SPEECH_CANCEL");
  dictation = null;
  if (panelMode === "voice") panelMode = "suggestions";
  if (had && show) {
    render();
    position();
  }
}
/**
 * Puts the words where the caret was in the field dictation began in,
 * replacing a selection, undoably. If the field cannot take them, the
 * words stay on screen to copy: speech is never thrown away.
 */
async function insertDictation(
  text: string,
  target: Editor,
  anchor: DictationRun["anchor"] = null,
) {
  const keep = () =>
    showDictation({ phase: "error", message: t("dictation.keep"), text });
  if (!target.isConnected || !context.available()) return keep();
  if (session?.editor !== target) activate(target);
  if (!session || session.editor !== target) return keep();
  const current = read(target);
  // Typing after the last check: take the field as it is now.
  if (session.text !== current && !composing) session.text = current;
  const chosen =
    anchor && anchor.text === current
      ? anchor
      : selection?.editor === target && selection.text === current
        ? { offset: selection.offset, length: selection.length }
        : caret?.editor === target && caret.text === current
          ? { offset: caret.offset, length: 0 }
          : { offset: current.length, length: 0 };
  const before = current.slice(0, chosen.offset);
  const after = current.slice(chosen.offset + chosen.length);
  const insert =
    (before && !/\s$/.test(before) ? " " : "") +
    text +
    (after && !/^[\s.،؛:!؟?]/.test(after) ? " " : "");
  const ok = await apply(
    {
      id: `dictation:${Date.now()}`,
      ruleId: "dictation",
      offset: chosen.offset,
      length: chosen.length,
      original: current.slice(chosen.offset, chosen.offset + chosen.length),
      replacements: [insert],
      message: "Dictation",
      shortMessage: "Dictation",
      category: "clarity",
      kind: "style",
    },
    insert,
  );
  if (!ok) return keep();
  dictation = null;
  panelMode = "suggestions";
  status = "dictation.inserted";
  render();
  position();
  target.focus({ preventScroll: true });
}
function closePanel() {
  cancelDictation(false);
  panelOpen = false;
  render();
  position();
  session?.editor.focus({ preventScroll: true });
}
function assistantFooter() {
  const foot = el("div", "assistant-footer");
  foot.append(shortcutHelp());
  return foot;
}
function shortcutHelp() {
  const help = el("details", "shortcut-help");
  help.append(el("summary", "", t("assistant.shortcuts")));
  for (const [label, keys] of shortcutLabels()) {
    const row = el("div", "shortcut-row");
    row.append(el("span", "", label), el("kbd", "", keys));
    help.append(row);
  }
  return help;
}
function navigateCorrection(direction: number) {
  if (!session || !enabled() || composing || !isField(session.editor)) return;
  const wasOpen = panelOpen && panelMode === "suggestions";
  filter = "all";
  const issues = filtered();
  if (!issues.length) return;
  selected = wasOpen
    ? (selected + direction + issues.length) % issues.length
    : direction > 0
      ? 0
      : issues.length - 1;
  panelMode = "suggestions";
  panelOpen = true;
  compact = true;
  // Reveal the actual passage while retaining the editor's controlled selection.
  const target = editorRange(
    session.editor,
    issues[selected].offset,
    issues[selected].length,
  );
  target?.startContainer.parentElement?.scrollIntoView({
    block: "nearest",
    inline: "nearest",
  });
  render();
  position();
}
function card(issue: Issue) {
  const c = el("article", "card");
  c.dataset.issueId = issue.id;
  if (onScreen.card !== issue.id) {
    onScreen.cardFrom = !onScreen.card
      ? ""
      : selected < onScreen.cardIndex
        ? "prev"
        : "next";
    onScreen.cardAt = performance.now();
  }
  play(c, "enter", onScreen.cardAt);
  if (onScreen.cardFrom) c.dataset.from = onScreen.cardFrom;
  onScreen.card = issue.id;
  onScreen.cardIndex = selected;
  c.append(el("h3", "", issue.shortMessage || categoryLabel(issue.category)));
  const diff = el("div", "diff");
  diff.append(
    el("span", "old", issue.original),
    el("span", "arrow", arrow()),
    el(
      "span",
      "replacement",
      issue.replacements.length
        ? issue.replacements[0] || t("assistant.remove")
        : t("assistant.checkSpelling"),
    ),
  );
  c.append(diff);
  const letters = lookalikeChange(issue.original, issue.replacements[0] ?? "");
  if (letters) {
    const named = (keys: LetterKey[]) =>
      keys.map((key) => t(`letter.${key}`)).join("، ");
    c.append(
      el(
        "p",
        "letters",
        t("assistant.letters", {
          from: named(letters.from),
          to: named(letters.to),
        }),
      ),
    );
  }
  const actions = el("div", "actions");
  if (issue.replacements.length)
    actions.append(
      button(
        t("assistant.accept"),
        "accept",
        () => apply(issue, issue.replacements[0]),
        t("assistant.acceptTitle"),
      ),
    );
  actions.append(
    button(t("assistant.dismiss"), "text-btn", () => dismiss(issue)),
  );
  // A fix's card shows Sarv's word: the writer's own is the one to learn,
  // by changing it back.
  if (issue.kind === "spelling" && issue.ruleId !== "fa-fixed")
    actions.append(
      button(
        t("assistant.dictionary"),
        "text-btn dictionary",
        async () => {
          const next = await context.call(() =>
            updateSettings({
              dictionary: [
                ...new Set([...settings.dictionary, issue.original]),
              ],
            }),
          );
          if (next) {
            settings = next;
            status = "assistant.status.addedToDictionary";
            run();
          }
        },
        t("assistant.dictionaryTitle"),
      ),
    );
  c.append(actions);
  if (issue.message) {
    const explanation = el("details", "explanation");
    explanation.append(
      el("summary", "", t("assistant.why")),
      el("p", "", issue.message),
    );
    c.append(explanation);
  }
  return c;
}
/** Set while Sarv itself types a fix, so it is not taken for typing. */
let fixing = false;

/** The caret's text offset in the editor, or null with a selection. */
function caretIn(editor: Editor): number | null {
  if (
    editor instanceof HTMLTextAreaElement ||
    editor instanceof HTMLInputElement
  )
    return editor.selectionStart !== null &&
      editor.selectionStart === editor.selectionEnd
      ? editor.selectionStart
      : null;
  const sel = getSelection();
  if (
    !sel?.rangeCount ||
    !sel.isCollapsed ||
    !sel.anchorNode ||
    !editor.contains(sel.anchorNode)
  )
    return null;
  return caretOffset(editor, sel.anchorNode, sel.anchorOffset);
}

function placeCaret(editor: Editor, at: number) {
  if (
    editor instanceof HTMLTextAreaElement ||
    editor instanceof HTMLInputElement
  ) {
    editor.setSelectionRange(at, at);
    return;
  }
  // After the letter before the caret, so a caret at the end of a paragraph
  // stays in that paragraph.
  const range =
    at > 0 ? textRange(editor, at - 1, 1) : textRange(editor, at, 0);
  if (!range) return;
  range.collapse(at === 0);
  const sel = getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

/** Types `text` over a stretch, as the writer would, so the editor's own
 * Undo changes it back. */
function typeOver(
  editor: Editor,
  offset: number,
  length: number,
  text: string,
): boolean {
  const before = read(editor);
  if (
    editor instanceof HTMLTextAreaElement ||
    editor instanceof HTMLInputElement
  )
    editor.setSelectionRange(offset, offset + length);
  else {
    const range = textRange(editor, offset, length);
    if (!range) return false;
    const sel = getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }
  if (!document.execCommand("insertText", false, text)) return false;
  const expected =
    before.slice(0, offset) + text + before.slice(offset + length);
  const now = read(editor);
  const visible = (value: string) => value.replace(/\s+/g, " ").trim();
  return (
    now === expected ||
    (!(editor instanceof HTMLTextAreaElement) &&
      !(editor instanceof HTMLInputElement) &&
      visible(now) === visible(expected))
  );
}

/**
 * Makes the sure fixes (Issue.autoFix) of words the writer has just typed
 * and finished, when fixing as you type is on. `checked` is the text the
 * issues are for; typing may have gone on since, so a word is fixed only
 * when it and everything before it are unchanged. Returns whether it
 * changed the text (a new check follows).
 */
function fixAsTyped(current: Session, checked: string, issues: Issue[]) {
  const editor = current.editor;
  if (
    !settings.fixAsYouType ||
    !enabled() ||
    composing ||
    fixing ||
    current.editing ||
    session !== current ||
    !editor.isConnected ||
    (document.activeElement !== editor &&
      !editor.contains(document.activeElement)) ||
    // Draft keeps its own model of the text; only its paste path edits it.
    (!(editor instanceof HTMLTextAreaElement) &&
      !(editor instanceof HTMLInputElement) &&
      !!editor.querySelector('[data-contents="true"] [data-offset-key]'))
  )
    return false;
  const text = read(editor);
  let caret = caretIn(editor);
  const fixes = fixesToMake(
    text,
    issues,
    current.typed ?? null,
    caret,
    current.refused,
  ).filter((issue) => {
    const end = issue.offset + issue.length + 1;
    return text.slice(0, end) === checked.slice(0, end);
  });
  if (!fixes.length || caret === null) return false;
  let made = false;
  fixing = true;
  try {
    for (const issue of fixes) {
      const fix = issue.replacements[0];
      const before = read(editor);
      if (!typeOver(editor, issue.offset, issue.length, fix)) {
        // The editor refused: give the writer their caret back, not a
        // selected word. (If it changed the text its own way, leave it.)
        if (read(editor) === before) placeCaret(editor, caret);
        break;
      }
      made = true;
      const delta = fix.length - issue.length;
      caret += delta;
      if (current.typed)
        current.typed = { ...current.typed, to: current.typed.to + delta };
      for (const other of current.made)
        if (other.offset > issue.offset) other.offset += delta;
      current.made.push({
        offset: issue.offset,
        original: issue.original,
        replacement: fix,
      });
    }
    if (made) {
      placeCaret(editor, caret);
      current.lastFix = { ...current.made.at(-1)!, after: read(editor) };
    }
  } finally {
    fixing = false;
  }
  if (!made) return false;
  current.made = current.made.slice(-5);
  status = "assistant.status.fixed";
  schedule();
  return true;
}

/** Undo right after a fix: the word goes back to how it was typed, and is
 * not fixed again. */
function changeBackLastFix(current: Session) {
  const fix = current.lastFix;
  const editor = current.editor;
  current.lastFix = undefined;
  if (!fix || session !== current || read(editor) !== fix.after) return false;
  const caret = caretIn(editor);
  fixing = true;
  let done = false;
  try {
    done = typeOver(editor, fix.offset, fix.replacement.length, fix.original);
    if (done && caret !== null)
      placeCaret(
        editor,
        caret > fix.offset
          ? caret + fix.original.length - fix.replacement.length
          : caret,
      );
  } finally {
    fixing = false;
  }
  if (!done) return false;
  current.refused.add(fix.original);
  current.made = current.made.filter((made) => made.offset !== fix.offset);
  current.changedBack = fix;
  status = "assistant.status.undone";
  schedule();
  return true;
}

/** After the editor's Undo: a fix that was undone is not made again. */
function noteChangedBack(current: Session) {
  const text = read(current.editor);
  const at = (offset: number, word: string) =>
    text.slice(offset, offset + word.length) === word;
  // One word may begin the other (سلا → سلام): the longer one decides.
  const undone = (fix: MadeFix) =>
    at(fix.offset, fix.original) &&
    (!at(fix.offset, fix.replacement) ||
      fix.original.length > fix.replacement.length);
  current.made = current.made.filter((fix) => {
    if (!undone(fix)) return true;
    current.refused.add(fix.original);
    return false;
  });
  // A second Undo took back Sarv's own change-back: the fix is in place
  // again, so it gets its card back.
  const back = current.changedBack;
  current.changedBack = undefined;
  if (back && at(back.offset, back.replacement) && !undone(back))
    current.made.push(back);
}

/** The check's issues and, where nothing else is reported, a card for each
 * fix still in place so it can be changed back. */
function withMadeFixes(current: Session, text: string, issues: Issue[]) {
  const cards = madeFixCards(text, current.made).filter(
    (card) =>
      !issues.some(
        (issue) =>
          card.offset < issue.offset + issue.length &&
          card.offset + card.length > issue.offset,
      ),
  );
  current.made = current.made.filter((fix) => madeFixCards(text, [fix]).length);
  return cards.length
    ? [...issues, ...cards].sort((a, b) => a.offset - b.offset)
    : issues;
}

function textRange(
  editor: Editor,
  offset: number,
  length: number,
): Range | null {
  return editorRange(editor, offset, length);
}
async function replace(editor: Editor, issue: Issue, replacement: string) {
  if (
    !(editor instanceof HTMLTextAreaElement) &&
    !(editor instanceof HTMLInputElement)
  )
    replacement = replacement.replaceAll("\u00a0", " ");
  const before = read(editor);
  if (
    before.slice(issue.offset, issue.offset + issue.length) !== issue.original
  )
    return false;
  editor.focus();
  const controlledDraft =
    !(editor instanceof HTMLTextAreaElement) &&
    !(editor instanceof HTMLInputElement) &&
    !!editor.querySelector('[data-contents="true"] [data-offset-key]');
  if (controlledDraft) {
    // A React 18 focus update restores its previous controlled selection.
    // Let it commit before installing the replacement range, otherwise that
    // focus commit collapses our new selection and paste appends the text.
    await Promise.resolve();
    if (
      !context.available() ||
      session?.editor !== editor ||
      !editor.isConnected ||
      read(editor) !== before ||
      document.activeElement !== editor
    )
      return false;
  }
  if (
    editor instanceof HTMLTextAreaElement ||
    editor instanceof HTMLInputElement
  ) {
    if (
      !editor.dispatchEvent(
        new InputEvent("beforeinput", {
          bubbles: true,
          cancelable: true,
          inputType: "insertReplacementText",
          data: replacement,
        }),
      )
    )
      return false;
    const setter = Object.getOwnPropertyDescriptor(
      editor instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(
      editor,
      before.slice(0, issue.offset) +
        replacement +
        before.slice(issue.offset + issue.length),
    );
    editor.setSelectionRange(
      issue.offset + replacement.length,
      issue.offset + replacement.length,
    );
    editor.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        inputType: "insertReplacementText",
        data: replacement,
      }),
    );
  } else {
    const range = textRange(editor, issue.offset, issue.length);
    if (!range) return false;
    const sel = getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    if (controlledDraft) {
      // Draft controls both its model and rendered leaves. execCommand updates
      // the DOM through its spellcheck path, which can leave nativeRenderedContent
      // stale: Backspace changes the model but no longer updates visible text.
      // Let Draft perform a normal paste/delete transaction instead. Publish the
      // programmatic range first so React's controlled selection is current.
      document.dispatchEvent(new Event("selectionchange"));
      await Promise.resolve();
      if (
        !context.available() ||
        !editor.isConnected ||
        session?.editor !== editor ||
        !enabled() ||
        !isField(editor) ||
        (document.activeElement !== editor &&
          !editor.contains(document.activeElement)) ||
        read(editor) !== before
      )
        return false;
      const clipboard = new DataTransfer();
      clipboard.setData("text/plain", replacement);
      const event = replacement
        ? new ClipboardEvent("paste", {
            clipboardData: clipboard,
            bubbles: true,
            cancelable: true,
            composed: true,
          })
        : new KeyboardEvent("keydown", {
            key: "Backspace",
            code: "Backspace",
            keyCode: 8,
            which: 8,
            bubbles: true,
            cancelable: true,
            composed: true,
          });
      editor.dispatchEvent(event);
      // Never fall back to a native DOM mutation after a controlled editor
      // rejects a transaction; the draft must remain editable and in sync.
      if (!event.defaultPrevented) return false;
      // React 18 commits controlled state after the discrete event returns.
      // Verify after that commit before publishing success or recording Undo.
      await Promise.resolve();
    } else {
      // Plain contenteditable editors support native replacement and undo.
      if (!document.execCommand("insertText", false, replacement)) return false;
    }
  }
  const expected =
    before.slice(0, issue.offset) +
    replacement +
    before.slice(issue.offset + issue.length);
  const now = read(editor);
  if (now === expected) return true;
  // Rich editors drop the page's invisible indentation and lay out new lines
  // as their own paragraphs: what the reader sees is what counts there.
  const visible = (text: string) => text.replace(/\s+/g, " ").trim();
  return (
    !(editor instanceof HTMLTextAreaElement) &&
    !(editor instanceof HTMLInputElement) &&
    visible(now) === visible(expected)
  );
}
async function apply(issue: Issue, replacement: string) {
  if (!session || session.editing) return false;
  const current = session;
  if (read(current.editor) !== current.text) {
    status = "assistant.status.draftRefreshed";
    run();
    return false;
  }
  const before = current.text;
  current.editing = true;
  try {
    if (!(await replace(current.editor, issue, replacement))) {
      if (session === current) {
        status = "assistant.status.couldNotApply";
        run();
      }
      return false;
    }
    if (session !== current) return false;
    undoState = {
      editor: current.editor,
      before,
      after: read(current.editor),
      original: issue.original,
      issue: { ...issue, original: replacement, length: replacement.length },
    };
    status = "assistant.status.accepted";
    if (issue.ruleId === "fa-fixed") {
      // Changed back: this word is never fixed again on this page.
      current.refused.add(replacement);
      current.made = current.made.filter((fix) => fix.offset !== issue.offset);
    }
    run();
    return true;
  } finally {
    current.editing = false;
  }
}
async function undo() {
  if (!undoState || !session || session.editing) return false;
  const current = session;
  const u = undoState;
  if (current.editor !== u.editor || read(u.editor) !== u.after) {
    status = "assistant.status.changedSinceCorrection";
    undoState = null;
    render();
    position();
    return false;
  }
  current.editing = true;
  try {
    if ((await replace(u.editor, u.issue, u.original)) && session === current) {
      undoState = null;
      status = "assistant.status.undone";
      run();
      return true;
    }
    return false;
  } finally {
    current.editing = false;
  }
}
function dismiss(issue: Issue) {
  if (session && issue.ruleId === "fa-fixed")
    session.made = session.made.filter((fix) => fix.offset !== issue.offset);
  session?.dismissed.add(key(issue));
  status = "assistant.status.dismissed";
  sendState();
  render();
  position();
}
function rightToLeft(editor: Element) {
  return getComputedStyle(editor).direction === "rtl";
}
function issueRects(
  issue: Pick<Issue, "offset" | "length">,
  offset = issue.offset,
  length = issue.length,
): DOMRect[] {
  if (!session) return [];
  const editor = session.editor;
  if (
    editor instanceof HTMLTextAreaElement ||
    editor instanceof HTMLInputElement
  ) {
    const range = document.createRange();
    const node = mirror.firstChild;
    if (!node || offset + length > (node.textContent?.length || 0)) return [];
    range.setStart(node, offset);
    range.setEnd(node, offset + length);
    return [...range.getClientRects()];
  }
  return [...(textRange(editor, offset, length)?.getClientRects() || [])];
}
function position() {
  if (!context.available()) return;
  wordTargets = [];
  marks.replaceChildren();
  if (!session || !enabled()) return;
  if (!session.editor.isConnected) {
    deactivate();
    return;
  }
  const editor = session.editor;
  const rect = editor.getBoundingClientRect();
  const inView =
    rect.width > 0 &&
    rect.height > 0 &&
    rect.bottom > 0 &&
    rect.top < innerHeight;
  const panel = ui.querySelector<HTMLElement>(".panel");
  if (panel) {
    const width = panel.offsetWidth;
    // Beside the field, on the side where its lines end, so the panel never
    // covers where the writer is reading from.
    const preferred = rightToLeft(editor)
      ? rect.left - 14 - width >= 0
        ? rect.left - 14 - width
        : rect.left
      : rect.right + 14 + width < innerWidth
        ? rect.right + 14
        : rect.right - width;
    panel.style.left = `${Math.max(12, Math.min(innerWidth - width - 12, preferred))}px`;
    panel.style.top = `${Math.max(12, Math.min(innerHeight - panel.offsetHeight - 12, rect.top + 20))}px`;
  }
  if (!inView) {
    clearWordHover();
    return;
  }
  const mic = fieldMic(editor, rect);
  if (mic) marks.append(mic);
  if (
    editor instanceof HTMLTextAreaElement ||
    editor instanceof HTMLInputElement
  ) {
    const cs = getComputedStyle(editor);
    for (const k of [
      "font",
      "fontFamily",
      "fontSize",
      "fontWeight",
      "fontStyle",
      "lineHeight",
      "letterSpacing",
      "wordSpacing",
      "textAlign",
      "direction",
      "unicodeBidi",
      "textIndent",
      "textTransform",
      "tabSize",
      "paddingTop",
      "paddingRight",
      "paddingBottom",
      "paddingLeft",
      "borderTopWidth",
      "borderRightWidth",
      "borderBottomWidth",
      "borderLeftWidth",
      "borderStyle",
    ] as const)
      mirror.style[k] = cs[k];
    // dir="auto" fields resolve their direction from the text; the mirror must
    // lay out Persian right-to-left exactly like the field does.
    mirror.dir = cs.direction;
    Object.assign(mirror.style, {
      boxSizing: "border-box",
      left: rect.left + "px",
      top: rect.top + "px",
      width: rect.width + "px",
      height: rect.height + "px",
      whiteSpace: editor instanceof HTMLInputElement ? "pre" : "pre-wrap",
      overflowWrap:
        editor instanceof HTMLInputElement ? "normal" : "break-word",
      borderColor: "transparent",
    });
    if (editor instanceof HTMLInputElement) {
      // Native single-line inputs center their text inside the content box,
      // regardless of line-height. A div otherwise starts at the top padding.
      const contentHeight =
        rect.height -
        parseFloat(cs.borderTopWidth) -
        parseFloat(cs.borderBottomWidth) -
        parseFloat(cs.paddingTop) -
        parseFloat(cs.paddingBottom);
      mirror.style.lineHeight = `${Math.max(0, contentHeight)}px`;
    }
    mirror.textContent = session.text.slice(0, 20000);
    mirror.scrollTop = editor.scrollTop;
    mirror.scrollLeft = editor.scrollLeft;
  }
  const drawn = visibleIssues().slice(0, 100);
  const keys = markKeys(drawn);
  const now = performance.now();
  onScreen.marks = new Map(
    keys.map((key) => [key, onScreen.marks.get(key) ?? now]),
  );
  for (const [n, issue] of drawn.entries()) {
    // Click the native text, not an overlay covering it. Expand partial-word
    // diagnoses (e.g. a lowercase first letter) to the whole word for hit testing.
    let start = issue.offset,
      end = issue.offset + issue.length;
    // Persian compounds join their parts with a zero-width non-joiner.
    const wordCharacter = /[\p{L}\p{M}\p{N}'’\u200c]/u;
    while (start > 0 && wordCharacter.test(session.text[start - 1])) start--;
    while (end < session.text.length && wordCharacter.test(session.text[end]))
      end++;
    for (const r of issueRects(issue, start, end - start)) {
      const target = {
        issueId: issue.id,
        left: Math.max(r.left, rect.left, 0),
        right: Math.min(r.right, rect.right, innerWidth),
        top: Math.max(r.top, rect.top, 0),
        bottom: Math.min(r.bottom, rect.bottom, innerHeight),
      };
      if (target.right > target.left && target.bottom > target.top)
        wordTargets.push(target);
    }
    for (const r of issueRects(issue)) {
      const y = r.bottom - 1;
      if (y < rect.top || y > rect.bottom - 2 || y < 0 || y > innerHeight)
        continue;
      const x = Math.max(r.left, rect.left);
      const right = Math.min(r.right, rect.right);
      if (right <= x) continue;
      const line = button(
        "",
        "underline",
        () => {
          panelOpen = true;
          compact = true;
          panelMode = "suggestions";
          filter = "all";
          selected = visibleIssues().findIndex((i) => i.id === issue.id);
          render();
          position();
        },
        `${issue.shortMessage}: ${issue.original}`,
      );
      line.style.cssText = `left:${x}px;top:${y - 3}px;width:${right - x}px;border-color:var(--${issue.category})`;
      line.dataset.issueId = issue.id;
      if (issue.ruleId === "fa-fixed") line.classList.add("fixed");
      play(line, "fresh", onScreen.marks.get(keys[n]) ?? 0);
      // Draw in the direction the text is written.
      if (rightToLeft(session.editor))
        line.style.setProperty("--origin", "100%");
      marks.append(line);
    }
  }
  if (compact && panel && filtered()[selected]) {
    const target = wordTargets.find(
      (r) => r.issueId === filtered()[selected].id,
    );
    if (target) {
      const anchor = rightToLeft(editor)
        ? target.right - panel.offsetWidth
        : target.left;
      panel.style.left = `${Math.max(12, Math.min(innerWidth - panel.offsetWidth - 12, anchor))}px`;
      panel.style.top = `${Math.max(12, target.bottom + 8 + panel.offsetHeight < innerHeight ? target.bottom + 8 : target.top - panel.offsetHeight - 8)}px`;
    }
  }
  updateWordHover(true);
  positionSelectionActions();
}

function clearWordHover() {
  hoveredIssueId = undefined;
  hoverMarks.replaceChildren();
  if (cursorOverride) {
    const { editor, value, priority } = cursorOverride;
    if (editor.style.getPropertyValue("cursor") === "pointer") {
      if (value) editor.style.setProperty("cursor", value, priority);
      else editor.style.removeProperty("cursor");
    }
    cursorOverride = null;
  }
}

function issueAtPoint(x: number, y: number) {
  return wordTargets.find(
    (r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom,
  );
}

function updateWordHover(force = false) {
  if (
    !session ||
    !pointer ||
    !enabled() ||
    composing ||
    wordPress?.moved ||
    read(session.editor) !== session.text
  ) {
    clearWordHover();
    return;
  }
  const hit = document.elementFromPoint(pointer.x, pointer.y);
  const overMark =
    hit === host &&
    shadow
      .elementFromPoint(pointer.x, pointer.y)
      ?.classList.contains("underline");
  const target =
    fieldFrom(hit) === session.editor || overMark
      ? issueAtPoint(pointer.x, pointer.y)
      : undefined;
  if (!target) {
    clearWordHover();
    return;
  }
  const issue = visibleIssues().find((i) => i.id === target.issueId);
  if (!issue) {
    clearWordHover();
    return;
  }
  if (!force && hoveredIssueId === issue.id) return;
  hoveredIssueId = issue.id;
  hoverMarks.replaceChildren();
  for (const rect of wordTargets.filter((r) => r.issueId === issue.id)) {
    const mark = el("span", "word-highlight");
    mark.dataset.issueId = issue.id;
    mark.style.cssText = `left:${rect.left}px;top:${rect.top}px;width:${rect.right - rect.left}px;height:${rect.bottom - rect.top}px;--highlight:var(--${issue.category})`;
    hoverMarks.append(mark);
  }
  if (!cursorOverride) {
    cursorOverride = {
      editor: session.editor,
      value: session.editor.style.getPropertyValue("cursor"),
      priority: session.editor.style.getPropertyPriority("cursor"),
    };
    session.editor.style.setProperty("cursor", "pointer", "important");
  }
}

function openWordSuggestion(event: MouseEvent) {
  const press = wordPress;
  wordPress = null;
  if (
    !press ||
    press.moved ||
    event.button !== 0 ||
    event.detail !== 1 ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    !session ||
    session.editor !== press.editor ||
    fieldFrom(event.target) !== press.editor ||
    Math.hypot(event.clientX - press.x, event.clientY - press.y) > 5 ||
    read(press.editor) !== session.text
  )
    return;
  // Let native caret placement, shift-click, double-click and drag selection work.
  if (
    press.editor instanceof HTMLTextAreaElement ||
    press.editor instanceof HTMLInputElement
  ) {
    if (press.editor.selectionStart !== press.editor.selectionEnd) return;
  } else if (getSelection()?.isCollapsed === false) return;
  const target = wordTargets.find(
    (r) =>
      event.clientX >= r.left &&
      event.clientX <= r.right &&
      event.clientY >= r.top &&
      event.clientY <= r.bottom,
  );
  if (!target) return;
  const index = visibleIssues().findIndex(
    (issue) => issue.id === target.issueId,
  );
  if (index < 0) return;
  panelOpen = true;
  compact = true;
  panelMode = "suggestions";
  filter = "all";
  selected = index;
  render();
  position();
}
function rememberSelection(updateToolbar = true) {
  if (!session || document.activeElement === host) return;
  const editor = session.editor;
  const previous = selection;
  if (
    document.activeElement !== editor &&
    !editor.contains(document.activeElement)
  )
    return;
  if (
    editor instanceof HTMLTextAreaElement ||
    editor instanceof HTMLInputElement
  ) {
    const start = editor.selectionStart ?? 0,
      end = editor.selectionEnd ?? 0;
    caret = { editor, text: read(editor), offset: end };
    selection =
      end > start
        ? { editor, text: read(editor), offset: start, length: end - start }
        : null;
  } else {
    const sel = getSelection();
    const offsets = sel?.rangeCount
      ? selectedOffsets(editor, sel.getRangeAt(0))
      : null;
    // Where the caret is, for dictation: the text from the start up to it.
    if (sel?.rangeCount && sel.focusNode && editor.contains(sel.focusNode))
      caret = {
        editor,
        text: read(editor),
        offset: caretOffset(editor, sel.focusNode, sel.focusOffset),
      };
    selection = offsets ? { editor, text: read(editor), ...offsets } : null;
  }
  if (
    !selection ||
    previous?.editor !== selection.editor ||
    previous.offset !== selection.offset ||
    previous.length !== selection.length ||
    previous.text !== selection.text
  )
    selectionDismissed = false;
  if (updateToolbar) positionSelectionActions();
}
function positionSelectionActions() {
  selectionActions.replaceChildren();
  if (
    !selection ||
    selectionDismissed ||
    !session ||
    !enabled() ||
    panelOpen ||
    !isField(session.editor) ||
    selection.editor !== session.editor ||
    selection.text !== read(session.editor) ||
    !selection.text
      .slice(selection.offset, selection.offset + selection.length)
      .trim() ||
    (document.activeElement !== session.editor &&
      !session.editor.contains(document.activeElement) &&
      document.activeElement !== host)
  )
    return;
  // The saved range also supports clicking the toolbar without losing the selection.
  if (document.activeElement !== host) {
    if (
      session.editor instanceof HTMLTextAreaElement ||
      session.editor instanceof HTMLInputElement
    ) {
      if (session.editor.selectionStart === session.editor.selectionEnd) return;
    } else if (getSelection()?.isCollapsed !== false) return;
  }
  const field = session.editor.getBoundingClientRect();
  const range =
    session.editor instanceof HTMLTextAreaElement ||
    session.editor instanceof HTMLInputElement
      ? null
      : textRange(session.editor, selection.offset, selection.length);
  const rect =
    range?.getBoundingClientRect() ??
    (selection.text === session.text ? issueRects(selection)[0] : null) ??
    field;
  if (
    rect.bottom < 0 ||
    rect.top > innerHeight ||
    field.width <= 0 ||
    field.height <= 0
  )
    return;
  if (session.rewrite?.phase === "loading") {
    selectionActions.append(
      el(
        "span",
        "selection-progress",
        isTranslation(session.rewrite.style)
          ? t("rewrite.translating")
          : t("rewrite.rewriting"),
      ),
      button(t("rewrite.cancel"), "selection-action", () => cancelRewrite()),
    );
  } else {
    const rewrite = button(
      t("assistant.tab.rewrite"),
      "selection-action",
      () => {
        panelOpen = true;
        compact = false;
        panelMode = "rewrite";
        render();
        position();
      },
    );
    const translate = button(
      t("assistant.tab.translate"),
      "selection-action",
      () => {
        compact = false;
        startRewrite("translate-auto");
      },
    );
    rewrite.ariaLabel = t("assistant.tab.rewrite");
    translate.ariaLabel = t("assistant.tab.translate");
    rewrite.append(el("kbd", "", shortcutLabels()[1][1]));
    translate.append(el("kbd", "", shortcutLabels()[0][1]));
    selectionActions.append(rewrite, translate);
  }
  const width = selectionActions.offsetWidth;
  const height = selectionActions.offsetHeight;
  // Right-to-left text starts at the right edge of the selection.
  const anchor = rightToLeft(session.editor) ? rect.right - width : rect.left;
  selectionActions.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, anchor))}px`;
  selectionActions.style.top = `${Math.max(8, Math.min(innerHeight - height - 8, rect.top >= height + 12 ? rect.top - height - 8 : rect.bottom + 8))}px`;
}
function cancelRewrite(refresh = true) {
  if (session?.rewrite?.phase === "loading")
    notify({ type: "AI_CANCEL", requestId: session.rewrite.requestId });
  if (session) session.rewrite = undefined;
  if (refresh) {
    sendState();
    render();
    position();
  }
}
async function startRewrite(
  style: RewriteStyle = "improve",
  customPromptId?: string,
) {
  if (!session || !enabled()) return;
  const savedSelection = selection;
  if (read(session.editor) !== session.text) run();
  if (!session) return;
  const current = session;
  const source = current.text;
  const previous = current.rewrite;
  const picked =
    savedSelection?.editor === current.editor && savedSelection.text === source
      ? savedSelection
      : previous?.phase === "ready" &&
          previous.source === source &&
          previous.scope === "selection"
        ? { offset: previous.offset, length: previous.length }
        : null;
  const offset = picked?.offset ?? 0,
    length = picked?.length ?? source.length;
  const text = source.slice(offset, offset + length);
  cancelRewrite(false);
  const requestId = crypto.randomUUID();
  current.rewrite = {
    phase: "loading",
    style,
    customPromptId,
    scope: picked ? "selection" : "field",
    original: text,
    source,
    offset,
    length,
    requestId,
  };
  if (isTranslation(style)) {
    if (panelMode !== "translate") panelOpen = false;
    session.editor.focus({ preventScroll: true });
  } else {
    panelMode = "rewrite";
    panelOpen = true;
  }
  compact = false;

  status = "";
  if (!text.trim() || text.length > 12000) {
    current.rewrite.phase = "error";
    current.rewrite.error = t("error.selectLength", { min: 1, max: 12000 });
    sendState();
    render();
    position();
    return;
  }
  sendState();
  render();
  position();
  try {
    const response = await context.call(() =>
      chrome.runtime.sendMessage({
        type: "AI_REWRITE",
        text,
        style,
        customPromptId,
        requestId,
      }),
    );
    if (session !== current || current.rewrite?.requestId !== requestId) return;
    if (read(current.editor) !== source) {
      current.rewrite = undefined;
      status = "assistant.status.regenerate";
      run();
      return;
    }
    if (
      !response?.ok ||
      typeof response.text !== "string" ||
      !response.text.trim()
    )
      throw new Error(response?.error || t("error.noRewrite"));
    current.rewrite = {
      ...current.rewrite,
      phase: "ready",
      result: response.text,
      provider: response.provider,
      model: response.model,
      targetLanguage: response.targetLanguage,
    };
    if (isTranslation(style)) {
      await applyRewrite();
      return;
    }
  } catch (error) {
    if (session !== current || current.rewrite?.requestId !== requestId) return;
    current.rewrite.phase = "error";
    current.rewrite.error =
      error instanceof Error ? error.message : t("error.rewriteFailed");
    if (isTranslation(style)) {
      panelMode = "translate";
      panelOpen = true;
    }
  }
  sendState();
  render();
  position();
}
async function applyRewrite() {
  if (
    !session?.rewrite ||
    session.editing ||
    session.rewrite.phase !== "ready" ||
    session.rewrite.result === undefined
  )
    return false;
  const rewrite = session.rewrite;
  if (read(session.editor) !== rewrite.source) {
    cancelRewrite(false);
    status = "assistant.status.regenerate";
    run();
    return false;
  }
  const issue: Issue = {
    id: rewrite.requestId,
    ruleId: "rewrite",
    offset: rewrite.offset,
    length: rewrite.length,
    original: rewrite.original ?? "",
    replacements: [rewrite.result!],
    message: isTranslation(rewrite.style) ? "AI translation" : "AI rewrite",
    shortMessage: isTranslation(rewrite.style) ? "Translation" : "Rewrite",
    category: "clarity",
    kind: "style",
  };
  const current = session;
  const ok = await apply(issue, rewrite.result!);
  if (session !== current) return false;
  if (ok && session === current) current.rewrite = undefined;
  if (!ok && session?.rewrite) {
    panelMode = isTranslation(rewrite.style) ? "translate" : "rewrite";
    panelOpen = true;
  }
  if (ok && isTranslation(rewrite.style)) {
    panelOpen = false;
  }
  status = ok
    ? isTranslation(rewrite.style)
      ? "assistant.status.translationApplied"
      : "assistant.status.rewriteApplied"
    : "assistant.status.rewriteNotApplied";
  sendState();
  render();
  position();
  if (ok && isTranslation(rewrite.style))
    current.editor.focus({ preventScroll: true });
  return ok;
}
async function start() {
  const initial = await context.call(getSettings);
  if (!initial) return;
  settings = initial;
  if (setUiLanguage(settings.uiLanguage)) applyLanguage();
  listen(document, "selectionchange", () => rememberSelection());
  matchMedia("(prefers-color-scheme: dark)").addEventListener(
    "change",
    () => {
      if (context.available()) render();
    },
    { signal: listeners.signal },
  );
  listen(
    document,
    "copy",
    () => {
      if (!selection) return;
      selectionDismissed = true;
      selectionActions.replaceChildren();
    },
    true,
  );
  listen(
    document,
    "focusin",
    (event) => {
      if (event.composedPath().includes(host)) return;
      const field = fieldFrom(event.target);
      if (field) activate(field);
      else if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        (event.target instanceof HTMLElement && event.target.isContentEditable)
      )
        deactivate();
      else {
        selection = null;
        positionSelectionActions();
      }
      // Field microphone shows only while a field has focus.
      if (session && !field) requestAnimationFrame(() => position());
    },
    true,
  );
  listen(
    document,
    "focusout",
    () => {
      // After focus has moved: hide the field microphone when it leaves.
      if (session) setTimeout(() => context.available() && position());
    },
    true,
  );
  // React/Draft.js may stop bubbling. Capture input before page handlers and
  // resolve the current editing host again if the framework replaced it.
  listen(
    document,
    "input",
    (event) => {
      const field = fieldFrom(event.target);
      if (field && !composing) {
        clearWordHover();
        activate(field);
      }
    },
    true,
  );
  listen(
    document,
    "pointerdown",
    (event) => {
      wordPress = null;
      pointer = { x: event.clientX, y: event.clientY };
      if (event.composedPath().includes(host)) {
        // Keep the pressed toolbar button in the DOM until its click fires.
        rememberSelection(false);
        return;
      }
      const editor = fieldFrom(event.target);
      if (editor !== session?.editor) {
        selection = null;
        selectionActions.replaceChildren();
      }
      if (
        editor &&
        event.button === 0 &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey
      )
        wordPress = {
          editor,
          x: event.clientX,
          y: event.clientY,
          moved: false,
        };
      if (panelOpen) {
        panelOpen = false;
        render();
        position();
      }
    },
    true,
  );
  listen(
    document,
    "pointermove",
    (event) => {
      pointer = { x: event.clientX, y: event.clientY };
      if (
        wordPress &&
        Math.hypot(event.clientX - wordPress.x, event.clientY - wordPress.y) > 5
      )
        wordPress.moved = true;
      updateWordHover();
    },
    { passive: true, capture: true },
  );
  listen(
    document,
    "pointercancel",
    () => {
      wordPress = null;
    },
    true,
  );
  listen(document, "click", openWordSuggestion, true);
  listen(document, "pointerleave", () => {
    pointer = null;
    clearWordHover();
  });
  // Clicks into another frame or the browser chrome do not reach this document.
  listen(window, "blur", () => {
    selectionActions.replaceChildren();
    pointer = null;
    clearWordHover();
    if (panelOpen) {
      panelOpen = false;
      render();
    }
  });
  listen(
    document,
    "keydown",
    (event) => {
      const ownControl = event.composedPath().includes(host);
      const editingPrompt =
        ownControl && shadow.activeElement?.closest(".prompt-manager");
      const field = fieldFrom(event.target);
      // Only the writer's own keys: a page cannot press Sarv's shortcuts
      // with synthetic events (to start the microphone, for one).
      const action =
        event.isTrusted && !editingPrompt && !composing && (field || ownControl)
          ? shortcutAction(event)
          : null;
      if (action && session && enabled() && isField(session.editor)) {
        if (field && field !== session.editor) activate(field);
        event.preventDefault();
        event.stopPropagation();
        if (action === "translate") {
          rememberSelection();
          void startRewrite("translate-auto");
        }
        if (action === "rewrite") {
          rememberSelection();
          panelOpen = true;
          compact = false;
          panelMode = "rewrite";
          render();
          position();
          shadow.querySelector<HTMLElement>(".rewrite-choice")?.focus();
        }
        if (action === "dictate") {
          if (dictation?.phase === "recording") void stopDictation();
          else void startDictation();
        }
        if (action === "assistant") {
          panelOpen = !panelOpen;
          compact = false;
          panelMode = "suggestions";
          render();
          position();
        }
        if (action === "next" || action === "previous")
          navigateCorrection(action === "next" ? 1 : -1);
        if (action === "accept" && panelOpen && panelMode === "suggestions") {
          const issue = filtered()[selected];
          if (issue?.replacements.length)
            void apply(issue, issue.replacements[0]);
        }
        if (action === "dismiss" && panelOpen && panelMode === "suggestions") {
          const issue = filtered()[selected];
          if (issue) dismiss(issue);
        }
        if (action === "undo") void undo();
        return;
      }
      // Arrow keys change tabs, and Enter applies a rewrite preview without mouse input.
      const tab = ownControl ? shadow.activeElement : null;
      if (
        tab?.getAttribute("role") === "tab" &&
        ["ArrowLeft", "ArrowRight"].includes(event.key)
      ) {
        event.preventDefault();
        const modes = ["suggestions", "rewrite", "translate"] as const;
        panelMode =
          modes[
            (Math.max(0, modes.indexOf(panelMode as (typeof modes)[number])) +
              // Tabs run right to left in RTL, so the arrows swap meaning.
              ((event.key === "ArrowRight") !== (uiDirection() === "rtl")
                ? 1
                : 2)) %
              3
          ];
        render();
        position();
        shadow
          .querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
          ?.focus();
        return;
      }
      if (
        fieldFrom(event.target) &&
        (/^(Arrow|Home|End)/.test(event.key) ||
          ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "a"))
      )
        selectionDismissed = false;
      if (
        fieldFrom(event.target) &&
        (event.key.length === 1 ||
          ["Backspace", "Delete", "Enter"].includes(event.key))
      ) {
        clearWordHover();
      }
      if (event.key === "Escape" && panelOpen) {
        cancelDictation(false);
        panelOpen = false;
        render();
        position();
        session?.editor.focus();
      } else if (event.key === "Escape") {
        selectionDismissed = true;
        selectionActions.replaceChildren();
      }
    },
    true,
  );
  listen(document, "keyup", (event) => {
    if (
      fieldFrom(event.target) &&
      (/^(Arrow|Home|End)/.test(event.key) ||
        ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "a"))
    )
      rememberSelection();
  });
  observe(
    new MutationObserver(() => {
      if (!context.available()) return;
      if (session && !session.editor.isConnected) deactivate();
    }),
  ).observe(document.documentElement, { childList: true, subtree: true });
  listen(window, "scroll", position, { capture: true, passive: true });
  listen(window, "resize", position);
  chrome.storage.onChanged.addListener(async (changes) => {
    if (!context.available()) return;
    if (changes.settings) {
      const next = await context.call(getSettings).catch(() => undefined);
      if (!next) return;
      settings = next;
      if (setUiLanguage(settings.uiLanguage)) {
        applyLanguage();
        // run() keeps unchanged drafts; redraw labels in the new language.
        render();
        position();
      }
      run();
    }
  });
  chrome.runtime.onMessage.addListener((m, _sender, respond) => {
    if (!context.available()) return;
    if (m.type === "SPEECH_ENDED") {
      if (dictationRun) {
        cancelDictation(false);
        showDictation({ phase: "error", message: speechError("taken") });
      }
      return;
    }
    if (m.type === "SPEECH_LEVEL" && dictation?.phase === "recording") {
      levels = [...levels.slice(1 - LEVEL_BARS), m.level];
      dictation.seconds = m.seconds;
      updateMeter(shadow, levels, m.seconds);
      if (m.full) void stopDictation();
      return;
    }
    if (m.type === "SPEECH_PROGRESS" && dictation?.phase === "setup") {
      dictation = { phase: "setup", downloading: m.loaded / m.total };
      const bar = shadow.querySelector<HTMLElement>(".dictation-progress");
      if (bar) {
        bar.style.setProperty("--progress", String(dictation.downloading));
        const note = bar.nextElementSibling;
        if (note)
          note.textContent = t("dictation.downloading", {
            percent: formatNumber(Math.round(dictation.downloading! * 100)),
          });
      } else render();
      return;
    }
    if (m.type === "REQUEST_STATE") {
      sendState();
      respond({ ok: !!session });
      return;
    }
    if (m.type === "QUICK_ACTION") {
      if (
        document.hasFocus() &&
        !shadow.activeElement?.closest(".prompt-manager") &&
        session &&
        (fieldFrom(document.activeElement) === session.editor ||
          document.activeElement === host) &&
        isField(session.editor) &&
        enabled()
      ) {
        rememberSelection();
        if (m.action === "translate") void startRewrite("translate-auto");
        else if (m.action === "rewrite") {
          panelOpen = true;
          compact = false;
          panelMode = "rewrite";
          render();
          position();
          shadow.querySelector<HTMLElement>(".rewrite-choice")?.focus();
        }
      }
      respond({ ok: !!session });
      return;
    }
    if (m.type === "START_DICTATION") {
      if (session && enabled() && isField(session.editor)) {
        if (dictation?.phase === "recording") void stopDictation();
        else void startDictation();
        respond({ ok: true });
      } else respond({ ok: false });
      return;
    }
    if (m.type === "TOGGLE_PANEL") {
      if (
        document.hasFocus() &&
        !shadow.activeElement?.closest(".prompt-manager") &&
        session &&
        (fieldFrom(document.activeElement) === session.editor ||
          document.activeElement === host) &&
        isField(session.editor) &&
        enabled()
      ) {
        panelOpen = !panelOpen;
        render();
        position();
      }
      respond({ ok: !!session });
      return;
    }
    if (
      ![
        "APPLY",
        "DISMISS",
        "FOCUS_ISSUE",
        "REWRITE_START",
        "REWRITE_APPLY",
        "REWRITE_CANCEL",
        "UNDO",
      ].includes(m.type)
    )
      return;
    if (
      !session ||
      m.editorId !== session.id ||
      m.version !== session.version ||
      read(session.editor) !== session.text
    ) {
      run();
      respond({
        ok: false,
        error: t("assistant.status.draftRefreshed"),
      });
      return;
    }
    if (m.type === "REWRITE_START") {
      panelMode = "rewrite";
      startRewrite(m.style, m.customPromptId);
      respond({ ok: true });
      return;
    }
    if (m.type === "UNDO" || m.type === "REWRITE_APPLY") {
      const operation = m.type === "UNDO" ? undo() : applyRewrite();
      operation
        .then((ok) => respond({ ok }))
        .catch(() => respond({ ok: false }));
      return true;
    }
    if (m.type === "REWRITE_CANCEL") {
      cancelRewrite();
      respond({ ok: true });
      return;
    }
    const issue = visibleIssues().find((i) => i.id === m.issueId);
    if (!issue) {
      respond({ ok: false });
      return;
    }
    if (m.type === "APPLY") {
      if (!issue.replacements.length) {
        respond({ ok: false });
        return;
      }
      apply(issue, issue.replacements[0])
        .then((ok) => respond({ ok }))
        .catch(() => respond({ ok: false }));
      return true;
    } else if (m.type === "DISMISS") {
      dismiss(issue);
      respond({ ok: true });
    } else {
      panelOpen = true;
      filter = "all";
      selected = visibleIssues().findIndex((i) => i.id === issue.id);
      render();
      position();
      respond({ ok: true });
    }
  });
  const current = fieldFrom(document.activeElement);
  if (current) activate(current);
}
start().catch(() => {
  context.available();
});
