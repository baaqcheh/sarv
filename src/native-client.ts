import { t } from "./i18n";

const HOST = "com.vira.helper";
const requests = new Map<
  string,
  { port: chrome.runtime.Port; tabId?: number }
>();
export function cancelNative(id: string, tabId?: number) {
  const pending = requests.get(id);
  if (pending && pending.tabId === tabId) {
    requests.delete(id);
    pending.port.disconnect();
  }
}
export async function nativeRequest(
  payload: Record<string, unknown>,
  requestId = crypto.randomUUID(),
  tabId?: number,
): Promise<Record<string, any>> {
  return new Promise((resolve) => {
    let port: chrome.runtime.Port;
    try {
      port = chrome.runtime.connectNative(HOST);
    } catch {
      // help.ts tells a missing helper apart by this stable code, not by text.
      resolve({
        ok: false,
        code: "HELPER_MISSING",
        error: t("error.helperMissing"),
      });
      return;
    }
    requests.set(requestId, { port, tabId });
    let settled = false;
    const finish = (response: Record<string, any>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      requests.delete(requestId);
      port.disconnect();
      resolve(response);
    };
    const timer = setTimeout(
      () =>
        finish({
          ok: false,
          error: t("error.aiTimeout"),
        }),
      125000,
    );
    port.onMessage.addListener((response) => {
      if (!response || typeof response !== "object")
        finish({
          ok: false,
          error: t("error.bridgeInvalid"),
        });
      else
        finish({
          ...response,
          error:
            typeof response.error === "object"
              ? response.error?.message
              : response.error,
        });
    });
    port.onDisconnect.addListener(() => {
      const reason = chrome.runtime.lastError?.message ?? "";
      const missing = /not found|forbidden|not registered/i.test(reason);
      finish({
        ok: false,
        ...(missing ? { code: "HELPER_MISSING" } : {}),
        error: missing
          ? t("error.helperNotConnected")
          : reason
            ? t("error.bridgeDisconnected")
            : t("error.rewriteCancelled"),
      });
    });
    try {
      port.postMessage(payload);
    } catch {
      finish({ ok: false, error: t("error.bridgeUnreachable") });
    }
  });
}
