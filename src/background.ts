import {
  getSettings,
  type Settings,
  isTranslation,
  type RewriteStyle,
  type Snapshot,
} from "./shared";
import { nativeRequest, cancelNative } from "./native-client";
import { detectLanguage, type WritingLanguage } from "./language";
import { checkLocal } from "./lt-client";
import { setUiLanguage, t } from "./i18n";
import {
  PROVIDERS,
  isApiProvider,
  transform,
  type ApiProviderId,
} from "./ai-providers";
import { getApiKeys } from "./api-keys";
import { findVerses } from "./ganjoor";
import { providerErrorMessage } from "./provider-errors";
import { allowOllamaRequests } from "./local-ai-origin";
import { ensureOffscreen } from "./offscreen";
import { baseUrlFor } from "./ai-providers";
import type { TransformRequest } from "../native/prompts.mjs";

/** In-flight API requests, cancellable from the tab that started them. */
const apiRequests = new Map<
  string,
  { controller: AbortController; tabId?: number }
>();
async function apiRequest(
  provider: ApiProviderId,
  request: TransformRequest,
  requestId: string,
  tabId?: number,
) {
  const controller = new AbortController();
  apiRequests.set(requestId, { controller, tabId });
  try {
    const [settings, keys] = await Promise.all([getSettings(), getApiKeys()]);
    const model =
      settings.aiModels[provider]?.trim() || PROVIDERS[provider].defaultModel;
    if (provider === "ollama")
      await allowOllamaRequests(
        baseUrlFor({ provider, baseUrl: settings.aiBaseUrls[provider] }),
      ).catch((error) => console.warn("Vira: Ollama rule", error));
    const text = await transform(
      {
        provider,
        apiKey: keys[provider],
        baseUrl: settings.aiBaseUrls[provider],
        model,
      },
      request,
      controller.signal,
    );
    return {
      ok: true,
      text,
      provider: PROVIDERS[provider].label,
      model,
      ...(request.targetLanguage
        ? { targetLanguage: request.targetLanguage }
        : {}),
    };
  } catch (error) {
    return { ok: false, error: providerErrorMessage(error, provider) };
  } finally {
    apiRequests.delete(requestId);
  }
}
// Messages produced here follow the interface language chosen in settings.
// The worker may start for any message, so every reply waits for it.
let languageReady = syncLanguage();
function syncLanguage() {
  return getSettings()
    .then((settings) => {
      setUiLanguage(settings.uiLanguage);
    })
    .catch(() => {});
}
chrome.storage.onChanged.addListener((changes) => {
  if (changes.settings) languageReady = syncLanguage();
});
/** Automatic translation turns English into Persian and Persian into English. */
function translationTarget(style: RewriteStyle, text: string): WritingLanguage {
  if (style === "translate-en") return "en";
  if (style === "translate-fa") return "fa";
  return detectLanguage(text) === "en" ? "fa" : "en";
}
const snapshots = new Map<number, Snapshot>();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const tabId = sender.tab?.id;
  if (message.type === "CHECK_TEXT") {
    if (typeof message.text !== "string" || message.text.length > 20000) {
      languageReady.then(() =>
        respond({ ok: false, error: t("error.draftTooLong") }),
      );
      return true;
    }
    languageReady
      .then(getSettings)
      .then(async (settings) => {
        if (!settings.enabled) return { ok: true, issues: [] };
        // Vira checks Persian; English words inside it are left as written.
        const language = "fa" as const;
        if (!message.text.trim()) return { ok: true, issues: [], language };
        const response = await checkLocal(language, message.text, settings);
        // The offscreen checker reports failures in English; translate here.
        return response?.ok === false
          ? { ...response, error: t("error.localCheckStart"), language }
          : { ...response, language };
      })
      .then(respond)
      .catch(() =>
        respond({ ok: false, error: t("error.checkUnavailableReload") }),
      );
    return true;
  } else if (message.type === "AI_STATUS") {
    languageReady
      .then(() => nativeRequest({ operation: "status" }))
      .then(respond);
    return true;
  } else if (message.type === "AI_REWRITE") {
    if (
      tabId === undefined ||
      typeof message.text !== "string" ||
      !message.text.trim() ||
      message.text.length > 12000 ||
      typeof message.requestId !== "string"
    ) {
      languageReady.then(() =>
        respond({
          ok: false,
          error: t("error.selectLength", { min: 1, max: 12000 }),
        }),
      );
      return true;
    }
    languageReady
      .then(getSettings)
      .then((settings) => {
        const custom = settings.customPrompts.find(
          (p) => p.id === message.customPromptId,
        );
        if (message.style === "custom" && !custom)
          return {
            ok: false,
            error: t("error.promptMissing"),
          };
        const request: TransformRequest = {
          operation: isTranslation(message.style) ? "translate" : "rewrite",
          text: message.text,
          style: message.style,
          ...(message.style === "custom"
            ? { instruction: custom!.instruction }
            : {}),
          register: settings.persianRegister,
          ...(isTranslation(message.style)
            ? {
                targetLanguage: translationTarget(message.style, message.text),
              }
            : {}),
        };
        return (
          message.style === "poetic" && settings.ganjoor
            ? findVerses(message.text)
            : Promise.resolve([])
        ).then((verses) => {
          if (verses.length) request.verses = verses;
          return send(settings, request);
        });
      })
      .then(respond)
      .catch(() => respond({ ok: false, error: t("error.aiStartFailed") }));
    return true;
    function send(settings: Settings, request: TransformRequest) {
      if (isApiProvider(settings.aiProvider))
        return apiRequest(
          settings.aiProvider,
          request,
          message.requestId,
          tabId,
        );
      return nativeRequest(
        {
          ...request,
          provider: settings.aiProvider,
          model: isTranslation(message.style) ? "" : settings.aiModel,
        },
        message.requestId,
        tabId,
      );
    }
  } else if (message.type === "AI_CANCEL") {
    cancelNative(message.requestId, tabId);
    const api = apiRequests.get(message.requestId);
    if (api && api.tabId === tabId) api.controller.abort();
    respond({ ok: true });
  } else if (message.type === "CLEAR_STATE" && tabId !== undefined) {
    const previous = snapshots.get(tabId);
    if (previous?.frameId === (sender.frameId ?? 0)) {
      snapshots.delete(tabId);
      chrome.runtime
        .sendMessage({ type: "STATE_CLEARED", tabId })
        .catch(() => {});
    }
    respond({ ok: true });
  } else if (message.type === "SNAPSHOT" && tabId !== undefined) {
    // All draft state stays in worker memory and expires on navigation or worker suspension.
    const state: Snapshot = {
      ...message.state,
      tabId,
      frameId: sender.frameId ?? 0,
    };
    snapshots.set(tabId, state);
    chrome.runtime
      .sendMessage({ type: "STATE_CHANGED", state })
      .catch(() => {});
    respond({ ok: true });
  } else if (message.type === "GET_STATE") {
    respond(snapshots.get(message.tabId) ?? null);
  } else if (
    message.type === "APPLY" ||
    message.type === "DISMISS" ||
    message.type === "FOCUS_ISSUE" ||
    message.type === "REWRITE_START" ||
    message.type === "REWRITE_APPLY" ||
    message.type === "REWRITE_CANCEL" ||
    message.type === "UNDO"
  ) {
    const state = snapshots.get(message.tabId);
    if (
      !state ||
      state.editorId !== message.editorId ||
      state.version !== message.version
    ) {
      languageReady.then(() =>
        respond({ ok: false, error: t("error.draftChangedSelectField") }),
      );
      return true;
    }
    chrome.tabs
      .sendMessage(message.tabId, message, { frameId: state.frameId ?? 0 })
      .then(respond)
      .catch(() =>
        languageReady.then(() =>
          respond({ ok: false, error: t("error.selectField") }),
        ),
      );
    return true;
  } else if (message.type === "OPEN_HELP") {
    const topic = message.topic === "checking" ? "checking" : "ai";
    chrome.tabs
      .create({ url: chrome.runtime.getURL(`help.html#${topic}`) })
      .then(() => respond({ ok: true }))
      .catch(() => respond({ ok: false }));
    return true;
  } else if (message.type === "OPEN_SETTINGS") {
    chrome.runtime.openOptionsPage();
    respond({ ok: true });
  } else if (
    typeof message.type === "string" &&
    message.type.startsWith("SPEECH_")
  ) {
    return speechMessage(message, tabId, respond);
  } else if (message.type === "OPEN_VOICE_SETUP") {
    chrome.tabs
      .create({ url: chrome.runtime.getURL("options.html#voice") })
      .then(
        () => respond({ ok: true }),
        () => respond({ ok: false }),
      );
    return true;
  }
});

// ---------- Speech to text ----------
/** The tab dictating now, and the one that asked for the model download. */
let speechTab: number | undefined;
let downloadTab: number | undefined;
function speechMessage(
  message: { type: string; [key: string]: unknown },
  tabId: number | undefined,
  respond: (result: unknown) => void,
) {
  const offscreen = (op: string, extra: object = {}) =>
    ensureOffscreen().then(() =>
      chrome.runtime.sendMessage({ target: "speech-offscreen", op, ...extra }),
    );
  // Levels and download progress come from the hidden page: pass them on.
  if (message.type === "SPEECH_LEVEL") {
    if (typeof message.tabId === "number")
      chrome.tabs.sendMessage(message.tabId, message).catch(() => {});
    return false;
  }
  if (message.type === "SPEECH_PROGRESS") {
    if (downloadTab !== undefined)
      chrome.tabs.sendMessage(downloadTab, message).catch(() => {});
    return false;
  }
  const op = {
    SPEECH_STATUS: "status",
    SPEECH_DOWNLOAD: "download",
    SPEECH_DELETE: "delete",
    SPEECH_START: "start",
    SPEECH_STOP: "stop",
    SPEECH_CANCEL: "cancel",
  }[message.type];
  if (!op) return false;
  if (op === "download") downloadTab = tabId;
  if (op === "start") speechTab = tabId;
  if (op === "stop" || op === "cancel") speechTab = undefined;
  offscreen(op, { tabId })
    .then(respond)
    .catch(() => respond({ ok: false, error: "runtime" }));
  return true;
}
// A closed or reloaded tab never leaves the microphone on.
function cancelSpeechFor(id: number) {
  if (speechTab !== id) return;
  speechTab = undefined;
  void ensureOffscreen()
    .then(() =>
      chrome.runtime.sendMessage({ target: "speech-offscreen", op: "cancel" }),
    )
    .catch(() => {});
}
chrome.tabs.onRemoved.addListener(cancelSpeechFor);
chrome.tabs.onUpdated.addListener((id, info) => {
  if (info.status === "loading") cancelSpeechFor(id);
});
chrome.tabs.onRemoved.addListener((id) => snapshots.delete(id));
chrome.tabs.onUpdated.addListener((id, info) => {
  if (info.status === "loading") snapshots.delete(id);
});
chrome.commands.onCommand.addListener(async (command) => {
  if (
    !["open-assistant", "translate-selection", "rewrite-selection"].includes(
      command,
    )
  )
    return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id)
    await chrome.tabs
      .sendMessage(
        tab.id,
        command === "open-assistant"
          ? { type: "TOGGLE_PANEL" }
          : {
              type: "QUICK_ACTION",
              action:
                command === "translate-selection" ? "translate" : "rewrite",
            },
      )
      .catch(() => {});
});
