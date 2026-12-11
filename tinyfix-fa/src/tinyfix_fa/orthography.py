"""How Persian writers turn one word into another, and which nearby words they may have meant.

Candidates are real words one edit away from the typed word, labelled by the kind of slip:

* sound_alike: a letter swapped for one that sounds the same (ز ذ ض ظ, س ث ص, ت ط, ه ح, ق غ, ا ع).
* dots: a letter swapped for one with the same shape and other dots (ب پ ت ث ن ی, ج چ ح خ, ر ز ژ …).
* keyboard: a letter swapped for its neighbor on the standard Persian keyboard.
* typo: any other single deletion, insertion, substitution or swap of adjacent letters.

Some one-edit pairs are never candidates, because changing them is a style or grammar choice
that Dast's own rules handle, or because both words are right in their register:

* spacing and hamza variants (آنها/آن‌ها, سوال/سؤال, پائین/پایین);
* a grammatical prefix or ending added or dropped (رفتم/رفتیم, کتاب/کتابی, برو/نرو);
* casual and formal forms (خونه/خانه, باشن/باشند, دیگه/دیگر, کنین/کنید).
"""

from collections import defaultdict
from collections.abc import Iterable
from enum import StrEnum

from tinyfix_fa.text import ZWNJ


class ErrorKind(StrEnum):
    SOUND_ALIKE = "sound_alike"
    DOTS = "dots"
    KEYBOARD = "keyboard"
    TYPO = "typo"


_SOUND_GROUPS = ["زذضظ", "سثص", "تط", "هح", "قغ", "اع"]
_DOT_GROUPS = ["بپتثنی", "جچحخ", "دذ", "رزژ", "سش", "صض", "طظ", "عغ", "فق", "کگ"]
_KEYBOARD_ROWS = ["ضصثقفغعهخحجچ", "شسیبلاتنمکگ", "ظطزرذدپو"]


def _pairs_within(groups: Iterable[str]) -> frozenset[frozenset[str]]:
    return frozenset(frozenset((a, b)) for group in groups for a in group for b in group if a != b)


SOUND_PAIRS = _pairs_within(_SOUND_GROUPS)
DOT_PAIRS = _pairs_within(_DOT_GROUPS)


def _keyboard_pairs() -> frozenset[frozenset[str]]:
    pairs = set()
    for row_index, row in enumerate(_KEYBOARD_ROWS):
        for index, letter in enumerate(row):
            if index + 1 < len(row):
                pairs.add(frozenset((letter, row[index + 1])))
            if row_index + 1 < len(_KEYBOARD_ROWS):
                below = _KEYBOARD_ROWS[row_index + 1]
                for offset in (-1, 0):
                    if 0 <= index + offset < len(below):
                        pairs.add(frozenset((letter, below[index + offset])))
    return frozenset(pairs)


KEYBOARD_PAIRS = _keyboard_pairs()

# One-letter grammatical prefixes and endings: ب/ن/و before a verb or word, and
# person, plural, object, ezafe and copula endings after it.
_PREFIXES = frozenset("بنمو")
_SUFFIXES = frozenset("یمتشنهدوا")
_HAMZA_STYLE = str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ؤ": "و", "ئ": "ی", "ء": None, ZWNJ: None})


def style_key(word: str) -> str:
    """Collapses spacing and hamza spellings, which Dast's own rules handle."""
    return word.translate(_HAMZA_STYLE)


def _edit(first: str, second: str) -> tuple[str, int, str, str] | None:
    """The single edit that turns first into second: (op, index, removed, added), or None."""
    if first == second or abs(len(first) - len(second)) > 1:
        return None
    if len(first) == len(second):
        differences = [index for index, (a, b) in enumerate(zip(first, second, strict=True)) if a != b]
        if len(differences) == 1:
            index = differences[0]
            return ("substitute", index, first[index], second[index])
        if len(differences) == 2 and differences[1] == differences[0] + 1:
            a, b = differences
            if first[a] == second[b] and first[b] == second[a]:
                return ("swap", a, first[a : b + 1], second[a : b + 1])
        return None
    if len(first) > len(second):
        for index in range(len(first)):
            if first[:index] + first[index + 1 :] == second:
                return ("delete", index, first[index], "")
        return None
    for index in range(len(second)):
        if second[:index] + second[index + 1 :] == first:
            return ("insert", index, "", second[index])
    return None


def is_grammar_or_register(first: str, second: str) -> bool:
    """A pair whose difference is grammar, register or style, never a slip to correct."""
    if style_key(first) == style_key(second):
        return True
    edit = _edit(first, second)
    if edit is None:
        return False
    operation, index, removed, added = edit
    letter = removed or added
    shorter = min(len(first), len(second))
    if operation in ("delete", "insert"):
        # رفتم/رفتیم, کتاب/کتابی, باشن/باشند: an ending, or a letter just before the last one.
        if index >= shorter and letter in _SUFFIXES:
            return True
        if index == shorter - 1 and letter == "ی":
            return True
        if index == 0 and letter in _PREFIXES:
            return True
        # Letters around a ZWNJ are where prefixes and endings join (می‌رم/می‌رن).
        joined = first if len(first) > len(second) else second
        if ZWNJ in joined[max(0, index - 1) : index + 2]:
            return True
        return False
    if operation == "substitute":
        pair = frozenset((removed, added))
        # خونه/خانه, کدوم/کدام: casual و for ا before ن or م.
        if pair == frozenset("او") and first[index + 1 : index + 2] in ("ن", "م"):
            return True
        # باشه/باشد, دیگه/دیگر, کنین/کنید: casual endings.
        if index == len(first) - 1 and pair in (frozenset("هد"), frozenset("هر"), frozenset("ند"), frozenset("یه")):
            return True
        # Another person ending (میرن/میرم) or verb prefix (برو/نرو).
        if index == len(first) - 1 and removed in _SUFFIXES and added in _SUFFIXES:
            return True
        if index == 0 and removed in _PREFIXES and added in _PREFIXES:
            return True
        # ی/ه before an ending (رفتید/رفتهد is not a word, but خوبی/خوبه is register).
        if index == len(first) - 2 and pair == frozenset("یه"):
            return True
    return False


def classify(typed: str, intended: str) -> ErrorKind | None:
    """The kind of slip that turns intended into typed, or None when the pair is not a slip."""
    if is_grammar_or_register(typed, intended):
        return None
    edit = _edit(typed, intended)
    if edit is None:
        return None
    operation, _, removed, added = edit
    if operation == "substitute":
        pair = frozenset((removed, added))
        if pair in SOUND_PAIRS:
            return ErrorKind.SOUND_ALIKE
        if pair in DOT_PAIRS:
            return ErrorKind.DOTS
        if pair in KEYBOARD_PAIRS:
            return ErrorKind.KEYBOARD
    return ErrorKind.TYPO


def deletions(word: str) -> set[str]:
    return {word[:index] + word[index + 1 :] for index in range(len(word))}


class NeighborIndex:
    """Finds real words one edit away, ordered by kind and then by how common they are."""

    _ORDER = {ErrorKind.SOUND_ALIKE: 0, ErrorKind.DOTS: 1, ErrorKind.KEYBOARD: 2, ErrorKind.TYPO: 3}

    def __init__(self, words_by_frequency: Iterable[str]):
        self.rank: dict[str, int] = {}
        self._by_deletion: dict[str, list[str]] = defaultdict(list)
        for word in words_by_frequency:
            if word in self.rank:
                continue
            self.rank[word] = len(self.rank)
            for key in deletions(word) | {word}:
                self._by_deletion[key].append(word)

    def neighbors(self, word: str, limit: int) -> list[tuple[str, ErrorKind]]:
        nearby = {other for key in deletions(word) | {word} for other in self._by_deletion.get(key, ())}
        found = []
        for other in nearby:
            if other == word:
                continue
            kind = classify(word, other)
            if kind is not None:
                found.append((other, kind))
        found.sort(key=lambda pair: (self._ORDER[pair[1]], self.rank[pair[0]]))
        return found[:limit]
