"""A small sign classifier: per-frame projection, temporal convolutions, then a
transformer over the 32 frames. About a million parameters, so it runs on a
phone in the browser. src/lib/signs/model.ts runs the same network in
TypeScript: change one, change the other (export.py writes a test for it)."""

from __future__ import annotations

import torch
from torch import nn

from features import FEATURES, FRAMES


class ConvBlock(nn.Module):
    """Depthwise temporal convolution followed by a feed-forward layer, with a residual."""

    def __init__(self, dim: int, kernel: int = 5, dropout: float = 0.1):
        super().__init__()
        self.depthwise = nn.Conv1d(dim, dim, kernel, padding=kernel // 2, groups=dim)
        self.norm = nn.LayerNorm(dim)
        self.ff = nn.Sequential(nn.Linear(dim, dim * 2), nn.GELU(), nn.Linear(dim * 2, dim))
        self.drop = nn.Dropout(dropout)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        y = self.depthwise(x.transpose(1, 2)).transpose(1, 2)
        return x + self.drop(self.ff(self.norm(y)))


class AttentionBlock(nn.Module):
    """Pre-norm transformer layer, written out so it exports cleanly to ONNX."""

    def __init__(self, dim: int, heads: int = 4, dropout: float = 0.1):
        super().__init__()
        self.heads = heads
        self.norm1 = nn.LayerNorm(dim)
        self.qkv = nn.Linear(dim, dim * 3)
        self.out = nn.Linear(dim, dim)
        self.norm2 = nn.LayerNorm(dim)
        self.ff = nn.Sequential(nn.Linear(dim, dim * 2), nn.GELU(), nn.Linear(dim * 2, dim))
        self.drop = nn.Dropout(dropout)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        b, t, d = x.shape
        h = self.heads
        q, k, v = self.qkv(self.norm1(x)).reshape(b, t, 3, h, d // h).permute(2, 0, 3, 1, 4)
        attn = torch.softmax(q @ k.transpose(-2, -1) * (d // h) ** -0.5, dim=-1)
        y = (attn @ v).transpose(1, 2).reshape(b, t, d)
        x = x + self.drop(self.out(y))
        return x + self.drop(self.ff(self.norm2(x)))


class SignModel(nn.Module):
    def __init__(self, classes: int, dim: int = 192, convs: int = 2, layers: int = 2, heads: int = 4,
                 kernel: int = 5, dropout: float = 0.2):
        super().__init__()
        # Everything the browser needs to rebuild the network (src/lib/signs/model.ts).
        self.config = {"classes": classes, "dim": dim, "convs": convs, "layers": layers, "heads": heads,
                       "kernel": kernel, "dropout": dropout}
        self.embed = nn.Sequential(nn.Linear(FEATURES, dim), nn.LayerNorm(dim), nn.GELU())
        self.position = nn.Parameter(torch.zeros(1, FRAMES, dim))
        self.convs = nn.Sequential(*[ConvBlock(dim, kernel, dropout=dropout / 2) for _ in range(convs)])
        self.attention = nn.Sequential(*[AttentionBlock(dim, heads, dropout=dropout / 2) for _ in range(layers)])
        self.head = nn.Sequential(nn.LayerNorm(dim), nn.Dropout(dropout), nn.Linear(dim, classes))

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        """x: (batch, 32, 188) features. Returns (batch, classes) logits."""
        h = self.convs(self.embed(x) + self.position)
        h = self.attention(h)
        return self.head(h.mean(dim=1))
