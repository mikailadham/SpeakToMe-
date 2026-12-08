"""Model inputs for sign recognition. The browser computes the same thing in
src/lib/signs/features.ts; export.py writes fixtures that test the two match.

Points are in image units: x and y are pixel coordinates divided by the
image height, so both axes use the same scale. y points down. "Left" and
"right" are the signer's own.
"""

from __future__ import annotations

import numpy as np

FEATURE_VERSION = 2  # 2: hands resting on a table don't count as signing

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

# Seated signers often rest their hands on a table, above that line. A hand
# that stays still, lower than REST_BELOW_SHOULDERS, for REST_STILL_MS or
# more is resting, not signing: its palm centre moves less than REST_EXTENT
# shoulder widths. Holds in MySign signs that low rarely last that long.
REST_BELOW_SHOULDERS = 0.45
REST_STILL_MS = 700.0
REST_EXTENT = 0.2
REST_LOOKBACK_MS = 2000.0  # how far back a still stretch is traced
PALM = [0, 5, 9, 13, 17]  # wrist and knuckles: their centre ignores finger movement
FPS = 30.0  # MySign's frame rate, used to time training clips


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
    """True when a visible hand is raised past the activity line. Ignores
    resting: see active_frames() for that."""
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


def _resting(times: np.ndarray, seen: np.ndarray, low: np.ndarray, centre: np.ndarray) -> np.ndarray:
    """Frames where one hand rests: part of a still stretch at least REST_STILL_MS
    long. For each frame, walks back while the hand stays low and its palm
    centre stays within REST_EXTENT, skipping frames where it isn't seen.
    activeFrames() in features.ts does the same with loops."""
    t = len(times)
    lookback = int(np.max(np.searchsorted(times, times, side="right")
                          - np.searchsorted(times, times - REST_LOOKBACK_MS, side="left"))) if t else 0
    k = np.arange(lookback)
    j = np.arange(t)[:, None] - k[None, :]                                   # (t, lookback) frame walked to
    valid = (j >= 0) & (times[:, None] - times[np.maximum(j, 0)] <= REST_LOOKBACK_MS)
    jj = np.maximum(j, 0)
    seen_w = valid & seen[jj]
    stop = ~valid | (seen_w & ~low[jj])
    with np.errstate(invalid="ignore"):
        c = np.where(seen_w[..., None], centre[jj], np.nan)                  # (t, lookback, 2)
        extent = np.nan_to_num(np.fmax.accumulate(c, axis=1) - np.fmin.accumulate(c, axis=1)).max(-1)
    stop |= seen_w & (extent >= REST_EXTENT)
    stop[:, 0] = False
    first_stop = np.where(stop.any(1), stop.argmax(1), lookback)            # walk ends before this step
    in_run = seen_w & (k[None, :] < first_stop[:, None])
    start = np.where(in_run.any(1), j[np.arange(t), np.where(in_run, k, -1).max(1)], np.arange(t))
    ok = seen & low & (times - times[start] >= REST_STILL_MS)
    marks = np.zeros(t + 1, np.int64)
    np.add.at(marks, start[ok], 1)
    np.add.at(marks, np.arange(t)[ok] + 1, -1)
    return np.cumsum(marks[:t]) > 0


def active_frames(pose: np.ndarray, left: np.ndarray, right: np.ndarray,
                  left_seen: np.ndarray, right_seen: np.ndarray, times: np.ndarray | None = None) -> np.ndarray:
    """(T,) bool: a hand is raised past the activity line and isn't resting.
    times are in milliseconds; by default frames are FPS apart."""
    pose = np.asarray(pose, np.float64)
    t = len(pose)
    times = np.arange(t) * (1000.0 / FPS) if times is None else np.asarray(times, np.float64)
    origin = (pose[:, LEFT_SHOULDER] + pose[:, RIGHT_SHOULDER]) / 2
    scale = np.maximum(np.linalg.norm(pose[:, LEFT_SHOULDER] - pose[:, RIGHT_SHOULDER], axis=-1), 1e-6)
    active = np.zeros(t, bool)
    for hand, seen in ((left, left_seen), (right, right_seen)):
        hand = np.asarray(hand, np.float64)
        seen = np.asarray(seen, bool)
        wrist_y = (hand[:, 0, 1] - origin[:, 1]) / scale
        centre = (hand[:, PALM].mean(axis=1) - origin) / scale[:, None]
        raised = seen & (wrist_y < ACTIVE_BELOW_SHOULDERS)
        active |= raised & ~_resting(times, seen, wrist_y > REST_BELOW_SHOULDERS, centre)
    return active


def active_span(active: list[bool]) -> tuple[int, int] | None:
    """First and last active frame (inclusive), or None if no frame is active."""
    idx = [i for i, a in enumerate(active) if a]
    return (idx[0], idx[-1]) if idx else None


def sequence_features(pose: np.ndarray, left: np.ndarray, right: np.ndarray,
                      left_seen: np.ndarray, right_seen: np.ndarray, *, trim: bool = True,
                      times: np.ndarray | None = None) -> np.ndarray | None:
    """Trims a clip to its active span and resamples it. Shapes: pose (T, 9, 2),
    hands (T, 21, 2), seen flags (T,), times (T,) in ms. Returns (FRAMES, FEATURES)
    or None if no sign. With trim=False the whole clip is used."""
    frames = [
        (pose[t], left[t] if left_seen[t] else None, right[t] if right_seen[t] else None)
        for t in range(len(pose))
    ]
    span = (active_span(list(active_frames(pose, left, right, left_seen, right_seen, times))) if trim
            else (0, len(frames) - 1))
    if span is None:
        return None
    start, end = span
    segment = frames[start : end + 1]
    return np.stack([frame_features(*segment[i]) for i in resample_indices(len(segment))])
