"""Sentences where only the meaning of the sentence picks the right word (data/semantic-eval.tsv).

    PYTHONPATH=src python scripts/semantic_eval.py --run runs/v2 --windows 16 4 [--thresholds runs/v2/thresholds.json]

Each case is a correct sentence and one word in it typed as a slip. The model judges only that
word: is the right word among its candidates, does the model rank it first, would it change it
at the run's thresholds, and would it leave the correct sentence alone.
"""

import argparse
import csv
import json
from pathlib import Path

from tinyfix_fa import engine
from tinyfix_fa.engine import Fixer, Thresholds, model_form
from tinyfix_fa.text import tokenize


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", type=Path, required=True)
    parser.add_argument("--model", default="model.pt")
    parser.add_argument("--cases", type=Path, default=Path("data/semantic-eval.tsv"))
    parser.add_argument("--windows", type=int, nargs=2, help="left and right window, for runs trained with other windows (v2: 16 4)")
    parser.add_argument("--thresholds", type=Path)
    parser.add_argument("--show", action="store_true")
    args = parser.parse_args()
    if args.windows:
        engine.LEFT_WINDOW, engine.RIGHT_WINDOW = args.windows
    fixer = Fixer.load(args.run, name=args.model, visible_right=engine.RIGHT_WINDOW)
    thresholds_path = args.thresholds or args.run / "thresholds.json"
    thresholds = Thresholds.from_json(json.loads(thresholds_path.read_text())) if thresholds_path.exists() else None

    totals = {"cases": 0, "covered": 0, "ranked_first": 0, "caught": 0, "clean_changed": 0}
    by_kind: dict[str, dict[str, int]] = {}
    with args.cases.open(encoding="utf-8") as file:
        for row in csv.DictReader(file, delimiter="\t"):
            tokens = tokenize(row["correct_sentence"])
            positions = [i for i, token in enumerate(tokens) if model_form(token) == model_form(row["correct_word"])]
            if len(positions) != 1:
                continue
            position = positions[0]
            typed = tokens.copy()
            typed[position] = row["typed_word"]
            found = fixer.lexicon.candidates(model_form(row["typed_word"]))
            covered = found is not None and fixer.lexicon.ids.get(model_form(row["correct_word"]), -1) in set(found[1].tolist())
            kind = by_kind.setdefault(row["kind"], dict.fromkeys(totals, 0))
            for table in (totals, kind):
                table["cases"] += 1
                table["covered"] += covered
            if not covered:
                continue
            [judgement] = fixer.judge(typed, only=[position])
            first = judgement.best == model_form(row["correct_word"])
            caught = first and thresholds is not None and thresholds.changes(judgement)
            clean = fixer.judge(tokens, only=[position])
            clean_changed = bool(clean) and thresholds is not None and thresholds.changes(clean[0])
            for table in (totals, kind):
                table["ranked_first"] += first
                table["caught"] += caught
                table["clean_changed"] += clean_changed
            if args.show:
                print(f"{'✓' if first else '✗'} {row['typed_word']}→{judgement.best} (want {row['correct_word']}, margin {judgement.margin:.1f}) | {row['correct_sentence']}")
    print(json.dumps({"run": str(args.run), "model": args.model, "total": totals, "by_kind": by_kind}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
