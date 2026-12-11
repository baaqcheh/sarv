# Sarv privacy policy

Last updated: 22 October 2026 · Extension version 0.1.0

Sarv is a writing assistant for spelling, grammar, rewrites and translation.

## Spelling and grammar stay on your device

Sarv reads text in supported editable fields to show writing suggestions. English and Persian spelling and grammar checks, language detection, and suggestion placement run inside the extension on your device, using bundled engines and dictionaries. Ordinary checks do not send your text, page URLs or browsing activity to Sarv or another server.

The extension uses the current website's hostname for per-site controls. It does not collect browsing history or page contents for advertising or analytics. Password fields and recognizable account and payment fields are excluded from checking; you can also pause Sarv globally or on a specific website.

## Optional AI actions use your chosen provider

When you explicitly request a rewrite, translation or AI context check, Sarv sends the selected text, or the active field's text when there is no selection, and the requested instruction to the AI provider you chose in settings. Nothing is sent to an AI provider until you choose one and request an action.

**With your own API key** (OpenAI, Anthropic, Google Gemini, DeepSeek, OpenRouter, Groq, Mistral, Ollama or another OpenAI-compatible service), the extension sends the request directly from your browser to that provider's address, authenticated with your key. Sarv stores the key only in this browser's local extension storage, separate from other settings and not readable by websites; it is not synced and is sent only to the provider you chose. Chrome asks for your permission before Sarv first contacts a provider's address. With Ollama, requests stay on your own computer.

**With the local helper**, Sarv passes the request to an optional helper that runs your installed, signed-in Claude Code or Codex CLI, which sends it to Anthropic or OpenAI using your own account. Requested AI output returns through the helper to the extension.

Text you choose to process with AI may contain personal information or private communications. Only request these actions for text you want to share with that provider. The provider's terms, privacy policy, account settings and usage limits apply. The Sarv extension does not operate an AI proxy or receive these AI requests on its own servers. The local AI helper installer currently supports macOS.

With the helper, sign-in takes place through the provider's official software; the extension does not request, copy or store that software's password or login tokens. Some free AI models are offered by providers that may log or train on requests: check your provider's policy before sending private text.

## The Sarv website's shared Claude

The Sarv website (https://baaqcheh.github.io/sarv/) is separate from the extension and may offer "Sarv's shared Claude" to visitors who have not added their own API key. In that mode, when a visitor requests a rewrite or translation, the selected text and the requested task (for example the tone or the target language) go to baaqcheh's server, a Cloudflare Worker, which sends them to Anthropic with baaqcheh's key and returns the reply. The Worker does not store or log the text or the reply; it keeps only the number of requests made that day, for everyone together, and, for each visitor, that day's count filed under a keyed hash (HMAC) of the visitor's IP address (an IPv6 address by its first 64 bits) made with a random key created for that day. The IP address itself is not stored; the day's key, hashes and counts are deleted the next day. The per-visitor count lets the Worker cap each visitor's daily share so that one visitor cannot use up the day for everyone. The country Cloudflare derives from the visitor's IP address is checked for a regional restriction and is not stored. Cloudflare and Anthropic process the request under their own terms. Adding your own key, or turning the shared mode off in the website's AI settings, keeps text off this path. While the shared mode is on, opening the website's AI settings asks the same server how many requests are left today; that request carries no text. The extension never uses this server.

## What is stored locally

Sarv stores extension preferences, appearance, language settings, API keys you enter, personal dictionary words, saved rewrite prompts and paused website hostnames in the browser's local extension storage. These settings are not synced to a Sarv account or server. Custom prompts and dictionary entries contain whatever you choose to save.

Active checks, suggestion fragments, requested AI previews and undo information are kept temporarily in memory while the extension is being used. Sarv does not save a document history or a database of your drafts. The AI helper uses temporary working directories and requests ephemeral CLI sessions; provider-side handling is governed by the provider.

## No tracking

Sarv includes no analytics trackers, telemetry or automatic crash-report uploads. It does not sell user data, share it for advertising, or use it for credit or lending decisions. User data is used only to provide the writing features you use or request. Sarv's use of user data complies with the Chrome Web Store User Data Policy, including its Limited Use requirements.

## Your choices and deletion

You can disable checking globally or per website, change language preferences, and remove personal words and saved prompts in the extension settings. You can remove local extension data through your browser or by uninstalling Sarv. The optional helper and official AI CLIs are separate programs; removing the extension does not uninstall them or remove their own configuration or provider-managed account data. Manage or revoke provider access through your provider's software and account settings.

## Changes

This policy describes the current extension. If data handling changes, the policy and relevant in-product disclosures will be updated before the changed handling is introduced.
