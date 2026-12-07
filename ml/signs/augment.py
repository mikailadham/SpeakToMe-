"""Turn clean motion capture into something like a phone camera's view.

Input: one converted MySign sample (world coordinates in metres, +Z up,
signer facing -Y, signer's left at +X). Output: image-space points as
features.py expects them, with random camera, body, timing and tracking
noise, so the model doesn't learn the quirks of five mocap recordings.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from features import POSE_MIRROR

# Indices into the converter's 13-point pose (ml/mysign/convert.py POSE_NAMES)
# for the 9 points the model uses (features.py POSE_NAMES).
CONVERTED_POSE = [0, 1, 2, 5, 6, 7, 8, 9, 10]


@dataclass
class Clip:
    pose: np.ndarray        # (T, 9, 3) world
    left: np.ndarray        # (T, 21, 3)
    right: np.ndarray       # (T, 21, 3)


@dataclass
class Projected:
    pose: np.ndarray        # (T, 9, 2) image units
    left: np.ndarray        # (T, 21, 2)
    right: np.ndarray
    left_seen: np.ndarray   # (T,) bool
    right_seen: np.ndarray


# MediaPipe and SMPL-X put the hand's points in slightly different places:
# MediaPipe's wrist sits further towards the fingers and its knuckles further
# back, so its palm looks about 20% shorter. This is how far each MediaPipe
# point lies from the SMPL-X one along the palm (wrist to middle knuckle), in
# palm lengths, measured by running MediaPipe on Blender renders of MySign
# (ml/mysign/render_video.py). Without it, every handshape looks stretched.
MEDIAPIPE_HAND_ALONG = np.array([
    0.09,                       # wrist
    -0.08, -0.05, -0.05, -0.05,  # thumb
    -0.07, -0.03, -0.02, -0.06,  # index
    -0.15, -0.04, -0.02, -0.09,  # middle
    -0.10, 0.01, 0.02, 0.01,     # ring
    -0.03, 0.03, 0.02, 0.03,     # pinky
])


def like_mediapipe(hand: np.ndarray) -> np.ndarray:
    """Moves SMPL-X hand points (T, 21, 3) to where MediaPipe would put them."""
    palm = hand[:, 9] - hand[:, 0]
    return hand + MEDIAPIPE_HAND_ALONG[None, :, None] * palm[:, None, :]


def load_clip(npz) -> Clip:
    return Clip(
        pose=np.asarray(npz["pose"], np.float64)[:, CONVERTED_POSE],
        left=like_mediapipe(np.asarray(npz["left_hand"], np.float64)),
        right=like_mediapipe(np.asarray(npz["right_hand"], np.float64)),
    )


def mirror(clip: Clip) -> Clip:
    """Left-handed version: reflect across the body's midline and swap sides."""
    flip = np.array([-1.0, 1.0, 1.0])
    return Clip(pose=clip.pose[:, POSE_MIRROR] * flip, left=clip.right * flip, right=clip.left * flip)


def reshape_body(clip: Clip, rng: np.random.Generator, amount: float = 0.12) -> Clip:
    """Random shoulder width and arm, forearm and hand lengths. All five MySign
    signers share one body, so without this the model would know only one."""
    pose, left, right = clip.pose.copy(), clip.left.copy(), clip.right.copy()
    r = lambda: 1.0 + rng.uniform(-amount, amount)
    mid = (pose[:, 3:4] + pose[:, 4:5]) / 2
    # MediaPipe puts the shoulders a little closer together than the SMPL-X joints.
    shoulder_scale = rng.uniform(0.85, 1.1)
    for side, (sh, el, wr, hand) in {"l": (3, 5, 7, left), "r": (4, 6, 8, right)}.items():
        upper, fore, palm = r(), r(), r()
        old_sh, old_el, old_wr = pose[:, sh].copy(), pose[:, el].copy(), pose[:, wr].copy()
        new_sh = mid[:, 0] + shoulder_scale * (old_sh - mid[:, 0])
        new_el = new_sh + upper * (old_el - old_sh)
        new_wr = new_el + fore * (old_wr - old_el)
        hand[:] = new_wr[:, None] + palm * (hand - old_wr[:, None])
        pose[:, sh], pose[:, el], pose[:, wr] = new_sh, new_el, new_wr
    head = pose[:, :3]
    pose[:, :3] = mid + r() * (head - mid)
    return Clip(pose=pose, left=left, right=right)


def _hand_basis(hand: np.ndarray) -> np.ndarray:
    """(T, 3, 3) rows: along the palm (wrist to middle knuckle), across it, and out of it."""
    along = hand[:, 9] - hand[:, 0]
    across = hand[:, 5] - hand[:, 17]
    along = along / np.maximum(np.linalg.norm(along, axis=-1, keepdims=True), 1e-6)
    out = np.cross(along, across)
    out = out / np.maximum(np.linalg.norm(out, axis=-1, keepdims=True), 1e-6)
    return np.stack([along, np.cross(out, along), out], axis=1)


def vary_signing(clip: Clip, rng: np.random.Generator) -> Clip:
    """How one signer differs from another making the same sign: bigger or
    smaller movements, signed a little higher, lower or to the side, and
    looser or tighter handshapes. Five signers alone don't cover this."""
    pose, left, right = clip.pose.copy(), clip.left.copy(), clip.right.copy()
    for wr, el, hand in ((7, 5, left), (8, 6, right)):
        # Movement size and place: scale each hand's path about its mean, then shift it.
        centre = hand[:, 0].mean(axis=0)
        scale = rng.uniform(0.8, 1.25)
        shift = rng.normal(0, [0.03, 0.02, 0.04])
        moved = centre + scale * (hand[:, 0] - centre) + shift
        delta = moved - hand[:, 0]
        hand += delta[:, None]
        pose[:, wr] += delta
        pose[:, el] += delta * 0.5
        # Handshape: a fixed nudge to each finger point, in the hand's own frame.
        size = np.linalg.norm(hand[:, 9] - hand[:, 0], axis=-1).mean()
        nudge = rng.normal(0, 0.07 * size, (21, 3))
        nudge[0] = 0
        hand += np.einsum("pk,tkd->tpd", nudge, _hand_basis(hand))
    return Clip(pose=pose, left=left, right=right)


def add_lowering(clip: Clip, rng: np.random.Generator) -> Clip:
    """MySign clips stop mid-sign. In the app a sign ends when the hands drop,
    so append a few frames easing back towards the starting rest pose."""
    n = int(rng.integers(0, 10))
    if n == 0:
        return clip
    w = (np.arange(1, n + 1) / n)[:, None, None]
    ease = lambda a: a[-1:] * (1 - w) + a[:1] * w
    return Clip(
        pose=np.concatenate([clip.pose, ease(clip.pose)]),
        left=np.concatenate([clip.left, ease(clip.left)]),
        right=np.concatenate([clip.right, ease(clip.right)]),
    )


def time_warp(clip: Clip, rng: np.random.Generator) -> Clip:
    """Uneven signing speed: resample time with a random curve and length."""
    t = len(clip.pose)
    new_len = max(4, int(round(t * rng.uniform(0.75, 1.3))))
    u = np.linspace(0, 1, new_len) ** rng.uniform(0.8, 1.25)
    src = u * (t - 1)
    lo = np.floor(src).astype(int)
    hi = np.minimum(lo + 1, t - 1)
    f = (src - lo)[:, None, None]
    lerp = lambda a: a[lo] * (1 - f) + a[hi] * f
    return Clip(pose=lerp(clip.pose), left=lerp(clip.left), right=lerp(clip.right))


def look_at_camera(target: np.ndarray, yaw: float, pitch: float, distance: float):
    """Camera position and basis for a camera looking at target from the signer's front."""
    direction = np.array([np.sin(yaw) * np.cos(pitch), -np.cos(yaw) * np.cos(pitch), np.sin(pitch)])
    position = target + distance * direction
    forward = target - position
    forward /= np.linalg.norm(forward)
    right = np.cross(forward, [0.0, 0.0, 1.0])
    right /= np.linalg.norm(right)
    up = np.cross(right, forward)
    return position, right, up, forward


def project(clip: Clip, rng: np.random.Generator, *, random_camera: bool = True) -> Projected:
    """A phone camera in front of the signer, at a random angle, distance,
    height, lens and orientation. Points outside the picture are treated as
    not detected for hands, as MediaPipe would."""
    chest = (clip.pose[0, 3] + clip.pose[0, 4]) / 2 - np.array([0, 0, 0.12])
    if random_camera:
        yaw = np.radians(rng.uniform(-30, 30))
        pitch = np.radians(rng.uniform(-15, 20))
        distance = rng.uniform(0.7, 1.6)
        fov = np.radians(rng.uniform(55, 75))
        aspect = rng.choice([4 / 3, 3 / 4, 16 / 9, 9 / 16])
        target = chest + rng.normal(0, [0.05, 0.0, 0.08])
    else:
        yaw, pitch, distance, fov, aspect, target = 0.0, 0.0, 1.0, np.radians(65), 3 / 4, chest
    position, right, up, forward = look_at_camera(target, yaw, pitch, distance)
    # Rotate the image slightly, as a phone on a stand is rarely level.
    roll = np.radians(rng.uniform(-6, 6)) if random_camera else 0.0
    focal = 0.5 / np.tan(fov / 2)  # in image heights
    width = aspect  # image width in image heights

    def to_image(points: np.ndarray) -> np.ndarray:
        v = points - position
        xc, yc, zc = v @ right, v @ up, np.maximum(v @ forward, 1e-3)
        x, y = focal * xc / zc, -focal * yc / zc
        c, s = np.cos(roll), np.sin(roll)
        return np.stack([width / 2 + c * x - s * y, 0.5 + s * x + c * y], axis=-1)

    pose, left, right_hand = to_image(clip.pose), to_image(clip.left), to_image(clip.right)

    def seen(hand: np.ndarray) -> np.ndarray:
        wrist = hand[:, 0]
        inside = (wrist[:, 0] > 0) & (wrist[:, 0] < width) & (wrist[:, 1] > 0) & (wrist[:, 1] < 1)
        return inside

    return Projected(pose, left, right_hand, seen(left), seen(right_hand))


def _wobble(rng: np.random.Generator, shape: tuple, sigma: np.ndarray, every: float = 4.0) -> np.ndarray:
    """Noise that drifts smoothly over a few frames, like a tracker's errors,
    plus a little frame-to-frame jitter. sigma broadcasts over (points, 1)."""
    t = shape[0]
    keys = max(2, int(t / every) + 2)
    knots = rng.normal(0, 1, (keys,) + shape[1:])
    pos = np.linspace(0, keys - 1, t)
    lo = np.floor(pos).astype(int)
    hi = np.minimum(lo + 1, keys - 1)
    f = (pos - lo)[:, None, None]
    slow = knots[lo] * (1 - f) + knots[hi] * f
    return sigma * (0.85 * slow + 0.5 * rng.normal(0, 1, shape))


# Tracking error per point, relative to the clip's level, measured by running
# MediaPipe on Blender renders of MySign (ml/mysign/render_video.py): fingertips
# and the pose model's wrists and elbows wander most.
POSE_ERROR = np.array([1.0, 0.8, 0.8, 0.8, 0.8, 1.6, 1.6, 2.4, 2.4])[:, None]
HAND_ERROR = np.array([1.0] + [1.0, 1.1, 1.3, 1.8] * 5)[:, None]


def tracking_noise(p: Projected, rng: np.random.Generator) -> Projected:
    """MediaPipe-like errors: points wander a few percent of the shoulder width,
    the whole of each hand drifts, and some frames lose a hand."""
    t = len(p.pose)
    sw = np.linalg.norm(p.pose[:, 3] - p.pose[:, 4], axis=1).mean()
    level = rng.uniform(0.5, 1.6)  # cameras, light and skin tones differ
    pose = p.pose + _wobble(rng, p.pose.shape, 0.02 * level * sw * POSE_ERROR)
    hands = []
    for hand in (p.left, p.right):
        whole = _wobble(rng, (t, 1, 2), 0.015 * level * sw * np.ones((1, 1)), every=6.0)
        hands.append(hand + whole + _wobble(rng, hand.shape, 0.028 * level * sw * HAND_ERROR))
    drop = rng.uniform(0, 0.1)
    return Projected(
        pose, hands[0], hands[1],
        p.left_seen & (rng.random(t) > drop),
        p.right_seen & (rng.random(t) > drop),
    )


def augment(clip: Clip, rng: np.random.Generator) -> Projected:
    if rng.random() < 0.5:
        clip = mirror(clip)
    clip = reshape_body(clip, rng)
    clip = vary_signing(clip, rng)
    clip = add_lowering(clip, rng)
    clip = time_warp(clip, rng)
    return tracking_noise(project(clip, rng), rng)


def plain(clip: Clip) -> Projected:
    """No augmentation: straight-on camera, for checks and fixtures."""
    rng = np.random.default_rng(0)
    return project(clip, rng, random_camera=False)
