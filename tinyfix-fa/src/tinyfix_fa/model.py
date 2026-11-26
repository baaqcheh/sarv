"""Scores the typed word and its neighbors against the words on both sides.

Copied from tinyfix-ar (MIT, see LICENSE-tinyfix-ar), which has the same shape as tinyfix: two small GRUs and a dot product against candidate embeddings, plus two additions:
each candidate carries the kind of slip that links it to the typed word, and the context
summary sees the typed word (for a word outside the vocabulary, its unknown class).
"""

import torch
import torch.nn as nn
import torch.nn.functional as F

from tinyfix_fa.lexicon import KIND_COUNT, TYPED_KIND
from tinyfix_fa.text import PAD

LEFT_WINDOW = 32
RIGHT_WINDOW = 16


class MatMulLinear(nn.Module):
    """Linear layer that exports as MatMul so ONNX Runtime dynamic quantization applies."""

    def __init__(self, inputs: int, outputs: int):
        super().__init__()
        self.weight = nn.Parameter(nn.init.xavier_uniform_(torch.empty(inputs, outputs)))
        self.bias = nn.Parameter(torch.zeros(outputs))

    def forward(self, values: torch.Tensor) -> torch.Tensor:
        return values.matmul(self.weight) + self.bias


class Gru(nn.Module):
    """GRU built from MatMul layers because ONNX Runtime cannot quantize its GRU operator."""

    def __init__(self, inputs: int, hidden: int):
        super().__init__()
        self.hidden = hidden
        self.reset_gate = MatMulLinear(inputs + hidden, hidden)
        self.update_gate = MatMulLinear(inputs + hidden, hidden)
        self.proposal_input = MatMulLinear(inputs, hidden)
        self.proposal_state = MatMulLinear(hidden, hidden)

    def forward(self, sequence: torch.Tensor) -> torch.Tensor:
        state = sequence[:, 0, :1].mul(0).expand(-1, self.hidden)
        for step in range(sequence.shape[1]):
            current = sequence[:, step, :]
            joined = torch.cat([current, state], dim=-1)
            reset = torch.sigmoid(self.reset_gate(joined))
            update = torch.sigmoid(self.update_gate(joined))
            proposal = torch.tanh(self.proposal_input(current) + reset * self.proposal_state(state))
            state = (1 - update) * proposal + update * state
        return state


class WrongWordModel(nn.Module):
    def __init__(self, vocabulary_size: int, embedding: int, hidden: int):
        super().__init__()
        self.embedding = nn.Embedding(vocabulary_size, embedding, padding_idx=PAD)
        self.word_bias = nn.Embedding(vocabulary_size, 1, padding_idx=PAD)
        self.kind_embedding = nn.Embedding(KIND_COUNT, embedding)
        self.kind_bias = nn.Embedding(KIND_COUNT, 1)
        self.left = Gru(embedding, hidden)
        self.right = Gru(embedding, hidden)
        self.mix = MatMulLinear(hidden * 2 + embedding, hidden)
        self.project = MatMulLinear(hidden, embedding)
        nn.init.zeros_(self.kind_embedding.weight)
        nn.init.zeros_(self.kind_bias.weight)
        with torch.no_grad():
            self.kind_bias.weight[TYPED_KIND] = 1.0

    def forward(self, left: torch.Tensor, right: torch.Tensor, candidates: torch.Tensor, kinds: torch.Tensor) -> torch.Tensor:
        typed = self.embedding(candidates[:, 0])
        context = torch.cat([self.left(self.embedding(left)), self.right(self.embedding(right)), typed], dim=-1)
        summary = self.project(torch.tanh(self.mix(context)))
        vectors = self.embedding(candidates) + self.kind_embedding(kinds)
        scores = (vectors * summary.unsqueeze(1)).sum(-1)
        return scores + self.word_bias(candidates).squeeze(-1) + self.kind_bias(kinds).squeeze(-1)


class Attention(nn.Module):
    """Self-attention over the sentence, from MatMul layers so int8 quantization applies to its weights."""

    def __init__(self, width: int, heads: int):
        super().__init__()
        self.heads = heads
        self.query = MatMulLinear(width, width)
        self.key = MatMulLinear(width, width)
        self.value = MatMulLinear(width, width)
        self.output = MatMulLinear(width, width)

    def forward(self, values: torch.Tensor, blocked: torch.Tensor) -> torch.Tensor:
        batch, length, width = values.shape
        split = lambda x: x.reshape(batch, length, self.heads, width // self.heads).transpose(1, 2)  # noqa: E731
        query, key, value = split(self.query(values)), split(self.key(values)), split(self.value(values))
        logits = query.matmul(key.transpose(2, 3)) * (width // self.heads) ** -0.5
        weights = torch.softmax(logits + blocked, dim=-1)
        mixed = weights.matmul(value).transpose(1, 2).reshape(batch, length, width)
        return self.output(mixed)


class Block(nn.Module):
    def __init__(self, width: int, heads: int, feed_forward: int):
        super().__init__()
        self.attention_norm = nn.LayerNorm(width)
        self.attention = Attention(width, heads)
        self.feed_forward_norm = nn.LayerNorm(width)
        self.expand = MatMulLinear(width, feed_forward)
        self.contract = MatMulLinear(feed_forward, width)

    def forward(self, values: torch.Tensor, blocked: torch.Tensor) -> torch.Tensor:
        values = values + self.attention(self.attention_norm(values), blocked)
        return values + self.contract(F.gelu(self.expand(self.feed_forward_norm(values)), approximate="tanh"))


class SentenceWrongWordModel(nn.Module):
    """Reads the whole sentence at once: a small transformer encoder over the left context, the
    typed word and the right context, in reading order. Every word attends to every other word,
    so the reading of the typed word's slot can use the meaning of the whole sentence, on both
    sides. Its output at that slot is scored against the candidates as in WrongWordModel, which
    it replaces with the same inputs and output.
    """

    def __init__(self, vocabulary_size: int, embedding: int, width: int, layers: int, heads: int, feed_forward: int):
        super().__init__()
        self.embedding = nn.Embedding(vocabulary_size, embedding, padding_idx=PAD)
        self.word_bias = nn.Embedding(vocabulary_size, 1, padding_idx=PAD)
        self.kind_embedding = nn.Embedding(KIND_COUNT, embedding)
        self.kind_bias = nn.Embedding(KIND_COUNT, 1)
        self.widen = MatMulLinear(embedding, width)
        self.position = nn.Parameter(torch.randn(1, LEFT_WINDOW + 1 + RIGHT_WINDOW, width) * 0.02)
        self.blocks = nn.ModuleList(Block(width, heads, feed_forward) for _ in range(layers))
        self.final_norm = nn.LayerNorm(width)
        self.project = MatMulLinear(width, embedding)
        nn.init.zeros_(self.kind_embedding.weight)
        nn.init.zeros_(self.kind_bias.weight)
        with torch.no_grad():
            self.kind_bias.weight[TYPED_KIND] = 1.0

    def forward(self, left: torch.Tensor, right: torch.Tensor, candidates: torch.Tensor, kinds: torch.Tensor) -> torch.Tensor:
        # The right context arrives nearest word last (for the GRU); here it reads in order.
        sentence = torch.cat([left, candidates[:, :1], right.flip(1)], dim=1)
        values = self.widen(self.embedding(sentence)) + self.position
        blocked = (sentence == PAD).to(values.dtype).mul(-1e4)[:, None, None, :]
        for block in self.blocks:
            values = block(values, blocked)
        summary = self.project(self.final_norm(values[:, LEFT_WINDOW]))
        vectors = self.embedding(candidates) + self.kind_embedding(kinds)
        scores = (vectors * summary.unsqueeze(1)).sum(-1)
        return scores + self.word_bias(candidates).squeeze(-1) + self.kind_bias(kinds).squeeze(-1)


def build_model(config: dict) -> nn.Module:
    """The model a run's config.json describes; runs without an architecture are GRU runs."""
    if config.get("architecture", "gru") == "transformer":
        return SentenceWrongWordModel(
            config["vocabulary_size"], config["embedding"], config["width"], config["layers"], config["heads"], config["feed_forward"]
        )
    return WrongWordModel(config["vocabulary_size"], config["embedding"], config["hidden"])


def mask_empty(scores: torch.Tensor, candidates: torch.Tensor) -> torch.Tensor:
    return scores.masked_fill(candidates == PAD, -1e4)
