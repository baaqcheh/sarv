"""The sentence model (a transformer) is a drop-in for the GRU: same inputs, same output."""

import torch

from tinyfix_fa.model import LEFT_WINDOW, RIGHT_WINDOW, SentenceWrongWordModel, WrongWordModel, build_model
from tinyfix_fa.text import PAD

CONFIG = {"vocabulary_size": 500, "embedding": 16, "architecture": "transformer", "width": 32, "layers": 2, "heads": 4, "feed_forward": 64}


def rows(count: int, seed: int = 0) -> tuple[torch.Tensor, ...]:
    generator = torch.Generator().manual_seed(seed)
    left = torch.randint(5, 500, (count, LEFT_WINDOW), generator=generator)
    right = torch.randint(5, 500, (count, RIGHT_WINDOW), generator=generator)
    left[:, :7] = PAD  # left-padded, as the engine builds it
    right[:, :3] = PAD  # the right side arrives reversed and left-padded too
    candidates = torch.randint(5, 500, (count, 9), generator=generator)
    kinds = torch.randint(0, 4, (count, 9), generator=generator)
    return left, right, candidates, kinds


def test_build_model_reads_the_architecture() -> None:
    assert isinstance(build_model(CONFIG), SentenceWrongWordModel)
    assert isinstance(build_model({"vocabulary_size": 500, "embedding": 16, "hidden": 32}), WrongWordModel)


def test_scores_have_the_gru_shape_and_rows_are_independent() -> None:
    model = build_model(CONFIG).eval()
    left, right, candidates, kinds = rows(6)
    with torch.no_grad():
        together = model(left, right, candidates, kinds)
        alone = model(left[2:3], right[2:3], candidates[2:3], kinds[2:3])
    assert together.shape == (6, 9)
    assert torch.allclose(together[2], alone[0], atol=1e-5)


def test_padding_is_ignored() -> None:
    torch.manual_seed(0)
    model = build_model(CONFIG).eval()
    left, right, candidates, kinds = rows(1)
    with torch.no_grad():
        before = model(left, right, candidates, kinds)
        # Positions holding PAD are masked out of attention: what the padding sits next to
        # cannot leak through them, and a position change in padding is invisible.
        model.position.data[:, :7] += 5.0
        after = model(left, right, candidates, kinds)
    assert torch.allclose(before, after, atol=1e-5)


def test_every_context_word_counts_both_sides() -> None:
    torch.manual_seed(0)
    model = build_model(CONFIG).eval()
    left, right, candidates, kinds = rows(1)
    with torch.no_grad():
        base = model(left, right, candidates, kinds)
        far_left, far_right = left.clone(), right.clone()
        far_left[0, 7] = 6  # the furthest word on the left
        far_right[0, 3] = 6  # the furthest word on the right (the input is reversed)
        assert not torch.allclose(base, model(far_left, right, candidates, kinds))
        assert not torch.allclose(base, model(left, far_right, candidates, kinds))
