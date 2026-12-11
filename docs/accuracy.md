# How accurate is Sarv's Persian checking?

Every version of Sarv is scored on the same fixed test: 100 real Persian texts
(11,368 words) from Persian Wikipedia, 45 article excerpts and 55 excerpts of
discussion pages, with 411 mistakes marked following written conventions. The
texts, the answer key and the conventions are in
[`bench/accuracy/`](../bench/accuracy/README.md); no rule is tuned on them.

- **Caught**: of the 411 mistakes, how many Sarv marks.
- **Precision**: of Sarv's marks, how many sit on a real mistake.
- **Accuracy**: the two combined (their harmonic mean, F1). If either is low,
  accuracy is low.
- **Right fix**: mistakes where Sarv's first suggestion is a right form.
- **Automatic fixes**: changes Sarv makes as you type, without a card. One on
  correct text is the worst kind of error.

| version | accuracy | caught | precision | right fix | false alarms | automatic fixes: all / on correct text / leaving a mistake |
|---|---|---|---|---|---|---|
| 0.1.0 (a57a0aa) | 31.6% | 23.4% | 48.5% | 18.2% | 102 | 32 / 0 / 3 |
| 0.1.0 + ezafe, tanvin, casual half-spaces (unreleased) | 56.2% | 49.9% | 64.3% | 44.5% | 114 | 38 / 0 / 3 |

**The answer key is a draft.** It was written by two independent AI correctors
and an AI adjudicator, following the conventions and without seeing Sarv's
output. A native speaker still has to review it; until then, read these numbers
as close estimates. When the key is corrected, every row is rescored.

## Where the latest version stands

By kind of mistake (unreleased version):

| kind | mistakes | caught | right fix |
|---|---|---|---|
| ezafe after silent ه (خانه ما → خانۀ ما) | 154 | 49.4% | 49.4% |
| half-space (می خواهم، کتاب ها) | 111 | 48.6% | 40.5% |
| space (بخاطر، دیروزصبح) | 43 | 37.2% | 23.3% |
| tanvin (لطفا → لطفاً) | 29 | 100% | 100% |
| hamza (سوال → سؤال) | 22 | 50.0% | 36.4% |
| typo | 13 | 61.5% | 38.5% |
| punctuation | 11 | 9.1% | 9.1% |
| other | 10 | 10.0% | 10.0% |
| real word in the wrong place | 9 | 11.1% | 11.1% |
| Arabic letters | 7 | 100% | 100% |
| «را» glued | 2 | 50.0% | 0% |

The largest sources of false alarms are names and rare words taken for typos
(64 of 114), formal-wording suggestions in sentences that are casual (16), and
ezafe guesses (13). An automatic fix "leaving a mistake" improves it only in
part (بر میگردد → بر می‌گردد, where برمی‌گردد is right).

## Updating the table

Before each release, and after any change to the checker:

```bash
npx tsx scripts/accuracy.ts            # this checkout
npx tsx scripts/accuracy.ts --details  # what it missed and where it was wrong
```

Add a row with the version from `package.json` and the commit. Never change the
texts to suit a version; fix the key only for a real mistake in it, and then
rescore every row.
