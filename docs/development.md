# Development reference

Use Node.js 22 or newer. The project uses TypeScript, esbuild and Manifest V3, without a UI framework in the extension runtime.

```sh
npm ci
npm run typecheck
npm test
npm run test:native
npm run build
```

Load `dist` as an unpacked extension. `npm run demo` serves a writing room for testing, while the installed extension provides checking. The included extension-page writing room also works without a server.

## Layout

| Path                                        | Responsibility                                                            |
| ------------------------------------------- | ------------------------------------------------------------------------- |
| `src/content.ts`                            | Editor sessions, highlights, replacement, selection actions and inline UI |
| `src/editor-text.ts`                        | Editable text and DOM-range mapping                                       |
| `src/background.ts`                         | Message routing, Persian checking and AI requests                         |
| `src/lt-engine.ts`                          | Persian WASM loading and UTF-8 to UTF-16 adaptation                       |
| `src/lt-issues.ts`                          | Shared adaptation of engine matches to editor issues                      |
| `src/persian.ts`, `src/persian-spelling.ts` | Persian rules (Arabic letters, half-space) and Hunspell spelling          |
| `src/grammar-offscreen.ts`                  | Dedicated worker lifecycle for Persian                                    |
| `src/rewrite-ui.ts`                         | Shared rewrite and translation views                                      |
| `native/`                                   | Optional native helper and CLI requests                                   |
| `public/`                                   | Extension manifest, pages, icons and license notices                      |
| `scripts/`                                  | Build, installation and release tooling                                   |
| `tests/`                                    | Engine, transport, browser and editor regressions                         |

## Local checking

Vira checks Persian only. It uses an unmodified LingoTweaker 0.2.8 WebAssembly binary with LanguageTool-derived Persian rules, the Lilak Hunspell dictionary (dictionary-fa) through nspell, and Vira's own rules for Arabic ي/ك and missing half-spaces (ZWNJ). English words in Persian text, in Latin or Persian letters (`src/persian-loanwords.ts`), are left as written. The interface is Persian; tests switch on the hidden English locale with `useEnglishInterface` in `tests/ui-helpers.mjs`.

Persian rule compilation and dictionary loading run in a dedicated worker owned by an offscreen document, keeping the editor and extension UI responsive. After 60 seconds without a Persian request, the worker terminates to release WASM memory. Its next request initializes it again.

All engines and language resources ship inside the extension. No runtime code or dictionary is fetched from a CDN. The build verifies each pinned language pack checksum and extracts upstream license notices.

The old Java LanguageTool server files are retained for historical native compatibility. Current grammar checking does not use that server or its installer.

## Editing correctness

All browser/editor spans use UTF-16. The Persian engine's UTF-8 byte spans must be converted before applying edits. Replacements verify the exact original text and editor version; stale results must not change a new draft.

Detected Draft.js editors receive edits through controlled paste/deletion handlers rather than direct DOM mutation. This avoids divergent DOM and editor state after translation. Keep typing, Backspace, select-all/delete and undo checks when changing this path.

## Optional AI helper

Chrome Native Messaging connects the extension to the local helper. The installer discovers official CLIs and registers the installed extension's specific origin. Text is passed through stdin, never interpolated into a shell command. The helper uses a temporary working directory, disables tools and user customizations for editing requests, and removes temporary files afterwards.

See [AI setup](ai-setup.md) for installation and [Privacy](privacy.md) for the data flow.

## Browser checks

Browser tests use temporary profiles. Set `VIRA_BROWSER=helium` to use an installed macOS Helium app; otherwise the scripts use Playwright Chromium.

```sh
npm run test:e2e
npm run test:editors
VIRA_BROWSER=helium npm run test:experience
VIRA_BROWSER=helium npm run test:draft
VIRA_BROWSER=helium npm run test:ux
VIRA_BROWSER=helium npm run test:onboarding
VIRA_BROWSER=helium npm run test:zero-install
```

`test:experience` uses an explicit deterministic CLI fixture to check the editing workflow. `test:zero-install` disables network access and native messaging while checking both languages. `test:rewrite`, `test:languages` and `test:ai` use installed, signed-in AI CLIs with synthetic text and consume normal provider usage.

To test an extracted Store package instead of `dist`:

```sh
VIRA_EXTENSION_PATH=/absolute/path/to/extracted/package VIRA_BROWSER=helium npm run test:zero-install
```
