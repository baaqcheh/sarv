# Hugging Face datasets for Sarv: recommendations

Only datasets rated high or medium are listed, best first within each part. "Eval only" means the dataset can be used for local testing but must not ship, go into the public GPL repo, or train anything shipped. A dataset that serves more than one part is listed once, under its main part, with the other uses noted. Every download below needs your OK first, and gated datasets need you to accept their terms yourself.

## Part 1: Spelling, typos, tinyfix-fa

1. **Phazel/persian-wikipedia-spelling-corrections** (high)
   - **What it is:** real single-word fixes mined from Persian Wikipedia's edit history. Pairs come with confidence, error type and fix tier, and an edits config gives the before/after sentences. Hand-checked precision is 98.5% for the high-confidence pairs and 95% for `fix_tier=sure`.
   - **Next step:**
     - Build the fix-as-you-type "sure" list from rows with `non_word` + `sure` + `high` (about 10k pairs). Keep a pair only if Hunspell rejects the wrong form and accepts the right one. Some `sure` rows are context-dependent (ان→آن, ار→از) and must not be auto-fixed.
     - Use the leak-free test split (1,313 high-confidence pairs) as a benchmark for the suggester.
     - Use context-dependent edits with `p_spelling≥0.5` and `sonnet_label=spelling` (about 18.8k) as tinyfix-fa's first real-word-error test set. Deduplicate them against the HPLT shards first, because Wikipedia copies are likely in HPLT.
     - Use the disputed pairs as a do-not-flag list.
   - **Licence:** CC BY-SA 4.0, which can ship in the GPL-3 release with attribution and a BY-SA notice. Not gated.
   - **Size:** about 50 MB (157k pairs, 345k edits).

2. **liu-nlp/persian-blimp-single-error** (medium)
   - **What it is:** fawiki sentences where a script changed the verb's person or number.
   - **Next step:** keep only same-length pairs that differ in one token, then check that tinyfix-fa scores the agreeing verb higher. This gives a few thousand probes of context-dependent real-word errors.
   - **Licence:** none stated, so eval only. The data is noisy: only 49–82% of pairs differ in exactly one word.
   - **Size:** 28k pairs, 7 MB.

3. **divarofficial/real_estate_ads** (medium)
   - **What it is:** 1M real Divar ads with real typos (اپارتمان, همرا) and joined words. There are no gold corrections.
   - **Next step:** take a few thousand owner-written descriptions, strip names, hand-label a sample, then measure catch rate and joined-word and digit+unit handling. It can also feed a list of real misspellings.
   - **Licence:** ODbL. Check share-alike before shipping any derived list. Names and coordinates are present, so keep raw rows out of the repo.
   - **Size:** 341 MB parquet.

4. **vocabradar/wordfreq** (medium)
   - **What it is:** a 30k-word Persian frequency list from wordfreq, whose sources include OpenSubtitles and Twitter.
   - **Next step:** use it as a prior to rank candidates and to gate sure auto-fixes, and check its casual forms against the allowlist. Whether half-spaces (ZWNJ) survive in it is unverified.
   - **Licence:** the card says MIT, but the data is really CC BY-SA 4.0. It can ship in the GPL build with attribution.
   - **Size:** 137 KB.

5. **dadashzadeh/Collection-of-drug-names-in-Persian** (medium)
   - **What it is:** 4.9k drug names in Latin and Persian. About 73% of the name words are missing from dictionary-fa.
   - **Next step:** add the Persian names (only the name column) to a medical allowlist in `protected.txt`, and measure the effect with `bench/domains/medical.txt`. The Latin/Persian pairs also help Part 5.
   - **Licence:** MIT tag, but it looks scraped. Ship only the names, after a hand check.
   - **Size:** 1.6 MB.

6. **Msobhi/virgool_62k** (medium)
   - **What it is:** real blog posts in mixed register.
   - **Next step:** take a fixed sample of a few hundred posts with the identifier columns dropped, and measure flag and auto-fix rates in formal and casual modes. It probably overlaps HPLT, so check that before using it for tinyfix-fa.
   - **Licence:** scraped and has personal data, so eval only.
   - **Size:** 500 MB.

7. **pourmand1376/isna-news** (medium)
   - **What it is:** ISNA news from 2000 to 2022. Recent articles are edited text with correct half-spaces; early ones use Arabic ي/ك.
   - **Next step:** build a formal-news benchmark: strip half-spaces and ezafe from recent articles and score the restorers. Use the early articles to test ي/ك normalisation. It also helps Parts 2 and 3.
   - **Licence:** copyrighted news, so eval and statistics only.
   - **Size:** 3.6 GB. Sample by date rather than downloading it all.

## Part 2: Casual and formal register

1. **Dadmatech/informal2formal** (high)
   - **What it is:** `verbs.csv`, full casual→formal verb conjugation tables (میومدین→می‌آمدید), with correct half-spaces on the formal side.
   - **Next step:** after a hand check and removing identity pairs, merge it into the casual→formal lexicon and the casual allowlist.
   - **Do not:** load `assets.pkl` (unpickling can run code) or fetch the 2.5 GB `3gram.bin`.
   - **Licence:** Apache-2.0, so it ships. Keep the NOTICE and credit Dadmatech.
   - **Size:** about 40 KB.

2. **Reza2kn/persian-asr-text-2.69M-deduped** (medium)
   - **What it is:** 2.69M transcript lines, about 1M of them colloquial (podcasts, YouTube, Filimo).
   - **Next step:** mine frequent casual forms that Hunspell or the lexicon lack, with frequency thresholds so ASR errors are not whitelisted. It has no half-spaces or punctuation, so it is useless for Parts 3 and 4. It is probably Koochik's own training text.
   - **Licence:** Apache-2.0 tag over mixed upstream sources. Ship only aggregated word lists.
   - **Size:** 110 MB.

3. **hezarai/sentiment-dksf** (medium)
   - **What it is:** real Digikala and Snappfood comments with their original punctuation.
   - **Next step:** run the checker on the 2,315 test rows, count flags per 100 words, and hand-label the flags to measure precision.
   - **Licence:** none, so eval only.
   - **Size:** 3.7 MB.

4. **moali-mkh-2000/PersianTwitterDataset-SentimentAnalysis** (medium)
   - **What it is:** 3.4k real casual tweets with mixed half-space habits.
   - **Next step:** a quick casual-mode false-flag regression set.
   - **Licence:** ODbL, but tweet rights stay with the authors. Eval only, and do not commit the tweets.
   - **Size:** 0.5 MB.

5. **BabyLM-community/babylm-fa-subtitles** (medium)
   - **What it is:** OpenSubtitles Persian. It is genuinely Persian script even though the metadata says "Latin", and it is strongly colloquial.
   - **Next step:** normalise ي/ك, drop spam lines, measure false flags, and mine casual forms.
   - **Licence:** effectively unknown, so eval and frequency analysis only.
   - **Size:** 940 MB. Fetch one shard.

6. **RadeAI/Digikala_comments_products** (medium)
   - **What it is:** a scrape of 6M+ raw Digikala comments.
   - **Next step:** frequency-mine casual forms and near-miss typos as candidates for hand review.
   - **Licence:** unclear, so analysis only.
   - **Size:** 1.28 GB CSV.

7. **KeyvanMahmoudi/PerSHOP** (medium)
   - **What it is:** real human role-played shopping chat.
   - **Next step:** use the 2.2k test utterances as a casual false-alarm benchmark.
   - **Licence:** CC BY-NC 4.0, so eval only.
   - **Size:** 11 MB.

8. **AlborzDesign/persian-everyday-conversations** (medium)
   - **What it is:** synthetic Claude-written dialogues with register labels.
   - **Next step:** a false-flag test on colloquial turns, including casual verbs written joined. It may be circular if the lexicon was built with Claude's help.
   - **Licence:** a DRAFT custom licence, so eval only.
   - **Size:** 50 MB.

9. **aassddd/Persian-Telegram-Conversations-50k** (medium)
   - **What it is:** student Telegram chat.
   - **Next step:** after deduplicating overlapping windows, a false-flag test.
   - **Licence:** none, likely scraped, possibly includes minors. Keep it local and eval only.
   - **Size:** 2.7 MB.

10. **shekar-ai/Shiraz** (medium)
    - **What it is:** a Persian web corpus whose only clearly licensed part is the LLM-written informal `query_questions` column: casual sentences with correct half-spaces.
    - **Next step:** extra casual-register training text for tinyfix-fa.
    - **Licence:** ODC-BY covers only the queries and the compilation, not the blog text.
    - **Size:** several GB to download.

## Part 3: Orthography (half-spaces, ezafe, tanvin)

1. **universal-dependencies/universal_dependencies, config fa_perdt** (high)
   - **What it is:** a hand-annotated treebank with gold half-spaces, written ezafe (هٔ), tanvin, lemmas, POS tags and syntax.
   - **Next step:** strip half-spaces, ezafe and tanvin, then score Sarv's suggestions against the originals. Ezafe positions come from the dependency tree. Also harvest lemma→inflected forms to cut Hunspell false alarms. Seraji is a messier second test set.
   - **Licence:** CC BY-SA 4.0, fine for eval and for GPL-3 shipping with attribution.
   - **Size:** about 15 MB.

2. **MahtaFetrat/HomoRich-G2P-Persian** (high)
   - **What it is:** 529k sentences with phoneme strings in which ezafe is written explicitly.
   - **Next step:** align words to the `Phoneme` column (not the inconsistent "1" marker), starting with the human, CommonVoice and ManaTTS rows (about 265k). Build an ezafe benchmark for the current rules, and possibly a small ezafe tagger trained on the Mac.
   - **Licence:** CC0, so it ships. About half the rows are GPT-4o text.
   - **Size:** 66 MB.

3. **cis-lmu/GlotCC-V1, config fas-Arab** (high)
   - **What it is:** CommonCrawl Persian web text that keeps half-spaces, casual register included. HPLT and FineWeb lost them.
   - **Next step:** build a frequency list that keeps half-spaces, for tinyfix-fa, the speller, casual-form mining and suggestion ranking. The half-space finding rests on about 17 rows, so confirm it on more first.
   - **Licence:** the text is under CommonCrawl's terms. Ship derived statistics only, never text.
   - **Size:** about 30 GB. Stream a few shards.

4. **wikimedia/wikipedia, config 20231101.fa** (medium)
   - **What it is:** Persian Wikipedia with half-spaces and hamza ezafe as the authors wrote them.
   - **Next step:** a frequency list of half-space and ezafe forms, and a clean false-positive test set. Remove markup residue and deduplicate against HPLT.
   - **Licence:** CC BY-SA 3.0, so derived statistics only, not verbatim text in the GPL release.
   - **Size:** 759 MB.

5. **PerSpaCor/peykareh** (medium)
   - **What it is:** Peykare sentences with gold space and half-space labels.
   - **Next step:** remove half-spaces and spaces and measure how much Sarv restores.
   - **Licence:** the GPL tag was added by a third party to a research-licensed corpus, so eval only.
   - **Size:** 119 MB parquet.

## Part 4: Dictation

1. **shenasa/persian-colloquial-read-speech** (medium)
   - **What it is:** 285 phone recordings of casual, punctuated prompts written with half-spaces.
   - **Next step:** test the whole pipeline (Koochik, greedy decoder, tidier) for WER, half-space handling and punctuation. Use the 30 `verified_text` rows as the clean subset.
   - **Licence:** CC BY 4.0. Do not redistribute the audio.
   - **Size:** 99 MB.

2. **shenasa/persian-colloquial-spontaneous-test** (medium)
   - **What it is:** 46 minutes of spontaneous casual speech.
   - **Next step:** reproduce the card's 18.5/18.9 WER in `bench/asr-bench`. Its transcripts have no punctuation, so it cannot score punctuation.
   - **Licence:** CC BY 4.0, test only.
   - **Size:** tens of MB.

3. **areffarhadi/persian-media-eval** (medium)
   - **What it is:** 4.3 hours of social-media and news speech with published Taraneh baselines.
   - **Next step:** a held-out normalised WER and CER test.
   - **Licence:** research/evaluation only, so do not put it in the repo.
   - **Size:** about 0.5 GB.

4. **Reza2kn/shenava-koochik-number-stress-36k** (medium)
   - **What it is:** spoken-number phrases in categories (times, dates, money and so on), with Gemini TTS audio.
   - **Next step:** a test list for a future words→digits step. Run Sarv's own decoder on the clips, because the bundled transcripts come from a different model configuration. About 20% of the references may not match the audio.
   - **Licence:** none, so eval only.
   - **Size:** 808 MB of audio plus a 2.8 MB text set.

## Part 5: English words in Persian letters

1. **MahtaFetrat/KaamelDict** (medium)
   - **What it is:** a 117k-word G2P dictionary that includes loanwords with phonemes (واترپولو vAterpolo).
   - **Next step:** match the loanword phonemes against CMUdict to build or check back-transliteration. A secondary use is half-space compound headwords for Part 3. Do not add all its words to the speller.
   - **Licence:** an unversioned "gpl" tag with mixed upstream sources, so confirm before shipping.
   - **Size:** 3 MB.

2. **Perle-ai/ASR_Code_Switch** (medium)
   - **What it is:** 300 casual Persian sentences containing English words in Latin script and Persianized loans, with audio.
   - **Next step:** a regression fixture checking that Latin words and loans with suffixes (فیکسش, آپدیت) are never flagged. Also usable as transliterator pairs and as a Koochik probe.
   - **Licence:** MIT, so fixtures can go into the repo.
   - **Size:** 2 MB of text, plus about 270 MB of audio.

3. **bltlab/ParaNames** (medium)
   - **What it is:** 695k Persian Wikidata names with their English labels.
   - **Next step:** filter to PER entities with an ASCII English name and matching token counts, giving roughly 100k name pairs for a small character model or for calibrating the CMUdict matcher. It covers names, not loanwords, and needs heavy cleaning.
   - **Licence:** MIT over CC0, so it ships.
   - **Size:** 1.55 GB (there is no Persian-only file).

4. **rayliuca/WikidataLabels** (medium)
   - **What it is:** 2.1M Persian Wikidata labels, many of them junk (categories, dates, CJK characters).
   - **Next step:** filter, join to English on `wikidata_id`, and keep phonetically aligned pairs.
   - **Licence:** CC0.
   - **Size:** 66 MB for Persian; the English side is 4.2 GB. ParaNames is the simpler route to the same kind of pairs.

## Part 6: AI rewriting and translation

1. **google/wmt24pp, config en-fa_IR** (medium)
   - **What it is:** about 1k English segments with professional Persian references.
   - **Next step:** a chrF/COMET benchmark for each prompt and provider in the translate feature. Drop the canary row. A second use is a false-positive test of the checker on clean Persian.
   - **Licence:** Apache-2.0.
   - **Size:** 2 MB.

## Skip

- **PerSpaCor/bijankhan-peykare-annotated:** outdated spacing and Arabic ي, unclear licence. Use peykareh instead.
- **moaminsharifi/fa-wiki-spell-checker**, **schneiderkamplab/dfm13-wave4-wikipedia-fa-denoising**, **aictsharif/perisan_texts_with_typos:** synthetic or random noise that Sarv can generate itself.
- **aligh4699/persian-spell-correction-dataset:** unlicensed, and its targets are LLM output.
- **hezarai/lscp-pos-500k** and **AlirezaF138/LSCP-Dataset:** licence unclear (reportedly NC, and NC-ND for the second), noisy tags, tweets with personal data.
- **Arshia82sbn/Finglish-To-Persian-Dataset-Large:** wrong direction for Part 5, rows could not be checked.
- **Maani/Dehkhoda-Lexicon**, **Maani/DehkhodaPersi-Fa**, **n9e6y/persian-dehkhoda-dictionary:** thesaurus or dictionary text with doubtful or NC licences and no register labels.
- **sbunlp/Farsnet:** has potentially useful informal→formal links, but no licence and unverified provenance. Worth revisiting if SBU grants terms.
- **unimorph/universal_morphologies:** only 273 verbs, no half-spaces.
- **FineWeb-2**, **FineWeb2-HQ**, **SLPL/naab**, **ali619 corpus:** half-spaces stripped, duplicates HPLT.
- **MohammadJRanjbar/persian-punctuation-restoration:** a gated superset of PersianPunc (already queued). A small Mac model does not need its extra scale.
- **Common Voice 24**, **FLEURS repackages**, **visualears-269-gold**, **Peacockery corpus:** likely in Koochik's training data, or repackages better taken from the original source.
- **PCCC clinical conversations** and **persian-conversational-audio-raw:** sensitive personal recordings with no consent shown. Do not touch.
- **NER sets (ARMAN, PEYMA, 500k):** academic-only or relicensed. A name allowlist is better built from UD PROPN tokens.
- **Name lists (farbodbij given names and surnames):** small gain over HPLT, unclear provenance.
- **NLI and STS sets (FarsTail, FarSick, parsinlu)**, **INCLUDE**, **TokSuite sets:** too small or off-target.

## Top 3 to do next

1. **Phazel/persian-wikipedia-spelling-corrections.** Real human typo→fix pairs with calibrated confidence, under a licence that ships. It gives three things at once: a Hunspell-confirmed sure list for fix-as-you-type, a held-out suggester benchmark, and the first real-word-error test set for tinyfix-fa.
2. **Dadmatech/informal2formal `verbs.csv`.** A tiny, clean, Apache-licensed table of casual verb conjugations. It fills the gap of systematic casual verb forms in the lexicon and the allowlist, and can ship after a hand check.
3. **UD fa_perdt.** Small, human-annotated, and licensed for GPL-3 with attribution. It turns half-space, ezafe and tanvin suggestions into a measured benchmark, which Sarv does not have today. After that, HomoRich (training labels for ezafe) and GlotCC (half-space frequencies; confirm the half-space finding first) are the next high-value steps.
