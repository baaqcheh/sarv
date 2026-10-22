# Third-party software and data

Vira is a fork of [grammai](https://github.com/zilvestro/grammai) by zilvestro. Both the original grammai code and Vira's changes are licensed under **GPL-3.0-only**. Third-party code and data keep their upstream licenses and attribution requirements.

- **Harper 2.13.0:** English WebAssembly grammar engine, Apache-2.0. Notices: `public/licenses/harper-*`.
- **nspell and English Hunspell/SCOWL dictionaries:** spelling checks and vocabulary, under their respective included licenses. Notices: `public/licenses/nspell.txt`, `dictionary-en.txt`, and `dictionary-en-gb.txt`.
- **dictionary-fa 2.0.0 (Lilak Persian spelling dictionary):** Persian spelling, Apache-2.0. Shipped unmodified as `fa.aff` and `fa.dic`; the build copies its license to `dist/licenses/dictionary-fa.txt`.
- **Anthropic TypeScript SDK:** calls the Claude API when you choose Anthropic with your own key, Apache-2.0. Notice: `public/licenses/anthropic-sdk-APACHE-2.0.txt`.
- **LingoTweaker 0.2.8:** an independent Rust/WebAssembly port using LanguageTool-derived rules and data, LGPL-2.1-or-later. The engine (`lt.wasm`) and the Persian pack (`persian.pack.gz`) are shipped unmodified as separate files. Engine source commit: `819dc354224c9087ff486708adfd413ecb45f466`; Persian pack upstream commit: `622328535865050c077ccb64cabb5fad77038bc4`, both in [fiduswriter/LingoTweaker](https://github.com/fiduswriter/LingoTweaker).
- **Persian rule data:** LanguageTool's Persian rules, LGPL-2.1-or-later. Complete attributions are retained in `public/licenses/lingotweaker-THIRD_PARTY_NOTICES.md`.

`npm ci` installs the exact dependency tree recorded in `package-lock.json`, including development-only test/build tooling. React and Draft.js are used for editor regression tests and are not bundled into the extension runtime.

A source release should include the pinned upstream LingoTweaker source archive alongside Vira's source and build instructions. Do not remove upstream notices when repackaging a release.

Project names in these notices identify their respective projects; Vira is independent and is not endorsed by them.
