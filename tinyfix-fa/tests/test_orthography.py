from tinyfix_fa.orthography import ErrorKind, NeighborIndex, classify


def test_slips():
    assert classify("ابران", "ایران") is ErrorKind.DOTS
    assert classify("ظلم", "زلم") is ErrorKind.SOUND_ALIKE
    assert classify("انور", "امور") is ErrorKind.KEYBOARD
    assert classify("آردند", "آوردند") is ErrorKind.TYPO


def test_grammar_register_and_style_are_never_slips():
    for typed, intended in [
        ("باشن", "باشند"), ("خونه", "خانه"), ("دیگه", "دیگر"), ("کنین", "کنید"),
        ("رفتم", "رفتیم"), ("کتاب", "کتابی"), ("برو", "نرو"), ("میرن", "میرم"),
        ("سوال", "سؤال"), ("آنها", "آن‌ها"), ("پائین", "پایین"),
    ]:
        assert classify(typed, intended) is None, (typed, intended)


def test_neighbors_by_kind_then_frequency():
    index = NeighborIndex(["ایران", "باران", "ابراز"])
    assert [word for word, _ in index.neighbors("ابران", 8)] == ["ایران", "باران", "ابراز"]
