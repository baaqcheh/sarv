import Anthropic from "@anthropic-ai/sdk";
import {
  API_SYSTEM_PROMPT,
  cleanReply,
  userPrompt,
  type TransformRequest,
} from "../native/prompts.mjs";

/** AI services called directly from the extension with the user's own key. */
export type ApiProviderId =
  | "openai"
  | "anthropic"
  | "gemini"
  | "deepseek"
  | "openrouter"
  | "groq"
  | "mistral"
  | "ollama"
  | "custom";

export interface ProviderPreset {
  id: ApiProviderId;
  label: string;
  /** Base URL of an OpenAI-compatible API, or Anthropic's API. */
  baseUrl: string;
  kind: "openai" | "anthropic";
  keyRequired: boolean;
  /** Where to create a key. */
  keyUrl?: string;
  /** Used when the user has not chosen a model. */
  defaultModel?: string;
}

export const PROVIDERS: Record<ApiProviderId, ProviderPreset> = {
  openai: {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    kind: "openai",
    keyRequired: true,
    keyUrl: "https://platform.openai.com/api-keys",
  },
  anthropic: {
    id: "anthropic",
    label: "Anthropic (Claude)",
    baseUrl: "https://api.anthropic.com",
    kind: "anthropic",
    keyRequired: true,
    keyUrl: "https://platform.claude.com/settings/keys",
    defaultModel: "claude-opus-5-5",
  },
  gemini: {
    id: "gemini",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    kind: "openai",
    keyRequired: true,
    keyUrl: "https://aistudio.google.com/apikey",
  },
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    kind: "openai",
    keyRequired: true,
    keyUrl: "https://platform.deepseek.com/api_keys",
    defaultModel: "deepseek-chat",
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    kind: "openai",
    keyRequired: true,
    keyUrl: "https://openrouter.ai/settings/keys",
  },
  groq: {
    id: "groq",
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    kind: "openai",
    keyRequired: true,
    keyUrl: "https://console.groq.com/keys",
  },
  mistral: {
    id: "mistral",
    label: "Mistral",
    baseUrl: "https://api.mistral.ai/v1",
    kind: "openai",
    keyRequired: true,
    keyUrl: "https://console.mistral.ai/api-keys",
  },
  ollama: {
    id: "ollama",
    label: "Ollama (on this computer)",
    baseUrl: "http://localhost:11434/v1",
    kind: "openai",
    keyRequired: false,
  },
  custom: {
    id: "custom",
    label: "Custom (OpenAI-compatible)",
    baseUrl: "",
    kind: "openai",
    keyRequired: false,
  },
};

export function isApiProvider(id: string): id is ApiProviderId {
  return Object.hasOwn(PROVIDERS, id);
}

export interface ProviderConfig {
  provider: ApiProviderId;
  apiKey?: string;
  /** Overrides the preset's base URL (Ollama on another port, custom APIs). */
  baseUrl?: string;
  model?: string;
}

/** Failure categories the interface explains in the user's language. */
export type ProviderErrorCode =
  | "MISSING_KEY"
  | "MISSING_MODEL"
  | "MISSING_URL"
  | "INVALID_KEY"
  | "RATE_LIMITED"
  | "MODEL_NOT_FOUND"
  | "ORIGIN_BLOCKED"
  | "UNREACHABLE"
  | "REFUSED"
  | "EMPTY"
  | "CANCELLED"
  | "TIMEOUT"
  | "FAILED";

export class ProviderError extends Error {
  constructor(
    readonly code: ProviderErrorCode,
    /** The provider's own explanation, when it gave one. */
    readonly detail = "",
  ) {
    super(detail || code);
  }
}

export function baseUrlFor(config: ProviderConfig): string {
  return (config.baseUrl?.trim() || PROVIDERS[config.provider].baseUrl).replace(
    /\/+$/,
    "",
  );
}

/** The origin pattern to request as an optional host permission. */
export function originPattern(config: ProviderConfig): string | null {
  try {
    const url = new URL(baseUrlFor(config));
    return /^https?:$/.test(url.protocol) ? `${url.origin}/*` : null;
  } catch {
    return null;
  }
}

const TIMEOUT_MS = 120_000;

function check(config: ProviderConfig) {
  const preset = PROVIDERS[config.provider];
  if (!baseUrlFor(config)) throw new ProviderError("MISSING_URL");
  if (preset.keyRequired && !config.apiKey?.trim())
    throw new ProviderError("MISSING_KEY");
}

function statusError(
  status: number,
  detail: string,
  provider?: ApiProviderId,
): ProviderError {
  // Ollama refuses browser-extension origins unless OLLAMA_ORIGINS allows them.
  if (status === 403 && provider === "ollama")
    return new ProviderError("ORIGIN_BLOCKED", detail);
  if (status === 401 || status === 403)
    return new ProviderError("INVALID_KEY", detail);
  if (status === 429) return new ProviderError("RATE_LIMITED", detail);
  if (status === 404) return new ProviderError("MODEL_NOT_FOUND", detail);
  return new ProviderError("FAILED", detail);
}

function abortError(signal: AbortSignal): ProviderError {
  return signal.reason instanceof DOMException &&
    signal.reason.name === "TimeoutError"
    ? new ProviderError("TIMEOUT")
    : new ProviderError("CANCELLED");
}

async function openAiFetch(
  config: ProviderConfig,
  path: string,
  signal: AbortSignal,
  body?: unknown,
) {
  const headers: Record<string, string> = {};
  if (config.apiKey?.trim())
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
  if (body) headers["Content-Type"] = "application/json";
  // OpenRouter shows the app name in its activity log.
  if (config.provider === "openrouter") headers["X-Title"] = "Vira";
  let response: Response;
  try {
    response = await fetch(`${baseUrlFor(config)}${path}`, {
      method: body ? "POST" : "GET",
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal,
      credentials: "omit",
    });
  } catch {
    if (signal.aborted) throw abortError(signal);
    throw new ProviderError("UNREACHABLE");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail =
      typeof data?.error === "string"
        ? data.error
        : typeof data?.error?.message === "string"
          ? data.error.message
          : typeof data?.message === "string"
            ? data.message
            : "";
    throw statusError(response.status, detail.slice(0, 300), config.provider);
  }
  return data;
}

function anthropicClient(config: ProviderConfig) {
  return new Anthropic({
    apiKey: config.apiKey!.trim(),
    baseURL: baseUrlFor(config),
    // The key is the user's own and stays in this extension's storage.
    dangerouslyAllowBrowser: true,
    maxRetries: 1,
    timeout: TIMEOUT_MS,
  });
}

function anthropicError(error: unknown, signal: AbortSignal): ProviderError {
  if (signal.aborted) return abortError(signal);
  if (error instanceof Anthropic.APIConnectionError)
    return new ProviderError("UNREACHABLE");
  if (error instanceof Anthropic.APIError && error.status)
    return statusError(error.status, error.message.slice(0, 300));
  return new ProviderError("FAILED");
}

/** Current Claude models; older ones reject these request fields. */
const effortModel = /^claude-(?:opus|sonnet|haiku|fable)-5/;
const fallbackModel = /^claude-(?:fable-5-1|opus-5-5|opus-5|sonnet-5-5)$/;

/** Rewrite or translate with the configured provider. */
export async function transform(
  config: ProviderConfig,
  request: TransformRequest,
  cancel?: AbortSignal,
): Promise<string> {
  check(config);
  const model =
    config.model?.trim() || PROVIDERS[config.provider].defaultModel || "";
  if (!model) throw new ProviderError("MISSING_MODEL");
  const signal = AbortSignal.any([
    AbortSignal.timeout(TIMEOUT_MS),
    ...(cancel ? [cancel] : []),
  ]);
  let reply = "";
  if (PROVIDERS[config.provider].kind === "anthropic") {
    try {
      const response = await anthropicClient(config).beta.messages.create(
        {
          model,
          max_tokens: 16000,
          system: API_SYSTEM_PROMPT,
          messages: [{ role: "user", content: userPrompt(request, "text") }],
          // Editing is quick work: spend little on thinking.
          ...(effortModel.test(model)
            ? { output_config: { effort: "low" as const } }
            : {}),
          // A declined request is retried on a suitable model by the API.
          ...(fallbackModel.test(model)
            ? {
                betas: ["server-side-fallback-2026-07-01"],
                fallbacks: "default" as const,
              }
            : {}),
        },
        { signal },
      );
      if (response.stop_reason === "refusal")
        throw new ProviderError("REFUSED");
      reply = response.content
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("");
    } catch (error) {
      throw error instanceof ProviderError
        ? error
        : anthropicError(error, signal);
    }
  } else {
    const data = await openAiFetch(config, "/chat/completions", signal, {
      model,
      messages: [
        { role: "system", content: API_SYSTEM_PROMPT },
        { role: "user", content: userPrompt(request, "text") },
      ],
      stream: false,
      // Local reasoning models (qwen3.5, deepseek-r1) otherwise think for
      // minutes about a one-line edit.
      ...(config.provider === "ollama" ? { reasoning_effort: "none" } : {}),
    });
    const content = data?.choices?.[0]?.message?.content;
    reply =
      typeof content === "string"
        ? content
        : Array.isArray(content)
          ? content.map((part: any) => part?.text ?? "").join("")
          : "";
  }
  const text = cleanReply(reply, request.text);
  if (!text) throw new ProviderError("EMPTY");
  return text;
}

/** Model IDs the key can use; also proves the key and address work. */
export async function listModels(config: ProviderConfig): Promise<string[]> {
  check(config);
  const signal = AbortSignal.timeout(20_000);
  let ids: string[] = [];
  if (PROVIDERS[config.provider].kind === "anthropic") {
    try {
      for await (const model of anthropicClient(config).models.list({
        limit: 100,
      }))
        ids.push(model.id);
    } catch (error) {
      throw anthropicError(error, signal);
    }
  } else {
    const data = await openAiFetch(config, "/models", signal);
    ids = (
      Array.isArray(data?.data)
        ? data.data
        : Array.isArray(data?.models)
          ? data.models
          : []
    )
      .map((model: any) => String(model?.id ?? model?.name ?? ""))
      // Gemini's OpenAI-compatible list prefixes IDs with "models/".
      .map((id: string) => id.replace(/^models\//, ""))
      .filter(Boolean);
  }
  // Free OpenRouter models first, then alphabetical.
  return [...new Set(ids)].sort(
    (a, b) =>
      Number(b.endsWith(":free")) - Number(a.endsWith(":free")) ||
      a.localeCompare(b),
  );
}
