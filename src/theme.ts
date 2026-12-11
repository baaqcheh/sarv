import { getSettings, updateSettings, type Settings } from "./shared";
import { localizeDocument, setUiLanguage, t } from "./i18n";
import { fontStack } from "./fonts";

export const themeStyles = `
:root,:host{color-scheme:light;--bg:#fdfbf7;--fg:#17201c;--muted:#68716c;--line:#e7e2d8;--subtle:#f5f1e8;--hover:#eee8dc;--tint:#e3f1ea;--accent:#17634f;--on-accent:#fff;--saffron:#f2ae2e;--shadow:0 22px 50px -18px #12382c33,0 2px 8px #12382c0f;--green:var(--accent);--green-dark:#0e4a3b;--focus:#2b8c71;--font:"Dast Estedad",Vazirmatn,"Segoe UI",Tahoma,"Geeza Pro",sans-serif;--ease:cubic-bezier(.22,1,.36,1);--spring:linear(0,.06,.24 6%,.67 14%,.93 22%,1.04 30%,1.06 36%,1.03 46%,1 60%,.995 75%,1);--fast:140ms;--mid:260ms;--slow:460ms}
:root[data-theme=dark],:host([data-theme=dark]){color-scheme:dark;--bg:#111715;--fg:#eaeee9;--muted:#98a29d;--line:#29332f;--subtle:#19211e;--hover:#222d29;--tint:#15302a;--accent:#62cfac;--on-accent:#06251c;--saffron:#f5bd4f;--shadow:0 22px 50px -18px #000a,0 2px 8px #0006;--green-dark:#8fe0c5;--focus:#62cfac}
@media(prefers-reduced-motion:reduce){:root,:host{--fast:1ms;--mid:1ms;--slow:1ms;--spring:linear(0,1)}}
`;
export function resolvedTheme(theme: Settings["theme"]) {
  return theme === "system"
    ? matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light"
    : theme;
}
export function themeButton(theme: Settings["theme"], change: () => void) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "icon theme-toggle";
  const dark = resolvedTheme(theme) === "dark";
  button.title = button.ariaLabel = t(
    dark ? "assistant.switchLight" : "assistant.switchDark",
  );
  // Inline SVG keeps the same weight and alignment in every host page.
  button.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${dark ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>' : '<path d="M20.5 14A8.5 8.5 0 0 1 10 3.5 8.5 8.5 0 1 0 20.5 14Z"/>'}</svg>`;
  button.onclick = change;
  return button;
}
export async function initializePageTheme({ toggle = true } = {}) {
  const style = document.createElement("style");
  style.textContent = themeStyles;
  document.head.append(style);
  localizeDocument();
  let settings = await getSettings();
  // Pages build their text once, so a language change reloads the page.
  if (setUiLanguage(settings.uiLanguage)) location.reload();
  const render = () => {
    document.documentElement.dataset.theme = resolvedTheme(settings.theme);
    document.documentElement.style.setProperty(
      "--font",
      fontStack(settings.font),
    );
    if (!toggle) return;
    const old = document.querySelector(".theme-toggle");
    const next = themeButton(settings.theme, async () => {
      settings = await updateSettings({
        theme: resolvedTheme(settings.theme) === "dark" ? "light" : "dark",
      });
      render();
    });
    const appearance = document.querySelector<HTMLSelectElement>("#appearance");
    if (appearance) appearance.value = settings.theme;
    if (old) {
      const focused = old === document.activeElement;
      old.replaceWith(next);
      if (focused) next.focus({ preventScroll: true });
    } else
      document
        .querySelector(".head-actions, .app-header, header")
        ?.append(next);
  };
  render();
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", render);
  globalThis.chrome?.storage?.onChanged.addListener(async (changes) => {
    if (changes.settings) {
      settings = await getSettings();
      if (setUiLanguage(settings.uiLanguage)) location.reload();
      render();
    }
  });
}
