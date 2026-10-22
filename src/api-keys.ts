import type { ApiProviderId } from "./ai-providers";

// API keys live under their own storage key, apart from `settings`, which the
// content script reads on every page. Only extension pages and the background
// worker read keys; they are never synced.
const KEY = "apiKeys";

export async function getApiKeys(): Promise<
  Partial<Record<ApiProviderId, string>>
> {
  const stored = await chrome.storage.local.get(KEY);
  return (stored[KEY] as Partial<Record<ApiProviderId, string>>) ?? {};
}

export async function setApiKey(provider: ApiProviderId, apiKey: string) {
  const keys = await getApiKeys();
  if (apiKey.trim()) keys[provider] = apiKey.trim();
  else delete keys[provider];
  await chrome.storage.local.set({ [KEY]: keys });
}
