"""English words written in Persian letters, and the English spelling they stand for.

python -m tinyfix_fa.english --cmudict artifacts/cmudict/cmudict.dict --corpus artifacts/corpus-v3 --output artifacts/english.tsv

Persian writers spell English words by sound: recommend (R EH K AH M EH N D) is written ریکامند,
information اینفورمیشن. Each English word's CMUdict pronunciation is turned into its likely Persian
spellings by rule, short vowels being mostly left unwritten, so a Persian-letter word can be
traced back to the English word. Only English words that Persian web text (HPLT) actually uses in
Latin letters are kept, with how often each Persian spelling appears in Persian letters: a common
one (کامپیوتر, ایمیل, لینک) has been adopted into Persian and stays as it is.
"""

import argparse
import json
import math
from collections import Counter
from pathlib import Path

from tinyfix_fa.corpus import Corpus
from tinyfix_fa.text import is_latin_word, is_persian_word

# Each phoneme's Persian spellings, most likely first, with a weight. Vowels inside a word are
# often left out; the first vowel of a word is carried on an alef (see _INITIAL).
_CONSONANTS: dict[str, list[tuple[str, float]]] = {
    "B": [("ب", 1)], "CH": [("چ", 1)], "D": [("د", 1)], "DH": [("د", 1), ("ذ", 0.3)], "F": [("ف", 1)],
    "G": [("گ", 1)], "HH": [("ه", 1)], "JH": [("ج", 1)], "K": [("ک", 1)], "L": [("ل", 1)], "M": [("م", 1)],
    "N": [("ن", 1)], "NG": [("نگ", 1), ("ن", 0.4)], "P": [("پ", 1)], "R": [("ر", 1)], "S": [("س", 1), ("ز", 0.3)],
    "SH": [("ش", 1)], "T": [("ت", 1)], "TH": [("ت", 1), ("س", 0.5)], "V": [("و", 1)], "W": [("و", 1)],
    "Y": [("ی", 1)], "Z": [("ز", 1)], "ZH": [("ژ", 1)],
}
_VOWELS: dict[str, list[tuple[str, float]]] = {
    "AA": [("ا", 1), ("و", 0.4), ("", 0.3)],
    "AE": [("", 1), ("ا", 0.6)],
    "AH": [("", 1), ("ا", 0.6), ("و", 0.2)],
    "AO": [("ا", 1), ("و", 0.6), ("", 0.2)],
    "AW": [("ا", 1), ("او", 0.6)],
    "AY": [("ای", 1)],
    "EH": [("", 1), ("ی", 0.6)],
    "ER": [("ر", 1), ("ور", 0.6), ("یر", 0.3)],
    "EY": [("ی", 1), ("ای", 0.3)],
    "IH": [("ی", 1), ("", 0.6)],
    "IY": [("ی", 1)],
    "OW": [("و", 1), ("", 0.4)],
    "OY": [("وی", 1), ("ای", 0.4)],
    "UH": [("و", 1), ("", 0.4)],
    "UW": [("و", 1)],
}
# A word that starts with a vowel carries it on an alef: اپ (app), ایمیل (email), آفیس (office).
_INITIAL: dict[str, list[tuple[str, float]]] = {
    "AA": [("آ", 1), ("ا", 0.6)], "AE": [("ا", 1), ("آ", 0.3)], "AH": [("ا", 1), ("آ", 0.3)],
    "AO": [("آ", 1), ("ا", 0.5)], "AW": [("آ", 1), ("او", 0.6), ("ا", 0.5)], "AY": [("آی", 1), ("ای", 0.6)],
    "EH": [("ا", 1)], "ER": [("ار", 1)], "EY": [("ای", 1)], "IH": [("ای", 1), ("ا", 0.5)], "IY": [("ای", 1)],
    "OW": [("او", 1), ("آ", 0.3)], "OY": [("اوی", 1)], "UH": [("او", 1)], "UW": [("او", 1)],
}
# A word that starts with s and another consonant takes an alef first: اسپیکر, استوری, اسکرین.
_S_CLUSTER_PREFIX = "ا"
MAX_SPELLINGS = 32
MIN_LATIN_COUNT = 2
# Three-letter spellings are mostly Persian words or names (روو, گوا, ماف): too short to trust.
MIN_LETTERS = 4
# An English word counts when an English dictionary lists it in lower case (not a name), or when
# Persian web text uses it often in Latin letters (newer words such as email and startup).
COMMON_LATIN_COUNT = 300
# A spelling far more common in Persian letters than its English word is in Latin letters is a
# Persian word or name that happens to sound alike (شرین, not sharing).
MAX_PERSIAN_TO_LATIN = 5.0
# Spellings that need several unlikely choices (توکن for talking) are left out.
MIN_WEIGHT = 0.2


def spellings(phonemes: list[str], limit: int = MAX_SPELLINGS) -> list[tuple[str, float]]:
    """The likeliest Persian spellings of a pronunciation, with their weights."""
    phones = [phone.rstrip("012") for phone in phonemes]
    beams: list[tuple[str, float]] = [("", 1.0)]
    if len(phones) > 1 and phones[0] == "S" and phones[1] in _CONSONANTS:
        beams = [(_S_CLUSTER_PREFIX, 1.0)]
    for index, phone in enumerate(phones):
        if index == 0 and phone in _INITIAL:
            options = _INITIAL[phone]
        elif phone == "NG" and index + 1 < len(phones) and phones[index + 1] in ("K", "G"):
            options = [("ن", 1.0)]  # لینک, بانک: the k or g that follows is written anyway
        else:
            options = _VOWELS.get(phone) or _CONSONANTS.get(phone)
        if options is None:
            return []
        grown: dict[str, float] = {}
        for text, weight in beams:
            for letters, option_weight in options:
                candidate = text + letters
                grown[candidate] = max(grown.get(candidate, 0.0), weight * option_weight)
        beams = sorted(grown.items(), key=lambda item: -item[1])[: limit * 4]
    # A word ending in a vowel sound written with nothing would lose it: keep only real spellings.
    found = [(text, weight) for text, weight in beams if len(text) >= MIN_LETTERS and is_persian_word(text)]
    return found[:limit]


def read_cmudict(path: Path) -> dict[str, list[list[str]]]:
    pronunciations: dict[str, list[list[str]]] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line or line.startswith(";;;"):
            continue
        head, *phones = line.split("#")[0].split()
        word = head.split("(")[0].lower()
        if is_latin_word(word):
            pronunciations.setdefault(word, []).append(phones)
    return pronunciations


def build(
    pronunciations: dict[str, list[list[str]]], latin_counts: Counter, persian_counts: Counter, english_words: set[str] | None = None
) -> list[tuple[str, str, float, int]]:
    """(Persian spelling, English word, weight, uses in Persian letters), one row per spelling."""
    best: dict[str, tuple[str, float]] = {}
    for word, variants in pronunciations.items():
        uses = latin_counts.get(word, 0)
        if uses < MIN_LATIN_COUNT or len(word) < 3:
            continue
        if english_words is not None and word not in english_words and uses < COMMON_LATIN_COUNT:
            continue
        for phones in variants:
            for spelling, weight in spellings(phones):
                if weight < MIN_WEIGHT:
                    continue
                # One spelling, several words (توکن: token, talking): how likely the spelling is decides
                # first, how often the word is used second.
                score = weight * math.log1p(uses)
                if spelling not in best or score > best[spelling][1]:
                    best[spelling] = (word, score)
    return sorted(
        (
            (spelling, word, round(score, 3), persian_counts.get(spelling, 0))
            for spelling, (word, score) in best.items()
            if persian_counts.get(spelling, 0) <= MAX_PERSIAN_TO_LATIN * latin_counts.get(word, 0)
        ),
        key=lambda row: row[0],
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cmudict", type=Path, required=True)
    parser.add_argument("--corpus", type=Path, required=True, help="a corpus built with Latin words kept (corpus-v3)")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--words", type=Path, default=Path("/usr/share/dict/words"), help="English word list; lower-case entries are not names")
    args = parser.parse_args()
    corpus = Corpus.load(args.corpus)
    counts = Counter({token: int(count) for token, count in zip(corpus.types, corpus.counts.tolist(), strict=True) if count})
    latin = Counter({token: count for token, count in counts.items() if is_latin_word(token)})
    persian = Counter({token: count for token, count in counts.items() if is_persian_word(token)})
    words = {line.strip() for line in args.words.read_text(encoding="utf-8").splitlines() if line.strip().islower()} if args.words.exists() else None
    rows = build(read_cmudict(args.cmudict), latin, persian, words)
    args.output.write_text("".join(f"{spelling}\t{word}\t{uses}\n" for spelling, word, _, uses in rows), encoding="utf-8")
    print(json.dumps({"english_words": len({row[1] for row in rows}), "spellings": len(rows)}))


if __name__ == "__main__":
    main()
