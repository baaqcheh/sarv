<p align="center">
  <img src="public/brand/icon.png" width="80" height="80" alt="Vira logo" />
</p>
<h1 align="center">Vira · ویرا</h1>
<p align="center"><strong>English and Persian writing assistance. Free &amp; open source.</strong></p>
<p align="center">Offline English and Persian grammar and spelling checks, with rewrites and English ⇄ Persian translation through your own Claude Code or Codex account.</p>

Vira is a writing assistant for Chrome and Chromium browsers. It checks what you write, highlights issues in place, and lets you apply corrections without leaving the editor. It is a fork of [grammai](https://github.com/zilvestro/grammai), adapted for Persian (فارسی) and right-to-left writing.

**The extension is free.** English and Persian spelling and grammar run on your device, without an account or extra software. Optional AI features use your own signed-in Claude Code or Codex CLI.

## What it does

- **English, offline.** Harper grammar and Hunspell spelling, US or UK.
- **Persian, offline.**
  - Spelling with the Lilak Persian dictionary: «بازارر» → «بازار».
  - Arabic letters typed on an Arabic keyboard: «كتاب» → «کتاب», «خيلي» → «خیلی».
  - Missing half-spaces (نیم‌فاصله): «می خواهم» → «می‌خواهم», «کتاب ها» → «کتاب‌ها», «بزرگ ترین» → «بزرگ‌ترین».
  - Punctuation from LanguageTool's Persian rules: «?» → «؟».
  - Formal or casual Persian: choose **Persian writing style** in settings. Casual (محاوره) text is not marked as misspelled; in formal writing, colloquial words get formal suggestions: «می‌خوام» → «می‌خواهم», «خونه» → «خانه». Automatic follows each text and flags only stray casual words in mostly formal writing. AI translation into Persian follows the same choice.
- **Right-to-left aware.** Highlights line up with Persian text in RTL text areas and rich editors, and half-space compounds count as one word.
- **Detects the language automatically** by script, or you can pick English or فارسی in settings.
- **Rewrites and translation.** Improve, shorten or change the tone, or translate English ⇄ Persian with your own AI.
- **Bilingual interface.** Settings, popup, side panel and the in-page assistant are in English or Persian (RTL). Vira follows the browser language, or you can choose one in settings.

## Installation

```sh
npm ci
npm run build
```

Use **Node.js 22 or newer**. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the generated `dist` directory. After rebuilding, reload the extension and the tabs where you use it.

The Persian checker takes a second or two to load the first time you write in Persian.

### Optional: connect your AI

Rewrites, English ⇄ Persian translation and AI context checks use an AI provider you choose. Two ways to connect:

- **Your own API key (any system).** Under **All settings → Bring your own AI**, pick OpenAI, Anthropic, Google Gemini, DeepSeek, OpenRouter, Groq, Mistral, Ollama or any OpenAI-compatible service, paste your key and press **Test AI connection** to load the model list. Requests go straight from your browser to that provider; Vira has no server. The key is stored only in this browser. Free tiers such as OpenRouter's free models or Groq work, though open models are weaker at Persian than Claude or GPT.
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
| Undo the last Vira edit             | `Alt Z`           | `Alt Z`           |

## Privacy

Ordinary checks stay inside your browser. Vira includes no analytics, telemetry or crash uploads. An explicit AI action sends the selected text, or the active field without a selection, to your chosen provider through its CLI. See the [privacy policy](PRIVACY.md) and [data flow](docs/privacy.md).

## Development

```sh
npm run typecheck
npm test
npm run test:zero-install   # real Chromium, offline, English + Persian
```

[Development](docs/development.md) describes the engines and the native helper; [Contributing](CONTRIBUTING.md) covers tests and bug reports.

## License

Vira is licensed under **[GNU GPL version 3](LICENSE)** (`GPL-3.0-only`), like grammai, the project it is forked from. Bundled engines, dictionaries and other dependencies keep their upstream licenses. See [third-party notices](THIRD_PARTY_NOTICES.md).

Vira is independent and is not affiliated with grammai, Grammarly, LanguageTool, Anthropic or OpenAI.
