"""Plot a converted MySign sample as a strip of front-view frames.

Usage:
    python ml/mysign/plot.py ml/data/mysign/landmarks/Signer001/ABOVE.npz above.png
"""

import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

from convert import POSE_NAMES

HAND_EDGES = [
    (0, 1), (1, 2), (2, 3), (3, 4), (0, 5), (5, 6), (6, 7), (7, 8),
    (0, 9), (9, 10), (10, 11), (11, 12), (0, 13), (13, 14), (14, 15), (15, 16),
    (0, 17), (17, 18), (18, 19), (19, 20), (5, 9), (9, 13), (13, 17),
]
BODY_EDGES = [
    ("left_shoulder", "right_shoulder"), ("left_shoulder", "left_elbow"),
    ("left_elbow", "left_wrist"), ("right_shoulder", "right_elbow"),
    ("right_elbow", "right_wrist"), ("left_shoulder", "left_hip"),
    ("right_shoulder", "right_hip"), ("left_hip", "right_hip"),
    ("left_eye", "right_eye"), ("left_ear", "right_ear"),
]


def main(src: str, dest: str, panels: int = 6) -> None:
    d = np.load(src)
    pose, fps = d["pose"], int(d["fps"])
    idx = {n: i for i, n in enumerate(POSE_NAMES)}
    front = lambda p: (p[0], p[2])  # camera in front of the signer: x right, z up

    fig, axes = plt.subplots(1, panels, figsize=(3 * panels, 4.2))
    for ax, t in zip(axes, np.linspace(0, len(pose) - 1, panels).astype(int)):
        for a, b in BODY_EDGES:
            ax.plot(*zip(front(pose[t, idx[a]]), front(pose[t, idx[b]])), c="#555", lw=2)
        ax.scatter(*front(pose[t, idx["nose"]]), c="#555", s=12)
        for key, colour in (("left_hand", "#d1495b"), ("right_hand", "#00798c")):
            hand = d[key][t]
            for a, b in HAND_EDGES:
                ax.plot(*zip(front(hand[a]), front(hand[b])), c=colour, lw=1)
        ax.set_title(f"t = {t / fps:.2f} s")
        ax.set_aspect("equal")
        ax.axis("off")
    fig.suptitle(f"{d['signer_id']}  {d['gloss']}  (red: left hand, blue: right hand)")
    plt.tight_layout()
    plt.savefig(dest, dpi=110)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
