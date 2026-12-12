# Sarv, the app

One code base for the **website**, the **iOS app** and the **Android app**: a
Persian editor with Sarv's checker, rewriting and translation, on-device
dictation, and export to Word, PDF, Markdown and text. A small server signs
testers in and forwards AI requests with the owner's key.

```
app/
  src/          the app (TypeScript): editor, suggestions, rewrite, dictation, export
  static/       pages, styles, web manifest
  server/       test server: sign-in, invites, AI proxy with daily quotas
  ios/ android/ native shells (Capacitor); they load the same app
../src/         Sarv's shared core: checker, Persian rules, AI prompts, speech
```

The app imports Sarv's core directly from `src/`.
`tests/core-boundary.test.ts` keeps extension-only code out of those core
modules.

## Writing, after iA Writer

The editor stays a ProseMirror (TipTap) editor, so the checker, fix-as-you-type,
live dictation and per-block direction keep working; on top of it:

- **Visible Markdown** (`markdown-marks.ts`): `#`, `-`, `۱.`, `>` hang in the
  gutter beside their block and `**`, `*`, `` ` `` sit faintly around their
  text. They are drawn, not text, so the checker never sees them. Typing
  `## `, `- `, `۱. ` or `> ` formats the line; Backspace at its start undoes
  it. Plain text that reads as Markdown is pasted as formatting
  (`markdown-io.ts`, with `marked`'s lexer); the documents list opens `.md`
  and `.txt` files as new documents.
- **Authorship** (`authorship.ts`): text from rewriting and translation
  carries an `aiText` mark (who wrote it is kept in `data-ai`) and shows in a
  softer ink; whatever the writer types, dictates, fixes or pastes over it
  becomes theirs. Only AI text copied in Sarv and pasted back stays AI's, so
  Copy (Cmd/Ctrl+C) puts the mark and its `data-ai` name in the clipboard's
  HTML: pasted into another rich editor, that markup goes along. The mark
  stays in the document on this device and in backups; the Word, Markdown,
  text and «رونوشت» exports leave it out. A build older than this one does
  not know the mark and opens such a document empty, so update the app
  before opening a backup made with it.
- **AI ink and arrival** (`ai-ink.ts`): each AI word takes a hue a step
  along the spectrum, at one lightness, so AI text reads as a quiet band of
  colour (the view menu switches to the soft grey instead). When AI text is
  put in, its words write themselves on one after another, out of a blur,
  in at most 1.4 s, and the page follows them. The rewrite sheet shows the
  same: the reply arrives word by word, and «نمایش تغییرها» shows what it
  changed (new words in AI's ink, removed ones struck through;
  `word-diff.ts`). Both are decorations only; reduced motion turns the
  arrival off.
- **PDF preview** (`preview.ts`): a pane in the suggestions' place lays the
  document out on real pages (A4, A5 or Letter; margins; face, size and
  line spacing; justified or not; title atop pages; Persian page numbers).
  «ذخیرهٔ PDF» prints exactly those pages: before every print, the browser's
  own menu included, a paper copy goes into `#print-root` with matching
  `@page` rules, and the print shows only that.
- **Focus** (`focus.ts`): dims all but the current sentence or paragraph and
  hides the side panels. **Typewriter scrolling** (`typewriter.ts`) keeps the
  line being written near the middle of the page; focus turns it on until
  focus ends (a setting).
- **A quiet column**: Vazirmatn for the text (Estedad stays the interface
  face unless the writer picks another), a footer with words, reading time
  and the writer's own share (`reading-stats.ts`) that steps aside while
  typing.

The eye in the top bar opens the view menu: focus off / sentence /
paragraph, typewriter, Markdown marks, AI text and its ink. The page icon
beside it opens the PDF preview (Esc closes it). Shortcuts: **Cmd/Ctrl+Shift+F**
cycles focus, **Esc** leaves it (after closing a sheet or the menu),
**Cmd/Ctrl+Shift+T** toggles typewriter scrolling (browsers keep that one for
reopening a tab, so the menu is the way there on the website).

## Run it locally

```bash
npm install
npm run build:app
```

```bash
SARV_DATA=app/server/data node app/server-dist/owner.mjs invite outside 2
```

```bash
SARV_DATA=app/server/data SARV_AI_PROVIDER=anthropic SARV_AI_KEY=… node app/server-dist/server.mjs
```

Open http://localhost:8787, choose «کد دعوت دارم», and sign up with one of the
codes. For AI without a key, use a local Ollama model instead:
`SARV_AI_PROVIDER=ollama SARV_AI_BASE_URL=http://localhost:11434/v1
SARV_AI_MODEL=qwen3.5:9b`.

### Server settings (environment)

| Variable | Default | Meaning |
|---|---|---|
| `SARV_PORT`, `SARV_HOST` | `8787`, `127.0.0.1` | Where it listens. Put it behind a TLS proxy (Caddy or nginx). |
| `SARV_DATA` | `app/server/data` | Accounts, invites, sessions and quotas (one JSON file, mode 600). |
| `SARV_AI_PROVIDER` | `anthropic` | Any provider in `src/ai-providers.ts`. |
| `SARV_AI_KEY`, `SARV_AI_MODEL`, `SARV_AI_BASE_URL` | none | The owner's key and model. The key stays on the server. |
| `SARV_MODEL_FILE` | none | The speech model (Shenava Koochik fp16, 230 MB), served at `/models/koochik.onnx` with resumable downloads. Dictation needs it: the app never fetches from Hugging Face or any other third party. The app checks the file's size and SHA-256. |
| `SARV_SITE_ORIGINS` | none | The site's public address (`https://…`) when the proxy rewrites the Host header (nginx without `proxy_set_header Host $host;`). |
| `SARV_TRUST_PROXY` | off | Set to `1` behind a proxy that sets `X-Forwarded-For`, so sign-in limits apply per client as well as per username. |
| `SARV_SECURE_COOKIE` | off | Set to `1` behind HTTPS. |
| `SARV_ORIGINS` | none | Extra allowed origins, comma-separated. |

The old `VIRA_` names (from when Sarv was called Vira) still work for now; a `SARV_` setting wins when both are set.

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

## The website on GitHub Pages

```bash
npm run build:web
```

This builds a static copy of the app into `app/web`: plain files, no server,
no sign-in. Every link in it is relative, so it works under any path (for
example `https://<user>.github.io/sarv/`). It has a landing page
(`index.html`), the editor (`write.html`) and a privacy page
(`privacy.html`).

- **Works without a server:** everything that runs on the device: the
  checker, fixing sure typos as you type, ezafe and tanvin suggestions,
  English in Latin script, documents in browser storage, export, backup and
  restore, and dictation. Unlike the server build, the speech model is
  downloaded straight from Hugging Face (pinned revision, size and SHA-256
  checked).
- **AI with the visitor's own key:** rewriting and translation call the
  chosen provider directly from the browser (`src/ai-providers.ts`). The key
  stays in the browser. There is no owner key anywhere: not in the bundle,
  not in an Actions secret, not in the repo. The poetic tone also sends a
  few key words (not the text) to api.ganjoor.net, if that option is on.
- **Needs the server build instead:** AI on the owner's shared key,
  accounts and invites, regions and daily allowances.

### Try it locally under a subpath

```bash
npm run build:web
mkdir -p /tmp/pages && ln -sfn "$PWD/app/web" /tmp/pages/sarv
python3 -m http.server 8000 --directory /tmp/pages
```

Open http://localhost:8000/sarv/.

### Publishing

The site goes in the `sarv/` folder of the `baaqcheh` organization's own
`baaqcheh.github.io` repository, at https://baaqcheh.github.io/sarv/. The
root of that repository is the baaqcheh home page, which runs no scripts.
The source lives at https://github.com/baaqcheh/sarv. Every page on one
`github.io` host shares browser storage, so a site under a personal page
would let that page's scripts read Sarv's documents and kept keys; keep
anything else on baaqcheh.github.io free of scripts you don't control.

```bash
npm run build:baaqcheh
npm run deploy:web -- baaqcheh/baaqcheh.github.io sarv
```

`build:baaqcheh` is `build:web` with baaqcheh's shared Claude Worker
(https://sarv-shared-ai.timeis.workers.dev, source in `worker/`) switched
on; a plain `build:web` leaves shared mode out, which is right for any other
copy of the site, since the Worker only answers baaqcheh.github.io.
The script replaces only the `sarv/` folder of that repository with the new
build and pushes one commit to `main`; the home page is left alone. In that repository, Settings →
Pages → Source is **Deploy from a branch**, `main`, `/ (root)`.

Sarv is GPL-3.0, so whoever publishes the site must also offer its
corresponding source (`npm run package:source`); `source.txt` on the site
says where.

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
on the sign-in screen; the default is `SARV_SERVER` at build time
(`http://localhost:8787`).

- **iOS:** builds for the simulator (`xcodebuild … CODE_SIGNING_ALLOWED=NO`).
  It has the microphone usage text and a rule that allows only local network
  addresses over plain HTTP.
- **Android:** the project is generated with the microphone permission, but it
  has not been built here (no Android SDK).
- **In both apps:** exports go to the system share sheet. Saving a PDF is
  only on the website, because the app views have no print dialog; the
  preview pane still shows the pages.
- **Not set up:** no signing, bundle IDs or store listings. Shipping in the App
  Store waits for the GPL decision in `docs/web-platform-plan.md`.

## Tests

```bash
npm run test:app
```

This builds the app and runs 8 server tests: what is public, invites,
cookies and tokens, no AI for accounts in Iran, quotas, the kill switch,
region blocking, other sites' requests, and sign-in limits.
