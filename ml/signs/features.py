"""Model inputs for sign recognition. The browser computes the same thing in
src/lib/signs/features.ts; export.py writes fixtures that test the two match.

Points are in image units: x and y are pixel coordinates divided by the
image height, so both axes use the same scale. y points down. "Left" and
"right" are the signer's own.
"""

from __future__ import annotations

import numpy as np

FEATURE_VERSION = 1

# MediaPipe pose landmarks the model uses, in this order.
POSE_NAMES = [
    "nose", "left_eye", "right_eye",
    "left_shoulder", "right_shoulder",
    "left_elbow", "right_elbow",
    "left_wrist", "right_wrist",
]
MEDIAPIPE_POSE_INDEX = [0, 2, 5, 11, 12, 13, 14, 15, 16]
POSE_MIRROR = [0, 2, 1, 4, 3, 6, 5, 8, 7]  # index of each point's left/right twin
LEFT_SHOULDER, RIGHT_SHOULDER = 3, 4

HAND_POINTS = 21
MIDDLE_MCP = 9  # wrist to middle-finger knuckle sets the hand's size

FEATURES = 9 * 2 + 2 * HAND_POINTS * 2 * 2 + 2  # 188
FRAMES = 32  # every sign is resampled to this many frames

# A frame is active when a visible wrist is higher than this many shoulder
# widths below the shoulder line. Hands at rest hang about 1.25 below.
ACTIVE_BELOW_SHOULDERS = 0.85
CLIP = 6.0


def frame_features(pose: np.ndarray, left: np.ndarray | None, right: np.ndarray | None) -> np.ndarray:
    """pose: (9, 2); left, right: (21, 2) or None when not detected. Returns (188,) float32."""
    pose = np.asarray(pose, np.float64)
    origin = (pose[LEFT_SHOULDER] + pose[RIGHT_SHOULDER]) / 2
    scale = max(float(np.linalg.norm(pose[LEFT_SHOULDER] - pose[RIGHT_SHOULDER])), 1e-6)

    parts = [((pose - origin) / scale).ravel()]
    flags = []
    for hand in (left, right):
        if hand is None:
            parts += [np.zeros(HAND_POINTS * 2), np.zeros(HAND_POINTS * 2)]
            flags.append(0.0)
            continue
        hand = np.asarray(hand, np.float64)
        size = max(float(np.linalg.norm(hand[MIDDLE_MCP] - hand[0])), 1e-6)
        parts.append(((hand - origin) / scale).ravel())
        parts.append(((hand - hand[0]) / size).ravel())
        flags.append(1.0)
    parts.append(np.array(flags))
    return np.clip(np.concatenate(parts), -CLIP, CLIP).astype(np.float32)


def is_active(pose: np.ndarray, left: np.ndarray | None, right: np.ndarray | None) -> bool:
    """True when a visible hand is raised into signing space."""
    pose = np.asarray(pose, np.float64)
    shoulder_y = (pose[LEFT_SHOULDER, 1] + pose[RIGHT_SHOULDER, 1]) / 2
    scale = max(float(np.linalg.norm(pose[LEFT_SHOULDER] - pose[RIGHT_SHOULDER])), 1e-6)
    for hand in (left, right):
        if hand is not None and (hand[0][1] - shoulder_y) / scale < ACTIVE_BELOW_SHOULDERS:
            return True
    return False


def resample_indices(length: int, frames: int = FRAMES) -> np.ndarray:
    """Evenly spaced frame indices, nearest frame; matches resampleIndices() in TypeScript."""
    if length <= 0:
        raise ValueError("empty sequence")
    return np.floor(np.arange(frames) * (length - 1) / max(frames - 1, 1) + 0.5).astype(np.int64)


def active_span(active: list[bool]) -> tuple[int, int] | None:
    """First and last active frame (inclusive), or None if no frame is active."""
    idx = [i for i, a in enumerate(active) if a]
    return (idx[0], idx[-1]) if idx else None


def sequence_features(pose: np.ndarray, left: np.ndarray, right: np.ndarray,
                      left_seen: np.ndarray, right_seen: np.ndarray, *, trim: bool = True) -> np.ndarray | None:
    """Trims a clip to its active span and resamples it. Shapes: pose (T, 9, 2),
    hands (T, 21, 2), seen flags (T,). Returns (FRAMES, FEATURES) or None if no
    sign. With trim=False the whole clip is used."""
    frames = [
        (pose[t], left[t] if left_seen[t] else None, right[t] if right_seen[t] else None)
        for t in range(len(pose))
    ]
    span = active_span([is_active(*f) for f in frames]) if trim else (0, len(frames) - 1)
    if span is None:
        return None
    start, end = span
    segment = frames[start : end + 1]
    return np.stack([frame_features(*segment[i]) for i in resample_indices(len(segment))])
