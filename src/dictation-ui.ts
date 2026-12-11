import { t, formatNumber } from "./i18n";

/** What the dictation pane shows. */
export type DictationView =
  | { phase: "setup"; downloading?: number /* 0–1 */; error?: string }
  | { phase: "permission"; denied?: boolean }
  | { phase: "recording"; seconds: number }
  | { phase: "transcribing" }
  | { phase: "error"; message: string; text?: string };

export interface DictationCallbacks {
  download(): void;
  grant(): void;
  stop(): void;
  cancel(): void;
  retry(): void;
  copy(text: string): void;
}

/** Bars of the live level meter. */
export const LEVEL_BARS = 28;

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text = "",
) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};
const button = (label: string, className: string, onClick: () => void) => {
  const node = el("button", className, label);
  node.type = "button";
  // A page can click inside Dast's panel from script; only people count.
  node.addEventListener("click", (event) => {
    if (event.isTrusted) onClick();
  });
  return node;
};

export function clock(seconds: number) {
  const s = Math.floor(seconds);
  return `${formatNumber(Math.floor(s / 60))}:${formatNumber(s % 60).padStart(2, formatNumber(0))}`;
}

export const MIC_ICON =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';

export function dictationPane(
  view: DictationView,
  callbacks: DictationCallbacks,
  levels: number[],
) {
  const box = el("div", `dictation dictation-${view.phase}`);
  box.setAttribute("role", "region");
  box.setAttribute("aria-label", t("dictation.title"));
  if (view.phase === "setup") {
    box.append(
      el("h3", "", t("dictation.setupTitle")),
      el("p", "dictation-note", t("dictation.setupNote")),
    );
    if (view.downloading !== undefined) {
      const bar = el("div", "dictation-progress");
      bar.setAttribute("role", "progressbar");
      bar.setAttribute("aria-valuemin", "0");
      bar.setAttribute("aria-valuemax", "100");
      bar.setAttribute(
        "aria-valuenow",
        String(Math.round(view.downloading * 100)),
      );
      bar.style.setProperty("--progress", String(view.downloading));
      box.append(
        bar,
        el(
          "p",
          "dictation-note",
          t("dictation.downloading", {
            percent: formatNumber(Math.round(view.downloading * 100)),
          }),
        ),
      );
    } else {
      if (view.error) box.append(el("p", "dictation-error", view.error));
      box.append(
        button(
          t("dictation.download"),
          "dictation-primary",
          callbacks.download,
        ),
      );
    }
  } else if (view.phase === "permission") {
    box.append(
      el("h3", "", t("dictation.permissionTitle")),
      el(
        "p",
        "dictation-note",
        view.denied
          ? t("dictation.permissionDenied")
          : t("dictation.permissionNote"),
      ),
      button(t("dictation.grant"), "dictation-primary", callbacks.grant),
      button(t("dictation.retry"), "dictation-secondary", callbacks.retry),
    );
  } else if (view.phase === "recording") {
    const meter = el("div", "dictation-meter");
    meter.setAttribute("aria-hidden", "true");
    for (let i = 0; i < LEVEL_BARS; i++) {
      const bar = el("span", "dictation-bar");
      bar.style.setProperty("--level", String(levels[i] ?? 0));
      meter.append(bar);
    }
    const time = el("span", "dictation-clock", clock(view.seconds));
    const live = el("span", "dictation-live", t("dictation.listening"));
    const head = el("div", "dictation-head");
    head.append(el("span", "dictation-dot"), live, time);
    const actions = el("div", "dictation-actions");
    actions.append(
      button(t("dictation.stop"), "dictation-primary", callbacks.stop),
      button(t("dictation.cancel"), "dictation-secondary", callbacks.cancel),
    );
    box.append(head, meter, actions);
  } else if (view.phase === "transcribing") {
    const row = el("div", "dictation-head");
    row.setAttribute("role", "status");
    row.append(
      el("span", "rewrite-spinner"),
      el("span", "", t("dictation.transcribing")),
    );
    box.append(row, el("p", "dictation-note", t("dictation.private")));
  } else {
    box.append(el("p", "dictation-error", view.message));
    if (view.text) {
      const text = view.text;
      box.append(
        el("p", "dictation-transcript", text),
        button(t("dictation.copy"), "dictation-primary", () =>
          callbacks.copy(text),
        ),
      );
    }
    box.append(
      button(
        t("dictation.retry"),
        view.text ? "dictation-secondary" : "dictation-primary",
        callbacks.retry,
      ),
    );
  }
  return box;
}

/** Moves the existing meter without rebuilding the panel. */
export function updateMeter(
  root: ParentNode,
  levels: number[],
  seconds: number,
) {
  root
    .querySelectorAll<HTMLElement>(".dictation-bar")
    .forEach((bar, i) =>
      bar.style.setProperty("--level", String(levels[i] ?? 0)),
    );
  const time = root.querySelector(".dictation-clock");
  if (time) time.textContent = clock(seconds);
}

export const dictationStyles = String.raw`
.dictation{display:grid;gap:12px;padding:16px;animation:dast-rise var(--mid) var(--ease) both}.dictation h3{margin:0;font-size:14px;font-weight:700}.dictation-note{margin:0;font-size:12px;line-height:1.7;color:var(--muted)}.dictation-error{margin:0;font-size:12px;line-height:1.7;color:var(--fg);padding:9px 11px;border:1px solid var(--line);border-radius:12px}
.dictation-primary{justify-self:start;border:0;border-radius:999px;background:var(--accent);color:var(--on-accent);font-size:12px;font-weight:650;padding:9px 18px}.dictation-primary:hover{background:var(--green-dark);transform:translateY(-1px);box-shadow:0 8px 18px -10px var(--accent)}.dictation-secondary{justify-self:start;border:0;background:transparent;color:var(--muted);font-size:11px;padding:4px 0}.dictation-secondary:hover{color:var(--fg);background:transparent}
.dictation-progress{height:8px;border-radius:999px;background:var(--subtle);overflow:hidden;position:relative}.dictation-progress:after{content:"";position:absolute;inset:0;transform-origin:var(--origin,0) 50%;transform:scaleX(var(--progress,0));background:linear-gradient(90deg,var(--accent),var(--saffron));border-radius:inherit;transition:transform var(--mid) var(--ease)}.dictation-progress:dir(rtl){--origin:100%}
.dictation-head{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--muted)}.dictation-clock{margin-inline-start:auto;direction:ltr;unicode-bidi:isolate;font-variant-numeric:tabular-nums;color:var(--fg);font-weight:600}.dictation-dot{width:9px;height:9px;border-radius:50%;background:#e5484d;box-shadow:0 0 0 0 #e5484d88;animation:dast-pulse 1.4s var(--ease) infinite}
@keyframes dast-pulse{70%{box-shadow:0 0 0 8px #e5484d00}100%{box-shadow:0 0 0 0 #e5484d00}}
.dictation-meter{display:flex;align-items:center;justify-content:center;gap:3px;height:56px;padding:0 6px;border-radius:16px;background:linear-gradient(180deg,var(--tint),var(--subtle))}.dictation-bar{flex:1;max-width:6px;height:100%;border-radius:999px;background:linear-gradient(180deg,var(--saffron),var(--accent));transform:scaleY(calc(.08 + var(--level,0) * .92));transition:transform 110ms var(--ease)}
.dictation-actions{display:flex;align-items:center;gap:14px}.dictation-transcript{margin:0;padding:10px 12px;border-radius:12px;background:var(--subtle);font-size:14px;line-height:1.7;white-space:pre-wrap;unicode-bidi:plaintext;text-align:start;user-select:text}
.field-mic{position:fixed;pointer-events:auto;display:inline-flex;align-items:center;gap:0;height:28px;min-width:28px;padding:0 6px;border:1px solid color-mix(in srgb,var(--accent) 25%,var(--line));border-radius:999px;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);color:var(--accent);box-shadow:0 6px 16px -10px #12382c80;opacity:.82;transition:opacity var(--fast),gap var(--mid) var(--spring),box-shadow var(--mid) var(--ease),transform var(--mid) var(--spring),background-color var(--fast)}.field-mic.enter{animation:dast-open var(--mid) var(--spring) calc(0ms - var(--age,0ms)) both}.field-mic svg{flex:none}.field-mic-label{max-width:0;overflow:hidden;white-space:nowrap;font-size:11px;font-weight:650;transition:max-width var(--mid) var(--ease)}.field-mic:hover,.field-mic:focus-visible{opacity:1;gap:5px;background:var(--tint);box-shadow:0 10px 22px -12px var(--accent)}.field-mic:not([aria-pressed=true]):hover .field-mic-label,.field-mic:not([aria-pressed=true]):focus-visible .field-mic-label{max-width:120px}.field-mic[aria-pressed=true]{opacity:1;gap:0;color:#fff;background:#e5484d;border-color:#e5484d;animation:dast-pulse-red 1.4s var(--ease) calc(0ms - var(--pulse-age,0ms)) infinite}.field-mic.active:not([aria-pressed=true]){opacity:1;background:var(--tint)}
@keyframes dast-pulse-red{0%{box-shadow:0 0 0 0 #e5484d66}70%{box-shadow:0 0 0 8px #e5484d00}100%{box-shadow:0 0 0 0 #e5484d00}}
.icon.mic-control[aria-pressed=true]{color:#e5484d;background:color-mix(in srgb,#e5484d 12%,transparent)}
@media(prefers-reduced-motion:reduce){.field-mic,.field-mic[aria-pressed=true]{animation:none}.dictation-dot{animation:none}.dictation-bar{transition:none}}
`;
