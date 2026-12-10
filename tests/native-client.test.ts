import { test } from "node:test";
import assert from "node:assert/strict";

type Listener = (value?: unknown) => void;
const calls: string[] = [];
let installed: Record<string, "ok" | "forbidden"> = {};
(globalThis as any).chrome = {
  runtime: {
    lastError: undefined as undefined | { message: string },
    connectNative(host: string) {
      calls.push(host);
      const message: Listener[] = [];
      const disconnect: Listener[] = [];
      const runtime = (globalThis as any).chrome.runtime;
      return {
        onMessage: { addListener: (f: Listener) => message.push(f) },
        onDisconnect: { addListener: (f: Listener) => disconnect.push(f) },
        disconnect() {},
        postMessage() {
          queueMicrotask(() => {
            const state = installed[host];
            if (state === "ok") {
              for (const f of message) f({ ok: true, host });
              return;
            }
            runtime.lastError = {
              message:
                state === "forbidden"
                  ? "Access to the specified native messaging host is forbidden."
                  : "Specified native messaging host not found.",
            };
            for (const f of disconnect) f();
            runtime.lastError = undefined;
          });
        },
      };
    },
  },
};
const { nativeRequest } = await import("../src/native-client");

test("uses the helper installed under the new name", async () => {
  calls.length = 0;
  installed = { "com.barg.helper": "ok", "com.vira.helper": "ok" };
  const response = await nativeRequest({ op: "status" });
  assert.equal(response.host, "com.barg.helper");
  assert.deepEqual(calls, ["com.barg.helper"]);
});

test("falls back to a helper installed under the Vira name", async () => {
  calls.length = 0;
  installed = { "com.vira.helper": "ok" };
  const response = await nativeRequest({ op: "status" });
  assert.equal(response.host, "com.vira.helper");
  assert.equal("unregistered" in response, false);
  assert.deepEqual(calls, ["com.barg.helper", "com.vira.helper"]);
});

test("reports the helper missing when neither is installed", async () => {
  calls.length = 0;
  installed = {};
  const response = await nativeRequest({ op: "status" });
  assert.equal(response.code, "HELPER_MISSING");
  assert.equal("unregistered" in response, false);
});

test("a new helper installed for another extension is not hidden", async () => {
  calls.length = 0;
  installed = { "com.barg.helper": "forbidden", "com.vira.helper": "ok" };
  const response = await nativeRequest({ op: "status" });
  assert.equal(response.code, "HELPER_MISSING");
  assert.deepEqual(calls, ["com.barg.helper"]);
});
