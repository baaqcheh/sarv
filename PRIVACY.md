# Vira privacy policy

Last updated: 22 October 2026 · Extension version 0.1.0

Vira is a writing assistant for spelling, grammar, rewrites and translation.

## Spelling and grammar stay on your device

Vira reads text in supported editable fields to show writing suggestions. English and Persian spelling and grammar checks, language detection, and suggestion placement run inside the extension on your device, using bundled engines and dictionaries. Ordinary checks do not send your text, page URLs or browsing activity to Vira or another server.

The extension uses the current website's hostname for per-site controls. It does not collect browsing history or page contents for advertising or analytics. Password fields and recognizable account and payment fields are excluded from checking; you can also pause Vira globally or on a specific website.

## Optional AI actions use your chosen provider

When you explicitly request a rewrite, translation or AI context check, Vira passes the selected text, or the active field's text when there is no selection, and the requested instruction to an optional local helper. That helper runs your installed, signed-in Claude Code or Codex CLI, which sends the request to Anthropic or OpenAI using your own account. Requested AI output returns through the helper to the extension.

Text you choose to process with AI may contain personal information or private communications. Only request these actions for text you want to share with that provider. The provider's terms, privacy policy, account settings and usage limits apply. Vira does not operate an AI proxy or receive these AI requests on its own servers. The local AI helper installer currently supports macOS.

Sign-in takes place through the provider's official software. The extension does not request, copy or store your provider password, API key or login tokens. Provider software manages its own account credentials and data separately.

## What is stored locally

Vira stores extension preferences, appearance, language settings, personal dictionary words, saved rewrite prompts and paused website hostnames in the browser's local extension storage. These settings are not synced to a Vira account or server. Custom prompts and dictionary entries contain whatever you choose to save.

Active checks, suggestion fragments, requested AI previews and undo information are kept temporarily in memory while the extension is being used. Vira does not save a document history or a database of your drafts. The AI helper uses temporary working directories and requests ephemeral CLI sessions; provider-side handling is governed by the provider.

## No tracking

Vira includes no analytics trackers, telemetry or automatic crash-report uploads. It does not sell user data, share it for advertising, or use it for credit or lending decisions. User data is used only to provide the writing features you use or request. Vira's use of user data complies with the Chrome Web Store User Data Policy, including its Limited Use requirements.

## Your choices and deletion

You can disable checking globally or per website, change language preferences, and remove personal words and saved prompts in the extension settings. You can remove local extension data through your browser or by uninstalling Vira. The optional helper and official AI CLIs are separate programs; removing the extension does not uninstall them or remove their own configuration or provider-managed account data. Manage or revoke provider access through your provider's software and account settings.

## Changes

This policy describes the current extension. If data handling changes, the policy and relevant in-product disclosures will be updated before the changed handling is introduced.
