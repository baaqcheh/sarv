// Serves the static website (app/web, from `npm run build:web`) under a path
// prefix, the way GitHub Pages serves a project site (/<repo>/). No headers
// beyond Content-Type: GitHub Pages sends no COOP/COEP either.
//
//   node scripts/serve-web.mjs [prefix] [port]     (defaults: /dast/ 4180)
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".wasm": "application/wasm",
  ".onnx": "application/octet-stream",
  ".tsv": "text/tab-separated-values; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".aff": "text/plain; charset=utf-8",
  ".dic": "text/plain; charset=utf-8",
  // Served as a file, not as a compressed response: the app unzips it.
  ".gz": "application/gzip",
  ".u8": "application/octet-stream",
  ".u32": "application/octet-stream",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

export async function startWebServer({
  root = path.resolve("app/web"),
  prefix = "/dast/",
  port = 0,
} = {}) {
  root = path.resolve(root);
  if (!prefix.startsWith("/")) prefix = "/" + prefix;
  if (!prefix.endsWith("/")) prefix += "/";
  const server = http.createServer(async (req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, "http://x").pathname);
    } catch {
      return res.writeHead(400).end();
    }
    // Like GitHub Pages: /dast redirects to /dast/.
    if (pathname === prefix.slice(0, -1))
      return res.writeHead(301, { Location: prefix }).end();
    if (!pathname.startsWith(prefix))
      return res.writeHead(404).end("Not found");
    let file = path.resolve(root, "." + pathname.slice(prefix.length - 1));
    if (file !== root && !file.startsWith(root + path.sep))
      return res.writeHead(404).end("Not found");
    try {
      if ((await stat(file)).isDirectory())
        file = path.join(file, "index.html");
      const body = await readFile(file);
      res.writeHead(200, {
        "Content-Type":
          TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream",
        "Content-Length": body.length,
      });
      res.end(req.method === "HEAD" ? undefined : body);
    } catch {
      res.writeHead(404).end("Not found");
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return server;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const prefix = process.argv[2] || "/dast/";
  const port = Number(process.argv[3] || process.env.PORT || 4180);
  const server = await startWebServer({ prefix, port });
  console.log(
    `Dast website: http://127.0.0.1:${server.address().port}${prefix.startsWith("/") ? "" : "/"}${prefix}${prefix.endsWith("/") ? "" : "/"}`,
  );
}
