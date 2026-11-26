"""Draws training cases by swapping words in clean text for the slips Persian writers make.

Adapted from tinyfix-ar's sampler (MIT, see LICENSE-tinyfix-ar). Persian has no corpus of
real corrections like QALB, so every mistake is made up: a common word becomes another real
word one slip away (سازمان → سامان) or a word outside the vocabulary (سازمان → سارمان). Rare
words in clean text, which the model sees only as an unknown class, teach it when to leave an
unfamiliar word alone.
"""

from dataclasses import dataclass, field

import numpy as np
import torch

from tinyfix_fa.lexicon import KIND_COUNT, KIND_IDS, Lexicon
from tinyfix_fa.model import LEFT_WINDOW, RIGHT_WINDOW
from tinyfix_fa.orthography import ErrorKind
from tinyfix_fa.text import PAD, START

DEFAULT_KIND_WEIGHTS = {ErrorKind.SOUND_ALIKE: 1.0, ErrorKind.DOTS: 2.0, ErrorKind.KEYBOARD: 2.0, ErrorKind.TYPO: 1.0}


@dataclass
class SamplerOptions:
    corrupt_rate: float = 0.5
    slip_share: float = 0.5
    rare_share: float = 0.15
    short_share: float = 0.2
    context_noise: float = 0.02
    casual_share: float = 0.0  # share of positions drawn from casual documents
    kind_weights: dict[ErrorKind, float] = field(default_factory=lambda: dict(DEFAULT_KIND_WEIGHTS))

    def __post_init__(self) -> None:
        if self.rare_share + self.casual_share > 1:
            raise ValueError("rare_share + casual_share must be at most 1")


@dataclass
class Batch:
    left: torch.Tensor
    right: torch.Tensor
    candidates: torch.Tensor
    kinds: torch.Tensor
    label: torch.Tensor
    is_corrupted: torch.Tensor
    is_rare: torch.Tensor


def span_positions(spans: np.ndarray, length: int) -> np.ndarray:
    """Every position inside the [start, end) spans that has a full context window around it."""
    if not len(spans):
        return np.zeros(0, dtype=np.int64)
    positions = np.unique(np.concatenate([np.arange(start, end) for start, end in spans.tolist()]))
    return positions[(positions > LEFT_WINDOW) & (positions < length - RIGHT_WINDOW - 1)]


class Sampler:
    def __init__(self, rows: torch.Tensor, lexicon: Lexicon, options: SamplerOptions, device: str, casual_spans: np.ndarray | None = None):
        """rows: the corpus as lexicon rows (see Lexicon.corpus_rows). casual_spans: [start, end) of casual documents in rows."""
        self.tokens = rows.to(device)
        self.options = options
        self.device = device
        self.vocabulary = len(lexicon.words)
        self.model_id = torch.from_numpy(lexicon.model_id).to(device).long()
        self.neighbors = torch.from_numpy(lexicon.neighbors).to(device).long()
        self.neighbor_kinds = torch.from_numpy(lexicon.neighbor_kinds).to(device).long()
        self.has_neighbors = self.neighbors[:, 0] != PAD
        self.trusted = torch.from_numpy(lexicon.trusted).to(device)
        self.sentence_ends = torch.tensor(sorted(lexicon.sentence_end_ids), dtype=torch.long, device=device)
        kind_weight = torch.zeros(KIND_COUNT, device=device)
        for kind, weight in options.kind_weights.items():
            kind_weight[KIND_IDS[kind]] = weight
        vocabulary_neighbors = self.neighbors[: self.vocabulary]
        weights = kind_weight[self.neighbor_kinds[: self.vocabulary]] * (vocabulary_neighbors != PAD)
        self.neighbor_weights = torch.where(weights.sum(1, keepdim=True) > 0, weights, torch.ones_like(weights))
        self.slips = torch.from_numpy(lexicon.slips).to(device).long()
        self.slip_counts = (self.slips != PAD).sum(1)
        tokens = rows.numpy()
        rare = np.nonzero(tokens >= self.vocabulary)[0]
        rare = rare[(rare > LEFT_WINDOW) & (rare < len(tokens) - RIGHT_WINDOW - 1)]
        self.rare_positions = torch.from_numpy(rare).to(device) if len(rare) else None
        self.casual_positions = None
        if casual_spans is not None and len(casual_spans):
            casual = span_positions(casual_spans, len(tokens))
            self.casual_positions = torch.from_numpy(casual).to(device) if len(casual) else None

    def _positions(self, size: int) -> torch.Tensor:
        """Positions anywhere, with a share moved to rare words and a share to casual documents."""
        positions = torch.randint(LEFT_WINDOW + 1, len(self.tokens) - RIGHT_WINDOW - 1, (size,), device=self.device)
        roll = torch.rand(size, device=self.device)
        if self.rare_positions is not None and self.options.rare_share > 0:
            rare = self.rare_positions[torch.randint(0, len(self.rare_positions), (size,), device=self.device)]
            positions = torch.where(roll < self.options.rare_share, rare, positions)
        if self.casual_positions is not None and self.options.casual_share > 0:
            casual = self.casual_positions[torch.randint(0, len(self.casual_positions), (size,), device=self.device)]
            chosen = (roll >= self.options.rare_share) & (roll < self.options.rare_share + self.options.casual_share)
            positions = torch.where(chosen, casual, positions)
        return positions

    def corrupt(self, words: torch.Tensor, slip_share: float | None = None) -> torch.Tensor:
        """A slip of each vocabulary word: a made-up word outside the vocabulary, or a real neighbor."""
        slip_share = self.options.slip_share if slip_share is None else slip_share
        neighbor_choice = torch.multinomial(self.neighbor_weights[words], 1).squeeze(1)
        corrupted = self.neighbors[words, neighbor_choice]
        slip_choice = (torch.rand(len(words), device=self.device) * self.slip_counts[words].clamp(min=1)).long()
        slip = self.slips[words, slip_choice]
        uses_slip = (self.slip_counts[words] > 0) & (torch.rand(len(words), device=self.device) < slip_share)
        corrupted = torch.where(uses_slip, slip, corrupted)
        return torch.where(corrupted == PAD, words, corrupted)

    def _noisy_context(self, context: torch.Tensor) -> torch.Tensor:
        if self.options.context_noise <= 0:
            return context
        flat = context.reshape(-1)
        in_vocabulary = (flat < self.vocabulary) & (flat > START)
        noisy = (torch.rand(flat.shape, device=self.device) < self.options.context_noise) & in_vocabulary
        safe = torch.where(in_vocabulary, flat, torch.zeros_like(flat))
        return torch.where(noisy, self.corrupt(safe, slip_share=0.5), flat).reshape(context.shape)

    def batch(self, size: int, corrupt_rate: float | None = None, context_noise: bool = True, slip_share: float | None = None) -> Batch:
        corrupt_rate = self.options.corrupt_rate if corrupt_rate is None else corrupt_rate
        positions = self._positions(size)
        target = self.tokens[positions]
        is_rare = target >= self.vocabulary
        is_corrupted = (torch.rand(size, device=self.device) < corrupt_rate) & ~is_rare
        corrupted = self.corrupt(torch.where(is_rare, torch.zeros_like(target), target), slip_share)
        is_corrupted &= corrupted != target
        typed = torch.where(is_corrupted, corrupted, target)
        candidates = torch.cat([self.model_id[typed].unsqueeze(1), self.neighbors[typed]], dim=1)
        kinds = torch.cat([torch.zeros_like(typed).unsqueeze(1), self.neighbor_kinds[typed]], dim=1)
        found = candidates[:, 1:] == target.unsqueeze(1)
        label = torch.where(is_corrupted, found.long().argmax(1) + 1, torch.zeros_like(typed))
        valid = self.trusted[target] & self.has_neighbors[typed] & (~is_corrupted | found.any(1)) & (target > START)

        positions, candidates, kinds, label = positions[valid], candidates[valid], kinds[valid], label[valid]
        is_corrupted, is_rare = is_corrupted[valid], is_rare[valid]
        count = len(positions)
        left_offsets = torch.arange(-LEFT_WINDOW, 0, device=self.device)
        left = self.tokens[positions.unsqueeze(1) + left_offsets]
        right = self.tokens[positions.unsqueeze(1) + torch.arange(1, RIGHT_WINDOW + 1, device=self.device)]
        if context_noise:
            left, right = self._noisy_context(left), self._noisy_context(right)
        left, right = self.model_id[left], self.model_id[right]

        # The context is the sentence (text.sentence_window): a mark that ends the previous
        # sentence reads as <s>, and nothing before <s> belongs to this sentence or document.
        left = torch.where(torch.isin(left, self.sentence_ends), torch.full_like(left, START), left)
        starts = left == START
        after_start = starts.flip(1).cumsum(1).flip(1) - starts.long() > 0
        left = left.masked_fill(after_start, PAD)
        right_starts = (right == START).long().cumsum(1) > 0
        right = right.masked_fill(right_starts, PAD)
        right_ends = torch.isin(right, self.sentence_ends).long()
        right = right.masked_fill(right_ends.cumsum(1) - right_ends > 0, PAD)

        visible_right = torch.randint(0, RIGHT_WINDOW + 1, (count, 1), device=self.device)
        right = right.masked_fill(torch.arange(RIGHT_WINDOW, device=self.device).unsqueeze(0) >= visible_right, PAD).flip(1)

        is_short = torch.rand(count, device=self.device) < self.options.short_share
        kept = torch.randint(0, LEFT_WINDOW, (count, 1), device=self.device)
        distance_from_end = (-left_offsets).unsqueeze(0)
        # Shorten only contexts that reach further back than kept words; a document start nearer stays as it is.
        start_within = ((left == START) & (distance_from_end <= kept + 1)).any(1)
        is_short &= ~start_within
        left = left.masked_fill(is_short.unsqueeze(1) & (distance_from_end > kept + 1), PAD)
        left = left.masked_fill(is_short.unsqueeze(1) & (distance_from_end == kept + 1), START)
        return Batch(left, right, candidates, kinds, label, is_corrupted, is_rare)
