# Barg, the app

One code base for the **website**, the **iOS app** and the **Android app**: a
Persian editor with Barg's checker, rewriting and translation, on-device
dictation, and export to Word, PDF, Markdown and text. A small server signs
testers in and forwards AI requests with the owner's key.

```
app/
  src/          the app (TypeScript): editor, suggestions, rewrite, dictation, export
  static/       pages, styles, web manifest
  server/       test server: sign-in, invites, AI proxy with daily quotas
  ios/ android/ native shells (Capacitor); they load the same app
../src/         Barg's shared core: checker, Persian rules, AI prompts, speech
```

The app imports Barg's core directly from `src/`.
`tests/core-boundary.test.ts` keeps extension-only code out of those core
modules.

## Run it locally

```bash
npm install
npm run build:app
```

```bash
BARG_DATA=app/server/data node app/server-dist/owner.mjs invite outside 2
```

```bash
BARG_DATA=app/server/data BARG_AI_PROVIDER=anthropic BARG_AI_KEY=… node app/server-dist/server.mjs
```

Open http://localhost:8787, choose «کد دعوت دارم», and sign up with one of the
codes. For AI without a key, use a local Ollama model instead:
`BARG_AI_PROVIDER=ollama BARG_AI_BASE_URL=http://localhost:11434/v1
BARG_AI_MODEL=qwen3.5:9b`.

### Server settings (environment)

| Variable | Default | Meaning |
|---|---|---|
| `BARG_PORT`, `BARG_HOST` | `8787`, `127.0.0.1` | Where it listens. Put it behind a TLS proxy (Caddy or nginx). |
| `BARG_DATA` | `app/server/data` | Accounts, invites, sessions and quotas (one JSON file, mode 600). |
| `BARG_AI_PROVIDER` | `anthropic` | Any provider in `src/ai-providers.ts`. |
| `BARG_AI_KEY`, `BARG_AI_MODEL`, `BARG_AI_BASE_URL` | none | The owner's key and model. The key stays on the server. |
| `BARG_MODEL_FILE` | none | The speech model (Shenava Koochik fp16, 230 MB), served at `/models/koochik.onnx` with resumable downloads. Dictation needs it: the app never fetches from Hugging Face or any other third party. The app checks the file's size and SHA-256. |
| `BARG_SITE_ORIGINS` | none | The site's public address (`https://…`) when the proxy rewrites the Host header (nginx without `proxy_set_header Host $host;`). |
| `BARG_TRUST_PROXY` | off | Set to `1` behind a proxy that sets `X-Forwarded-For`, so sign-in limits apply per client as well as per username. |
| `BARG_SECURE_COOKIE` | off | Set to `1` behind HTTPS. |
| `BARG_ORIGINS` | none | Extra allowed origins, comma-separated. |

The old `VIRA_` names (from before the rename) still work for now; a `BARG_` setting wins when both are set.

### The owner's tool

```bash
node app/server-dist/owner.mjs invite outside 3
```

Other commands: `invite iran`, `invites`, `users`, `region NAME iran`,
`disable NAME` / `enable NAME`, `reset NAME`, `ai off` / `ai on`,
`block iran` / `unblock iran`, `quota 40`. The running server picks the
changes up on its next request.

## What the server does and does not keep

- **Kept:** usernames, password hashes (scrypt), each account's region,
  sessions (hashed tokens, 30 days), and the count of AI requests per day.
- **Not kept:** document text, AI requests or replies, IP addresses. Failed
  sign-ins are counted in memory only.
- **Documents:** stored on the tester's device, in the browser or app storage.
  Settings → «پشتیبان از همهٔ نوشته‌ها» makes a backup file.
- **AI:** off for accounts whose region is `iran`, because the providers'
  terms forbid it. `ai off` turns it off for everyone.
- **Before sign-in:** only the sign-in page, styles, fonts, licences and the
  speech model are public. The app's scripts need a session.

## iOS and Android

```bash
npm run app:ios
```

```bash
npm run app:android
```

These rebuild the app and copy it into the native projects. Then open
`app/ios/App/App.xcodeproj` in Xcode, or `app/android` in Android Studio. The
apps sign in with a token instead of a cookie. They ask for the server address
on the sign-in screen; the default is `BARG_SERVER` at build time
(`http://localhost:8787`).

- **iOS:** builds for the simulator (`xcodebuild … CODE_SIGNING_ALLOWED=NO`).
  It has the microphone usage text and a rule that allows only local network
  addresses over plain HTTP.
- **Android:** the project is generated with the microphone permission, but it
  has not been built here (no Android SDK).
- **In both apps:** exports go to the system share sheet. PDF is only on the
  website, because the app views have no print dialog.
- **Not set up:** no signing, bundle IDs or store listings. Shipping in the App
  Store waits for the GPL decision in `docs/web-platform-plan.md`.

## Tests

```bash
npm run test:app
```

This builds the app and runs 8 server tests: what is public, invites,
cookies and tokens, no AI for accounts in Iran, quotas, the kill switch,
region blocking, other sites' requests, and sign-in limits.
