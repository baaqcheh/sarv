"""Runs the model on text: score each word against its candidates, change it on a clear win.

Adapted from tinyfix-ar's engine.py (MIT, see LICENSE-tinyfix-ar). A typed word outside the
vocabulary is judged too, through its unknown class, with its own thresholds.
"""

import json
import math
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import torch

from tinyfix_fa.lexicon import KIND_IDS, TYPED_KIND, Lexicon
from tinyfix_fa.model import LEFT_WINDOW, RIGHT_WINDOW, WrongWordModel
from tinyfix_fa.text import PAD, START, ZWNJ, tokenize

INPUTS = ("left", "right", "candidates", "kinds")


def model_form(token: str) -> str:
    """The word as the model knows it. HPLT's text has every half-space removed (خانهها for خانه‌ها,
    میشود for می‌شود), so the vocabulary has none: a typed half-space is dropped before reading."""
    return token.replace(ZWNJ, "")
Scorer = Callable[[dict[str, np.ndarray]], np.ndarray]


@dataclass(frozen=True)
class Judgement:
    position: int
    typed: str
    best: str
    margin: float
    kind: str
    rare: bool  # the typed word is outside the vocabulary
    inflected: bool = False  # a common word with a pronoun or casual ending (Lexicon.is_inflected)


@dataclass(frozen=True)
class Thresholds:
    """How far the best candidate must beat the typed word: for typed words in and outside the
    vocabulary, and, when tuned, for common words with a pronoun or casual ending (موفقیتت, اتاقا)."""

    common: dict[str, float]
    rare: dict[str, float]
    inflected: dict[str, float] | None = None

    def table(self, judgement: Judgement) -> dict[str, float]:
        if judgement.inflected and self.inflected is not None:
            return self.inflected
        return self.rare if judgement.rare else self.common

    def changes(self, judgement: Judgement) -> bool:
        table = self.table(judgement)
        return judgement.margin >= table.get(judgement.kind, table["default"])

    def to_json(self) -> dict:
        encode = lambda table: {kind: None if value == math.inf else round(value, 4) for kind, value in table.items()}  # noqa: E731
        tables = {"common": encode(self.common), "rare": encode(self.rare)}
        return tables | ({"inflected": encode(self.inflected)} if self.inflected is not None else {})

    @classmethod
    def from_json(cls, data: dict) -> "Thresholds":
        decode = lambda table: {kind: math.inf if value is None else value for kind, value in table.items()}  # noqa: E731
        return cls(decode(data["common"]), decode(data["rare"]), decode(data["inflected"]) if "inflected" in data else None)


def torch_scorer(model: WrongWordModel) -> Scorer:
    model.eval()

    @torch.no_grad()
    def score(inputs: dict[str, np.ndarray]) -> np.ndarray:
        return model(*(torch.from_numpy(inputs[name]) for name in INPUTS)).numpy()

    return score


def onnx_scorer(path: Path) -> Scorer:
    import onnxruntime as ort

    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    return lambda inputs: session.run(None, inputs)[0]


def load_model(run: Path, name: str = "model.pt") -> WrongWordModel:
    config = json.loads((run / "config.json").read_text())
    model = WrongWordModel(config["vocabulary_size"], config["embedding"], config["hidden"])
    model.load_state_dict(torch.load(run / name, map_location="cpu"))
    return model


class Fixer:
    def __init__(self, score: Scorer, lexicon: Lexicon, visible_right: int = RIGHT_WINDOW, batch_size: int = 2048, flag_inflections: bool = True):
        self.score = score
        self.flag_inflections = flag_inflections  # mark inflected words, for their own threshold
        self.lexicon = lexicon
        self.kind_names = {index: kind.value for kind, index in KIND_IDS.items()} | {TYPED_KIND: "typed"}
        self.visible_right = visible_right
        self.batch_size = batch_size

    @classmethod
    def load(cls, run: Path, lexicon: Lexicon | None = None, name: str = "model.pt", **options) -> "Fixer":
        lexicon = lexicon or Lexicon.load(Path(json.loads((run / "config.json").read_text())["lexicon"]))
        return cls(torch_scorer(load_model(run, name)), lexicon, **options)

    def context(self, token_ids: list[int], position: int) -> tuple[list[int], list[int]]:
        left = [START, *token_ids][max(0, position + 1 - LEFT_WINDOW) : position + 1]
        left = [PAD] * (LEFT_WINDOW - len(left)) + left
        right = token_ids[position + 1 : position + 1 + min(self.visible_right, RIGHT_WINDOW)]
        right = [PAD] * (RIGHT_WINDOW - len(right)) + right[::-1]
        return left, right

    def inputs(self, tokens: list[str], only: list[int] | None = None) -> tuple[list[int], list[bool], list[bool], dict[str, np.ndarray]]:
        """Model inputs for every judged word (or those at `only`), reading the words around it as typed."""
        tokens = [model_form(token) for token in tokens]
        token_ids = [self.lexicon.model_token(token) for token in tokens]
        positions, rare, inflected, rows = [], [], [], []
        for position in range(len(tokens)) if only is None else only:
            token = tokens[position]
            found = self.lexicon.candidates(token)
            if found is None:
                continue
            typed_id, neighbors, kinds = found
            positions.append(position)
            rare.append(token not in self.lexicon.ids)
            inflected.append(self.flag_inflections and self.lexicon.is_inflected(token))
            rows.append((*self.context(token_ids, position), np.concatenate([[typed_id], neighbors]), np.concatenate([[TYPED_KIND], kinds])))
        if not rows:
            return [], [], [], {}
        return positions, rare, inflected, {name: np.array(column, dtype=np.int64) for name, column in zip(INPUTS, zip(*rows, strict=True), strict=True)}

    def judge(self, tokens: list[str], only: list[int] | None = None) -> list[Judgement]:
        tokens = [model_form(token) for token in tokens]
        positions, rare, inflected, inputs = self.inputs(tokens, only)
        results = []
        for start in range(0, len(positions), self.batch_size):
            chunk = {name: values[start : start + self.batch_size] for name, values in inputs.items()}
            scores = np.where(chunk["candidates"] != PAD, self.score(chunk), -1e4)
            best = scores[:, 1:].argmax(1)
            margins = scores[np.arange(len(best)), best + 1] - scores[:, 0]
            for row, position in enumerate(positions[start : start + self.batch_size]):
                results.append(
                    Judgement(
                        position,
                        tokens[position],
                        self.lexicon.words[chunk["candidates"][row, best[row] + 1]],
                        float(margins[row]),
                        self.kind_names[int(chunk["kinds"][row, best[row] + 1])],
                        rare[start + row],
                        inflected[start + row],
                    )
                )
        return results

    def fix(self, text: str, thresholds: Thresholds) -> list[str]:
        tokens = tokenize(text)
        for judgement in self.judge(tokens):
            if thresholds.changes(judgement):
                tokens[judgement.position] = judgement.best
        return tokens
