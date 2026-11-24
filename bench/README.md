# Vira benchmark

Measures how well Vira checks Persian, so every change can be scored against
the last one instead of judged by a few examples.

```bash
node bench/fetch.mjs                               # once: downloads the public data
npx tsx scripts/bench.ts                           # scores this checkout (dev sentences)
node scripts/bench-compare.mjs --baseline ea8c97b HEAD   # before/after table
npx tsx scripts/bench.ts --split test --quiet      # held-out sentences, totals only
```

Results go to `bench/results/<version>.json` (not committed), with the
details: misses, false alarms and examples.

## What it scores

1. **FAspell**: 5,050 real misspellings by schoolchildren and typists, with
   their corrections (Behrang QasemiZadeh, CC BY 4.0; downloaded, not committed).
   Single words, so it tests the speller without context. Misspellings that
   are themselves dictionary words (اسن for است) are reported separately: they
   need context.
2. **PerSpellData** (Romina Oji et al., NSURL 2021, MIT; downloaded): about
   1,600 Persian sentences, formal and informal, with spelling mistakes and
   their corrections. Its test set, plus up to 200 sentences from each of its
   real-word sets: «به» joined or apart (بعنوان → به‌عنوان), گذار/گزار, Arabic
   plurals (امورات → امور), tanvin (ناچارا → به ناچار), «هیچ» compounds and
   common variants (پائیز → پاییز). Its errors were generated from a large
   list of real confusions. Its corrections keep some mistakes of their own
   (نرم افزار without a half-space), so Vira's precision here is a lower
   bound; lines garbled by a stray hamza are dropped.
3. **Your sentences** (`bench/sentences.tsv`): real writing with mistakes and the
   corrected version, formal and casual. Each difference is one mistake.
4. **Prose from many fields** (correct text, so every flag is a false alarm):
   `bench/domains/` has short texts written for Vira in twelve domains (chat,
   work email, software, legal, medical, news, academic, literary, recipe,
   sport, finance, social media), and `bench/fetch.mjs` downloads real
   Wikipedia introductions in ten fields plus the preface of Saadi's Golestan
   (classical spelling, reported but not counted in the total).
5. **Correct text**: every flag is a false alarm. A fixed sample of 25,000 words
   of Persian Wikipedia (CC BY-SA; downloaded), the test fixtures, and any
   `.txt` you put in `bench/clean/` (for example your own casual chats).

## Numbers

- **precision**: of Vira's flags, how many are real mistakes. Matters most:
  wrong suggestions annoy more than missed ones.
- **caught**: of the real mistakes, how many Vira flags.
- **right first fix** / **in top 3**: whether accepting the suggestion gives
  the corrected text.
- **false alarms per 1,000 words** of correct text, and **ms per 1,000 words**.

## Adding your sentences

Add lines to `bench/sentences.tsv`, tab-separated:

```
test	casual	kasreh	you	این فیلم خیلی قشنگِ!	این فیلم خیلی قشنگه!
```

- Use **test** for your own writing. Test sentences are only scored in total,
  never tuned on one by one, so the score shows how Vira does on writing it
  was not fixed for. Put sentences you want fixed now in **dev**.
- Copy sentences as you really typed them, mistakes included, then write the
  corrected version as you would want it. Include correct sentences too (the
  same text twice): they catch false alarms.
- A mix helps: casual chats, work emails, formal text, English words in
  either alphabet, names.
