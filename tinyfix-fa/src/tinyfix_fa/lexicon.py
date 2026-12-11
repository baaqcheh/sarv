"""The model's vocabulary and, for any typed word, the real words the writer may have meant.

python -m tinyfix_fa.lexicon --corpus artifacts/corpus --output artifacts/lexicon

Unlike Arabic tinyfix, a typed word does not have to be in the vocabulary. Most real-word slips
in Persian turn a common word into a rare one that a spell checker still accepts (ابران for
ایران, سارمان for سازمان), and rare words are exactly the ones a 100k vocabulary leaves out.
So there are two kinds of rows:

* vocabulary words, with their own embedding and a precomputed candidate list;
* other typed words, which the model sees only as an unknown class (keeping the prefix and
  ending, which say a lot about grammar) and whose candidates are found at run time.

For training, the second kind comes from rare words in the corpus (real words, which must
be kept) and from made-up slips of common words (which must be fixed).

A word can be typed and judged without ever being suggested: a rare form that looks like a
slip of a far commoner word (بجه next to بچه) is never offered as the fix for something else.
"""

import argparse
import json
import random
from dataclasses import dataclass
from collections.abc import Callable
from functools import cached_property
from pathlib import Path

import numpy as np

from tinyfix_fa.corpus import Corpus
from tinyfix_fa.orthography import DOT_PAIRS, KEYBOARD_PAIRS, SOUND_PAIRS, ErrorKind, NeighborIndex, classify
from tinyfix_fa.register import NEVER_SUGGEST
from tinyfix_fa.text import FOREIGN, NUMBER, PAD, PERSIAN_LETTERS, SENTENCE_ENDS, SPECIAL_TOKENS, START, UNK, ZWNJ, is_latin_word, is_persian_word

MAX_NEIGHBORS = 8
SLIPS_PER_WORD = 4
MIN_TARGET_LENGTH = 2
MIN_SUGGEST_COUNT = 10
# A word much rarer than a one-slip neighbor is probably that neighbor misspelled (ابران, بجه):
# it is never offered as a fix. When it is rarer still, its uses are not trusted as clean text.
SUSPECT_RATIO = 10
SUSPECT_MAX_COUNT = 500
NOISE_RATIO = 100
NOISE_MAX_COUNT = 50
SUSPECT_KINDS = frozenset({ErrorKind.SOUND_ALIKE, ErrorKind.DOTS, ErrorKind.KEYBOARD, ErrorKind.TYPO})
MIN_VERB_COUNT = 20
MIN_PUNCTUATION_COUNT = 100
# The commonest English words in the corpus get their own rows: read as context, never judged.
MAX_LATIN_WORDS = 3000
MIN_LATIN_COUNT = 50
MIN_SLIP_SOURCE_COUNT = 30

TYPED_KIND = 0
KIND_IDS = {kind: index + 1 for index, kind in enumerate(ErrorKind)}
KIND_COUNT = len(KIND_IDS) + 1

_UNKNOWN_PREFIXES = ("نمی", "می", "ب", "ن")
_UNKNOWN_SUFFIXES = ("های", "ها", "ان", "ات", "ین", "ند", "ید", "یم", "ی", "ه", "م", "ت", "ش", "د")
UNKNOWN_CLASSES = [f"<unk:{prefix}-{suffix}>" for prefix in ("", *_UNKNOWN_PREFIXES) for suffix in ("", *_UNKNOWN_SUFFIXES)]


def unknown_class(word: str) -> str:
    bare = word.replace(ZWNJ, "")
    prefix = next((prefix for prefix in _UNKNOWN_PREFIXES if bare.startswith(prefix) and len(bare) - len(prefix) >= 3), "")
    stem = bare[len(prefix) :]
    suffix = next((suffix for suffix in _UNKNOWN_SUFFIXES if stem.endswith(suffix) and len(stem) - len(suffix) >= 2), "")
    return f"<unk:{prefix}-{suffix}>"


# Endings a writer adds to a known word: possessive and object pronouns (موفقیتت, حرکتت, ببینتم),
# casual plurals (اتاقا, کلاسا), the indefinite ی (شکلکی) and the casual copula (رازه, پیداس).
# A word made of a common word and one of these is how the writer meant it, not a slip of a
# neighbor that happens to be one letter away (موفقیتت→موفقیت, شکلت→شکلات, حالتت→حالات).
_INFLECTION_SUFFIXES = (
    "هاشون", "هاتون", "هامون", "هاشان", "هاتان", "هامان", "هایی", "های", "هام", "هات", "هاش", "ها",
    "اشون", "اتون", "امون", "اشان", "اتان", "امان",
    "شون", "تون", "مون", "شان", "تان", "مان",
    "ای", "ام", "ات", "اش", "تم", "شم",
    "م", "ت", "ش", "ی", "ه", "ا", "س",
)
_VOWEL_ENDINGS = ("ا", "و", "ی", "ه")
MIN_INFLECTED_STEM = 3  # letters in the stem
# The stem must be a common word (عمو, بل and خال are too rare to vouch for عموی, بلای, خالا), and a
# typed word this common is judged anyway: برگزاری and داستانی are real words that may still be
# slips of خبرگزاری and دادستانی. Vocabulary rows are in order of frequency.
STEM_MAX_ROW = 10_000
GUARDED_MIN_ROW = 20_000


def inflection_stem(word: str, is_known: Callable[[str], bool]) -> str | None:
    """The known word that `word` is built on with one ending (موفقیتت → موفقیت), or None."""
    for suffix in _INFLECTION_SUFFIXES:
        if not word.endswith(suffix):
            continue
        stem = word[: -len(suffix)].removesuffix(ZWNJ)
        if len(stem.replace(ZWNJ, "")) < MIN_INFLECTED_STEM:
            continue
        # A casual plural ا follows a consonant (اتاقا); the casual copula س follows a vowel (پیداس).
        if suffix == "ا" and stem.endswith(_VOWEL_ENDINGS) or suffix == "س" and not stem.endswith(_VOWEL_ENDINGS):
            continue
        if is_known(stem):
            return stem
    return None


def is_target(word: str) -> bool:
    return len(word) >= MIN_TARGET_LENGTH and is_persian_word(word)


def casual_verb_forms(counts: dict[str, int]) -> set[str]:
    """Casual verb endings that look like slips of other words: باشن (باشند), بره (برود), کنین (کنید).

    A stem counts as a verb only when both its «ـد» and «ـند» forms are known, as in Dast's
    register rules, so nouns (باسن, بدن) are not taken for verbs.
    """
    forms = set()
    for word, count in counts.items():
        if count >= MIN_VERB_COUNT and word.endswith("ند") and counts.get(word[:-2] + "د", 0) >= MIN_VERB_COUNT:
            stem = word[:-2]
            forms |= {stem + "ن", stem + "ه", stem + "ین"}
    return forms


def protected_words(counts: dict[str, int], extra: Path | None) -> set[str]:
    """Words that are right as typed in some register, so they get no candidates and are never judged."""
    words = casual_verb_forms(counts)
    if extra and extra.exists():
        words |= {line.split("\t")[0] for line in extra.read_text(encoding="utf-8").splitlines() if line and not line.startswith("#")}
    return words


_SLIP_LETTERS = PERSIAN_LETTERS.replace("ة", "").replace("أ", "").replace("إ", "").replace("ؤ", "")


def _partners(letter: str, pairs: frozenset[frozenset[str]]) -> list[str]:
    return sorted(other for pair in pairs if letter in pair for other in pair if other != letter)


def make_slip(word: str, rng: random.Random) -> str:
    """One random slip of a word, weighted toward the slips Persian writers make most."""
    letters = [index for index, letter in enumerate(word) if letter != ZWNJ]
    roll = rng.random()
    index = rng.choice(letters)
    letter = word[index]
    for share, pairs in ((0.25, DOT_PAIRS), (0.45, KEYBOARD_PAIRS), (0.6, SOUND_PAIRS)):
        if roll < share:
            partners = _partners(letter, pairs)
            if partners:
                return word[:index] + rng.choice(partners) + word[index + 1 :]
            break
    roll = rng.random()
    if roll < 0.4:
        return word[:index] + word[index + 1 :]
    if roll < 0.7:
        return word[:index] + rng.choice(_SLIP_LETTERS) + word[index:]
    if roll < 0.85 and index + 1 < len(word) and word[index + 1] != ZWNJ:
        return word[:index] + word[index + 1] + word[index] + word[index + 2 :]
    return word[:index] + rng.choice(_SLIP_LETTERS) + word[index + 1 :]


@dataclass
class Lexicon:
    """Rows 0..V-1 are vocabulary words; rows V.. are other typed words (rare or made-up)."""

    words: list[str]
    extra: list[str]
    model_id: np.ndarray  # [rows] the id the model sees: the word itself, or its unknown class
    neighbors: np.ndarray  # [rows, MAX_NEIGHBORS] vocabulary ids, PAD when empty
    neighbor_kinds: np.ndarray  # [rows, MAX_NEIGHBORS]
    suggestable: np.ndarray  # [V] may be offered as a fix
    trusted: np.ndarray  # [rows] its uses in the corpus count as correct (clean training cases)
    slips: np.ndarray  # [V, SLIPS_PER_WORD] extra rows that are made-up slips of the word
    protected: list[str]
    # Never judge a common word with a pronoun or casual ending (see is_inflected). Off by default:
    # the Fixer flags those words instead, and they get their own, stricter tuned threshold.
    guard_inflections: bool = False

    _ARRAYS = ("model_id", "neighbors", "neighbor_kinds", "suggestable", "trusted", "slips")

    @cached_property
    def ids(self) -> dict[str, int]:
        return {word: index for index, word in enumerate(self.words)}

    @cached_property
    def extra_ids(self) -> dict[str, int]:
        return {word: len(self.words) + index for index, word in enumerate(self.extra)}

    @cached_property
    def protected_set(self) -> set[str]:
        return set(self.protected)

    @cached_property
    def sentence_end_ids(self) -> set[int]:
        return {self.ids[mark] for mark in SENTENCE_ENDS if mark in self.ids}

    @cached_property
    def index(self) -> NeighborIndex:
        return NeighborIndex(self.words[index] for index in np.nonzero(self.suggestable)[0])

    def model_token(self, token: str) -> int:
        """The id the model reads for a context word."""
        if token in self.ids:
            return self.ids[token]
        if is_persian_word(token):
            return self.ids[unknown_class(token)]
        return FOREIGN if is_latin_word(token) else UNK

    def is_known_stem(self, word: str) -> bool:
        """A common vocabulary word that may be suggested, so not itself a likely slip (ابران)."""
        word_id = self.ids.get(word)
        return word_id is not None and word_id < STEM_MAX_ROW and bool(self.suggestable[word_id])

    def is_inflected(self, token: str) -> bool:
        """A common word with a pronoun or casual ending (موفقیتت, اتاقا), unless the whole is itself common."""
        return self.ids.get(token, GUARDED_MIN_ROW) >= GUARDED_MIN_ROW and inflection_stem(token, self.is_known_stem) is not None

    def candidates(self, token: str, guard_inflections: bool | None = None) -> tuple[int, np.ndarray, np.ndarray] | None:
        """The typed word's model id, its candidate ids and their kinds, or None when it is not judged."""
        if not is_target(token) or token in self.protected_set:
            return None
        guard = self.guard_inflections if guard_inflections is None else guard_inflections
        if guard and self.is_inflected(token):
            return None
        row = self.ids.get(token, self.extra_ids.get(token))
        if row is not None:
            neighbors, kinds = self.neighbors[row], self.neighbor_kinds[row]
        else:
            found = self.index.neighbors(token, MAX_NEIGHBORS)
            neighbors = np.zeros(MAX_NEIGHBORS, dtype=np.int32)
            kinds = np.zeros(MAX_NEIGHBORS, dtype=np.int8)
            neighbors[: len(found)] = [self.ids[word] for word, _ in found]
            kinds[: len(found)] = [KIND_IDS[kind] for _, kind in found]
        if neighbors[0] == PAD:
            return None
        return self.model_token(token), neighbors, kinds

    def save(self, folder: Path) -> None:
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "vocab.txt").write_text("\n".join(self.words) + "\n", encoding="utf-8")
        (folder / "extra.txt").write_text("\n".join(self.extra) + "\n", encoding="utf-8")
        (folder / "protected.txt").write_text("\n".join(sorted(self.protected)) + "\n", encoding="utf-8")
        for name in self._ARRAYS:
            np.save(folder / f"{name}.npy", getattr(self, name))
        (folder / "kinds.json").write_text(json.dumps({"typed": TYPED_KIND, **{kind.value: index for kind, index in KIND_IDS.items()}}, indent=2))

    @classmethod
    def load(cls, folder: Path) -> "Lexicon":
        read = lambda name: (folder / name).read_text(encoding="utf-8").split("\n")[:-1]  # noqa: E731
        arrays = {name: np.load(folder / f"{name}.npy") for name in cls._ARRAYS}
        return cls(words=read("vocab.txt"), extra=read("extra.txt"), protected=read("protected.txt"), **arrays)

    def corpus_rows(self, types: list[str]) -> np.ndarray:
        """Maps corpus type ids to lexicon rows (vocabulary, extra, or the model id of an unknown class)."""
        specials = {SPECIAL_TOKENS[START]: START, SPECIAL_TOKENS[NUMBER]: NUMBER, SPECIAL_TOKENS[FOREIGN]: FOREIGN, SPECIAL_TOKENS[PAD]: PAD}
        rows = np.zeros(len(types), dtype=np.int32)
        for index, token in enumerate(types):
            if token in specials:
                rows[index] = specials[token]
            elif token in self.ids:
                rows[index] = self.ids[token]
            elif token in self.extra_ids:
                rows[index] = self.extra_ids[token]
            else:
                rows[index] = self.model_token(token)
        return rows


def build(corpus: Corpus, size: int, protected_file: Path | None, seed: int) -> tuple[Lexicon, dict]:
    rng = random.Random(seed)
    counts = {token: int(count) for token, count in zip(corpus.types, corpus.counts.tolist(), strict=True) if count}
    ranked = sorted((token for token in counts if is_persian_word(token)), key=lambda token: (-counts[token], token))
    punctuation = sorted(token for token in counts if len(token) == 1 and not token.isalnum() and token != ZWNJ and counts[token] >= MIN_PUNCTUATION_COUNT)
    latin = sorted((token for token in counts if is_latin_word(token) and counts[token] >= MIN_LATIN_COUNT), key=lambda token: (-counts[token], token))[:MAX_LATIN_WORDS]
    reserved = SPECIAL_TOKENS + UNKNOWN_CLASSES + punctuation + latin
    words = reserved + ranked[: size - len(reserved)]
    ids = {word: index for index, word in enumerate(words)}
    protected = protected_words(counts, protected_file)

    # Suggestable: common enough, and not a likely slip of a far commoner word.
    common = NeighborIndex(ranked[:size])
    suspects, noise = set(), set()
    for word in ranked[:size]:
        if counts[word] > SUSPECT_MAX_COUNT:
            continue
        # Compare with every one-slip word, not just the first eight.
        top = max((counts[other] for other, kind in common.neighbors(word, 10_000) if kind in SUSPECT_KINDS and len(other) >= 3), default=0)
        if top >= SUSPECT_RATIO * counts[word]:
            suspects.add(word)
        if counts[word] <= NOISE_MAX_COUNT and top >= NOISE_RATIO * counts[word]:
            noise.add(word)
    suggestable_words = [
        word for word in ranked[:size] if word in ids and is_target(word) and counts[word] >= MIN_SUGGEST_COUNT and word not in suspects and word not in NEVER_SUGGEST
    ]
    suggestable_set = set(suggestable_words)
    index = NeighborIndex(suggestable_words)

    def neighbor_row(word: str) -> tuple[list[int], list[int]]:
        if not is_target(word) or word in protected:
            return [], []
        found = index.neighbors(word, MAX_NEIGHBORS)
        return [ids[other] for other, _ in found], [KIND_IDS[kind] for _, kind in found]

    # Extra rows: rare corpus words that have candidates, then made-up slips of common words.
    extra: list[str] = []
    extra_rows: list[tuple[list[int], list[int]]] = []
    for word in ranked[size - len(reserved) :]:
        if counts[word] < 2:
            break
        row = neighbor_row(word)
        if row[0]:
            extra.append(word)
            extra_rows.append(row)
    attested_extra = len(extra)
    extra_index = {word: len(words) + position for position, word in enumerate(extra)}
    slips = np.zeros((len(words), SLIPS_PER_WORD), dtype=np.int32)
    for word in suggestable_words:
        if counts[word] < MIN_SLIP_SOURCE_COUNT or len(word) < 3:
            continue
        made: list[int] = []
        for _ in range(SLIPS_PER_WORD * 4):
            if len(made) == SLIPS_PER_WORD:
                break
            slip = make_slip(word, rng)
            # A made-up slip must not be a word the corpus uses, or one string would get two opposite labels.
            if slip == word or slip in ids or counts.get(slip, 0) or not is_persian_word(slip) or classify(slip, word) is None or slip in protected:
                continue
            if slip not in extra_index:
                row = neighbor_row(slip)
                if ids[word] not in row[0]:
                    continue
                extra_index[slip] = len(words) + len(extra)
                extra.append(slip)
                extra_rows.append(row)
            if extra_index[slip] not in made:
                made.append(extra_index[slip])
        slips[ids[word], : len(made)] = made

    rows = len(words) + len(extra)
    neighbors = np.zeros((rows, MAX_NEIGHBORS), dtype=np.int32)
    neighbor_kinds = np.zeros((rows, MAX_NEIGHBORS), dtype=np.int8)
    model_id = np.arange(rows, dtype=np.int32)
    for word_id, word in enumerate(words):
        found, kinds = neighbor_row(word)
        neighbors[word_id, : len(found)] = found
        neighbor_kinds[word_id, : len(found)] = kinds
    for position, (word, (found, kinds)) in enumerate(zip(extra, extra_rows, strict=True)):
        row = len(words) + position
        neighbors[row, : len(found)] = found
        neighbor_kinds[row, : len(found)] = kinds
        model_id[row] = ids[unknown_class(word)]
    suggestable = np.array([word in suggestable_set for word in words])
    def looks_like_noise(word: str) -> bool:
        count = counts.get(word, 0)
        if count == 0 or count > NOISE_MAX_COUNT:
            return count == 0
        top = max((counts[other] for other, kind in common.neighbors(word, 10_000) if kind in SUSPECT_KINDS and len(other) >= 3), default=0)
        return top >= NOISE_RATIO * count

    trusted = np.array([is_target(word) and word not in noise for word in words] + [not looks_like_noise(word) for word in extra])

    lexicon = Lexicon(words, extra, model_id, neighbors, neighbor_kinds, suggestable, trusted, slips, sorted(word for word in protected if is_target(word)))
    report = {
        "vocabulary": len(words),
        "suggestable": int(suggestable.sum()),
        "suspects": len(suspects),
        "never_suggest_in_vocabulary": sum(word in ids for word in NEVER_SUGGEST),
        "untrusted": len(noise),
        "untrusted_rare_rows": int(attested_extra - trusted[len(words) : len(words) + attested_extra].sum()),
        "protected": len(lexicon.protected),
        "vocabulary_with_candidates": int((neighbors[: len(words), 0] != PAD).sum()),
        "rare_rows": attested_extra,
        "slip_rows": len(extra) - attested_extra,
        "words_with_slips": int((slips[:, 0] != PAD).sum()),
        "token_coverage": round(sum(counts[word] for word in words if word in counts) / sum(counts.values()), 4),
    }
    return lexicon, report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--size", type=int, default=100_000)
    parser.add_argument("--protected", type=Path, default=Path(__file__).parents[2] / "data" / "protected.tsv")
    parser.add_argument("--seed", type=int, default=0)
    args = parser.parse_args()
    lexicon, report = build(Corpus.load(args.corpus), args.size, args.protected, args.seed)
    lexicon.save(args.output)
    (args.output / "report.json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
