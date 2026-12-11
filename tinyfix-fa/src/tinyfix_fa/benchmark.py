"""Tunes thresholds on held-out text and measures the model against a word-frequency baseline.

python -m tinyfix_fa.benchmark --run runs/v1 --corpus artifacts/corpus --perspell ../bench/data/perspell.tsv \
    --domains ../bench/domains ../bench/data/domains --valid artifacts/hunspell-valid.txt

* Thresholds: held-out corpus documents are split in two. On the first half, thresholds for each
  kind of slip (typed word in or outside the vocabulary) are chosen to catch the most made-up
  slips while changing at most one clean word in --budget words.
* Casual text: held-out casual documents (see register.py), split the same way. Tuning uses
  both first halves, so a model that alarms on casual writing gets stricter thresholds.
* Clean text: false changes on the second halves, and on Sarv's domain texts (listed one by one).
* PerSpell: real mistakes made by Persian writers, one-for-one word changes only. It is never
  used for training or tuning. Mistakes are split by whether Sarv's dictionary accepts the
  typed word (a real-word mistake, invisible to a spell checker) or not.
"""

import argparse
import json
import math
import random
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

from tinyfix_fa.corpus import Corpus
from tinyfix_fa.engine import Fixer, Judgement, Thresholds, model_form
from tinyfix_fa.lexicon import Lexicon, is_target
from tinyfix_fa.orthography import style_key
from tinyfix_fa.text import START, is_persian_word, normalize, tokenize

CORRUPT_SHARE = 0.02


class FrequencyFixer(Fixer):
    """The baseline: change a word when a candidate is far commoner in the corpus."""

    def __init__(self, lexicon: Lexicon, counts: dict[str, int]):
        super().__init__(lambda inputs: np.zeros(inputs["candidates"].shape, dtype=np.float32), lexicon)
        self.counts = counts

    def judge(self, tokens: list[str], only: list[int] | None = None) -> list[Judgement]:
        results = []
        for position in range(len(tokens)) if only is None else only:
            found = self.lexicon.candidates(tokens[position])
            if found is None:
                continue
            _, neighbors, kinds = found
            options = [(self.counts.get(self.lexicon.words[word], 0), index) for index, word in enumerate(neighbors) if word]
            best_count, best = max(options)
            typed = tokens[position]
            results.append(
                Judgement(position, typed, self.lexicon.words[neighbors[best]], math.log1p(best_count) - math.log1p(self.counts.get(typed, 0)),
                          self.kind_names[int(kinds[best])], typed not in self.lexicon.ids, self.flag_inflections and self.lexicon.is_inflected(typed))
            )
        return results


def group(judgement: Judgement) -> tuple[str, str]:
    return ("inflected" if judgement.inflected else "rare" if judgement.rare else "common"), judgement.kind


def held_out_documents(corpus: Corpus, casual: bool = False, exclude_sources: frozenset[str] = frozenset()) -> list[list[str]]:
    """Held-out documents in corpus order; casual ones can leave out documents from some source files."""
    test = np.asarray(corpus.casual_test if casual else corpus.test)
    if not len(test):
        return []
    starts = np.nonzero(test == START)[0].tolist() + [len(test)]
    documents = []
    for number, (begin, end) in enumerate(zip(starts, starts[1:])):
        if casual and exclude_sources and corpus.sources[corpus.casual_test_sources[number]] in exclude_sources:
            continue
        if end > begin + 1:
            documents.append([corpus.types[token] for token in test[begin + 1 : end]])
    return documents


def corrupt(documents: list[list[str]], lexicon: Lexicon, rng: random.Random) -> list[tuple[list[str], list[int], list[str]]]:
    """Each document with a few words swapped for slips: (tokens, positions, intended words)."""
    cases = []
    for tokens in documents:
        tokens = list(tokens)
        positions, intended = [], []
        for position, token in enumerate(tokens):
            word_id = lexicon.ids.get(token)
            if word_id is None or not lexicon.trusted[word_id] or rng.random() >= CORRUPT_SHARE:
                continue
            slips = [lexicon.extra[row - len(lexicon.words)] for row in lexicon.slips[word_id] if row]
            neighbors = [lexicon.words[row] for row in lexicon.neighbors[word_id] if row]
            pool = slips if slips and (rng.random() < 0.5 or not neighbors) else neighbors
            if not pool:
                continue
            typed = rng.choice(pool)
            # Reachable by the candidates, guard or not: a slip the guard leaves alone counts as missed.
            found = lexicon.candidates(typed, guard_inflections=False)
            if found is None or word_id not in found[1]:
                continue
            tokens[position] = typed
            positions.append(position)
            intended.append(token)
        if positions:
            cases.append((tokens, positions, intended))
    return cases


def tune(clean: list[Judgement], caught: list[tuple[Judgement, bool]], budget: int) -> Thresholds:
    """Per-group thresholds that catch the most slips with at most `budget` clean words changed."""
    clean_by: dict[tuple[str, str], list[float]] = defaultdict(list)
    for judgement in clean:
        clean_by[group(judgement)].append(judgement.margin)
    slip_by: dict[tuple[str, str], list[float]] = defaultdict(list)
    for judgement, right in caught:
        if right:
            slip_by[group(judgement)].append(judgement.margin)
    groups = sorted(set(clean_by) | set(slip_by))
    options = {}
    for key in groups:
        clean_margins = np.sort(np.array(clean_by.get(key, []), dtype=np.float64))
        slip_margins = np.sort(np.array(slip_by.get(key, []), dtype=np.float64))
        thresholds = np.unique(np.concatenate([slip_margins, [math.inf]]))
        false = len(clean_margins) - np.searchsorted(clean_margins, thresholds, side="left")
        hits = len(slip_margins) - np.searchsorted(slip_margins, thresholds, side="left")
        options[key] = (thresholds, false, hits)

    def choose(weight: float) -> tuple[dict, int]:
        chosen, total = {}, 0
        for key, (thresholds, false, hits) in options.items():
            best = int(np.argmax(hits - weight * false))
            chosen[key] = float(thresholds[best])
            total += int(false[best])
        return chosen, total

    low, high = 0.0, 1e6
    for _ in range(60):
        middle = (low + high) / 2
        if choose(middle)[1] > budget:
            low = middle
        else:
            high = middle
    chosen, _ = choose(high)
    tables = {name: {"default": math.inf} | {kind: value for (key, kind), value in chosen.items() if key == name} for name in ("common", "rare", "inflected")}
    inflected = tables["inflected"] if any(key == "inflected" for key, _ in options) else None
    return Thresholds(tables["common"], tables["rare"], inflected)


def count_words(documents: list[list[str]]) -> int:
    return sum(is_persian_word(token) for tokens in documents for token in tokens)


def evaluate_clean(fixer: Fixer, thresholds: Thresholds, documents: list[list[str]]) -> tuple[int, list[str]]:
    changes = []
    for tokens in documents:
        for judgement in fixer.judge(tokens):
            if thresholds.changes(judgement):
                start = max(0, judgement.position - 4)
                context = " ".join(tokens[start : judgement.position]) + f" [{judgement.typed}→{judgement.best}] " + " ".join(tokens[judgement.position + 1 : judgement.position + 4])
                changes.append(context)
    return len(changes), changes


def evaluate_slips(fixer: Fixer, thresholds: Thresholds, cases) -> dict:
    total = fixed = wrong = 0
    by_kind = Counter()
    for tokens, positions, intended in cases:
        judged = {judgement.position: judgement for judgement in fixer.judge(tokens, positions)}
        for position, word in zip(positions, intended, strict=True):
            total += 1
            judgement = judged.get(position)
            if judgement and thresholds.changes(judgement):
                if judgement.best == word:
                    fixed += 1
                    by_kind[("rare" if judgement.rare else "common") + ":" + judgement.kind] += 1
                else:
                    wrong += 1
    return {"slips": total, "fixed": fixed, "fixed_share": round(fixed / max(total, 1), 4), "wrong_fix": wrong, "fixed_by_kind": dict(by_kind)}


def perspell_pairs(path: Path) -> list[tuple[list[str], dict[int, str]]]:
    """Sentences as typed, with the intended word at each changed position."""
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        parts = line.split("\t")
        if len(parts) < 3:
            continue
        typed, fixed = tokenize(parts[1]), tokenize(parts[2])
        if len(typed) != len(fixed):
            continue
        errors = {position: b for position, (a, b) in enumerate(zip(typed, fixed, strict=True)) if a != b}
        rows.append((typed, errors))
    return rows


_SPACING_AND_HAMZA_SEATS = str.maketrans({"أ": "ا", "إ": "ا", "ؤ": "و", "ئ": "ی", "ء": None, "\u200c": None})


def perspell_style_key(word: str) -> str:
    """Spacing and hamza seats only; a madda (آ/ا) counts as a different letter."""
    return word.translate(_SPACING_AND_HAMZA_SEATS)


def read_sarv(path: Path | None) -> dict[tuple[str, str], tuple[int, int, int]]:
    """For each (typed, intended) pair: how often Sarv flagged it, how often its first suggestion was right, and the total."""
    if not path:
        return {}
    tallies: dict[tuple[str, str], list[int]] = defaultdict(lambda: [0, 0, 0])
    for line in path.read_text(encoding="utf-8").splitlines():
        typed, intended, first = (line.split("\t") + ["", "", ""])[:3]
        tally = tallies[(normalize(typed), normalize(intended))]
        tally[0] += bool(first)
        tally[1] += normalize(first) == normalize(intended)
        tally[2] += 1
    return {pair: tuple(tally) for pair, tally in tallies.items()}


def evaluate_perspell(fixer: Fixer, thresholds: Thresholds, rows, valid: set[str], sarv: dict | None = None) -> dict:
    sarv = sarv or {}
    result = Counter()
    examples = defaultdict(list)
    words = 0
    for tokens, errors in rows:
        words += sum(is_persian_word(token) for token in tokens)
        judged = {judgement.position: judgement for judgement in fixer.judge(tokens)}
        for position, intended in errors.items():
            typed = tokens[position]
            if not is_target(typed) or perspell_style_key(typed) == perspell_style_key(intended):
                result["style_or_other"] += 1
                continue
            if style_key(typed) == style_key(intended):
                # Only a madda added or dropped (امد/آمد): a real slip, but not one the model's candidates cover.
                result["madda_errors"] += 1
                continue
            kind = "real_word" if typed in valid else "non_word"
            result[f"{kind}_errors"] += 1
            # The model reads and suggests words without half-spaces (engine.model_form).
            found = fixer.lexicon.candidates(model_form(typed), guard_inflections=False)
            target = model_form(intended)
            if found and target in fixer.lexicon.ids and fixer.lexicon.ids[target] in found[1]:
                result[f"{kind}_reachable"] += 1
            judgement = judged.get(position)
            # Picking the fix, flagged or not: the model's best candidate against Sarv's first suggestion.
            # On the same mistakes Sarv flags, whose first suggestion is right more often?
            model_right = bool(judgement and judgement.best == target)
            result[f"{kind}_model_best_right"] += model_right
            if (typed, intended) in sarv:
                flagged, right, total = sarv[(typed, intended)]
                result[f"{kind}_sarv_flagged"] += flagged / total
                result[f"{kind}_sarv_first_right"] += right / total
                result[f"{kind}_model_best_right_where_sarv_flags"] += model_right * flagged / total
            if judgement and thresholds.changes(judgement):
                if judgement.best == target:
                    result[f"{kind}_fixed"] += 1
                    if len(examples[f"{kind}_fixed"]) < 25:
                        examples[f"{kind}_fixed"].append(f"{typed}→{intended}")
                else:
                    result[f"{kind}_wrong_fix"] += 1
        for position, judgement in judged.items():
            if position not in errors and thresholds.changes(judgement):
                result["false_changes"] += 1
                if len(examples["false_changes"]) < 25:
                    examples["false_changes"].append(f"{judgement.typed}→{judgement.best}")
    result["words"] = words
    return {"counts": {key: round(value, 1) for key, value in result.items()}, "examples": dict(examples)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", type=Path, required=True)
    parser.add_argument("--checkpoint", default="model.pt")
    parser.add_argument("--corpus", type=Path, required=True)
    parser.add_argument("--perspell", type=Path, required=True)
    parser.add_argument("--domains", type=Path, nargs="*", default=[])
    parser.add_argument("--valid", type=Path, required=True, help="words Sarv's dictionary accepts, one per line")
    parser.add_argument("--sarv", "--vira", dest="sarv", type=Path, help="Sarv's first suggestions (scripts/sarv-perspell.ts)")
    parser.add_argument("--budget", type=int, default=2000, help="at most one clean word changed in this many")
    parser.add_argument("--max-documents", type=int, default=1400)
    parser.add_argument("--max-casual-documents", type=int, default=600)
    parser.add_argument(
        "--exclude-casual-sources",
        nargs="*",
        default=[],
        help="source files whose casual documents are left out, e.g. those an older model trained on (its share split differed)",
    )
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument(
        "--inflections",
        choices=("group", "skip", "judge"),
        default="group",
        help="common words with a pronoun or casual ending: their own tuned threshold, never judged, or judged like any word",
    )
    parser.add_argument("--windows", type=int, nargs=2, help="left and right window, for runs trained with other windows (v2: 16 4)")
    parser.add_argument("--output-suffix", default="", help="added to the report's file name, to keep runs side by side")
    args = parser.parse_args()
    if args.windows:
        from tinyfix_fa import engine

        engine.LEFT_WINDOW, engine.RIGHT_WINDOW = args.windows

    rng = random.Random(args.seed)
    corpus = Corpus.load(args.corpus)
    counts = {token: int(count) for token, count in zip(corpus.types, corpus.counts.tolist(), strict=True) if count}
    from tinyfix_fa import engine as engine_module

    model_fixer = Fixer.load(args.run, name=args.checkpoint, visible_right=engine_module.RIGHT_WINDOW)
    lexicon = model_fixer.lexicon
    lexicon.guard_inflections = args.inflections == "skip"
    baseline = FrequencyFixer(lexicon, counts)
    model_fixer.flag_inflections = baseline.flag_inflections = args.inflections == "group"
    valid = set(args.valid.read_text(encoding="utf-8").split())

    documents = held_out_documents(corpus)
    random.Random(args.seed).shuffle(documents)
    documents = documents[: args.max_documents]
    tune_documents, report_documents = documents[0::2], documents[1::2]
    casual_documents = held_out_documents(corpus, casual=True, exclude_sources=frozenset(args.exclude_casual_sources))
    random.Random(args.seed).shuffle(casual_documents)
    casual_documents = casual_documents[: args.max_casual_documents]
    casual_tune, casual_report = casual_documents[0::2], casual_documents[1::2]
    tune_documents = tune_documents + casual_tune
    tune_cases = corrupt(tune_documents, lexicon, rng)
    report_cases = corrupt(report_documents, lexicon, rng)
    casual_cases = corrupt(casual_report, lexicon, rng)
    domain_documents = []
    for folder in args.domains:
        for path in sorted(folder.glob("*.txt")):
            domain_documents.append((path.stem, tokenize(path.read_text(encoding="utf-8"))))
    perspell = perspell_pairs(args.perspell)

    report = {}
    for name, fixer in (("model", model_fixer), ("frequency_baseline", baseline)):
        clean = [judgement for tokens in tune_documents for judgement in fixer.judge(tokens)]
        caught = []
        for tokens, positions, intended in tune_cases:
            for judgement in fixer.judge(tokens, positions):
                caught.append((judgement, judgement.best == intended[positions.index(judgement.position)]))
        budget = count_words(tune_documents) // args.budget
        thresholds = tune(clean, caught, budget)
        false, held_out_changes = evaluate_clean(fixer, thresholds, report_documents)
        _, casual_changes = evaluate_clean(fixer, thresholds, casual_report)
        domain_false = {}
        for stem, tokens in domain_documents:
            _, changes = evaluate_clean(fixer, thresholds, [tokens])
            domain_false[stem] = changes
        report[name] = {
            "thresholds": thresholds.to_json(),
            "held_out": {"words": count_words(report_documents), "false_changes": false, "changes": held_out_changes, "slips": evaluate_slips(fixer, thresholds, report_cases)},
            "casual": {
                "documents": len(casual_report),
                "words": count_words(casual_report),
                "false_changes": len(casual_changes),
                "examples": casual_changes,
                "slips": evaluate_slips(fixer, thresholds, casual_cases),
            },
            "domains": {"words": sum(count_words([tokens]) for _, tokens in domain_documents), "false_changes": domain_false},
            "perspell": evaluate_perspell(fixer, thresholds, perspell, valid, read_sarv(args.sarv)),
        }
        print(json.dumps({name: report[name]}, ensure_ascii=False, indent=1), flush=True)
    output = args.run / f"benchmark-{Path(args.checkpoint).stem}{args.output_suffix}.json"
    output.write_text(json.dumps(report, ensure_ascii=False, indent=1))
    (args.run / "thresholds.json").write_text(json.dumps(report["model"]["thresholds"], indent=1))


if __name__ == "__main__":
    main()
