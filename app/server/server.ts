/**
 * Barg's test server: serves the web app to signed-in testers, signs them in
 * with an invite code and password, and forwards AI rewriting to the
 * provider with the owner's key, within a daily allowance.
 *
 * Never stores or logs document text or IP addresses.
 */
import { createReadStream, existsSync, statSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ProviderError,
  isApiProvider,
  transform,
  type ProviderConfig,
} from "../../src/ai-providers";
import {
  Store,
  StoreError,
  normalizeUsername,
  validUsername,
  type Account,
} from "./store";
import { setting } from "./env";

const here = fileURLToPath(new URL(".", import.meta.url));
const PORT = Number(setting("PORT") ?? 8787);
const HOST = setting("HOST") ?? "127.0.0.1";
const WWW = resolve(setting("WWW") ?? join(here, "../www"));
const DATA = resolve(setting("DATA") ?? join(here, "data"));
const SECURE = setting("SECURE_COOKIE") === "1";
const MODEL_FILE = setting("MODEL_FILE");
const MAX_TEXT = 6000;
const provider = setting("AI_PROVIDER") ?? "anthropic";
const AI: ProviderConfig | undefined = isApiProvider(provider)
  ? {
      provider,
      apiKey: setting("AI_KEY"),
      model: setting("AI_MODEL"),
      baseUrl: setting("AI_BASE_URL"),
    }
  : undefined;
/** The app shells: iOS (capacitor://localhost), Android (https://localhost). */
const ORIGINS = new Set([
  "capacitor://localhost",
  "https://localhost",
  "http://localhost",
  ...(setting("ORIGINS") ?? "").split(",").filter(Boolean),
]);

const store = new Store(DATA);

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".gz": "application/octet-stream",
  ".aff": "text/plain; charset=utf-8",
  ".dic": "text/plain; charset=utf-8",
  ".onnx": "application/octet-stream",
  ".map": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

/** Reachable before signing in: the sign-in page and what it needs. */
const PUBLIC = [
  /^\/login\.(html|js)$/,
  // Code shared by the sign-in page and the app (GPL, not secret).
  /^\/chunks\//,
  /^\/app\.css$/,
  /^\/fonts(\.css|\/)/,
  /^\/brand\//,
  /^\/icons\//,
  /^\/licenses\//,
  /^\/manifest\.webmanifest$/,
  /^\/source\.txt$/,
  /^\/models\//,
];

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "Permissions-Policy": "microphone=(self), camera=(), geolocation=()",
};

/**
 * The client for sign-in limits. Behind a proxy on the same machine every
 * request comes from 127.0.0.1, so without BARG_TRUST_PROXY=1 (use the
 * proxy's X-Forwarded-For) only the per-username limit applies.
 */
const TRUST_PROXY = setting("TRUST_PROXY") === "1";
function clientOf(request: IncomingMessage) {
  if (TRUST_PROXY) {
    const forwarded = String(request.headers["x-forwarded-for"] ?? "")
      .split(",")
      .pop()
      ?.trim();
    if (forwarded) return forwarded;
  }
  const address = request.socket.remoteAddress ?? "";
  return /^(::1|127\.|::ffff:127\.)/.test(address) ? "" : address;
}

// Sign-in attempts per username and per client, in memory only. Each
// attempt is charged before the password is checked, so parallel guesses
// count too; a successful sign-in clears the username's count.
const failures = new Map<string, { count: number; until: number }>();
function limited(key: string) {
  const entry = failures.get(key);
  return !!entry && entry.count >= 8 && entry.until > Date.now();
}
function charge(key: string) {
  const now = Date.now();
  if (failures.size > 10000)
    for (const [old, entry] of failures)
      if (entry.until < now || failures.size > 10000) failures.delete(old);
  const entry = failures.get(key);
  const fresh = !entry || entry.until < now;
  failures.set(key, {
    count: fresh ? 1 : entry!.count + 1,
    until: now + 15 * 60000,
  });
}

// Password hashing is deliberately slow and memory-hungry: at most two at a
// time, so sign-in floods cannot starve the rest of the server.
let hashing = 0;
const waiting: (() => void)[] = [];
async function withHashSlot<T>(work: () => Promise<T>): Promise<T> {
  if (hashing >= 2) {
    if (waiting.length >= 16) throw new Error("BUSY");
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  hashing++;
  try {
    return await work();
  } finally {
    hashing--;
    waiting.shift()?.();
  }
}

/** The site's own addresses behind a proxy that changes the Host header. */
const SITE_ORIGINS = new Set(
  (setting("SITE_ORIGINS") ?? "").split(",").filter(Boolean),
);

function send(
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string | string[]> = {},
) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  response.end(JSON.stringify(body));
}

async function readJson(request: IncomingMessage): Promise<any> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 64 * 1024) throw new Error("too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

function tokenOf(request: IncomingMessage) {
  const bearer = /^Bearer (\S+)$/.exec(request.headers.authorization ?? "");
  if (bearer) return bearer[1];
  // vira_session: signed in before Barg was renamed from Vira.
  const cookies = request.headers.cookie ?? "";
  const cookie =
    /(?:^|;\s*)barg_session=([^;]+)/.exec(cookies) ??
    /(?:^|;\s*)vira_session=([^;]+)/.exec(cookies);
  return cookie?.[1];
}

function sessionCookie(token: string, maxAge: number, name = "barg_session") {
  return `${name}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${SECURE ? "; Secure" : ""}`;
}

function profile(account: Account) {
  // No commercial AI for accounts in Iran: the providers' terms forbid it.
  const configured = !!AI && (!!AI.apiKey || provider === "ollama");
  const aiAllowed =
    configured && account.region === "outside" && store.config.aiEnabled;
  return {
    username: account.username,
    region: account.region,
    ai: aiAllowed,
    aiLeft: aiAllowed ? store.aiLeft(account.username) : 0,
  };
}

async function api(
  request: IncomingMessage,
  response: ServerResponse,
  path: string,
) {
  if (request.method !== "POST" && path !== "/api/me")
    return send(response, 405, { error: "METHOD" });
  // The owner's tool edits the same file: read it fresh for every request.
  store.reload();
  const connection = clientOf(request);
  if (path === "/api/login" || path === "/api/register") {
    const body = await readJson(request);
    const username = normalizeUsername(String(body.username ?? ""));
    const userKey = `u:${username}`;
    const clientKey = connection ? `c:${connection}` : "";
    if (limited(userKey) || (clientKey && limited(clientKey)))
      return send(response, 429, { error: "LIMITED" });
    // A name that cannot exist is refused before any hashing.
    if (path === "/api/login" && !validUsername(username))
      return send(response, 401, { error: "CREDENTIALS" });
    charge(userKey);
    if (clientKey) charge(clientKey);
    let account: Account | undefined;
    try {
      account = await withHashSlot(() =>
        path === "/api/login"
          ? store.verify(username, String(body.password ?? ""))
          : store.register(
              String(body.invite ?? ""),
              username,
              String(body.password ?? ""),
            ),
      );
    } catch (error) {
      if ((error as Error).message === "BUSY")
        return send(response, 503, { error: "BUSY" });
      return send(response, 400, {
        error: error instanceof StoreError ? error.code : "FAILED",
      });
    }
    if (!account || store.config.blockedRegions.includes(account.region))
      return send(response, 401, { error: "CREDENTIALS" });
    failures.delete(userKey);
    const token = store.startSession(account.username);
    return send(
      response,
      200,
      { token, user: profile(account) },
      { "Set-Cookie": sessionCookie(token, 30 * 86400) },
    );
  }
  const token = tokenOf(request);
  const account = store.session(token);
  if (!account) return send(response, 401, { error: "SIGNED_OUT" });
  if (path === "/api/me")
    return send(response, 200, { user: profile(account) });
  if (path === "/api/logout") {
    store.endSession(token!);
    return send(
      response,
      200,
      { ok: true },
      {
        "Set-Cookie": [
          sessionCookie("", 0),
          sessionCookie("", 0, "vira_session"),
        ],
      },
    );
  }
  if (path === "/api/password") {
    const body = await readJson(request);
    const current = String(body.current ?? "");
    if (!(await withHashSlot(() => store.verify(account.username, current))))
      return send(response, 401, { error: "CREDENTIALS" });
    try {
      const next = String(body.password ?? "");
      await withHashSlot(() => store.setPassword(account.username, next));
    } catch (error) {
      return send(response, 400, {
        error: error instanceof StoreError ? error.code : "FAILED",
      });
    }
    return send(response, 200, { ok: true });
  }
  if (path === "/api/ai") {
    if (!profile(account).ai || !AI)
      return send(response, 403, { error: "AI_UNAVAILABLE" });
    const body = await readJson(request);
    const text = String(body.text ?? "");
    if (!text.trim() || text.length > MAX_TEXT)
      return send(response, 400, { error: "LENGTH" });
    const operation = body.operation === "translate" ? "translate" : "rewrite";
    const quota = store.useAi(account.username);
    if (!quota.ok) return send(response, 429, { error: "QUOTA" });
    const cancel = new AbortController();
    response.on("close", () => {
      if (!response.writableEnded) cancel.abort();
    });
    try {
      const result = await transform(
        AI,
        {
          operation,
          text,
          style: typeof body.style === "string" ? body.style : "improve",
          instruction:
            typeof body.instruction === "string"
              ? body.instruction.slice(0, 500)
              : undefined,
          targetLanguage: body.targetLanguage === "en" ? "en" : "fa",
          register: ["formal", "casual"].includes(body.register)
            ? body.register
            : "auto",
        },
        cancel.signal,
      );
      return send(response, 200, { text: result, aiLeft: quota.left });
    } catch (error) {
      const code = error instanceof ProviderError ? error.code : "FAILED";
      console.error(`AI request failed: ${code}`);
      return send(response, 502, { error: code });
    }
  }
  return send(response, 404, { error: "NOT_FOUND" });
}

function serveFile(
  request: IncomingMessage,
  response: ServerResponse,
  file: string,
  cache: string,
) {
  const stat = statSync(file);
  const type = TYPES[extname(file)] ?? "application/octet-stream";
  // A validator lets a browser keep large files (the checker, the context
  // model) and ask only whether they changed.
  const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  const headers: Record<string, string | number> = {
    "Content-Type": type,
    "Cache-Control": cache,
    "Accept-Ranges": "bytes",
    ETag: etag,
    "Last-Modified": stat.mtime.toUTCString(),
    ...SECURITY_HEADERS,
  };
  // Weak comparison (RFC 9110): a proxy that compresses may add W/.
  const tags = request.headers["if-none-match"]
    ?.split(/\s*,\s*/)
    .map((tag) => tag.replace(/^W\//, ""));
  if (cache !== "no-store" && (tags?.includes(etag) || tags?.includes("*"))) {
    response.writeHead(304, headers);
    return response.end();
  }
  // Large downloads resume where a broken connection left them.
  // A resumed download continues only if the file is still the same one.
  const ifRange = request.headers["if-range"];
  const sameFile =
    !ifRange || ifRange === etag || ifRange === headers["Last-Modified"];
  const range = sameFile
    ? /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? "")
    : null;
  if (range) {
    const start = Number(range[1]);
    const end = range[2]
      ? Math.min(Number(range[2]), stat.size - 1)
      : stat.size - 1;
    if (start > end) {
      response.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
      return response.end();
    }
    response.writeHead(206, {
      ...headers,
      "Content-Length": end - start + 1,
      "Content-Range": `bytes ${start}-${end}/${stat.size}`,
    });
    return createReadStream(file, { start, end }).pipe(response);
  }
  response.writeHead(200, { ...headers, "Content-Length": stat.size });
  if (request.method === "HEAD") return response.end();
  createReadStream(file).pipe(response);
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", "http://localhost");
    const path = decodeURIComponent(url.pathname);
    const origin = request.headers.origin;
    if (origin && ORIGINS.has(origin)) {
      response.setHeader("Access-Control-Allow-Origin", origin);
      response.setHeader("Vary", "Origin");
      response.setHeader(
        "Access-Control-Allow-Headers",
        "Authorization, Content-Type",
      );
      response.setHeader("Access-Control-Allow-Methods", "GET, POST");
      response.setHeader("Access-Control-Max-Age", "600");
    }
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      return response.end();
    }
    if (path.startsWith("/api/")) {
      // Cookie requests come only from the site itself. The apps send a
      // token, except when signing in, which needs no cookie.
      const signingIn = path === "/api/login" || path === "/api/register";
      if (
        request.method === "POST" &&
        !request.headers.authorization &&
        origin &&
        origin !== `http://${request.headers.host}` &&
        origin !== `https://${request.headers.host}` &&
        !SITE_ORIGINS.has(origin) &&
        !(signingIn && ORIGINS.has(origin))
      )
        return send(response, 403, { error: "ORIGIN" });
      return await api(request, response, path);
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405);
      return response.end();
    }
    if (path === "/models/koochik.onnx" && MODEL_FILE && existsSync(MODEL_FILE))
      return serveFile(
        request,
        response,
        MODEL_FILE,
        "public, max-age=31536000, immutable",
      );
    store.reload();
    const signedIn = !!store.session(tokenOf(request));
    // Resolve the file first, then decide on the resolved path, so encoded
    // slashes or ".." cannot slip past the public list.
    if (/[\\\0]/.test(path)) return send(response, 400, { error: "PATH" });
    let file = normalize(join(WWW, path === "/" ? "/index.html" : path));
    if (!file.startsWith(WWW + sep)) {
      response.writeHead(404, SECURITY_HEADERS);
      return response.end("Not found");
    }
    let relative = `/${file
      .slice(WWW.length + 1)
      .split(sep)
      .join("/")}`;
    if (!signedIn && !PUBLIC.some((pattern) => pattern.test(relative))) {
      if (relative.endsWith(".html") || !extname(relative)) {
        relative = "/login.html";
        file = join(WWW, "login.html");
      } else return send(response, 401, { error: "SIGNED_OUT" });
    }
    if (!existsSync(file) || statSync(file).isDirectory()) {
      response.writeHead(404, SECURITY_HEADERS);
      return response.end("Not found");
    }
    serveFile(
      request,
      response,
      file,
      relative.endsWith(".html") ? "no-store" : "no-cache",
    );
  } catch (error) {
    console.error("Request failed:", (error as Error).message);
    if (!response.headersSent) send(response, 500, { error: "FAILED" });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Barg test server on http://${HOST}:${PORT} (app: ${WWW})`);
  if (!AI?.apiKey && provider !== "ollama")
    console.log("No BARG_AI_KEY: AI rewriting is off.");
});
