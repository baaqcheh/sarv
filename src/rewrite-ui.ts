import { setupLink } from "./support";
import {
  el,
  isTranslation,
  type CustomPrompt,
  type RewriteView,
  type RewriteStyle,
} from "./shared";
import { promptManager } from "./prompt-manager";
import { t } from "./i18n";
/** Which tab was shown, and when and where the pill last moved from. */
export interface PillState {
  tab: number;
  from: number;
  at: number;
}
/**
 * One pill behind the selected tab that slides from the tab shown before.
 * Tabs are rebuilt on every render, so a rebuild mid-slide resumes it.
 */
export function tabPill(tabs: HTMLElement, index: number, state: PillState) {
  const pill = document.createElement("span");
  pill.className = "tab-pill";
  pill.setAttribute("aria-hidden", "true");
  if (state.tab >= 0 && state.tab !== index) {
    state.from = state.tab;
    state.at = performance.now();
  }
  state.tab = index;
  // No tab is chosen while dictating: the pill steps aside.
  tabs.classList.toggle("no-pill", index < 0);
  tabs.style.setProperty("--tab", String(Math.max(0, index)));
  const age = performance.now() - state.at;
  if (age < 600) {
    tabs.style.setProperty("--from", String(state.from));
    tabs.style.setProperty("--age", `${Math.round(age)}ms`);
    tabs.classList.add("slide");
  }
  tabs.prepend(pill);
}
export const rewriteStyles = `
.rewrite-generator{display:grid;gap:10px}.rewrite-generator.alternate{border-top:1px solid var(--line);padding-top:14px;margin-top:2px}.rewrite-generator>button{justify-self:start}.rewrite-regenerate{appearance:none;min-height:36px;border:1px solid var(--line);border-radius:7px;background:var(--bg);color:var(--fg);font:inherit;font-size:12px;font-weight:550;padding:8px 12px;cursor:pointer}.rewrite-regenerate:hover{background:var(--hover)}.rewrite-box .rewrite-style{appearance:none;min-height:36px;max-width:none;padding-inline-end:36px;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23888888' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 12px center;background-size:12px 12px}.rewrite-box .rewrite-style:dir(rtl){background-position:left 12px center}
.rewrite-box .setup-link{display:block;width:fit-content;margin:10px 0 0;font-size:11px;color:var(--muted);text-decoration:none}.rewrite-box .setup-link:hover{color:var(--fg);text-decoration:underline}.rewrite-box .setup-link:focus-visible{outline:2px solid var(--focus);outline-offset:3px}.rewrite-tabs{display:flex;gap:3px;padding:0 12px 7px;border-bottom:1px solid var(--line)}.rewrite-tab{flex:1;border:0;border-radius:7px;background:transparent;color:var(--muted);padding:7px 10px;font:inherit;font-size:12px;cursor:pointer}.rewrite-tab[aria-selected=true]{background:var(--subtle);color:var(--fg);font-weight:550}.rewrite-tab:hover{background:var(--hover)}.rewrite-box{display:flex;flex-direction:column;gap:12px;padding:16px}.rewrite-box label,.prompt-manager label{display:block;font-size:12px;font-weight:550;margin:0}.rewrite-style,.prompt-field{box-sizing:border-box;font:inherit;font-size:12px;width:100%;padding:9px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--fg);margin:6px 0 0}.rewrite-style:focus-visible,.prompt-field:focus-visible{outline:2px solid var(--focus);outline-offset:2px}.rewrite-hint,.rewrite-note{font-size:12px;line-height:1.6;color:var(--muted);margin:8px 0 12px}.rewrite-error{color:var(--fg);font-size:12px;line-height:1.6;margin:0 0 12px;padding:9px 11px;border:1px solid var(--line);border-radius:8px}.rewrite-preview{font-size:14px;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere;max-height:220px;overflow:auto;border:1px solid var(--line);border-radius:9px;background:var(--subtle);padding:12px;margin:0;color:var(--fg)}.rewrite-source{max-height:100px;margin-top:8px;font-size:12px;color:var(--muted);background:var(--bg)}.rewrite-label{font-size:11px;font-weight:550;color:var(--muted);margin:0}.rewrite-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.rewrite-primary{appearance:none;min-height:36px;border:0;border-radius:7px;background:var(--accent);color:var(--on-accent);font:inherit;font-size:12px;font-weight:550;padding:8px 12px;cursor:pointer}.rewrite-primary:hover{background:var(--green-dark)}.rewrite-secondary{appearance:none;border:0;background:transparent;color:var(--muted);font:inherit;font-size:11px;cursor:pointer;padding:6px 0}.rewrite-secondary:hover{color:var(--fg)}.rewrite-primary:disabled{opacity:.4;cursor:default}.rewrite-quick{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:0}.rewrite-choice{border:1px solid var(--line);border-radius:8px;background:var(--bg);padding:9px 10px;font:inherit;font-size:12px;text-align:start;color:var(--fg);cursor:pointer}.rewrite-choice:hover{background:var(--subtle)}.rewrite-choice:active{transform:scale(.98)}.rewrite-quick button:disabled{opacity:.4;cursor:default}.prompt-details{border-top:1px solid var(--line);margin-top:0;padding-top:10px}.prompt-details summary{font-size:11px;color:var(--muted);cursor:pointer}.prompt-manager{margin-top:12px}.prompt-row{display:flex;align-items:center;gap:10px;font-size:12px;padding:5px 0}.prompt-row strong{flex:1;overflow-wrap:anywhere}.prompt-manager textarea{resize:vertical;min-height:80px}.rewrite-progress{display:flex;align-items:center;gap:8px}.rewrite-spinner{width:13px;height:13px;border:1.5px solid var(--line);border-top-color:var(--fg);border-radius:50%;animation:barg-spin .7s linear infinite}@keyframes barg-spin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.rewrite-spinner{animation:none}}/* Fluid layer: soft shapes, a sliding tab pill, and motion that follows the user. */
.rewrite-tabs{position:relative;isolation:isolate;gap:4px;padding:4px;margin:2px 12px 10px;border:0;border-radius:14px;background:var(--subtle)}.rewrite-tab{position:relative;z-index:1;border-radius:10px;padding:7px 10px;transition:color var(--mid) var(--ease)}.rewrite-tab:hover{background:transparent;color:var(--fg)}.rewrite-tab[aria-selected=true]{background:transparent;color:var(--accent);font-weight:650}
.tab-pill{position:absolute;z-index:0;top:4px;bottom:4px;inset-inline-start:4px;width:calc((100% - 16px)/3);border-radius:10px;background:var(--bg);box-shadow:0 1px 2px #0000000d,0 4px 14px -6px #12382c40;transform:translateX(calc(var(--tab) * (100% + 4px) * var(--dir,1)))}.no-pill .tab-pill{opacity:0}.slide .tab-pill{animation:barg-pill var(--slow) var(--spring) calc(0ms - var(--age,0ms)) both}.tab-pill:dir(rtl){--dir:-1}
@keyframes barg-pill{from{transform:translateX(calc(var(--from) * (100% + 4px) * var(--dir,1)))}}
.rewrite-box{animation:none}.pane-enter{animation:barg-rise var(--mid) var(--ease) calc(0ms - var(--age,0ms)) both}
@keyframes barg-rise{from{opacity:0;transform:translateY(6px)}}
.rewrite-choice,.rewrite-regenerate,.rewrite-style,.prompt-field,.rewrite-preview,.rewrite-error{border-radius:12px}.rewrite-choice{transition:transform var(--mid) var(--spring),background-color var(--fast),border-color var(--fast),box-shadow var(--mid) var(--ease)}.rewrite-choice:hover{background:var(--tint);border-color:color-mix(in srgb,var(--accent) 35%,var(--line));transform:translateY(-1px);box-shadow:0 6px 16px -10px #12382c66}.rewrite-choice:active{transform:scale(.97)}
.rewrite-primary{border-radius:999px;padding:8px 18px;transition:transform var(--mid) var(--spring),box-shadow var(--mid) var(--ease),background-color var(--fast)}.rewrite-primary:hover{transform:translateY(-1px);box-shadow:0 8px 18px -10px var(--accent)}.rewrite-primary:active{transform:scale(.96)}
.rewrite-preview{animation:barg-rise var(--slow) var(--ease) both;background:linear-gradient(180deg,var(--tint),var(--subtle))}
.rewrite-spinner{border-color:color-mix(in srgb,var(--accent) 25%,transparent);border-top-color:var(--accent)}.rewrite-progress{color:var(--accent)}
.prompt-field:focus,.rewrite-style:focus{border-color:var(--accent);box-shadow:0 0 0 4px color-mix(in srgb,var(--accent) 14%,transparent);outline:none}.prompt-field,.rewrite-style{transition:border-color var(--fast),box-shadow var(--mid) var(--ease)}
`;
// Built per render so the labels follow the current interface language.
const choices = (): [RewriteStyle, string][] => [
  ["improve", t("rewrite.improve")],
  ["fix", t("rewrite.fix")],
  ["formal", t("rewrite.formal")],
  ["colloquial", t("rewrite.colloquial")],
  ["polite", t("rewrite.polite")],
  ["official", t("rewrite.official")],
  ["friendly", t("rewrite.friendly")],
  ["poetic", t("rewrite.poetic")],
  ["concise", t("rewrite.concise")],
  ["simple", t("rewrite.simple")],
  ["confident", t("rewrite.confident")],
  ["rephrase", t("rewrite.rephrase")],
];
// Preserve the user's menu choice across live-check updates.
let preferred: string = "improve";
export function rewritePane(
  view: RewriteView | undefined,
  callbacks: {
    generate: (style: RewriteStyle, customPromptId?: string) => void;
    apply: () => void;
    cancel: () => void;
    promptsChanged?: () => void;
  },
  available = true,
  prompts: CustomPrompt[] = [],
) {
  const box = el("div", "rewrite-box");
  if (!available) box.append(el("p", "rewrite-note", t("rewrite.selectText")));
  if (view?.phase === "loading") {
    const progress = el("div", "rewrite-progress");
    progress.setAttribute("role", "status");
    progress.append(
      el("span", "rewrite-spinner"),
      el(
        "p",
        "rewrite-note",
        isTranslation(view.style)
          ? t("rewrite.translating")
          : t("rewrite.rewriting"),
      ),
    );
    box.append(
      progress,
      action(t("rewrite.cancel"), "rewrite-secondary", callbacks.cancel),
    );
    return box;
  }
  if (view?.error) {
    const error = el("p", "rewrite-error", view.error);
    error.setAttribute("role", "alert");
    box.append(error, setupLink("ai", t("rewrite.setupGuide")));
  }
  if (view?.phase === "ready" && view.result !== undefined) {
    const source = el("details");
    source.append(
      el("summary", "rewrite-secondary", t("rewrite.showOriginal")),
      el("div", "rewrite-preview rewrite-source", view.original),
    );
    box.append(
      source,
      el(
        "div",
        "rewrite-label",
        isTranslation(view.style)
          ? t("rewrite.translation")
          : t("rewrite.suggested"),
      ),
      el("div", "rewrite-preview", view.result),
    );
    const actions = el("div", "rewrite-actions");
    actions.append(
      action(
        isTranslation(view.style)
          ? t("rewrite.useTranslation")
          : t("rewrite.useRewrite"),
        "rewrite-primary",
        callbacks.apply,
      ),
      action(t("rewrite.discard"), "rewrite-secondary", callbacks.cancel),
    );
    box.append(actions);
  } else {
    const quick = el("div", "rewrite-quick");
    for (const [value, text] of choices().filter(([value]) =>
      ["improve", "concise", "formal", "friendly"].includes(value),
    )) {
      const button = action(text, "rewrite-choice", () => {
        preferred = value;
        callbacks.generate(value);
      });
      button.disabled = !available;
      quick.append(button);
    }
    for (const prompt of prompts) {
      const button = action(prompt.name, "rewrite-choice", () => {
        preferred = `custom:${prompt.id}`;
        callbacks.generate("custom", prompt.id);
      });
      button.disabled = !available;
      quick.append(button);
    }
    box.append(quick);
  }
  const label = el(
    "label",
    "",
    view?.phase === "ready" ? t("rewrite.anotherVersion") : t("rewrite.style"),
  );
  const select = el("select", "rewrite-style");
  select.setAttribute("aria-label", t("rewrite.styleLabel"));
  for (const [value, text] of [
    ...choices(),
    ...prompts.map((p) => [`custom:${p.id}`, p.name]),
  ]) {
    const option = el("option", "", text);
    option.value = value;
    select.append(option);
  }
  select.value = view?.customPromptId
    ? `custom:${view.customPromptId}`
    : (view?.style ?? preferred);
  if (!select.value) select.value = "improve";
  label.append(select);
  const generate = action(
    t("rewrite.generate"),
    view?.phase === "ready" ? "rewrite-regenerate" : "rewrite-primary",
    () => {
      const value = select.value;
      callbacks.generate(
        value.startsWith("custom:") ? "custom" : (value as RewriteStyle),
        value.startsWith("custom:") ? value.slice(7) : undefined,
      );
    },
  );
  generate.disabled = !available;
  const updateLabel = () => {
    preferred = select.value;
    generate.textContent = isTranslation(select.value as RewriteStyle)
      ? t("rewrite.translateReplace")
      : view?.phase === "ready"
        ? t("rewrite.generateAnother")
        : t("rewrite.generate");
  };
  updateLabel();
  select.onchange = updateLabel;
  const generator = el(
    "div",
    view?.phase === "ready"
      ? "rewrite-generator alternate"
      : "rewrite-generator",
  );
  generator.append(label, generate);
  box.append(generator);
  if (callbacks.promptsChanged) {
    const details = el("details", "prompt-details");
    details.append(
      el("summary", "", t("rewrite.yourPrompts")),
      promptManager(prompts, callbacks.promptsChanged),
    );
    box.append(details);
  }
  box.append(setupLink("ai", t("rewrite.aiSettings")));
  return box;
}
export function translationPane(
  view: RewriteView | undefined,
  callbacks: Parameters<typeof rewritePane>[1],
  available = true,
) {
  const box = el("div", "rewrite-box");
  const translation = view && isTranslation(view.style) ? view : undefined;
  if (translation?.phase === "loading") {
    const progress = el("div", "rewrite-progress");
    progress.setAttribute("role", "status");
    progress.append(
      el("span", "rewrite-spinner"),
      el("span", "rewrite-note", t("rewrite.translating")),
    );
    box.append(
      progress,
      action(t("rewrite.cancel"), "rewrite-secondary", callbacks.cancel),
    );
    return box;
  }
  if (translation?.error) {
    const error = el("p", "rewrite-error", translation.error);
    error.setAttribute("role", "alert");
    box.append(error, setupLink("ai", t("rewrite.setupGuide")));
  }
  if (translation?.phase === "ready" && translation.result !== undefined) {
    box.append(
      el("div", "rewrite-preview", translation.result),
      action(t("rewrite.useTranslation"), "rewrite-primary", callbacks.apply),
      action(t("rewrite.discard"), "rewrite-secondary", callbacks.cancel),
    );
    return box;
  }
  const label = el("label", "", t("rewrite.translateTo"));
  const select = el("select", "rewrite-style");
  select.setAttribute("aria-label", t("rewrite.translationLanguage"));
  for (const [value, text] of [
    ["translate-auto", t("rewrite.languageAuto")],
    ["translate-en", t("rewrite.languageEnglish")],
    ["translate-fa", "فارسی"],
  ]) {
    const option = el("option", "", text);
    option.value = value;
    select.append(option);
  }
  label.append(select);
  const translate = action(t("rewrite.translate"), "rewrite-primary", () =>
    callbacks.generate(select.value as RewriteStyle),
  );
  translate.disabled = !available;
  box.append(label, translate);
  if (!available) box.append(el("p", "rewrite-note", t("rewrite.selectText")));
  box.append(setupLink("ai", t("rewrite.aiSettings")));
  return box;
}
function action(label: string, cls: string, cb: () => void) {
  const button = el("button", cls, label);
  button.type = "button";
  button.addEventListener("click", cb);
  return button;
}
