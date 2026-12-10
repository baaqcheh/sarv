# Persian speech to text: findings and roadmap

What we measured, what did not help, and how dictation carries to the
website, iOS, Android and keyboards. November 2026.

## Where Barg is today

Barg's dictation runs **Shenava Koochik v1.0** (114M-parameter FastConformer,
CTC; Apache-2.0, fine-tuned from NVIDIA's CC BY 4.0 Persian FastConformer) on
the user's computer: a 230 MB fp16 ONNX model, downloaded once, run with ONNX
Runtime Web on WebGPU or WASM.

Our evaluation (`scripts/asr-bench.ts`): 300 clips of conversational Persian
from C1Tech/Persian-ASR-Benchmark, split into 150 for tuning and 150 held out.
The model's output is cached once, so decoders are compared on the same run.

| Model                       | Size   | Tuning clips WER / CER | Held-out WER / CER |
| --------------------------- | ------ | ---------------------- | ------------------ |
| Koochik v1.0 (in Barg)      | 230 MB | 17.4% / 5.4%           | 20.5% / 5.9%       |
| Rizeh v1.0 (32M, distilled) | 59 MB  | 19.5% / 6.5%           | 24.6% / 7.9%       |

- About a fifth of the counted errors are spacing conventions, not
  recognition: the references write «میشه», the model writes «می شه» (Barg
  joins it as «می‌شه»). With «می/نمی» and «ها» folded ("joined WER"),
  Koochik is 13.6% / 14.4%.
- The two halves differ by about 3 points: changes smaller than that need a
  larger, dictation-like test set before we believe them.

## What did not help

- **Beam search alone:** 17.39% → 17.30%. Not worth the cost.
- **Beam search with a Persian word trigram model** (30M words of HPLT 2.0
  Persian web text, CC0; `src/speech-decoder.ts`): every setting was neutral or
  worse (best 17.5% WER, CER 5.2%). Web text is formal; the speech is
  conversational, so the model's correct colloquial words («میاد»، «نظرتون»)
  looked unlikely and were pushed out. It did fix some rare names
  («پحمدی» → «پرمحمدی»).
- **Other models:** Koochik v1.5 has the same CTC head; the Lite version is
  less accurate. Nava (Whisper, 809M, MIT) is about one point better on C1Tech
  but seven times larger, too big for the browser.
- **Conversational text for the language model:** the CC0 YouTube and Filimo
  subtitle datasets come only as multi-gigabyte audio archives, and their audio
  comes from online video, so they are not safe to build a shipped model from.

## What would help

1. **In-domain data.** The model was trained on about 7,700 hours of public
   Persian; more of the same will not move it. What is missing is
   dictation-style speech and its corrected text. With explicit consent, Barg
   can collect the final text users keep after dictating (and, separately and
   opt-in, the audio) to fine-tune the model and to train a colloquial language
   model. Without consent, nothing leaves the device.
2. **Personal context.** Bias decoding toward the user's own dictionary and the
   words already in the field (names, terms). The beam search in
   `src/speech-decoder.ts` is the place; it needs a dictation test set with
   names to prove it.
3. **Readability that the benchmark does not count:** numbers as digits
   (inverse text normalisation, carefully: «نه» is "no" as often as "nine"),
   and half-spaces beyond «می» (ها، تر، ترین).
4. **Quantised builds:** int8 Koochik (about 115–175 MB) and int8 Rizeh (about
   30–50 MB) for phones. Score each on this benchmark before shipping.

## Platforms

| Platform               | Model                                                                                          | Runtime                                                                   | Notes                                                                                                                                                                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chrome extension (now) | Koochik fp16, 230 MB                                                                           | ONNX Runtime Web, WebGPU → WASM                                           | Downloaded on request, cached; ~2 s per 40 s of speech on a Mac GPU.                                                                                                                                                      |
| Website                | Koochik on desktop; Rizeh (59 MB) on phones and low-memory devices                             | Same code as the extension                                                | WebGPU is on in Safari 26 and Chrome; choose the tier by device memory; opt-in download.                                                                                                                                  |
| iOS app                | Koochik CoreML (published by the model's author); the iOS 15 streaming build for live captions | CoreML (compare ANE and CPU)                                              | Deliver the model as a background asset, not in the app binary.                                                                                                                                                           |
| iOS keyboard           | No speech model in the keyboard                                                                | Containing app records and transcribes; text returns through an App Group | Apple does not give keyboard extensions the microphone, and their memory limit (~30–60 MB) is too small anyway. App Review guideline 4.4.1 (keyboards must not launch other apps) is a risk to check early on TestFlight. |
| Android app            | Koochik int8 via sherpa-onnx or ONNX Runtime Mobile                                            | CPU with XNNPACK (NNAPI is deprecated)                                    | Ship the model as a Play asset pack (base module limit 200 MB).                                                                                                                                                           |
| Android keyboard (IME) | Rizeh int8 by default, Koochik on high-memory phones                                           | sherpa-onnx in the IME process                                            | Microphone is allowed; ask for it from an onboarding screen; record only while the keyboard is visible and the user holds the mic.                                                                                        |

**Share the logic, not the UI.** Audio features (`src/speech-features.ts`),
windowing at quiet moments, CTC decoding and the Persian clean-up
(`src/speech-tidy.ts`) are small and platform-free. Keep them as the reference
in TypeScript for the web and extension, and port them once to Swift and
Kotlin (or build them as a Rust/WASM core) with the same test clips, so every
platform writes the same text for the same speech. The Persian checker
(LingoTweaker WASM, Hunspell dictionary and Barg's rules) can follow the same
path.

## Reproduce

```bash
python3 bench/asr-clips.py                         # clips, model and sidecars
npx tsx scripts/asr-bench.ts --logits              # run the model on the clips once
npx tsx scripts/asr-bench.ts --split dev           # compare decoders
npx tsx scripts/asr-bench.ts --split test --decoder greedy
```

The clips, the model files and the language model counts live in
`bench/data/` and are not committed (the C1Tech dataset has no stated licence).
