/**
 * Ollama (0.4 and later) refuses requests that carry a browser-extension
 * Origin unless the user sets OLLAMA_ORIGINS. Chrome leaves the Origin off
 * GET requests from the extension, so listing models works, but adds it to
 * the POST that asks for a rewrite, which Ollama answers with 403.
 *
 * This session rule drops the Origin header, only from requests Dast itself
 * makes, and only to the Ollama address in Dast's settings. Web pages are
 * not affected: they still cannot reach Ollama through Dast.
 */
const RULE_ID = 1;

export async function allowOllamaRequests(baseUrl: string): Promise<void> {
  let origin: string;
  try {
    const url = new URL(baseUrl);
    if (!/^https?:$/.test(url.protocol)) return;
    origin = url.origin;
  } catch {
    return;
  }
  const dnr = chrome.declarativeNetRequest;
  if (!dnr?.updateSessionRules) return;
  await dnr.updateSessionRules({
    removeRuleIds: [RULE_ID],
    addRules: [
      {
        id: RULE_ID,
        priority: 1,
        action: {
          type: "modifyHeaders" as chrome.declarativeNetRequest.RuleActionType,
          requestHeaders: [
            {
              header: "origin",
              operation:
                "remove" as chrome.declarativeNetRequest.HeaderOperation,
            },
          ],
        },
        condition: {
          urlFilter: `|${origin}/`,
          initiatorDomains: [chrome.runtime.id],
          resourceTypes: [
            "xmlhttprequest" as chrome.declarativeNetRequest.ResourceType,
          ],
        },
      },
    ],
  });
}
