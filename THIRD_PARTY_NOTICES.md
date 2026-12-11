# Third-party software and data

Sarv is a fork of [grammai](https://github.com/zilvestro/grammai) by zilvestro. Both the original grammai code and Sarv's changes are licensed under **GPL-3.0-only**. Third-party code and data keep their upstream licenses and attribution requirements. The extension ships the GPL text as `public/licenses/sarv-GPL-3.0.txt` and a summary of its bundled grammar engines as `public/licenses/sarv-grammar.txt`.

- **nspell:** Hunspell-compatible spelling engine used with the Persian dictionary, MIT. Notice: `public/licenses/nspell.txt`.
- **dictionary-fa 2.0.0 (Lilak Persian spelling dictionary):** Persian spelling, Apache-2.0. Shipped unmodified as `fa.aff` and `fa.dic`; the build copies its license to `dist/licenses/dictionary-fa.txt`.
- **Anthropic TypeScript SDK:** calls the Claude API when you choose Anthropic with your own key, Apache-2.0. Notice: `public/licenses/anthropic-sdk-APACHE-2.0.txt`.
- **LingoTweaker 0.2.8:** an independent Rust/WebAssembly port using LanguageTool-derived rules and data, LGPL-2.1-or-later. The engine (`lt.wasm`) and the Persian pack (`persian.pack.gz`) are shipped unmodified as separate files. Engine source commit: `819dc354224c9087ff486708adfd413ecb45f466`; Persian pack upstream commit: `622328535865050c077ccb64cabb5fad77038bc4`, both in [fiduswriter/LingoTweaker](https://github.com/fiduswriter/LingoTweaker).
- **tinyfix-fa context model (`tinyfix/`):** Sarv's own model for real words in the wrong place, trained in `tinyfix-fa/`. Its code and the run-time port in `src/wrong-word.ts` adapt [tinyfix-ar](https://github.com/y0u-0/tinyfix-ar) (MIT; notice: `public/licenses/tinyfix-ar-MIT.txt`). It was trained on Persian web text from HPLT 2.0, released under CC0 1.0. The model files in `tinyfix/` are licensed under **CC BY-NC 4.0** (non-commercial; notice: `public/licenses/tinyfix-fa-model-CC-BY-NC-4.0.txt`); the code that trains and runs it is GPL-3.0-only.
- **CMUdict** (commit `74790861f652b15e4ac49015a90074ad62a27690`): English pronunciations spelled in Persian letters for `tinyfix/english.tsv`, BSD 2-Clause. Notice: `public/licenses/cmudict-BSD-2-Clause.txt`.
- **Persian rule data:** LanguageTool's Persian rules, LGPL-2.1-or-later. Complete attributions are retained in `public/licenses/lingotweaker-THIRD_PARTY_NOTICES.md`.

`npm ci` installs the exact dependency tree recorded in `package-lock.json`, including development-only test/build tooling. React and Draft.js are used for editor regression tests and are not bundled into the extension runtime.

A source release should include the pinned upstream LingoTweaker source archive alongside Sarv's source and build instructions. Do not remove upstream notices when repackaging a release.

Project names in these notices identify their respective projects; Sarv is independent and is not endorsed by them.

## Sarv app (website, iOS, Android)

- **Tiptap 3 and ProseMirror:** the editor, MIT. **docx:** Word export, MIT.
  **linkifyjs, orderedmap, rope-sequence, w3c-keyname, is-buffer:** their
  dependencies, MIT. The build lists every library bundled into the app's
  scripts, with its licence text, in `licenses/app-libraries.txt`.
- **Capacitor 8:** the iOS and Android shells (`app/ios`, `app/android`), MIT.
- The app also ships the extension's checker, dictionaries, fonts, ONNX Runtime
  and speech model credits listed above.
