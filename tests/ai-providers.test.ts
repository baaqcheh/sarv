import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import {
  ProviderError,
  listModels,
  originPattern,
  transform,
} from "../src/ai-providers";
import { cleanReply, userPrompt } from "../native/prompts.mjs";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
type Call = { url: string; init: RequestInit; body: any };
function mockFetch(
  reply: (call: Call) => { status?: number; json: unknown },
): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = (async (
    input: RequestInfo | URL,
    init: RequestInit = {},
  ) => {
    const request = input instanceof Request ? input : undefined;
    const url = request ? request.url : String(input);
    const headers = new Headers(request?.headers ?? init.headers);
    const text = request ? await request.text() : (init.body as string);
    const call = {
      url,
      init: { ...init, headers },
      body: text ? JSON.parse(text) : undefined,
    };
    calls.push(call);
    const { status = 200, json } = reply(call);
    return new Response(JSON.stringify(json), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return calls;
}
const translate = {
  operation: "translate" as const,
  text: "Hello",
  style: "translate-auto",
  targetLanguage: "fa" as const,
  register: "casual" as const,
};

test("OpenAI-compatible providers get the shared prompt, key and model", async () => {
  const calls = mockFetch(() => ({
    json: { choices: [{ message: { content: "سلام" } }] },
  }));
  const text = await transform(
    { provider: "groq", apiKey: " gsk_test ", model: "llama-test" },
    translate,
  );
  assert.equal(text, "سلام");
  const [call] = calls;
  assert.equal(call.url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(
    (call.init.headers as Headers).get("authorization"),
    "Bearer gsk_test",
  );
  assert.equal(call.body.model, "llama-test");
  assert.equal(call.body.messages[1].content, userPrompt(translate, "text"));
  assert.match(call.body.messages[1].content, /colloquial Persian/);
  assert.equal(call.init.credentials, "omit");
});

test("custom and Ollama addresses work without a key; trailing slashes are ignored", async () => {
  const calls = mockFetch(() => ({
    json: { choices: [{ message: { content: "<think>hmm</think>\nسلام" } }] },
  }));
  assert.equal(
    await transform(
      {
        provider: "ollama",
        baseUrl: "http://127.0.0.1:11434/v1/",
        model: "qwen",
      },
      translate,
    ),
    "سلام",
  );
  assert.equal(calls[0].url, "http://127.0.0.1:11434/v1/chat/completions");
  assert.equal((calls[0].init.headers as Headers).get("authorization"), null);
  assert.equal(
    originPattern({ provider: "ollama" }),
    "http://localhost:11434/*",
  );
  assert.equal(
    originPattern({
      provider: "custom",
      baseUrl: "https://llm.example.com/v1",
    }),
    "https://llm.example.com/*",
  );
});

test("missing settings and HTTP failures map to explainable codes", async () => {
  const code = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      assert(error instanceof ProviderError);
      return [error.code, error.detail];
    }
    assert.fail("expected an error");
  };
  assert.deepEqual(await code(transform({ provider: "openai" }, translate)), [
    "MISSING_KEY",
    "",
  ]);
  assert.deepEqual(
    await code(transform({ provider: "openai", apiKey: "k" }, translate)),
    ["MISSING_MODEL", ""],
  );
  assert.deepEqual(await code(transform({ provider: "custom" }, translate)), [
    "MISSING_URL",
    "",
  ]);
  for (const [status, expected] of [
    [401, "INVALID_KEY"],
    [429, "RATE_LIMITED"],
    [404, "MODEL_NOT_FOUND"],
    [500, "FAILED"],
  ] as const) {
    mockFetch(() => ({ status, json: { error: { message: "nope" } } }));
    assert.deepEqual(
      await code(transform({ provider: "deepseek", apiKey: "k" }, translate)),
      [expected, "nope"],
    );
  }
  mockFetch(() => ({ status: 403, json: { error: "forbidden" } }));
  assert.deepEqual(
    await code(transform({ provider: "ollama", model: "m" }, translate)),
    ["ORIGIN_BLOCKED", "forbidden"],
  );
  globalThis.fetch = (async () => {
    throw new TypeError("Failed to fetch");
  }) as typeof fetch;
  assert.deepEqual(
    await code(transform({ provider: "ollama", model: "m" }, translate)),
    ["UNREACHABLE", ""],
  );
  mockFetch(() => ({ json: { choices: [{ message: { content: "  " } }] } }));
  assert.deepEqual(
    await code(transform({ provider: "ollama", model: "m" }, translate)),
    ["EMPTY", ""],
  );
});

test("Anthropic uses the Messages API with the browser-access header, low effort and fallbacks", async () => {
  const calls = mockFetch(() => ({
    json: {
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "claude-opus-5-5",
      content: [{ type: "text", text: "سلام" }],
      stop_reason: "end_turn",
      usage: { input_tokens: 1, output_tokens: 1 },
    },
  }));
  assert.equal(
    await transform(
      { provider: "anthropic", apiKey: "sk-ant-test" },
      translate,
    ),
    "سلام",
  );
  const [call] = calls;
  const headers = call.init.headers as Headers;
  assert.match(call.url, /^https:\/\/api\.anthropic\.com\/v1\/messages/);
  // The SDK sends the key in x-api-key or as a bearer token, by version.
  assert(
    headers.get("x-api-key") === "sk-ant-test" ||
      headers.get("authorization") === "Bearer sk-ant-test",
  );
  assert.equal(
    headers.get("anthropic-dangerous-direct-browser-access"),
    "true",
  );
  assert.match(headers.get("anthropic-beta") ?? "", /server-side-fallback/);
  assert.equal(call.body.model, "claude-opus-5-5");
  assert.equal(call.body.fallbacks, "default");
  assert.deepEqual(call.body.output_config, { effort: "low" });

  mockFetch(() => ({
    json: {
      id: "msg_2",
      type: "message",
      role: "assistant",
      model: "claude-opus-5-5",
      content: [],
      stop_reason: "refusal",
      usage: { input_tokens: 1, output_tokens: 0 },
    },
  }));
  await assert.rejects(
    transform({ provider: "anthropic", apiKey: "k" }, translate),
    (error: unknown) =>
      error instanceof ProviderError && error.code === "REFUSED",
  );
});

test("model lists put free OpenRouter models first and strip Gemini prefixes", async () => {
  mockFetch(() => ({
    json: {
      data: [{ id: "b/model" }, { id: "a/model:free" }, { id: "a/model" }],
    },
  }));
  assert.deepEqual(await listModels({ provider: "openrouter", apiKey: "k" }), [
    "a/model:free",
    "a/model",
    "b/model",
  ]);
  mockFetch(() => ({ json: { data: [{ id: "models/gemini-x" }] } }));
  assert.deepEqual(await listModels({ provider: "gemini", apiKey: "k" }), [
    "gemini-x",
  ]);
});

test("replies lose reasoning, fences and wrapping quotes the source did not have", () => {
  assert.equal(cleanReply("<think>x</think>\n\nسلام", "hi"), "سلام");
  assert.equal(cleanReply("```\nHello\n```", "سلام"), "Hello");
  assert.equal(cleanReply("«سلام»", "hi"), "سلام");
  assert.equal(cleanReply('"Hi"', '"سلام"'), '"Hi"');
  // Small models copy the JSON escapes of the source: undo them.
  assert.equal(
    cleanReply("سلام\\n\\nبخش دو\\n«من صوفی هستم»", "یک\nدو"),
    "سلام\n\nبخش دو\n«من صوفی هستم»",
  );
  assert.equal(cleanReply('"سلام\\nدو"', "یک\nدو"), "سلام\nدو");
  // A source that really contains a backslash-n keeps it.
  assert.equal(cleanReply("C:\\new", "C:\\new"), "C:\\new");
});
