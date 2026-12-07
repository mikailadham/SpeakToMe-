"""MySign samples as training data, with fresh camera augmentation each epoch."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import numpy as np
import torch
from torch.utils.data import Dataset

from augment import Clip, augment, load_clip, plain
from features import sequence_features


@dataclass
class Sample:
    clip: Clip
    label: int
    gloss: str
    signer: str


def load_samples(root: Path) -> tuple[list[Sample], list[str]]:
    """Loads every converted sample under root/landmarks. Returns samples and the sorted gloss list."""
    files = sorted((root / "landmarks").glob("*/*.npz"))
    if not files:
        raise SystemExit(f"No converted samples in {root}/landmarks. Run ml/mysign/convert.py first.")
    raw = []
    for f in files:
        d = np.load(f)
        raw.append((load_clip(d), str(d["gloss"]), str(d["signer_id"])))
    glosses = sorted({g for _, g, _ in raw})
    index = {g: i for i, g in enumerate(glosses)}
    return [Sample(c, index[g], g, s) for c, g, s in raw], glosses


class SignDataset(Dataset):
    def __init__(self, samples: list[Sample], *, train: bool, seed: int = 0):
        self.samples = samples
        self.train = train
        self.seed = seed
        self.epoch = 0

    def __len__(self) -> int:
        return len(self.samples)

    def set_epoch(self, epoch: int) -> None:
        self.epoch = epoch

    def __getitem__(self, i: int):
        sample = self.samples[i]
        rng = np.random.default_rng((self.seed, self.epoch, i))
        for _ in range(5):
            view = augment(sample.clip, rng) if self.train else plain(sample.clip)
            x = sequence_features(view.pose, view.left, view.right, view.left_seen, view.right_seen)
            if x is not None:
                break
        else:
            # A few signs are made at waist height and never raise a hand past
            # the activity line (BELT, FAT). Use the whole clip for those.
            x = sequence_features(view.pose, view.left, view.right, view.left_seen, view.right_seen, trim=False)
        return torch.from_numpy(x), sample.label
