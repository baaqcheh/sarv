import { t } from "./i18n";
const mac = () => /Mac|iPhone|iPad/.test(navigator.platform);
export function shortcutLabels(): [string, string][] {
  const mod = mac() ? "⌘" : "Ctrl+";
  const alt = mac() ? "⌥" : "Alt+";
  return [
    [t("shortcut.translate"), `${mod}⇧L`],
    [t("shortcut.rewrite"), `${mod}⇧K`],
    [t("shortcut.assistant"), `${mod}⇧Y`],
    [t("shortcut.dictate"), `${mod}⇧.`],
    [t("shortcut.navigate"), `${alt}↓ / ${alt}↑`],
    [t("shortcut.accept"), `${alt}Enter`],
    [t("shortcut.dismiss"), `${alt}Backspace`],
    [t("shortcut.undo"), `${alt}Z`],
    [t("shortcut.close"), "Esc"],
  ];
}
export function shortcutAction(event: KeyboardEvent) {
  if (event.isComposing || event.repeat) return null;
  if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey) {
    // ⌘⇧. by its key position, since Shift turns "." into ">" on many
    // layouts; but not where that key types a letter (Dvorak's V).
    if (event.code === "Period" && !/^\p{L}$/u.test(event.key))
      return "dictate";
    return (
      ({ l: "translate", k: "rewrite", y: "assistant" } as const)[
        event.key.toLowerCase() as "l" | "k" | "y"
      ] ?? null
    );
  }
  if (event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
    return (
      (
        {
          ArrowDown: "next",
          ArrowUp: "previous",
          Enter: "accept",
          Backspace: "dismiss",
          KeyZ: "undo",
        } as const
      )[
        event.code as "ArrowDown" | "ArrowUp" | "Enter" | "Backspace" | "KeyZ"
      ] ?? null
    );
  }
  return null;
}
