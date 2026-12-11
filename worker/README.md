# Sarv's shared Claude (Cloudflare Worker)

Visitors of the Sarv website (https://baaqcheh.github.io/sarv/) who have not
added their own API key can rewrite and translate with one shared Anthropic
key. The key lives only here, as a Worker secret: it is never in the
repository or in the website's files.

- `POST /v1/write`: the same fields Sarv's rewrite and translate buttons
  send (`operation`, `text`, `style` or `targetLanguage`, `register`,
  `englishInLatin`, `verses` for the poetic tone). The Worker checks them
  against allow-lists and builds the prompt itself from
  `native/prompts.mjs`, the same prompts the extension uses. A client cannot
  send a system prompt, a model name or a free-form ("custom") instruction.
  Answers `{ text, remaining, limit, clientRemaining, clientLimit, resetAt }`
  (`clientRemaining` is the visitor's own share left today, never more than
  `remaining`).
- `GET /v1/quota`: the same counts, without text.

## Limits

| What | Where | Default |
| --- | --- | --- |
| Requests per UTC day, for everyone together | `DAILY_LIMIT` | 300 (`0` pauses the service) |
| Requests per UTC day, for one visitor (one IPv4 address or IPv6 /64) | `CLIENT_DAILY_LIMIT` | 20 (`0` turns this cap off) |
| Model | `MODEL` | `claude-haiku-5-5` |
| Characters of text per request | `MAX_INPUT_CHARS` | 6000 |
| `max_tokens` per request | `MAX_OUTPUT_TOKENS` | 12000 |
| Request body | fixed | 32 KB |
| Time given to Anthropic per request | fixed (`TIMEOUT_MS`) | 120 s (the website waits 135 s) |
| Pages allowed to call it (exact origins) | `ALLOWED_ORIGINS` | `https://baaqcheh.github.io,http://localhost:4180` |
| Countries refused (HTTP 451) | `BLOCKED_COUNTRIES` | `IR` |

When the day's ceiling is reached, `POST /v1/write` answers
`429 {"error":"daily_limit", "remaining":0, "limit", "resetAt"}` until the
next UTC midnight. When one visitor has used their share, the answer is
`429 {"error":"client_limit", ...}` for that visitor only. The counts is kept in one SQLite-backed Durable Object
(available on Workers' free plan), so they are exact across all of Cloudflare's
locations; the global and the visitor's count are checked and taken in one
step. Each counted use is at most one call to Anthropic (no retries).
A use is given back only when Anthropic answers with an error status (a bad
key, overload, a server error): nothing was generated, so an outage does not
use up the day (the visitor's use is given back too). When no answer comes at all (a timeout or a dropped
connection), the use stays counted, because Anthropic may still have done the
work. A refusal or a reply cut at `max_tokens` also counts.

`BLOCKED_COUNTRIES` mirrors the account server's rule that turns AI off for
accounts in Iran (the app's reason: the AI services do not permit use from
Iran). It is an owner decision: change it only if that policy changes.

**What the limits do and do not stop.** CORS and the `Origin` check stop
other websites from using the key from a visitor's browser. They do not stop
a script outside a browser, which can send any `Origin`. What bounds the
cost is the daily ceiling times the per-request caps. The per-visitor cap
(`CLIENT_DAILY_LIMIT`) keeps one client, or one heavy user, from using up the
day for everyone; someone with many addresses (a botnet, many proxies) can
still reach the global ceiling, which then only stops the service until UTC
midnight, without extra cost. If that happens, lower `CLIENT_DAILY_LIMIT` or
put Cloudflare's own rate limiting or Turnstile in front. As a second guard, set
a spend limit for the key's workspace in the Claude Console, and use a key
made only for this Worker.

## Privacy

The Worker keeps no text: it reads the request, sends it to Anthropic, and
returns the reply. The only things stored are the day's count for everyone (one
number per UTC day) and, per visitor, the day's count under a keyed hash
(HMAC-SHA-256) of the visitor's address (an IPv6 address by its /64 prefix),
made with a random key created for that day. The address itself is never
stored. Each new day, the previous day's counts, hashes and key are deleted,
so old hashes can no longer be tied to an address. The address
(`CF-Connecting-IP`) reaches the Durable Object only to be hashed. It logs nothing from the
request or reply, only the HTTP status of a failed call to Anthropic.
Cloudflare and Anthropic handle the request under their own terms.

## Deploy (the owner, in your own terminal)

```sh
cd worker
npm install
npx wrangler login
npx wrangler secret put ANTHROPIC_API_KEY   # paste the key at the prompt
npx wrangler deploy
```

Type the key only at Wrangler's prompt: never in a file, a command line, or
a chat. `wrangler deploy` prints the Worker's address, for example
`https://sarv-shared-ai.<your-subdomain>.workers.dev`.

Then build the website with that address. The build adds the Worker to the
editor's Content-Security-Policy and turns on the shared mode:

```sh
cd ..
SARV_SHARED_AI_URL=https://sarv-shared-ai.<your-subdomain>.workers.dev npm run build:web
node scripts/deploy-web.mjs baaqcheh/baaqcheh.github.io sarv
```

Without `SARV_SHARED_AI_URL`, the website is built exactly as before: own
key only, and the shared mode is hidden.

To change a limit, edit `[vars]` in `wrangler.toml` and run
`npx wrangler deploy` again. To stop the service at once, set
`DAILY_LIMIT = "0"` and deploy, or delete the secret
(`npx wrangler secret delete ANTHROPIC_API_KEY`).

## Develop and test

```sh
npm test            # unit tests (Node's test runner; Anthropic is mocked)
npm run typecheck
echo 'ANTHROPIC_API_KEY=fake-local' > .dev.vars   # gitignored
npx wrangler dev --port 8799
```

With a fake key, `/v1/quota`, CORS, the request checks and the daily
ceiling all work locally; the call to Anthropic fails with `503
{"error":"unavailable"}` (Anthropic rejects the key) and the use is given
back.
