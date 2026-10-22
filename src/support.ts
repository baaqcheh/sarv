import { el } from "./shared";
import { t } from "./i18n";

export function setupLink(
  topic: "ai" | "checking" = "ai",
  label = t("rewrite.aiSetup"),
) {
  const link = el("a", "setup-link", label);
  link.href = chrome.runtime.getURL(`help.html#${topic}`);
  link.target = "_blank";
  link.rel = "noopener";
  // A content-script link cannot navigate directly to a private extension page.
  // Let the background open our own guide without exposing it to every website.
  link.onclick = (event) => {
    event.preventDefault();
    void chrome.runtime
      .sendMessage({ type: "OPEN_HELP", topic })
      .catch(() => {});
  };
  return link;
}
