# How text moves through Vira

## Ordinary spelling and grammar

A supported editable field is read by the content script. The extension sends a bounded excerpt through its internal messaging system for local checking. English is checked in the background worker; Persian is checked by the bundled engine and dictionary in a dedicated worker inside an offscreen document. Suggestions return to the matching editor session.

No Vira service, external grammar endpoint or AI request is involved. The extension does not save draft history. Transient suggestions, previews and undo state live in memory and are checked against the editor version before use.

## Stored preferences

Browser-local extension storage holds appearance, language preferences, enabled categories, personal dictionary words, saved rewrite prompts and paused website hostnames. These values are not synced to a Vira account or server.

## Explicit AI actions

A rewrite, translation or AI context request passes the selected passage, or the active field without a selection, and its instruction to the local helper. The chosen official CLI communicates with its provider using the user's account. Provider terms, privacy controls and usage limits apply.

The extension does not copy provider passwords, API keys or login tokens. A detected CLI only confirms local availability; a successful action verifies sign-in and model access.

