# Plan for Barg (برگ), since renamed Sarv: the rename and an open website

> **Since renamed.** In December 2026 Barg became **Dast** (دست, "hand"), then **Sarv** (سرو, "cypress"). Its source is at https://github.com/baaqcheh/sarv and the website at https://baaqcheh.github.io/sarv/, inside the baaqcheh home page. The name and domain decisions below are kept as a record of this plan.

Plan of 9 December 2026. It builds on `docs/web-platform-plan.md` (the
invite-only pilot) and on the app in `app/`, which already has the editor,
checker, dictation, export, sign-in and an AI proxy with daily limits.

## Decisions

| | Decision | Why |
|---|---|---|
| Name | **BARG** in Latin letters, **برگ** in Persian. "Barg" in running English text. | برگ means a leaf, and also a sheet of paper (برگ کاغذ), which suits a writing tool. One quick search found no Persian writing app with this name, which proves little: the Chrome Web Store, Cafe Bazaar, the domain and a trademark search are still to check. |
| Domain | **barg.page** as the site, with **getbarg.com** redirecting to it. | Your decision of 9 December 2026. برگ also means a page, and browsers always open `.page` sites over HTTPS. Both were unregistered on 9 December 2026; you register them. |
| First platform | The website, before the extension, macOS or iOS apps. | One link anyone can open; the other platforms reuse the same core. |
| Who can use it | **Anyone, without an account**, for everything that runs on the device: the checker, sure fixes as you type, ezafe and tanvin cards, dictation, export. A **free account** (username and password, no email) raises the AI allowance. | On-device features cost nothing to serve, so there is no reason to hide them behind sign-up. |
| AI model | **Claude Haiku 5.5** (`claude-haiku-5-5`) for every AI request by default: rewrite, translate, tone. **Claude Sonnet 5.5** (`claude-sonnet-5-5`) only for a «بازنویسی دقیق‌تر» (deeper rewrite) button with a small allowance. | Haiku 5.5 costs $0.10 per million input tokens and $0.50 per million output tokens; Sonnet 5.5 costs $2 / $10, about 20 times as much. Final choice after the comparison below. |
| AI limits | Without an account: **10 Haiku requests a day per browser**. With an account: **30 Haiku and 5 Sonnet a day**. Plus a **daily spending cap for the whole site** (default $5) and a monthly spend limit on the Anthropic workspace. | The site cap protects you even if someone gets around the per-user limits. |
| Abuse protection | A small proof-of-work puzzle that runs in the browser before sign-ups and anonymous AI requests (self-hosted, like ALTCHA), limits per browser and per IP address, a maximum text length, and the site cap. IP limits are counted in memory only, so no IP address is stored. | No Cloudflare or Google captcha: they are slow or blocked on some networks, and they add tracking. |
| Location | **None.** Every feature works the same everywhere; the site does not check where visitors are. | Your decision of 9 December 2026. |
| In-browser AI | Later, as an extra choice. Research first (phase 4). | Not needed for launch; Haiku covers the AI features. |

This plan replaces these rules of the pilot plan: invite-only access, a
region on each account, screening of invitees, and scripts served only after
sign-in.

### Cost estimate

Measured from today's prompts (`native/prompts.mjs`): the instructions are
about 300–500 tokens, and a paragraph of 150 Persian words is roughly
400–900 tokens each way. The figures use a conservative 3,000 tokens in and
1,500 out; real numbers will come from the API's reported usage.

| | Typical request | Largest request today | 100 people × 5 a day |
|---|---|---|---|
| Haiku 5.5 | about $0.001 | about $0.01 | about $0.50 a day |
| Sonnet 5.5 | about $0.02 | about $0.17 | not offered without an account |

The largest request is today's limits: 6,000 characters of text and up to
16,000 output tokens. Phase 1 lowers the output limit to a few times the
input, which brings the worst case close to the typical one.

At the default $5 daily cap, the site can serve about 4,700 typical Haiku
requests or about 240 typical Sonnet requests a day; beyond that, AI waits
until the next day. With 1,000 accounts each using their 5 Sonnet requests,
Sonnet alone would cost about $105 a day, so the cap matters. Each request
reserves its worst-case cost against the cap before it is sent and settles
to the real cost afterwards, so requests running at the same time cannot
overshoot it.

Prompt caching does not help at today's prompt size: the fixed part is far
below the minimum that can be cached.

### Comparing Haiku 5.5 and Sonnet 5.5 before launch

1. **Deciding evidence:** both rewrite and translate 30 paragraphs (formal,
   casual, mixed with English), and you or a native speaker rate them blind.
2. **Supporting only:** add an AI mode to `scripts/accuracy.ts` (it scores
   only the on-device checker today), then score both as correctors on the fixed accuracy test
   (`bench/accuracy/texts.txt`, 411 mistakes) with `scripts/accuracy.ts`.
   That answer key was drafted by AI, so it favours AI models until a native
   speaker has reviewed it, and it measures correction, not rewriting.
3. Cost: about $1–3 in total. It needs your key and your OK before it runs.

If Haiku is clearly worse at rewriting, Sonnet becomes the account default and
the anonymous allowance drops to fit the same daily cap.

## Phases

### 0. Rename to BARG (2–3 days)

The name is in about 125 files (src 28, app 27, tests 18, public 16,
scripts 11, docs 8, tinyfix-fa 7, bench 6, the root 7, and others). The current
ezafe and tanvin change is not committed yet; commit it first, so the rename is
its own change.

- Every user-facing name: the extension (manifest and `_locales`), the app,
  the website, help, options, the store listing, README and docs, the logo
  text, and the Persian UI (ویرا → برگ).
- Code names: the package name, `VIRA_*` environment variables (old names still
  read for one release), cookie and storage names, the `vira-*` CSS and DOM
  names (including the `vira-assistant` element), the AI helper
  (`vira-host`, `com.vira.helper`, `vira-helper.zip`; it must be reinstalled or
  keep a second name), and the app ID `app.vira.editor` (not in any store yet,
  so it can change freely).
- **Saved data moves over**, not lost: settings (`vira.settings`), documents
  (`vira.docs`, `vira.doc.*`), the extension's stored settings, the downloaded
  speech models (`vira-speech-v1` cache, 230 MB, so not downloaded again), the
  UI language, the app's token and server address (`vira.token`,
  `vira.server`), sessions (the `vira_session` cookie), and the server's
  account file (`vira.json`). Tests check each one.
- Websites that opted out with `data-vira="false"` stay opted out:
  `data-barg` is added, the old attribute still works.
- Packaging: release and source archive names, `SOURCE-MANIFEST` (with this
  repository as well as grammai), licence file names.
- Kept as they are: the extension's ID, git history, and grammai credits
  (GPL).
- The GitHub repository can be renamed to `barg` later; GitHub redirects the
  old address.
- New logo and icons: there are only text-logo options so far. A leaf mark is
  the obvious choice; I can draft options.

### 1. The open website (about 1–2 weeks)

- `/` is a short landing page (what Barg does, privacy in one paragraph, a
  «شروع نوشتن» button). `/write` opens the editor at once with no sign-in.
  Documents stay in the browser, as today.
- **Open sign-up**: no invite code needed, with proof-of-work and a per-IP
  limit on sign-ups. Invites become optional in the owner's tool; `disable`
  still works.
- **Location removed**: the account region, the AI block by region, the
  `region`, `block` and `unblock` commands, `invite iran`, and their tests
  come out of the server and the app. Pilot accounts keep working.
- Server: the allowances above, the daily cap with reservations, and limits
  per IP. Behind Caddy, the server must read the visitor's address from the
  proxy header (`VIRA_TRUST_PROXY`), or every visitor would share one limit. Anonymous usage is kept in memory or dropped daily, so the account
  file does not grow without end.
- Shared core: `transform()` in `src/ai-providers.ts` returns the token use, a
  model is chosen per request with a price table, and the server will not
  start AI without an explicitly set model. The extension keeps working.
- AI on the server: Haiku 5.5 at low effort for rewrite and translate, Sonnet
  5.5 for the deeper rewrite with Anthropic's automatic fallback when it
  refuses. Output limited to a few times the input. The allowance left is
  shown on the button.
- The owner's tool gains `cap`, `allowance anonymous|account`, `model`, and a
  daily usage line (requests and dollars, never text).
- A **new privacy page for the website** (the current one describes the
  extension, where people bring their own key): text sent to Anthropic and how
  long Anthropic keeps it, nothing logged on the server, the session cookie,
  IP addresses counted in memory only, feedback, and
  who runs the site and how to reach them. Also terms, open-source licences and a
  "Source" link (GPL), and a feedback form that stores text only when the
  person sends it.
- Tests: the current server tests plus anonymous use, allowances, the cap,
  proof-of-work, and a browser run of the full editor without an
  account.

### 2. Launch (2–3 days once the server exists)

- EU server behind Caddy (automatic HTTPS), the domain, a status page on
  GitHub Pages, backups of the account file, a deploy script.
- Soft launch to the pilot testers, then a public link.
- Weekly: allowance use, money spent, feedback. (Card statistics need opt-in
  collection that does not exist yet; a later addition.)

### 3. After launch

The Chrome extension under the new name, then the iOS app and keyboard (still
waiting on the GPL question in the pilot plan), macOS.

### 4. Research: AI that runs in the browser (about 2 weeks, later)

The question is whether a model small enough to download (about 1–2 GB at
most, run with WebGPU) can rewrite Persian well enough to offer as a free,
private, unlimited choice.

- List the candidate small open models and their licences (some strong
  multilingual models forbid commercial use), and Persian fine-tunes.
- Run each in the browser with WebLLM or Transformers.js on a normal laptop
  and a phone: download size, load time, words per second.
- Score them the same way as Haiku and Sonnet: the accuracy test and the
  30 rated rewrites.
- Decide: an "on-device AI" option, a fine-tune of our own, or wait for better
  models.

## What I need from you

1. **The name:** BARG / برگ as above. (I read "bag" as a dictation slip for
   "barg".)
2. **Domain and server:** I can't sign up for these for you. Checked on
   9 December 2026:
   - **Chosen: `barg.page` plus `getbarg.com`.** Please register both
     (about $10–15 a year each) and turn on auto-renewal. `getbarg.com` will
     redirect to `barg.page`. Since `.page` requires HTTPS, the site works
     only once Caddy has its certificate (phase 2).
   - Also free but not chosen: `barg.work` (cheap ending often used for
     spam), `barg.cc`.
   - Taken: `barg.com`, `barg.app` (on a resale marketplace), `barg.ai`,
     `barg.io`, `barg.co`, `barg.dev`, `barg.net`, `barg.org`.
   - Server: a VPS in the EU with 2 vCPU and 4 GB of memory is plenty (static
     files, the 230 MB speech model, the AI proxy). OVHcloud is about $10 a
     month for that size; Hetzner raised prices in June 2026 and is limiting
     new customers; DigitalOcean is about $24. Check the price and included
     traffic before buying, since each dictation user downloads 230 MB once.
3. **Anthropic key:** a Claude Console workspace for Barg with a monthly spend
   limit, and its key set on the server. The key never goes into the code or
   this chat.
4. **The daily cap** (default $5) and the allowances (30 Haiku + 5 Sonnet
   with an account; 10 without).
5. **OK to spend about $1–3** comparing Haiku and Sonnet, with that key.
6. **Personal or university:** do you run it yourself or through the
   university? That decides who is named on the privacy and terms pages.
7. **OK to commit** the ezafe and tanvin work before the rename starts.
