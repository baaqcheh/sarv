import { getSettings, updateSettings } from "./shared";
import { initializePageTheme } from "./theme";
import { formatNumber, t } from "./i18n";

const manifest = chrome.runtime.getManifest();
const id = chrome.runtime.id;
if (!/^[a-p]{32}$/.test(id)) throw new Error("Invalid extension ID.");
const bundleName = `vira-helper-${manifest.version}.zip`;
document.querySelector<HTMLAnchorElement>("#download-helper")!.download =
  bundleName;
const helperPath = '"$HOME/Downloads/vira-helper"';
const unpack = `unzip -o "$HOME/Downloads/${bundleName}" -d ${helperPath}`;
document.querySelector("#helper-command")!.textContent =
  `${unpack} &&\nnode "$HOME/Downloads/vira-helper/scripts/install-native.mjs" --extension-id ${id}`;
const aiSetup = document.querySelector<HTMLDetailsElement>("#ai")!;
let setupReady = false;
function showRequestedHelp() {
  if (location.hash === "#ai" || location.hash === "#helper")
    aiSetup.open = true;
}
showRequestedHelp();
window.addEventListener("hashchange", showRequestedHelp);

let provider: "claude" | "codex" = "codex";
let providerChanged = false;
function showProvider(next: typeof provider) {
  provider = next;
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "[data-provider]",
  ))
    button.ariaPressed = String(button.dataset.provider === provider);
  document.querySelector("#provider-command")!.textContent =
    provider === "codex"
      ? "curl -fsSL https://chatgpt.com/codex/install.sh | sh\ncodex login"
      : "curl -fsSL https://claude.ai/install.sh | bash\nclaude auth login";
  const docs = document.querySelector<HTMLAnchorElement>("#provider-docs")!;
  docs.href =
    provider === "codex"
      ? "https://developers.openai.com/codex/cli"
      : "https://code.claude.com/docs/en/quickstart";
  renderSetup();
}
for (const button of document.querySelectorAll<HTMLButtonElement>(
  "[data-provider]",
)) {
  button.onclick = async () => {
    providerChanged = true;
    showProvider(button.dataset.provider as typeof provider);
    try {
      await updateSettings({ aiProvider: provider });
    } catch {
      document.querySelector("#connection-status")!.textContent = t(
        "help.status.saveFailed",
      );
    }
  };
}
showProvider(provider);
void getSettings().then((settings) => {
  if (!providerChanged)
    showProvider(settings.aiProvider === "claude" ? "claude" : "codex");
});

// Dynamic text is set here rather than with data-i18n, so the page's later
// localization pass cannot overwrite a status that is already showing.
document.querySelector("#connection-status")!.textContent = t(
  "help.verify.initial",
);
// Step badges use the interface's digits, matching "step 3" in the prose.
for (const badge of document.querySelectorAll(".step-number")) {
  const text = badge.textContent?.trim() ?? "";
  if (/^\d+$/.test(text)) badge.textContent = formatNumber(Number(text));
}
const mac = /Mac/.test(navigator.platform);
const platformNote = document.querySelector("#platform-note")!;
platformNote.textContent = t("help.platform.supported");
if (!mac) {
  platformNote.textContent = t("help.platform.unsupported");
  platformNote.classList.add("unsupported");
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    ".copy-command",
  ))
    button.disabled = true;
  document.querySelector<HTMLAnchorElement>("#download-helper")!.hidden = true;
}
for (const button of document.querySelectorAll<HTMLButtonElement>(
  "[data-copy]",
)) {
  let timer: ReturnType<typeof setTimeout>;
  button.onclick = async () => {
    const text =
      document.getElementById(button.dataset.copy!)!.textContent ?? "";
    const status = document.querySelector("#copy-status")!;
    try {
      await navigator.clipboard.writeText(text);
      clearTimeout(timer);
      button.textContent = t("help.copy.copied");
      status.textContent = t("help.copy.done");
      timer = setTimeout(() => {
        button.textContent = t("help.copy");
      }, 1800);
    } catch {
      button.textContent = t("help.copy.select");
      const range = document.createRange();
      range.selectNodeContents(document.getElementById(button.dataset.copy!)!);
      const selection = getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      status.textContent = t("help.copy.blocked");
    }
  };
}
const check = document.querySelector<HTMLButtonElement>("#check-connection")!;
type ConnectionState =
  | "idle"
  | "checking"
  | "connected"
  | "missing"
  | "unknown";
let connection: ConnectionState = "idle";
let providers: { id: string; available: boolean }[] = [];
let showAllSteps = false;
const installation = document.querySelector<HTMLElement>("#ai-installation")!;
const setupToggle = document.querySelector<HTMLButtonElement>("#show-setup")!;
function renderSetup() {
  // Provider preference can render before the setup controls are initialized.
  if (!setupReady) return;
  const selectedAvailable = providers.some(
    (p) => p.id === provider && p.available,
  );
  const connected = connection === "connected";
  const helperNeeded = !connected || showAllSteps;
  document.querySelector<HTMLElement>("#prepare-step")!.hidden = !helperNeeded;
  document.querySelector<HTMLElement>("#helper")!.hidden = !helperNeeded;
  document.querySelector<HTMLElement>("#provider-step")!.hidden =
    selectedAvailable && !showAllSteps;
  installation.hidden =
    !showAllSteps &&
    connection !== "missing" &&
    !(connected && !selectedAvailable);
  setupToggle.hidden =
    connection === "idle" ||
    connection === "checking" ||
    connection === "missing";
  setupToggle.textContent = t(
    showAllSteps ? "help.setup.hide" : "help.setup.show",
  );
  setupToggle.ariaExpanded = String(showAllSteps);
  document.querySelector<HTMLElement>("#platform-note")!.hidden =
    mac && (connected || connection === "checking");
}
class StatusError extends Error {
  constructor(
    message: string,
    readonly missing: boolean,
  ) {
    super(message);
  }
}
async function checkConnection() {
  if (connection === "checking") return;
  connection = "checking";
  renderSetup();
  check.disabled = true;
  const status = document.querySelector("#connection-status")!;
  status.textContent = t("help.status.checking");
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const response = await Promise.race([
      chrome.runtime.sendMessage({ type: "AI_STATUS" }),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new StatusError(t("help.status.timeout"), false)),
          15000,
        );
      }),
    ]);
    if (!response?.ok)
      throw new StatusError(
        response?.error || t("help.status.notConnected"),
        !response?.error || response.code === "HELPER_MISSING",
      );
    if (!Array.isArray(response.providers))
      throw new StatusError(t("help.status.invalid"), false);
    providers = response.providers.filter(
      (p: any) =>
        p &&
        ["claude", "codex"].includes(p.id) &&
        typeof p.available === "boolean",
    );
    connection = "connected";
    status.textContent = [
      t("help.status.connected"),
      ...["codex", "claude"].map((id) =>
        t(
          providers.some((p) => p.id === id && p.available)
            ? "help.status.found"
            : "help.status.notFound",
          { name: id === "codex" ? "Codex" : "Claude Code" },
        ),
      ),
      t("help.status.signInNote"),
    ].join("\n");
  } catch (error) {
    const message =
      error instanceof Error ? error.message : t("help.status.failed");
    // The background marks a missing helper with a stable code, whatever
    // the interface language.
    const missing = error instanceof StatusError && error.missing;
    connection = missing ? "missing" : "unknown";
    providers = [];
    status.textContent = message;
  } finally {
    clearTimeout(timeout);
    check.disabled = false;
    renderSetup();
  }
}
check.onclick = () => {
  void checkConnection();
};
setupToggle.onclick = () => {
  showAllSteps = !showAllSteps;
  renderSetup();
};
setupReady = true;
renderSetup();
aiSetup.addEventListener("toggle", () => {
  if (aiSetup.open && connection === "idle") void checkConnection();
});
if (aiSetup.open) void checkConnection();
void initializePageTheme();
