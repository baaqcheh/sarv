# Barg privacy policy

Last updated: 22 October 2026 · Extension version 0.1.0

Barg is a writing assistant for spelling, grammar, rewrites and translation.

## Spelling and grammar stay on your device

Barg reads text in supported editable fields to show writing suggestions. English and Persian spelling and grammar checks, language detection, and suggestion placement run inside the extension on your device, using bundled engines and dictionaries. Ordinary checks do not send your text, page URLs or browsing activity to Barg or another server.

The extension uses the current website's hostname for per-site controls. It does not collect browsing history or page contents for advertising or analytics. Password fields and recognizable account and payment fields are excluded from checking; you can also pause Barg globally or on a specific website.

## Optional AI actions use your chosen provider

When you explicitly request a rewrite, translation or AI context check, Barg sends the selected text, or the active field's text when there is no selection, and the requested instruction to the AI provider you chose in settings. Nothing is sent to an AI provider until you choose one and request an action.

**With your own API key** (OpenAI, Anthropic, Google Gemini, DeepSeek, OpenRouter, Groq, Mistral, Ollama or another OpenAI-compatible service), the extension sends the request directly from your browser to that provider's address, authenticated with your key. Barg stores the key only in this browser's local extension storage, separate from other settings and not readable by websites; it is not synced and is sent only to the provider you chose. Chrome asks for your permission before Barg first contacts a provider's address. With Ollama, requests stay on your own computer.

**With the local helper**, Barg passes the request to an optional helper that runs your installed, signed-in Claude Code or Codex CLI, which sends it to Anthropic or OpenAI using your own account. Requested AI output returns through the helper to the extension.

Text you choose to process with AI may contain personal information or private communications. Only request these actions for text you want to share with that provider. The provider's terms, privacy policy, account settings and usage limits apply. Barg does not operate an AI proxy or receive these AI requests on its own servers. The local AI helper installer currently supports macOS.

With the helper, sign-in takes place through the provider's official software; the extension does not request, copy or store that software's password or login tokens. Some free AI models are offered by providers that may log or train on requests: check your provider's policy before sending private text.

## What is stored locally

Barg stores extension preferences, appearance, language settings, API keys you enter, personal dictionary words, saved rewrite prompts and paused website hostnames in the browser's local extension storage. These settings are not synced to a Barg account or server. Custom prompts and dictionary entries contain whatever you choose to save.

Active checks, suggestion fragments, requested AI previews and undo information are kept temporarily in memory while the extension is being used. Barg does not save a document history or a database of your drafts. The AI helper uses temporary working directories and requests ephemeral CLI sessions; provider-side handling is governed by the provider.

## No tracking

Barg includes no analytics trackers, telemetry or automatic crash-report uploads. It does not sell user data, share it for advertising, or use it for credit or lending decisions. User data is used only to provide the writing features you use or request. Barg's use of user data complies with the Chrome Web Store User Data Policy, including its Limited Use requirements.

## Your choices and deletion

You can disable checking globally or per website, change language preferences, and remove personal words and saved prompts in the extension settings. You can remove local extension data through your browser or by uninstalling Barg. The optional helper and official AI CLIs are separate programs; removing the extension does not uninstall them or remove their own configuration or provider-managed account data. Manage or revoke provider access through your provider's software and account settings.

## Changes

This policy describes the current extension. If data handling changes, the policy and relevant in-product disclosures will be updated before the changed handling is introduced.
