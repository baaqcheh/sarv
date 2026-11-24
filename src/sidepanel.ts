import { initializePageTheme } from "./theme";
import {
  el,
  undoButton,
  categoryLabel,
  updateSettings,
  getSettings,
  type Snapshot,
  type Settings,
} from "./shared";
import type { Category, Issue } from "./engine";
import type { RewriteStyle } from "./shared";
import { lookalikeChange, type LetterKey } from "./lookalike";
import {
  rewritePane,
  translationPane,
  rewriteStyles,
  tabPill,
} from "./rewrite-ui";
import { t } from "./i18n";
const rewriteStyle = el("style");
rewriteStyle.textContent = rewriteStyles;
document.head.append(rewriteStyle);
let settings: Settings;
let mode: "suggestions" | "rewrite" | "translate" = "suggestions";
const main = document.querySelector<HTMLElement>("#main")!;
let state: Snapshot | null = null;
let currentTab: number | undefined;
let filter: Category | "all" = "all";
let feedback = "";
function button(label: string, className: string, callback: () => void) {
  const b = el("button", className, label);
  b.type = "button";
  b.addEventListener("click", callback);
  return b;
}
async function load() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTab = tab?.id;
  state =
    currentTab !== undefined
      ? await chrome.runtime.sendMessage({
          type: "GET_STATE",
          tabId: currentTab,
        })
      : null;
  settings = await getSettings();
  render();
  if (currentTab !== undefined)
    chrome.tabs
      .sendMessage(currentTab, { type: "REQUEST_STATE" })
      .catch(() => {});
}
async function act(type: string, issue: Issue) {
  if (!state) return;
  const result = await chrome.runtime.sendMessage({
    type,
    issueId: issue.id,
    editorId: state.editorId,
    version: state.version,
    tabId: currentTab,
  });
  if (!result?.ok) {
    feedback = result?.error || t("sidepanel.refresh");
    render();
  }
}
async function rewriteAction(
  type: string,
  style?: RewriteStyle,
  customPromptId?: string,
) {
  if (!state) return;
  const result = await chrome.runtime.sendMessage({
    type,
    style,
    customPromptId,
    tabId: currentTab,
    editorId: state.editorId,
    version: state.version,
  });
  if (!result?.ok) {
    feedback = result?.error || t("sidepanel.refresh");
    render();
  }
}
/** The tab shown last, for the sliding pill. */
const pill = { tab: -1, from: -1, at: 0 };
function render() {
  const control = undoButton(!!state?.canUndo, () => {
    void rewriteAction("UNDO");
  });
  const previous = document.querySelector(".undo-control");
  if (previous) previous.replaceWith(control);
  else document.querySelector("#settings")?.before(control);
  const editing = document.activeElement;
  if (
    editing?.closest(".prompt-manager") &&
    (editing instanceof HTMLInputElement ||
      editing instanceof HTMLTextAreaElement)
  )
    return;
  main.replaceChildren();
  const tabs = el("div", "rewrite-tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", t("sidepanel.tools"));
  for (const option of ["suggestions", "rewrite", "translate"] as const) {
    const tab = button(t(`sidepanel.tab.${option}`), "rewrite-tab", () => {
      mode = option;
      render();
    });
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(mode === option));
    tabs.append(tab);
  }
  tabPill(tabs, ["suggestions", "rewrite", "translate"].indexOf(mode), pill);
  main.append(tabs);
  if (mode === "rewrite" || mode === "translate") {
    const callbacks = {
      generate: (style: RewriteStyle, id?: string) =>
        rewriteAction("REWRITE_START", style, id),
      promptsChanged: async () => {
        settings = await getSettings();
        render();
      },
      apply: () => rewriteAction("REWRITE_APPLY"),
      cancel: () => rewriteAction("REWRITE_CANCEL"),
    };
    main.append(
      mode === "translate"
        ? translationPane(
            state?.rewrite,
            callbacks,
            !!state?.enabled && !!state.words,
          )
        : rewritePane(
            state?.rewrite,
            callbacks,
            !!state?.enabled && !!state.words,
            settings?.customPrompts,
          ),
    );
    if (feedback) main.append(el("p", "status", feedback));
    return;
  }

  if (!state || !state.enabled) {
    const empty = el("div", "empty");
    empty.append(
      el("h1", "", state ? t("sidepanel.paused") : t("sidepanel.selectField")),
    );
    main.append(empty);
    return;
  }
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
        ? state.issues.length
        : state.issues.filter((i) => i.category === f).length;
    if (!count) continue;
    const b = button(
      t("sidepanel.chip", { label: categoryLabel(f), count }),
      "chip",
      () => {
        filter = f;
        render();
      },
    );
    b.setAttribute("aria-pressed", String(filter === f));
    filters.append(b);
  }
  if (state.issues.length > 1) main.append(filters);
  const issues = state.issues.filter(
    (i) => filter === "all" || i.category === filter,
  );
  const heading = el("div", "heading");
  heading.append(
    el("strong", "", t("sidepanel.review")),
    el("span", "count", t("sidepanel.count", { count: issues.length })),
  );
  main.append(heading);
  if (feedback) main.append(el("p", "status", feedback));
  if (state.limited)
    main.append(el("p", "notice", t("sidepanel.limited", { count: 20000 })));
  if (!issues.length) {
    const empty = el("div", "empty");
    empty.append(
      el(
        "h1",
        "",
        state.checking
          ? t("sidepanel.checking")
          : state.checkError
            ? t("sidepanel.unavailable")
            : t("sidepanel.none"),
      ),
    );
    if (state.checkError) empty.append(el("p", "", state.checkError));
    main.append(empty);
  }
  for (const issue of issues) {
    const card = el("article", "card");
    card.append(el("h2", "", issue.shortMessage));
    const diff = el("div", "diff");
    diff.append(el("span", "old", issue.original));
    if (issue.replacements.length)
      diff.append(
        el("span", "arrow", "→"),
        el("span", "new", issue.replacements[0] || t("sidepanel.remove")),
      );
    card.append(diff);
    const letters = lookalikeChange(
      issue.original,
      issue.replacements[0] ?? "",
    );
    if (letters) {
      const named = (keys: LetterKey[]) =>
        keys.map((key) => t(`letter.${key}`)).join("، ");
      card.append(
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
        button(t("sidepanel.accept"), "accept", () => {
          void act("APPLY", issue);
        }),
      );
    actions.append(
      button(t("sidepanel.dismiss"), "text-button", () => {
        void act("DISMISS", issue);
      }),
      button(t("sidepanel.showInText"), "text-button", () => {
        void act("FOCUS_ISSUE", issue);
      }),
    );
    card.append(actions);
    if (issue.kind === "spelling")
      card.append(
        button(
          t("sidepanel.addToDictionary"),
          "text-button dictionary",
          async () => {
            const settings = await getSettings();
            await updateSettings({
              dictionary: [
                ...new Set([...settings.dictionary, issue.original]),
              ],
            });
            feedback = t("sidepanel.addedToDictionary");
          },
        ),
      );
    if (issue.message) {
      const why = el("details", "explanation");
      why.append(
        el("summary", "", t("sidepanel.why")),
        el("p", "", issue.message),
      );
      card.append(why);
    }
    main.append(card);
  }
  main.append(
    button(
      t("sidepanel.checkContext"),
      "text-button context-action",
      () => void rewriteAction("REWRITE_START", "fix"),
    ),
  );
}
chrome.runtime.onMessage.addListener((m) => {
  if (m.type === "STATE_CLEARED" && m.tabId === currentTab) {
    state = null;
    render();
    return;
  }
  if (m.type === "STATE_CHANGED" && m.state.tabId === currentTab) {
    if (m.state.rewrite && !m.state.rewrite.style.startsWith("translate-"))
      mode = "rewrite";
    state = m.state;
    render();
  }
});
chrome.tabs.onActivated.addListener(() => {
  feedback = "";
  void load();
});
chrome.tabs.onUpdated.addListener((id, info) => {
  if (id === currentTab && info.status === "loading") {
    state = null;
    render();
  }
});
document.querySelector("#settings")?.addEventListener("click", () => {
  void chrome.runtime.openOptionsPage();
});
chrome.storage.onChanged.addListener(async (changes) => {
  if (changes.settings) {
    settings = await getSettings();
    render();
  }
});
void load();

void initializePageTheme({ toggle: false });

let reloadTab: number | undefined;
document.querySelector("#dictate")?.addEventListener("click", async () => {
  if (currentTab === undefined) return;
  if (reloadTab === currentTab) {
    reloadTab = undefined;
    feedback = "";
    await chrome.tabs.reload(currentTab);
    return;
  }
  const result = await chrome.runtime
    .sendMessage({ type: "DICTATE_IN_TAB", tabId: currentTab })
    .catch(() => null);
  if (!result?.ok) {
    if (result?.error === "reload") reloadTab = currentTab;
    feedback = t(
      result?.error === "reload"
        ? "popup.dictateReload"
        : result?.error === "unavailable"
          ? "popup.dictateUnavailable"
          : "popup.dictateNoField",
    );
    render();
  }
});
