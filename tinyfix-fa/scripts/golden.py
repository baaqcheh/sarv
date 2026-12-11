"""Writes the fixture Sarv's TypeScript port is checked against: python scripts/golden.py BUNDLE LEXICON PERSPELL OUTPUT

For raw strings (edge cases, then PerSpell sentences) it records what the Python engine does
with the quantized ONNX model: the tokens, every judged word's model inputs and flags, the
margin, the best candidate and whether the shipped thresholds change it. PerSpellData
sentences: Romina Oji et al., NSURL 2021, MIT (github.com/rominaoji/PerSpellData).
"""

import json
import sys
from pathlib import Path

from tinyfix_fa.engine import Fixer, Thresholds, onnx_scorer
from tinyfix_fa.lexicon import Lexicon
from tinyfix_fa.text import tokenize

EDGE_CASES = [
    "من دیروز به کِتابخانه رفتم و کتاب‌های زیادی دیدم.",
    "اين كتاب را از كتابخانه گرفتم و خيلي خوب بود",
    "کتـــاب را روی میز گذاشتم تا فردا بخوانم",
    "ما می‌خواهیم فردا به سازمان برویم و نامه را بدهیم",
    "ﻻزم است که همه در جلسه حاضر باشند",
    "در سال ۱۴۰۲ حدود 25٫5 درصد مردم به ایران سفر کردند",
    "او گفت که Google و Microsoft در تهران دفتر دارند",
    "امروز هوا خیلی خوبه 😀 بریم بیرون",
    "این‌‍جا را بگیر و آن­را بده",
    "آب سرد است و باید گرمش کنیم",
    "«سلام» گفت و رفت؛ بعد برگشت!",
    "بچه‌ها باید زودتر برن خونه چون دیر شده و باشن منتظر",
    "موفقیتت را تبریک می‌گویم و امیدوارم اتاقا تمیز باشه",
    "کار پیداس ولی شکلت خوشمزه بود",
    "مردم ابران از سارمان ملل انتقاد کردند",
    "آیا او به مدرسه رفت؟ نه، او در خانه ماند.",
    "بزرک‌ترین مشکل ما نبود پول است",
    "دانشجویان دانشگاه تهرن در اعتراض شرکت کردند",
    "",
    "   ",
    "سلام",
    "Hello world, this is English only.",
    "\ufeffسلام دنیا، امروز هوا خوب است",
    "کتاب\ufeffها را آوردم\x1cو رفتم\x85بعد برگشتم",
    # The context is the sentence: marks end it on both sides (text.sentence_window).
    "هوا سرد بود. ما به بازار رفتیم! آیا نان خریدی؟ نه؛ فردا می‌خرم. شیر هم نداریم.",
    "او گفت: «فردا میایم.» سپس رفت... و دیگر برنگشت؟! همه منتظر ماندند",
    # Longer than the windows on both sides.
    " ".join(["در این سال‌ها مردم شهر ما برای ساختن خانه‌های تازه و مدرسه‌های بزرگ"] * 6) + " و سرانجام کار تمام شد",
    # English words: common ones have their own rows, others read as <lat>.
    "ما تا information لازمه رو بررسی نکنیم نمیتونیم چیزی رو recommend کنیم",
    "the meeting was about Python and machine learning در دانشگاه تهرن برگزار شد",
    "رزمندگان به طور خسمانه‌ای مورد اسابت و حمله قرار گرفتند",
]


def record(fixer: Fixer, thresholds: Thresholds, text: str) -> dict:
    tokens = tokenize(text)
    positions, rare, inflected, inputs = fixer.inputs(tokens)
    judgements = fixer.judge(tokens)
    rows = []
    for row, judgement in enumerate(judgements):
        rows.append(
            {
                "position": positions[row],
                "rare": rare[row],
                "inflected": inflected[row],
                **{name: inputs[name][row].tolist() for name in ("left", "right", "candidates", "kinds")},
                "best": judgement.best,
                "kind": judgement.kind,
                "margin": round(judgement.margin, 4),
                "changes": thresholds.changes(judgement),
            }
        )
    return {"text": text, "tokens": tokens, "judged": rows}


def main() -> None:
    bundle, lexicon_folder, perspell, output = map(Path, sys.argv[1:5])
    manifest = json.loads((bundle / "manifest.json").read_text())
    thresholds = Thresholds.from_json(manifest["thresholds"])
    fixer = Fixer(onnx_scorer(bundle / "model.onnx"), Lexicon.load(lexicon_folder))
    sentences = []
    for line in perspell.read_text(encoding="utf-8").splitlines():
        parts = line.split("\t")
        if len(parts) >= 2 and parts[1] not in sentences:
            sentences.append(parts[1])
    # Every real-word set, and the start of the general test set.
    chosen = [s for s in sentences[:60]] + [s for line in perspell.read_text(encoding="utf-8").splitlines() if line.startswith("real-word") for s in [line.split("\t")[1]]][::6]
    cases = [record(fixer, thresholds, text) for text in EDGE_CASES + chosen]
    output.write_text(json.dumps({"cases": cases}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    judged = sum(len(case["judged"]) for case in cases)
    changed = sum(row["changes"] for case in cases for row in case["judged"])
    print(f"{len(cases)} texts, {judged} judged words, {changed} changed → {output}")


if __name__ == "__main__":
    main()
