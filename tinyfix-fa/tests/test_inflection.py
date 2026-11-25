from tinyfix_fa.lexicon import inflection_stem
from tinyfix_fa.text import ZWNJ

KNOWN = {"موفقیت", "حرکت", "اتاق", "پیدا", "روزها", "ببین", "همسرم", "مورد", "ایران"}


def stem(word: str) -> str | None:
    return inflection_stem(word, KNOWN.__contains__)


def test_pronoun_endings_on_known_words():
    assert stem("موفقیتت") == "موفقیت"
    assert stem("حرکتشون") == "حرکت"
    assert stem("ببینتم") == "ببین"
    assert stem("همسرمم") == "همسرم"
    assert stem("حرکت" + ZWNJ + "ت") == "حرکت"


def test_casual_plural_follows_a_consonant_and_copula_a_vowel():
    assert stem("اتاقا") == "اتاق"
    assert stem("موردا") == "مورد"
    assert stem("پیداس") == "پیدا"
    assert stem("روزهاس") == "روزها"
    assert stem("پیداا") is None  # ا after a vowel is not a plural
    assert stem("اتاقس") is None  # س after a consonant is not the copula


def test_slips_of_known_words_are_not_inflections():
    assert stem("ابران") is None
    assert stem("سارمان") is None
    assert stem("موفقیت") is None  # the bare word has no ending to strip
