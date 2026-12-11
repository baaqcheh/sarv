<p align="center">
  <img src="public/brand/wordmark.png" width="120" height="146" alt="Sarv (سرو)" />
</p>
<h1 align="center">Sarv · سرو</h1>
<p align="center"><strong>Persian writing assistance. Free &amp; open source.</strong></p>
<p align="center">Offline Persian spelling and grammar, formal or colloquial, with English words in either alphabet, and Persian rewrites and translation through your own AI.</p>

Sarv is a Persian (فارسی) writing assistant for Chrome and Chromium browsers. It checks what you write, highlights issues in place, and lets you apply corrections without leaving the editor. Its interface is Persian and right-to-left. It is a fork of [grammai](https://github.com/zilvestro/grammai). Until December 2026 it was called Vira (ویرا), then Barg (برگ) and Dast (دست).

**The extension is free.** Persian spelling and grammar run on your device, without an account or extra software. Optional AI features use your own API key or your signed-in Claude Code or Codex CLI.

## What it does

- **Persian checking, offline.**
  - Spelling with the Lilak Persian dictionary plus Persian morphology, ranked by real Persian slips: «تهرن» → «تهران», «امرز» → «امروز», «کتاپ» → «کتاب».
  - Missing half-spaces (نیم‌فاصله): «میخواهم» → «می‌خواهم», «کتاب ها» → «کتاب‌ها», «بزرگ ترین» → «بزرگ‌ترین».
  - Joined words: «درمورد» → «در مورد», «براساس» → «بر اساس».
  - Arabic letters typed on an Arabic keyboard: «كتاب» → «کتاب», «خيلي» → «خیلی».
  - Punctuation: «?» → «؟».
- **Formal or colloquial (رسمی یا محاوره).** Choose **Persian writing style** in settings:
  - _Automatic_ follows each text: casual writing is left alone, and stray casual words in mostly formal writing are pointed out.
  - _Formal_ suggests the formal form: «نمیتونم» → «نمی‌توانم», «خونه» → «خانه», «بارون» → «باران».
  - _Colloquial_ accepts casual Persian and fixes only its spelling conventions: «نمیتونم» → «نمی‌تونم».
- **English words are fine, in either alphabet.** «من نمیتونم login شم» and «من نمیتونم لاگ‌این شم» are both accepted; Sarv only fixes the Persian. Common loanwords in Persian letters (اکانت، فایل، لینک، آپلود، دیپلوی…) take Persian endings as usual.
- **Rewrite in different tones** with your own AI: formal (رسمی و کتابی), colloquial (محاوره‌ای), more polite (مؤدبانه‌تر), official letter style (اداری), friendly, concise, simpler, more confident, rephrase, or fix mistakes. Rewrites keep English words as written.
- **Translate** English into Persian and back, following your formal/colloquial choice.
- **Right-to-left throughout.** Highlights line up with Persian text in text areas and rich editors, and half-space compounds count as one word.

## Installation

```sh
npm ci
npm run build
```

Use **Node.js 22 or newer**. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the generated `dist` directory. After rebuilding, reload the extension and the tabs where you use it.

The Persian checker takes a second or two to load the first time you write in Persian.

### Optional: connect your AI

Rewrites, English ⇄ Persian translation and AI context checks use an AI provider you choose. Two ways to connect:

- **Your own API key (any system).** Under **All settings → Bring your own AI**, pick OpenAI, Anthropic, Google Gemini, DeepSeek, OpenRouter, Groq, Mistral, Ollama or any OpenAI-compatible service, paste your key and press **Test AI connection** to load the model list. Requests go straight from your browser to that provider; Sarv has no server. The key is stored only in this browser. Free tiers such as OpenRouter's free models or Groq work, though open models are weaker at Persian than Claude or GPT.
- **Ollama on your computer (no key, nothing leaves your machine).** Start Ollama with `OLLAMA_ORIGINS=chrome-extension://*` so it accepts requests from extensions, then choose **Ollama** in settings and pick a model.
- **Claude Code or Codex CLI** through a one-time local helper (macOS). Open **All settings → Help & setup → Your AI**, or read [AI setup](docs/ai-setup.md).

## Keyboard

| Action                              | macOS             | Windows / Linux   |
| ----------------------------------- | ----------------- | ----------------- |
| Open / close the assistant          | `⌘ ⇧ Y`           | `Ctrl Shift Y`    |
| Open rewrite                        | `⌘ ⇧ K`           | `Ctrl Shift K`    |
| Translate selection or active field | `⌘ ⇧ L`           | `Ctrl Shift L`    |
| Next / previous correction          | `Alt ↓` / `Alt ↑` | `Alt ↓` / `Alt ↑` |
| Accept correction                   | `Alt Enter`       | `Alt Enter`       |
| Dismiss correction                  | `Alt Backspace`   | `Alt Backspace`   |
| Undo the last Sarv edit             | `Alt Z`           | `Alt Z`           |

## Privacy

Ordinary checks stay inside your browser. Sarv includes no analytics, telemetry or crash uploads. An explicit AI action sends the selected text, or the active field without a selection, to your chosen provider through its CLI. See the [privacy policy](PRIVACY.md) and [data flow](docs/privacy.md).

## Development

```sh
npm run typecheck
npm test
npm run test:zero-install   # real Chromium, offline
```

[Development](docs/development.md) describes the engines and the native helper; [Contributing](CONTRIBUTING.md) covers tests and bug reports.

## License

Sarv is licensed under **[GNU GPL version 3](LICENSE)** (`GPL-3.0-only`), like grammai, the project it is forked from. The tinyfix-fa model files (`public/tinyfix/`) are licensed separately under [CC BY-NC 4.0](public/licenses/tinyfix-fa-model-CC-BY-NC-4.0.txt): free for non-commercial use, commercial use needs permission. Bundled engines, dictionaries and other dependencies keep their upstream licenses. See [third-party notices](THIRD_PARTY_NOTICES.md).

Sarv is independent and is not affiliated with grammai, Grammarly, LanguageTool, Anthropic or OpenAI.
