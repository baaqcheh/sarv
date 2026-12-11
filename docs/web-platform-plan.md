# Dast on the web: plan for a private test website, then apps

A password-protected website where invited testers, some inside Iran, write
Persian in a rich editor with Dast's suggestions, dictate, and export to
Markdown, Word (.docx) and PDF; testers outside Iran also get AI rewrite and
translation. Then the same core in the Chrome extension, an iOS app with a
keyboard, and Android. Word add-in: not now.

Researched November 2026: versions, prices, network conditions and sanctions
rules below were checked then and change quickly. This is not legal advice.

## Decisions

Made:

| | Decision |
|---|---|
| Testers | 5–20 invited, some inside Iran. |
| AI | Server proxy with the owner's key and a daily quota, for testers outside Iran only (see below). |
| Documents | Stay in the tester's browser; export and "export everything" backups. No server copy of anyone's writing. |
| Feedback | Opt-in suggestion statistics (rule, flagged words, accepted or dismissed; never the document) and a feedback button. |
| Word add-in | Deferred. |

Open, for the owner:

1. **AI for testers in Iran:** none at launch (recommended), or later a
   self-hosted open model, after a lawyer's answer (about €214 a month for a
   GPU server, plus setup).
2. **Personal capacity or through the university** (export-control office,
   IRB if it is research, university accounts and email).
3. **Logging and retention** (recommended: no document content ever, IPs kept
   a few days at most) and a kill switch to turn off Iran accounts within hours
   if the rules change.
4. **Licensing path for app stores** (see Licensing). Not needed for the
   website.

## Testers in Iran: what changes and why

- **US sanctions.** The rule that authorises internet communication tools for
  Iran (31 CFR § 560.540, formerly General License D-2; still in force on
  20 November 2026 and untouched by the August 2026 stays) names translation,
  collaboration and user authentication, and OFAC counts productivity and
  publishing software in. The editor, checker, dictation, export and login fit
  it well. **AI-generated rewriting is not addressed anywhere**; treating it as
  covered is an inference for a lawyer to confirm.
- **AI providers.** Anthropic's terms (Supported Regions Policy, November
  2026) forbid use by anyone physically in an unsupported region, Iran
  included, even through a customer's service. A proxy does not change that,
  and a violation could suspend the key for every tester. OpenAI, Google,
  Mistral and others have similar terms. So Iran accounts get no AI from any
  commercial API.
- **Reachability.** Since October 2026 Iran has throttled Cloudflare heavily
  (uploads under 0.1 Mbps) and blocked or slowed many international hosting
  ranges; most Iranian users rely on VPNs (about three quarters). No host is
  guaranteed, so the plan uses a plain European server with no dependence on
  Cloudflare, Hugging Face or any third-party CDN, and a real pilot with
  testers in Iran decides.
- **Testers' safety.** Hold as little as possible about them: pseudonymous
  usernames, no real names in the database, no document content, short IP
  retention, "where are you" attestations kept offline, and tell them what is
  stored. Their own exposure under Iranian law is theirs to judge; say so.
- **Rules for the beta:** keep it free; no payments, gifts, contracted QA or
  code from testers in Iran (that could be importing services); screen
  invitees against the OFAC SDN list; get a statement that they are not acting
  for the Government of Iran (which includes state universities and state
  media).

## Turkey: testers there, and the server there

Researched 24 November 2026 (sources in the session notes; have a lawyer
confirm the legal points).

**Testers living in Turkey (including Iranians settled there): a good early
group.**

- Anthropic, OpenAI and Google all list Türkiye as supported. Anthropic's test
  is where the person is physically, not their nationality, so testers in
  Turkey can have AI rewriting and translation.
- US sanctions turn on being "located in" or "ordinarily resident in" Iran,
  which OFAC does not define for software. An Iranian living in Turkey with a
  residence permit is generally not an Iran case. A visitor from Iran is a
  grey zone: give that tester no AI and put the question to the lawyer.
- The region flag follows where the tester lives and says they are
  (`iran` / `outside`), not their IP. People in Turkey often use VPNs, and
  people in Iran often exit through Turkish servers, so a Turkish IP proves
  nothing. Still screen every invitee against the SDN list.
- Turkey blocks sites and VPNs on a large scale (about 1.5 million domains by
  the end of 2025) and throttled social media in Istanbul during the March and
  September 2025 protests. That targeted named platforms, not small sites.
  Self-hosted assets and resumable downloads help here too.
- Reaching testers in Iran has been fragile all year (an 88-day shutdown
  ending in late May 2026, then allowlists and unstable connections). Starting
  the pilot with testers in Turkey and outside Iran, and adding Iran once the
  reachability spike passes, lowers the risk.

**The server in Turkey: not as the main host.**

- **Latency:** measured from Tehran datacenters (not homes or phones), Istanbul
  was faster on five or six of nine networks (about 44–58 ms against 69–81 ms
  for Germany) and no faster on the rest. Both were reachable on 24 November.
  For an editor that downloads its model once, this gain hardly matters.
- **Visitor logs:** Turkish law (Law 5651) makes hosting providers keep
  visitor traffic records (IP, time, URL, ports) for one to two years and hand
  them over on request. That breaks the promise to keep IPs only a few days.
- **Government powers:** since July 2026 the Cybersecurity Presidency can order
  hosting providers to act within two hours, and Turkish data-protection law
  (KVKK) adds paperwork for sending data abroad, such as to the AI provider.
- **Sanctions:** where the server sits does not change the US sanctions
  analysis. Those rules bind the owner wherever the server is.
- **Next step:** add one cheap Istanbul server next to the EU server in the
  reachability spike, and switch only if testers on home and mobile connections
  see a clear gain.

**Host terms matter more than the country.** Hetzner's terms for US customers
(section 19) forbid serving countries under US embargo, so as written they rule
Hetzner out for Iran accounts. Before buying, choose a provider whose terms allow
services authorised by § 560.540, or get the provider's written OK, and check
the same for any Istanbul provider.

## Recommended stack

| Part | Choice | Why |
|---|---|---|
| Server | One VPS in the EU (Germany, Finland or France) from a provider whose terms allow serving Iran under § 560.540 (Hetzner's US-customer terms do not; check OVH and others), a new neutral `.com` from a mainstream registrar | Not behind Cloudflare by default; Cloudflare's proxy can be switched on per pilot results. Plain IPv4, TLS 1.2/1.3, HTTP/1.1 and 2. A static status page elsewhere (GitHub Pages). About €5–15 a month. |
| Login | Single-use invite code from the owner, then username and password (argon2id), optional authenticator-app code (TOTP); resets by the owner | No email or SMS, which are unreliable in and out of Iran. Each account carries a region (`iran` / `outside`), set by the owner from the tester's attestation. |
| AI proxy | `/api/ai` on the same server: checks the session, the region and a daily quota, forwards with the owner's key, streams back, never logs text | Refuses every AI route for Iran accounts or Iranian IP addresses (a local GeoIP database), and the editor hides those features. A capped provider workspace as backstop. |
| Editor | Tiptap 3 on ProseMirror, MIT packages only | Underlines drawn without changing the text, moving with edits; RTL and auto direction per paragraph; Markdown. Avoid Tiptap's paid packages (licence conflict). |
| Checker | Dast's existing worker (LingoTweaker WASM, Hunspell dictionary, Dast's Persian rules) | Already platform-free; runs in the browser. |
| Dictation | Dast's on-device models, served from the same server: Koochik (230 MB) and the smaller Rizeh (59 MB, a few more errors) | Split into 2–5 MB pieces with a fingerprint list, resumable on slow connections, stored in the browser; never fetched from Hugging Face. Optional download. |
| Assets | Everything self-hosted: fonts, scripts, WASM | No Google Fonts, analytics, captchas or third-party CDNs. |
| Export | .docx with the `docx` library (RTL paragraphs, per-script runs); Markdown with prosemirror-markdown; PDF with the browser's print | Tested: browser-side PDF libraries break Persian letter joining; print keeps it. |
| Import | Paste (with clean-up of Word/Docs HTML), .docx via mammoth (direction restored after), .md, .txt | All in the browser. |

## Phases

### 0. Separate the core (about 2–3 days)

Most of Dast is already free of extension code: the checker, Persian rules,
register logic, AI prompts and providers, rewrite and translation panes,
dictation features and decoder, i18n. Make the split explicit into `core/`,
`extension/` and `web/`, with one adapter per platform (settings, storage, AI
transport, microphone). The extension keeps passing its tests.

### 1. Spikes with pass/fail (about 4–5 days)

1. **Reachability from Iran (first).** A bare page, a login form and a 50 MB
   download in 5 MB pieces on the new server. Two or three testers in Iran try
   it on a home line (TCI) and mobile (MCI or Irancell), with the server direct
   and then through Cloudflare, plus a second small server in Istanbul for
   comparison, and run an OONI test on the domain. Pass: loads
   and downloads complete without a VPN, or with the VPN they already use.
2. **Persian typing in the editor.** Underlines on mixed Persian and English
   with half-spaces, lists and headings. Pass: offsets map correctly; typing,
   half-space, IME composition (Gboard Persian, Samsung, iOS Persian), undo and
   paste behave; underlines follow edits.
3. **Exports.** One sample document to .docx, .md and PDF. Pass: .docx opens
   correctly in Word and Google Docs; .md keeps half-spaces; PDF keeps shaping
   and embeds the font.
4. **Login and regions.** Invite, password, optional TOTP, region flag; the AI
   route refuses an Iran account and an Iranian IP.

### 2. The editor (about 2–3 weeks)

- A Grammarly-like page: documents on the side, the editor in the middle,
  Dast's suggestion panel beside it (cards, accept/dismiss; rewrite, translate
  and the poetic tone for testers outside Iran), word count and register.
- The suggestion panel is plain web UI over the core, reusable by the Chrome
  side panel and future app screens.
- Dictation with model choice (full or small) and resumable download.
- Typeface and theme settings, personal dictionary, register setting.
- Import and export; "export everything" backup, with a reminder.
- Owner page: invite codes, accounts, regions, quotas, kill switch.
- A "Source" link behind the login (see Licensing).
- Tests: the existing suites plus browser tests for the editor, exports,
  login, regions and the proxy.

### 3. The pilot (ongoing)

- Short welcome page: what is tested, what is stored, the consent for
  statistics, how to give feedback, and that feedback is voluntary.
- Weekly look at the statistics (rules most dismissed, most accepted, AI use);
  fix and redeploy; a version label so feedback names the build.
- Re-check OFAC's recent actions and the § 560.540 history at launch and
  monthly.

### 4. Beyond the website (later, one at a time)

| Platform | Approach | Notes |
|---|---|---|
| Chrome extension | Move onto the shared core | Chrome Web Store accepts GPL. |
| iOS app | Wrap the web editor in a native shell (Capacitor or a WKWebView app); speech through Apple's on-device format of the same model | Blocked on the licensing decision. Installable web app on the home screen first, at no cost. |
| iOS keyboard | Inside the iOS app; checks as you type; dictation through the main app (keyboards have no microphone and ~30–60 MB of memory) | Apple's rule that keyboards must not open other apps is a review risk to test early. |
| Android app and keyboard | Same web editor in a shell; the keyboard can record and run the small speech model itself | Google Play accepts GPL. |
| Word, Google Docs | Not now | |

App stores and testers in Iran: Apple and Google restrict their stores in
Iran; Iranian users typically install through other means. Decide this when
the apps come; it does not affect the website.

## Licensing

- Dast is a GPL-3.0 fork of grammai. About 37% of today's code lines are still
  grammai's (two authors: zilvestro and miliesi), mostly the extension overlay
  and engine glue. The Persian rules, dictation, AI providers and translations
  are Dast's own.
- **Website:** serving the JavaScript to outside testers counts as
  distribution, even in a private test. Testers must be able to get the source
  (a "Source" link behind the login, with the exact build) and cannot be bound
  not to share the code. Code that runs only on the server (the AI proxy) need
  not be released.
- **App Store:** shipping GPL code there is disputed (the FSF objects; Apple
  removed GPL apps in 2010–2011). Options: ask zilvestro and miliesi for an
  App Store exception or a relicence (grammai@zaapp.io); rewrite the ~400
  grammai-derived lines the new products need; or stay GPL with iOS uncertain.
- LingoTweaker (the checker engine) is LGPL-2.1-or-later in every case: keep it
  a separate, replaceable file with its source offered.
- Before any outside release: add the speech models, ONNX Runtime and fonts to
  the third-party notices.

## Questions for a sanctions (OFAC) lawyer

1. Is AI rewriting, and AI translation, "incident to the exchange of
   communications" under § 560.540, by analogy to productivity software and
   "automated translation"? Is asking OFAC for guidance worthwhile?
2. Does an invite-only free beta count as "publicly available at no cost"?
   What screening gives no "reason to know" for state university staff?
3. Is tester feedback, bug reports or Persian-language corrections an import
   of services, or a personal communication?
4. The export status of the GPL WASM bundle and the speech models (EAR99,
   5D992.c, or published). Are open data, fonts or models possibly made in Iran
   an import problem?
5. Exposure if a feature turns out not to be covered; exposure under the
   contracts with the AI provider, the VPS host and Cloudflare.
6. The owner's own status (citizenship, university affiliation), what to keep
   on file, and how to wind down if § 560.540 is suspended.
7. Iranian nationals in Turkey: does a residence permit settle it, and what
   about visitors from Iran? Can they have the AI features?

## Risks

| Risk | Mitigation |
|---|---|
| The site is slow or blocked in Iran | Pilot first; plain EU server; Cloudflare switchable; status page elsewhere; most testers already use VPNs |
| Rules change (stays, new designations) | Monthly re-check; kill switch; "export everything" backups for testers |
| A commercial AI provider suspends the key | No AI for Iran accounts; region flag plus GeoIP |
| Persian IME bugs with inline underlines | Spike 2 on real phones |
| Browser storage evicted (Safari after 7 days unused) | Backup reminders; export everything |
| Exposure of testers | Minimal data, pseudonyms, no content logs, offline attestations |

## What the owner sets up

1. A VPS in the EU whose terms allow the Iran use, and a neutral `.com` domain
   (about €5–15 a month); for the spike only, a small Istanbul server.
2. An AI key (Anthropic or OpenAI) in a dedicated workspace with a monthly
   spend limit.
3. The tester list: pseudonymous usernames, region, SDN screening, signed
   attestations kept offline.
4. A consultation with a sanctions lawyer, with the questions above.

Claude Code can do the rest: the core split, the editor, the server, login,
the proxy, the model mirror, tests and deployment scripts. Accounts, keys,
payments, legal advice and tester contact stay with you.
