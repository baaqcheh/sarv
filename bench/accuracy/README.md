# Barg accuracy test

A fixed set of 100 real Persian texts with their mistakes marked, used to give
every Barg version one comparable accuracy number. The texts and their answer
key never change, and no rule is ever tuned on them: tune on `bench/sentences.tsv`
(dev) instead. If the key has a mistake, fix it and rescore every version in
the table, so the numbers stay comparable.

```bash
npx tsx scripts/accuracy.ts            # scores this checkout
npx tsx scripts/accuracy.ts --details  # plus every miss and false alarm
```

The published numbers are in [`docs/accuracy.md`](../../docs/accuracy.md).

## The texts

`texts.txt` holds 100 excerpts of about 60 to 200 words, picked at random (fixed seed)
on 9 December 2026 from Persian Wikipedia, which Barg was never tuned on:

- **articles** (formal writing), from random articles;
- **discussions** (mostly casual writing, with far more real mistakes), from
  random article talk pages, project talk pages and archives of the village
  pump (قهوه‌خانه). Wiki markup, signatures and dates are removed, and so are
  the runs of spaces that removal leaves; nothing else is changed.

Excerpts are © their Wikipedia authors, CC BY-SA 4.0; each one names its page.

The answer key was drafted by two independent AI correctors and an adjudicator
working from the conventions below, without seeing Barg's output. It still
needs a review by a native speaker; until then, treat the number as a draft.

## Format

One text per block, separated by a blank line:

```
# 017 discussion | بحث:تهران
من {{دیروزصبح=>دیروز صبح #space}} رفتم {{کتابخانه ما=>کتابخانۀ ما||کتابخانه‌ی ما #ezafe}} ولی {{بسته~>بسته‌ای #other}} بود.
```

- `{{wrong=>right}}` is a mistake. Several right forms are separated by `||`;
  any of them counts as fixed.
- `{{wrong~>right}}` is optional: either form is acceptable, so flagging it is
  neither a catch nor a false alarm.
- `#tag` names the kind of mistake (below).
- Removing the markup (keeping the wrong side) gives back the downloaded text
  exactly. This was checked against the downloads when the key was made;
  `scripts/accuracy.ts` only checks that every mark is well formed. Change the
  wrong side of a mark only to undo a mistake in the key itself.

## Conventions

The key follows the Persian Academy's دستور خطّ فارسی (new edition). Only real
mistakes are marked, never style.

| tag | what counts as a mistake | examples |
|---|---|---|
| `typo` | a misspelled word that is not a word | صحبط → صحبت |
| `realword` | a real word in the wrong place | آنحا → آنجا, اسن → است |
| `halfspace` | a missing or wrong half-space: «می»/«نمی» before a verb (also in casual verbs: میخوام → می‌خوام), plural and pronoun endings (ها، های، ام، ات، اش after silent ه, ای), تر/ترین, and compounds written as one word in the Academy's spelling dictionary | می خواهم → می‌خواهم, کتاب ها → کتاب‌ها |
| `space` | two words glued, or one word broken by a space | دیروزصبح → دیروز صبح |
| `ezafe` | a missing ezafe after silent ه, in formal sentences | خانه ما → خانۀ ما (خانه‌ی ما and خانهٔ ما count too) |
| `tanvin` | a missing tanvin on an Arabic-origin adverb, in formal sentences | لطفا → لطفاً |
| `letters` | Arabic ي ك, or Arabic ة where Persian uses ه or ت | كتاب → کتاب |
| `hamza` | a hamza or yeh form the Academy rejects | مساله → مسئله, رییس → رئیس, پائیز → پاییز |
| `ra` | «را» glued to its word | کتابرا → کتاب را |
| `punctuation` | Latin , ; ? in Persian text, or a space before a mark | چرا? → چرا؟ |
| `other` | any other spelling mistake | |

Optional (`~>`), never a mistake:

- tanvin and the ezafe after silent ه in casual sentences;
- «به» as a preposition written apart or with a half-space (به عنوان, به‌عنوان);
  joined with no space at all (بعنوان) is a `space` mistake;
- compounds the Academy allows both ways (e.g. آن چه / آنچه), and any half-space
  in a compound the correctors were not sure about;
- an ezafe whose presence depends on a reading the text does not settle.

Never marked:

- casual words and forms in casual sentences (خونه، میخوام's wording, دیگه),
  though their spelling still counts (میخوام → می‌خوام);
- style: می‌باشد، word choice, missing commas, long sentences;
- names, foreign words, quotations, classical or Arabic text;
- short vowels and diacritics (never added);
- Latin or Arabic digits.

## Score

For each text Barg checks the original in automatic register mode.

- **caught**: mistakes with at least one Barg flag on them;
- **precision**: flags that sit on a mistake, out of all flags not on an
  optional span;
- **accuracy**: the harmonic mean of the two (F1);
- **right fix**: mistakes where Barg's first suggestion gives one of the right forms.
