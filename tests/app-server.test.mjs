// The app's test server: sign-in, regions, the AI gate and what is public.
// Needs `node scripts/build-app.mjs` first. Uses a throwaway data folder.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

const PORT = 8790 + Math.floor(Math.random() * 100);
const base = `http://127.0.0.1:${PORT}`;
const data = mkdtempSync(join(tmpdir(), "sarv-server-"));
const env = {
  ...process.env,
  SARV_DATA: data,
  SARV_PORT: String(PORT),
  // A provider that is configured but unreachable: the gate is tested, not
  // the model.
  SARV_AI_PROVIDER: "ollama",
  SARV_AI_BASE_URL: "http://127.0.0.1:9/v1",
  SARV_AI_MODEL: "none",
};
const owner = (...args) =>
  execFileSync("node", ["app/server-dist/owner.mjs", ...args], { env })
    .toString()
    .trim();
const password = randomBytes(12).toString("base64url");
let server;

const post = (path, body, headers = {}) =>
  fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

before(async () => {
  server = spawn("node", ["app/server-dist/server.mjs"], { env });
  await new Promise((resolve, reject) => {
    server.stdout.on("data", (chunk) =>
      String(chunk).includes("Sarv test server") ? resolve() : null,
    );
    server.on("exit", reject);
  });
});
after(() => {
  server?.kill();
  rmSync(data, { recursive: true, force: true });
});

test("before sign-in only the sign-in page and public files load", async () => {
  const page = await fetch(`${base}/`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /login\.js/);
  assert.equal((await fetch(`${base}/main.js`)).status, 401);
  assert.equal((await fetch(`${base}/grammar-worker.js`)).status, 401);
  assert.equal((await fetch(`${base}/login.js`)).status, 200);
  assert.equal((await fetch(`${base}/app.css`)).status, 200);
  assert.equal((await fetch(`${base}/api/me`)).status, 401);
  // Encoded slashes after a public folder still reach only public files.
  for (const sneaky of [
    "/fonts%2f..%2fmain.js",
    "/licenses%2F..%2Fgrammar-worker.js",
    "/brand/..%2fmain.js",
  ])
    assert.equal((await fetch(`${base}${sneaky}`)).status, 401, sneaky);
  assert.equal((await fetch(`${base}/main.js%00.css`)).status, 400);
  const headers = page.headers;
  assert.match(headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal(headers.get("x-frame-options"), "DENY");
});

test("an invite makes one account; a used invite is refused", async () => {
  const [code] = owner("invite", "outside").split("\n");
  const first = await post("/api/register", {
    invite: code,
    username: "Tester.One",
    password,
  });
  assert.equal(first.status, 200);
  const body = await first.json();
  assert.equal(body.user.username, "tester.one");
  assert.equal(body.user.region, "outside");
  assert.match(first.headers.get("set-cookie"), /HttpOnly; SameSite=Strict/);
  const again = await post("/api/register", {
    invite: code,
    username: "someone",
    password,
  });
  assert.equal((await again.json()).error, "INVITE");
  const short = await post("/api/register", {
    invite: owner("invite", "outside"),
    username: "short",
    password: "123",
  });
  assert.equal((await short.json()).error, "PASSWORD");
});

test("cookie sign-in opens the app; a bearer token works for the apps", async () => {
  const login = await post("/api/login", { username: "tester.one", password });
  assert.equal(login.status, 200);
  const { token, user } = await login.json();
  assert.equal(user.ai, true);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  assert.equal(
    (await fetch(`${base}/main.js`, { headers: { cookie } })).status,
    200,
  );
  const outside = await fetch(`${base}/%2e%2e/package.json`, {
    headers: { cookie },
  });
  assert.equal(outside.status, 404);
  const page = await fetch(`${base}/`, { headers: { cookie } });
  assert.match(await page.text(), /main\.js/);
  const me = await fetch(`${base}/api/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(me.status, 200);
});

test("a session from before the rename still works; sign-out clears both", async () => {
  const login = await post("/api/login", { username: "tester.one", password });
  const { token } = await login.json();
  const cookie = `vira_session=${token}`;
  assert.equal(
    (await fetch(`${base}/api/me`, { headers: { cookie } })).status,
    200,
  );
  const out = await post("/api/logout", {}, { cookie, Origin: base });
  assert.equal(out.status, 200);
  const cleared = out.headers.getSetCookie().map((c) => c.split("=")[0]);
  assert.deepEqual(cleared.sort(), ["sarv_session", "vira_session"]);
  assert.equal(
    (await fetch(`${base}/api/me`, { headers: { cookie } })).status,
    401,
  );
});

test("VIRA_ settings and a vira.json data file still work", () => {
  const old = mkdtempSync(join(tmpdir(), "sarv-legacy-"));
  try {
    copyFileSync(join(data, "sarv.json"), join(old, "vira.json"));
    const { SARV_DATA, ...rest } = env;
    execFileSync(
      "node",
      ["app/server-dist/owner.mjs", "invite", "outside", "1"],
      {
        env: { ...rest, VIRA_DATA: old },
      },
    );
    assert.equal(existsSync(join(old, "vira.json")), false);
    const moved = JSON.parse(readFileSync(join(old, "sarv.json"), "utf8"));
    assert.ok(moved.accounts["tester.one"]);
  } finally {
    rmSync(old, { recursive: true, force: true });
  }
});

test("the context model is served once, then revalidated", async () => {
  const login = await post("/api/login", { username: "tester.one", password });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const first = await fetch(`${base}/tinyfix/model.onnx`, {
    headers: { cookie },
  });
  assert.equal(first.status, 200);
  const etag = first.headers.get("etag");
  assert.ok(etag);
  await first.arrayBuffer();
  const again = await fetch(`${base}/tinyfix/model.onnx`, {
    headers: { cookie, "if-none-match": etag },
  });
  assert.equal(again.status, 304);
  const weak = await fetch(`${base}/tinyfix/model.onnx`, {
    headers: { cookie, "if-none-match": `W/${etag}` },
  });
  assert.equal(weak.status, 304);
  // A resumed download of a file that changed gets the whole new file.
  const stale = await fetch(`${base}/tinyfix/model.onnx`, {
    headers: { cookie, range: "bytes=10-", "if-range": '"0-0"' },
  });
  assert.equal(stale.status, 200);
  await stale.arrayBuffer();
  const resumed = await fetch(`${base}/tinyfix/model.onnx`, {
    headers: { cookie, range: "bytes=10-", "if-range": etag },
  });
  assert.equal(resumed.status, 206);
  await resumed.arrayBuffer();
});

test("the AI route is closed to accounts in Iran", async () => {
  const code = owner("invite", "iran");
  const response = await post("/api/register", {
    invite: code,
    username: "tester.iran",
    password,
  });
  const { token, user } = await response.json();
  assert.equal(user.region, "iran");
  assert.equal(user.ai, false);
  const ai = await post(
    "/api/ai",
    { operation: "rewrite", text: "سلام", style: "formal" },
    { Authorization: `Bearer ${token}` },
  );
  assert.equal(ai.status, 403);
  assert.equal((await ai.json()).error, "AI_UNAVAILABLE");
});

test("the AI route counts the daily allowance and the kill switch closes it", async () => {
  const { token } = await (
    await post("/api/login", { username: "tester.one", password })
  ).json();
  const auth = { Authorization: `Bearer ${token}` };
  owner("quota", "1");
  // The provider is unreachable, so the first call fails at the provider…
  const first = await post(
    "/api/ai",
    { operation: "rewrite", text: "سلام" },
    auth,
  );
  assert.equal(first.status, 502);
  // …but it still counted.
  const second = await post(
    "/api/ai",
    { operation: "rewrite", text: "سلام" },
    auth,
  );
  assert.equal((await second.json()).error, "QUOTA");
  owner("quota", "40");
  owner("ai", "off");
  const off = await post(
    "/api/ai",
    { operation: "rewrite", text: "سلام" },
    auth,
  );
  assert.equal(off.status, 403);
  owner("ai", "on");
  const long = await post(
    "/api/ai",
    { operation: "rewrite", text: "ا".repeat(7000) },
    auth,
  );
  assert.equal((await long.json()).error, "LENGTH");
});

test("blocking a region signs its accounts out", async () => {
  const { token } = await (
    await post("/api/login", { username: "tester.iran", password })
  ).json();
  owner("block", "iran");
  const me = await fetch(`${base}/api/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(me.status, 401);
  const login = await post("/api/login", { username: "tester.iran", password });
  assert.equal(login.status, 401);
  owner("unblock", "iran");
});

test("other sites cannot use the cookie; the app shells are allowed", async () => {
  const login = await post("/api/login", { username: "tester.one", password });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const forged = await post(
    "/api/ai",
    { operation: "rewrite", text: "سلام" },
    { cookie, Origin: "https://evil.example" },
  );
  assert.equal(forged.status, 403);
  assert.equal(forged.headers.get("access-control-allow-origin"), null);
  const preflight = await fetch(`${base}/api/me`, {
    method: "OPTIONS",
    headers: { Origin: "capacitor://localhost" },
  });
  assert.equal(
    preflight.headers.get("access-control-allow-origin"),
    "capacitor://localhost",
  );
});

test("the iOS and Android apps can sign up and sign in", async () => {
  for (const [origin, name] of [
    ["capacitor://localhost", "ios.tester"],
    ["https://localhost", "android.tester"],
  ]) {
    const register = await post(
      "/api/register",
      { invite: owner("invite", "outside"), username: name, password },
      { Origin: origin },
    );
    assert.equal(register.status, 200, origin);
    assert.equal(register.headers.get("access-control-allow-origin"), origin);
    const login = await post(
      "/api/login",
      { username: name, password },
      { Origin: origin },
    );
    assert.equal(login.status, 200, origin);
    const { token } = await login.json();
    const me = await fetch(`${base}/api/me`, {
      headers: { Authorization: `Bearer ${token}`, Origin: origin },
    });
    assert.equal(me.status, 200, origin);
  }
  // Another site may not sign in on a tester's behalf.
  const other = await post(
    "/api/login",
    { username: "ios.tester", password },
    { Origin: "https://evil.example" },
  );
  assert.equal(other.status, 403);
});

test("repeated wrong passwords are slowed down", async () => {
  let last;
  for (let i = 0; i < 10; i++)
    last = await post("/api/login", {
      username: "tester.one",
      password: "wrong-password",
    });
  assert.equal(last.status, 429);
});
