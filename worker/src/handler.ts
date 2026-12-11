/**
 * Sarv's shared Claude: rewriting and translation for visitors of the Sarv
 * website who have not added their own key, under one daily ceiling for
 * everyone together, and a smaller one per visitor so that one client
 * cannot use up the day for everyone.
 *
 *   POST /v1/write   { operation, text, style | targetLanguage, register?,
 *                      englishInLatin?, verses? }
 *                    → { text, remaining, limit, resetAt,
 *                        clientRemaining?, clientLimit? }
 *   GET  /v1/quota   → the same counts, without text
 *
 * Privacy: request text and replies are never stored or logged; the only
 * things kept are the day's count and, per visitor, a count under a keyed
 * hash of the address that changes every day (see counter.ts). Errors from Anthropic are never passed on.
 */
import Anthropic from "@anthropic-ai/sdk";
import {
  API_SYSTEM_PROMPT,
  cleanReply,
  userPrompt,
} from "../../native/prompts.mjs";
import { resetAt, type Client } from "./counter";
import { checkRequest } from "./validate";

export interface Env {
  ANTHROPIC_API_KEY?: string;
  DAILY_LIMIT?: string;
  CLIENT_DAILY_LIMIT?: string;
  MODEL?: string;
  ALLOWED_ORIGINS?: string;
  MAX_INPUT_CHARS?: string;
  MAX_OUTPUT_TOKENS?: string;
  BLOCKED_COUNTRIES?: string;
}

/** The global counter: the Durable Object in the Worker, a fake in tests. */
export interface Counter {
  take(
    limit: number,
    client?: Client,
  ): Promise<{
    ok: boolean;
    reason?: "daily_limit" | "client_limit";
    day: string;
    used: number;
    clientUsed?: number;
  }>;
  release(day: string, ip?: string): Promise<void>;
  peek(ip?: string): Promise<{ day: string; used: number; clientUsed?: number }>;
}

export interface Deps {
  counter: Counter;
  /** Passed to the Anthropic client (tests mock it). */
  fetch?: typeof fetch;
  now?: () => number;
  /** Cloudflare's country code for the visitor. */
  country?: string;
  /** The visitor's address (CF-Connecting-IP), for the per-visitor cap.
   * It is hashed in the counter and never stored or logged. */
  ip?: string;
}

export const MAX_BODY_BYTES = 32 * 1024;
export const DEFAULTS = {
  DAILY_LIMIT: 300,
  CLIENT_DAILY_LIMIT: 20,
  MODEL: "claude-haiku-5-5",
  ALLOWED_ORIGINS: "https://baaqcheh.github.io,http://localhost:4180",
  MAX_INPUT_CHARS: 6000,
  MAX_OUTPUT_TOKENS: 12000,
  BLOCKED_COUNTRIES: "IR",
};
// A 6000-character rewrite with some thinking can take a while on a busy
// day; the use stays counted on a timeout, so give Anthropic time to finish.
// (The website waits a little longer than this.)
export const TIMEOUT_MS = 120_000;

function number(value: string | undefined, fallback: number, min = 0) {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min ? parsed : fallback;
}

export function config(env: Env) {
  const list = (value: string) =>
    value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  return {
    limit: number(env.DAILY_LIMIT, DEFAULTS.DAILY_LIMIT),
    clientLimit: number(env.CLIENT_DAILY_LIMIT, DEFAULTS.CLIENT_DAILY_LIMIT),
    model: env.MODEL?.trim() || DEFAULTS.MODEL,
    origins: list(env.ALLOWED_ORIGINS ?? DEFAULTS.ALLOWED_ORIGINS),
    maxChars: number(env.MAX_INPUT_CHARS, DEFAULTS.MAX_INPUT_CHARS, 1),
    maxTokens: number(env.MAX_OUTPUT_TOKENS, DEFAULTS.MAX_OUTPUT_TOKENS, 1024),
    blocked: list(env.BLOCKED_COUNTRIES ?? DEFAULTS.BLOCKED_COUNTRIES).map(
      (code) => code.toUpperCase(),
    ),
  };
}

function corsHeaders(origin: string | null, allowed: boolean) {
  const headers: Record<string, string> = { Vary: "Origin" };
  if (origin && allowed) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

function json(
  status: number,
  body: unknown,
  cors: Record<string, string>,
  extra: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...cors,
      ...extra,
    },
  });
}

/** Reads at most `max` bytes; null when the body is larger. */
export async function readCapped(request: Request, max: number) {
  const declared = Number(request.headers.get("Content-Length"));
  if (Number.isFinite(declared) && declared > max) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** Current Claude models take `effort`; older ones reject it. */
const effortModel = /^claude-(?:opus|sonnet|haiku|fable)-5/;

type Upstream =
  | { ok: true; text: string }
  | { ok: false; error: string; status: number; refund: boolean };

async function callClaude(
  env: Env,
  settings: ReturnType<typeof config>,
  request: Parameters<typeof userPrompt>[0],
  deps: Deps,
): Promise<Upstream> {
  const client = new Anthropic({
    apiKey: env.ANTHROPIC_API_KEY,
    // No retries: one counted use is at most one call to Anthropic.
    maxRetries: 0,
    timeout: TIMEOUT_MS,
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
  });
  try {
    const response = await client.messages.create({
      model: settings.model,
      max_tokens: settings.maxTokens,
      system: API_SYSTEM_PROMPT,
      messages: [{ role: "user", content: userPrompt(request, "text") }],
      // Editing is quick work: spend little on thinking.
      ...(effortModel.test(settings.model)
        ? { output_config: { effort: "low" as const } }
        : {}),
    });
    if (response.stop_reason === "refusal")
      return { ok: false, error: "refused", status: 422, refund: false };
    if (response.stop_reason === "max_tokens")
      return { ok: false, error: "incomplete", status: 422, refund: false };
    const reply = response.content
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("");
    const text = cleanReply(reply, request.text);
    if (!text) return { ok: false, error: "empty", status: 502, refund: false };
    return { ok: true, text };
  } catch (error) {
    // Only the kind of failure is logged: never the text, the reply, the
    // key or Anthropic's message.
    const status = error instanceof Anthropic.APIError ? error.status : 0;
    console.warn(`upstream failed: ${status || (error as Error).name}`);
    // No answer at all (a timeout, a dropped connection): Anthropic may
    // still have done and billed the work, so the use stays counted.
    if (!status)
      return { ok: false, error: "timeout", status: 504, refund: false };
    // Anthropic answered with an error status: nothing was generated, so the
    // use is given back.
    if (status === 429 || status === 529 || status >= 500)
      return { ok: false, error: "busy", status: 503, refund: true };
    // A bad or revoked key, a model the key cannot use, and the like: the
    // owner's problem, not the visitor's.
    return { ok: false, error: "unavailable", status: 503, refund: true };
  }
}

export async function handle(
  request: Request,
  env: Env,
  deps: Deps,
): Promise<Response> {
  const settings = config(env);
  const now = deps.now?.() ?? Date.now();
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  const allowed = !!origin && settings.origins.includes(origin);
  const cors = corsHeaders(origin, allowed);
  const route =
    url.pathname === "/v1/write"
      ? "write"
      : url.pathname === "/v1/quota"
        ? "quota"
        : null;
  if (!route) return json(404, { error: "not_found" }, cors);
  // Browsers send an Origin with every cross-site request; one from a page
  // that is not Sarv's is refused. (Scripts outside a browser can send any
  // Origin; the daily ceiling is what bounds the cost.)
  if (origin && !allowed) return json(403, { error: "origin" }, cors);
  if (request.method === "OPTIONS")
    return new Response(null, { status: 204, headers: cors });

  // Every visitor is counted; without an address (only outside Cloudflare,
  // as in tests or a misconfigured proxy) all such requests share one count.
  const ip = deps.ip?.trim() || "unknown";
  const perClient = settings.clientLimit > 0;
  const quota = (used: number, clientUsed?: number) => ({
    remaining: Math.max(settings.limit - used, 0),
    limit: settings.limit,
    ...(perClient
      ? {
          clientRemaining: Math.min(
            Math.max(settings.clientLimit - (clientUsed ?? 0), 0),
            Math.max(settings.limit - used, 0),
          ),
          clientLimit: settings.clientLimit,
        }
      : {}),
    resetAt: resetAt(now),
  });

  if (route === "quota") {
    if (request.method !== "GET")
      return json(405, { error: "method" }, cors, { Allow: "GET, OPTIONS" });
    const { used, clientUsed } = await deps.counter.peek(
      perClient ? ip : undefined,
    );
    return json(200, quota(used, clientUsed), cors);
  }

  if (request.method !== "POST")
    return json(405, { error: "method" }, cors, { Allow: "POST, OPTIONS" });
  if (!allowed) return json(403, { error: "origin" }, cors);
  if (
    deps.country &&
    settings.blocked.includes(deps.country.toUpperCase())
  )
    return json(451, { error: "region" }, cors);
  const type = request.headers.get("Content-Type") ?? "";
  if (!/^application\/json\s*(;|$)/i.test(type))
    return json(415, { error: "content_type" }, cors);
  const bytes = await readCapped(request, MAX_BODY_BYTES);
  if (!bytes) return json(413, { error: "body_too_large" }, cors);
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes));
  } catch {
    return json(400, { error: "invalid_json" }, cors);
  }
  const checked = checkRequest(body, settings.maxChars);
  if (!checked.ok)
    return json(checked.error === "too_long" ? 413 : 400, {
      error: checked.error,
      ...(checked.error === "too_long" ? { maxChars: settings.maxChars } : {}),
    }, cors);
  if (!env.ANTHROPIC_API_KEY)
    return json(503, { error: "not_configured" }, cors);

  const taken = await deps.counter.take(
    settings.limit,
    perClient ? { ip, limit: settings.clientLimit } : undefined,
  );
  if (!taken.ok)
    return json(429, {
      error: taken.reason ?? "daily_limit",
      ...quota(taken.used, taken.clientUsed),
    }, cors, {
      "Retry-After": String(
        Math.max(Math.ceil((Date.parse(resetAt(now)) - now) / 1000), 1),
      ),
    });
  const result = await callClaude(env, settings, checked.request, deps);
  if (!result.ok) {
    if (result.refund)
      await deps.counter.release(taken.day, perClient ? ip : undefined);
    const back = result.refund ? 1 : 0;
    return json(result.status, {
      error: result.error,
      ...quota(
        taken.used - back,
        taken.clientUsed === undefined ? undefined : taken.clientUsed - back,
      ),
    }, cors);
  }
  return json(200, {
    text: result.text,
    ...quota(taken.used, taken.clientUsed),
  }, cors);
}
