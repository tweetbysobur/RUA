#!/usr/bin/env python3
"""Draws the landing page hero: gold dunes, a walled path, a closed gate and one
traveller stopped at it. Original artwork made only from the maths below.

The scene is a height field and a few solids seen through a perspective camera,
lit by a low sun with cast shadows, then printed with a two-plate (gold and ink)
halftone screen on grained paper.

Needs numpy and Pillow (with AVIF and WebP). Run from anywhere:
    python3 web/scripts/hero.py                # writes web/src/landing/img/hero-*
    python3 web/scripts/hero.py --draft DIR    # half size PNGs, for looking at
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parent.parent / "src" / "landing" / "img"

INK = np.array([22, 20, 15], np.float32)
GOLD = np.array([212, 165, 55], np.float32)
PAPER = np.array([253, 251, 244], np.float32)

SUN = np.array([-0.80, 0.36, -0.30])
SUN = SUN / np.linalg.norm(SUN)

GATE_Z = 46.0
CAMERA_HEIGHT = 9.0


# ----- Terrain -----

def noise(x, z, seed):
    """Smooth value noise in [0, 1]."""
    xi, zi = np.floor(x), np.floor(z)
    fx, fz = x - xi, z - zi
    fx, fz = fx * fx * (3 - 2 * fx), fz * fz * (3 - 2 * fz)

    def rnd(a, b):
        return np.mod(np.sin(a * 127.1 + b * 311.7 + seed * 74.7) * 43758.5453, 1.0)

    top = rnd(xi, zi) * (1 - fx) + rnd(xi + 1, zi) * fx
    low = rnd(xi, zi + 1) * (1 - fx) + rnd(xi + 1, zi + 1) * fx
    return top * (1 - fz) + low * fz


def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def path_x(z):
    """Centre line of the path: it winds in from the left and meets the gate."""
    near = -1.0 - 3.2 * np.sin((z - 20) / 9.0) * smooth(GATE_Z, 30, z)
    far = -1.0 + 7.0 * np.sin((z - GATE_Z) / 22.0)
    return np.where(z <= GATE_Z, near, far)


def ridge(x, z, angle, length, sharp, seed):
    """Asymmetric dunes: a long windward slope, a sharp crest, a short slip face."""
    warp = (noise(x / (length * 1.3), z / (length * 1.3), seed) - 0.5) * length * 1.5
    u = (x * np.cos(angle) + z * np.sin(angle) + warp) / length
    p = u - np.floor(u)
    rise = smooth(0, 1, np.clip(p / sharp, 0, 1)) * 0.35 + np.clip(p / sharp, 0, 1) ** 1.7 * 0.65
    fall = np.clip((1 - p) / (1 - sharp), 0, 1) ** 1.25
    return np.where(p < sharp, rise, fall)


def height_exact(x, z):
    away = smooth(5.0, 24.0, np.abs(x - path_x(z)))
    near = ridge(x, z, 0.42, 27.0, 0.76, 1) * (1.2 + 3.0 * noise(x / 31, z / 31, 2))
    far = ridge(x, z, -0.30, 74.0, 0.72, 3) * (4.0 + 9.0 * noise(x / 90, z / 90, 4))
    swell = (noise(x / 17, z / 17, 5) - 0.5) * 0.9
    return (near + swell) * away + far * smooth(62, 150, z) * (0.35 + 0.65 * away)


# The height field is sampled once on a grid; lookups are then cheap.
STEP = 0.2
X0, X1, Z0, Z1 = -340.0, 340.0, 0.0, 440.0
_grid = None


def height(x, z):
    global _grid
    if _grid is None:
        gz = np.arange(Z0, Z1 + STEP, STEP)
        gx = np.arange(X0, X1 + STEP, STEP)
        _grid = np.concatenate([height_exact(*np.meshgrid(gx, part)).astype(np.float32) for part in np.array_split(gz, 24)])
    x, z = np.broadcast_arrays(x, z)
    u = np.clip((x - X0) / STEP, 0, _grid.shape[1] - 1.001)
    v = np.clip((z - Z0) / STEP, 0, _grid.shape[0] - 1.001)
    i, j = u.astype(np.int32), v.astype(np.int32)
    fu, fv = u - i, v - j
    top = _grid[j, i] * (1 - fu) + _grid[j, i + 1] * fu
    low = _grid[j + 1, i] * (1 - fu) + _grid[j + 1, i + 1] * fu
    return top * (1 - fv) + low * fv


def terrain_normal(x, z, eps):
    dx = (height(x + eps, z) - height(x - eps, z)) / (2 * eps)
    dz = (height(x, z + eps) - height(x, z - eps)) / (2 * eps)
    # Wind ripples, only visible up close.
    wave = (x * 0.55 + z * 0.83) * 5.2 + noise(x / 3, z / 3, 8) * 7
    ripple = np.cos(wave) * 0.11 * smooth(46, 20, z) * smooth(2.5, 5.0, np.abs(x - path_x(z)))
    n = np.stack([-dx - ripple * 0.55, np.ones_like(x), -dz - ripple * 0.83], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


# ----- Solids: path walls and the gate wall -----

def boxes():
    """(centre x, base y, centre z, half length, height, half depth, yaw)."""
    out = []
    for side in (-1, 1):
        for z0, z1, step in ((17.0, GATE_Z - 0.8, 2.6), (GATE_Z + 1.5, 120.0, 6.0)):
            z = z0
            while z < z1 - 0.1:
                zb = min(z + step, z1)
                xa, xb = path_x(np.array(z)) + side * 3.1, path_x(np.array(zb)) + side * 3.1
                dx, dz = float(xb - xa), zb - z
                out.append((float(xa + xb) / 2, 0.0, (z + zb) / 2, np.hypot(dx, dz) / 2 + 0.12, 1.15, 0.28, np.arctan2(dz, dx)))
                z = zb
    gx = float(path_x(np.array(GATE_Z)))
    for side in (-1, 1):
        # Gate towers, then the long wall that runs out across the sand.
        out.append((gx + side * 3.25, 0.0, GATE_Z, 0.85, 6.4, 0.9, 0.0))
        out.append((gx + side * 3.25, 6.4, GATE_Z, 1.05, 0.45, 1.1, 0.0))
        for i in range(12):
            cx = gx + side * (4.1 + 2.6 * i + 1.3)
            base = float(height(np.array(cx), np.array(GATE_Z))) * 0.85
            out.append((cx, 0.0, GATE_Z, 1.34, base + 3.1, 0.45, 0.0))
    out.append((gx, 4.75, GATE_Z, 2.45, 1.05, 0.55, 0.0))  # lintel
    return out


def ray_boxes(origin, direction, solid, best_t, hit, normal, local):
    """Nearest hit of rays with each box. origin and direction are (n, 3)."""
    for i, (cx, by, cz, hl, h, hd, yaw) in enumerate(solid):
        c, s = np.cos(yaw), np.sin(yaw)
        o = origin - np.array([cx, by + h / 2, cz])
        lo = np.stack([o[:, 0] * c + o[:, 2] * s, o[:, 1], -o[:, 0] * s + o[:, 2] * c], -1)
        ld = np.stack([direction[:, 0] * c + direction[:, 2] * s, direction[:, 1], -direction[:, 0] * s + direction[:, 2] * c], -1)
        ld = np.where(np.abs(ld) < 1e-6, 1e-6, ld)
        half = np.array([hl, h / 2, hd])
        t0, t1 = (-half - lo) / ld, (half - lo) / ld
        near, far = np.minimum(t0, t1), np.maximum(t0, t1)
        tn, tf = near.max(-1), far.min(-1)
        ok = (tn <= tf) & (tn > 0.05) & (tn < best_t)
        if not ok.any():
            continue
        best_t[ok] = tn[ok]
        hit[ok] = i
        axis = near[ok].argmax(-1)
        sign = -np.sign(ld[ok, axis])
        nl = np.zeros((ok.sum(), 3))
        nl[np.arange(len(axis)), axis] = sign
        normal[ok] = np.stack([nl[:, 0] * c - nl[:, 2] * s, nl[:, 1], nl[:, 0] * s + nl[:, 2] * c], -1)
        local[ok] = lo[ok] + ld[ok] * tn[ok, None]


def march_terrain(origin, direction, t_min, t_max, steps):
    n = len(direction)
    hit_t = np.full(n, np.inf)
    alive = np.arange(n)
    prev = np.full(n, t_min)
    for t in np.geomspace(t_min, t_max, steps):
        p = origin[alive] + direction[alive] * t
        below = p[:, 1] < height(p[:, 0], p[:, 2])
        if below.any():
            idx = alive[below]
            a, b = prev[idx].copy(), np.full(len(idx), t)
            for _ in range(7):  # bisect to the surface
                m = (a + b) / 2
                q = origin[idx] + direction[idx] * m[:, None]
                under = q[:, 1] < height(q[:, 0], q[:, 2])
                a, b = np.where(under, a, m), np.where(under, m, b)
            hit_t[idx] = b
            alive = alive[~below]
        prev[alive] = t
        if not len(alive):
            break
    return hit_t


def shadowed(points, solid):
    """1 where the sun reaches a point, 0 where terrain or a solid blocks it."""
    n = len(points)
    lit = np.ones(n)
    direction = np.broadcast_to(SUN, (n, 3))
    for t in np.geomspace(0.35, 90, 44):
        p = points + SUN * t
        depth = height(p[:, 0], p[:, 2]) - p[:, 1]
        lit = np.minimum(lit, 1 - smooth(-0.04 * t ** 0.5, 0.05, depth))
    near = np.where(points[:, 2] < 140)[0]
    if len(near):
        best = np.full(len(near), np.inf)
        ray_boxes(points[near], direction[near], solid, best, np.full(len(near), -1), np.zeros((len(near), 3)), np.zeros((len(near), 3)))
        lit[near[np.isfinite(best)]] = 0
    return lit


# ----- Picture -----

def render(width, height_px, horizon, focal, centre_x):
    """Continuous tone (0 dark to 1 light) and a gold amount for every pixel."""
    cam = np.array([0.0, CAMERA_HEIGHT, 0.0])
    ys, xs = np.mgrid[0:height_px, 0:width].astype(np.float64)
    horizon_px = horizon * height_px
    tone = np.ones((height_px, width))
    warmth = np.zeros((height_px, width))

    # Sky: bare paper, warming a little towards the horizon.
    sky = np.clip(ys / horizon_px, 0, 1)
    cloud = noise(xs / (width * 0.16), ys / (height_px * 0.022), 11) * 0.6 + noise(xs / (width * 0.05), ys / (height_px * 0.009), 12) * 0.4
    band = smooth(0.55, 0.85, sky) * smooth(1.02, 0.9, sky)
    warmth[:] = smooth(0.45, 1.05, sky) * 0.26 + band * smooth(0.52, 0.82, cloud) * 0.16

    # Only pixels that can see ground: from a little above the horizon down.
    top = max(0, int(horizon_px - focal * 0.16))
    mask = np.zeros_like(tone, bool)
    mask[top:] = True
    d = np.stack([(xs[mask] - width * centre_x) / focal, (horizon_px - ys[mask]) / focal, np.ones(mask.sum())], -1)
    origin = np.broadcast_to(cam, d.shape)

    ground_t = march_terrain(origin, d, 14.0, 420.0, 340)
    solid = boxes()
    wall_t = np.full(len(d), np.inf)
    which = np.full(len(d), -1)
    normal = np.zeros((len(d), 3))
    local = np.zeros((len(d), 3))
    ray_boxes(origin, d, solid, wall_t, which, normal, local)

    # The closed door: a plane set back inside the gate opening.
    gx = float(path_x(np.array(GATE_Z)))
    door_t = np.full(len(d), GATE_Z + 0.1)
    door_p = cam + d * door_t[:, None]
    door = (np.abs(door_p[:, 0] - gx) < 2.45) & (door_p[:, 1] < 4.9) & (door_p[:, 1] > 0)

    t = np.minimum(ground_t, wall_t)
    is_door = door & (door_t < t)
    t = np.where(is_door, door_t, t)
    seen = np.isfinite(t)
    point = cam + d[seen] * t[seen, None]
    on_wall = (wall_t[seen] <= ground_t[seen]) & ~is_door[seen]
    on_door = is_door[seen]
    on_ground = ~on_wall & ~on_door

    n = np.zeros_like(point)
    n[on_wall] = normal[seen][on_wall]
    n[on_door] = (0, 0, -1)
    z = point[:, 2]
    n[on_ground] = terrain_normal(point[on_ground, 0], z[on_ground], 0.12 + z[on_ground] * 0.002)

    lit = shadowed(point + n * 0.06, solid)
    facing = np.clip(n @ SUN, 0, 1)
    value = 0.17 + 0.12 * n[:, 1] + 0.78 * facing * lit
    # Sand darkens toward the near foreground, so the eye settles on the gate.
    value = value - 0.07 * smooth(34, 20, z)
    gold = np.full(len(point), 1.0)

    # Paved path between the walls.
    off = np.abs(point[:, 0] - path_x(z))
    paved = on_ground & (off < 2.85)
    stones = noise(point[:, 0] * 1.5, z * 0.9, 21)
    lift = np.where(z < GATE_Z, 0.26, 0.11)
    value[paved] = value[paved] * 0.82 + lift[paved] + (stones[paved] - 0.5) * 0.17
    gold[paved] = 0.55

    # Coursed stone on walls and towers.
    if on_wall.any():
        lp = local[seen][on_wall]
        course = (point[on_wall, 1] / 0.46)
        along = lp[:, 0] / 0.95 + np.floor(course) * 0.5
        joint = (np.abs(course - np.round(course)) < 0.07) | (np.abs(along - np.round(along)) < 0.035)
        block = noise(np.floor(along) * 1.7, np.floor(course) * 2.3, 31)
        stone = value[on_wall] * 0.92 + 0.06 + (block - 0.5) * 0.2
        stone = np.where(joint, stone * 0.62, stone)
        cap = (n[on_wall][:, 1] > 0.5)
        value[on_wall] = np.where(cap, stone + 0.14, stone)
        gold[on_wall] = 0.7

    # Plank door with a seam, iron bands and a bar across both leaves.
    if on_door.any():
        px, py = point[on_door, 0] - gx, point[on_door, 1]
        planks = np.abs((px / 0.49) - np.round(px / 0.49)) < 0.06
        grain = noise(px * 9, py * 0.8, 41)
        leaf = 0.17 + grain * 0.12 + 0.10 * smooth(0, 4.5, py)
        leaf = np.where(planks, 0.04, leaf)
        iron = (np.abs(py - 0.85) < 0.17) | (np.abs(py - 3.75) < 0.17)
        leaf = np.where(iron, 0.02, leaf)
        leaf = np.where(np.abs(px) < 0.07, 0.0, leaf)
        bar = (np.abs(py - 2.3) < 0.22) & (np.abs(px) < 2.3)
        leaf = np.where(bar, 0.52 + (grain - 0.5) * 0.1, leaf)
        value[on_door] = leaf
        gold[on_door] = 0.9

    # Distance: haze toward the paper.
    haze = 1 - np.exp(-np.clip(z - 55, 0, None) / 300.0)
    value = np.clip(value * (1 - haze) + 0.90 * haze, 0, 1)
    gold = gold * (1 - haze * 0.55)

    flat_tone, flat_gold = tone[mask], warmth[mask]
    flat_tone[seen], flat_gold[seen] = value, gold
    tone[mask], warmth[mask] = flat_tone, flat_gold
    return tone, warmth


def screen(coverage, pitch, angle):
    """AM halftone: round dots on a turned grid, growing into each other."""
    h, w = coverage.shape
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    c, s = np.cos(angle), np.sin(angle)
    u = (xs * c + ys * s) * (2 * np.pi / pitch)
    v = (-xs * s + ys * c) * (2 * np.pi / pitch)
    spot = (np.cos(u) + np.cos(v)) / 4 + 0.5
    edge = 1.6 / pitch
    dots = np.clip((spot - (1 - coverage)) / edge + 0.5, 0, 1) * smooth(0.0, 0.07, coverage)
    return np.where(coverage >= 0.996, 1, dots)


def printed(tone, warmth, pitch, seed):
    """Put the two plates on paper."""
    # Gold covers most of the mid and dark tones, ink is added for shadow.
    gold = np.clip((1.0 - tone) * 2.15, 0, 1) * warmth
    gold = np.where(tone >= 0.999, warmth, gold)
    ink = np.clip((0.56 - tone) / 0.54, 0, 1) ** 1.1 * np.clip(warmth * 2, 0, 1)

    def plate(cov, angle):
        # Part flat tint, part dots: the dots stay visible, forms stay readable.
        return (screen(cov, pitch, angle) * 0.68 + cov * 0.32)[..., None]

    g, k = plate(gold, np.radians(15)), plate(ink, np.radians(45))
    out = PAPER * (1 - g) + GOLD * g
    light = (np.clip((tone - 0.92) / 0.08, 0, 1) * np.clip(warmth * 1.5, 0, 1))[..., None]
    out = out * (1 - light * 0.35) + PAPER * light * 0.35
    out = out * (1 - k) + INK * k

    rng = np.random.default_rng(seed)
    h, w = tone.shape
    fine = rng.normal(0, 2.4, (h, w))
    soft = np.array(Image.fromarray((rng.random((h // 6, w // 6)) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC), np.float32)
    out += (fine + (soft - 128) * 0.028)[..., None]
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))


def traveller(image, project):
    """A hooded figure with a staff and pack, seen from behind, stopped at the gate."""
    depth = 31.0
    gx = float(path_x(np.array(depth)))
    foot_x, foot_y = project(gx - 0.1, 0.0, depth)
    _, top_y = project(gx - 0.1, 2.75, depth)
    unit = foot_y - top_y  # height of the figure in pixels
    scale = 4
    size = (image.width * scale, image.height * scale)

    def at(points):
        return [((foot_x + px * unit) * scale, (foot_y - py * unit) * scale) for px, py in points]

    body = Image.new("L", size, 0)
    draw = ImageDraw.Draw(body)
    # legs, cloak, shoulders and hood
    draw.polygon(at([(-0.11, 0.0), (-0.055, 0.0), (-0.015, 0.30), (-0.09, 0.30)]), fill=255)
    draw.polygon(at([(0.05, 0.015), (0.11, 0.015), (0.09, 0.30), (0.015, 0.30)]), fill=255)
    draw.polygon(at([(-0.21, 0.21), (-0.05, 0.17), (0.07, 0.22), (0.19, 0.20), (0.16, 0.52), (0.14, 0.70), (0.08, 0.79), (-0.09, 0.79), (-0.15, 0.69), (-0.17, 0.46)]), fill=255)
    hx, hy = at([(0.0, 0.87)])[0]
    r = 0.098 * unit * scale
    draw.ellipse([hx - r, hy - r * 1.08, hx + r, hy + r * 1.05], fill=255)
    draw.polygon(at([(-0.095, 0.86), (-0.015, 1.0), (0.095, 0.86)]), fill=255)
    # pack on the back
    draw.rounded_rectangle([*at([(-0.115, 0.70)])[0], *at([(0.125, 0.43)])[0]], radius=0.05 * unit * scale, fill=255)
    # staff and the arm holding it
    draw.line(at([(0.29, 0.0), (0.25, 0.93)]), fill=255, width=max(2, int(0.028 * unit * scale)))
    draw.line(at([(0.11, 0.68), (0.265, 0.55)]), fill=255, width=max(2, int(0.07 * unit * scale)))

    small = body.resize(image.size, Image.LANCZOS)

    # Shadow thrown to the right along the ground, away from the sun.
    shadow = Image.new("L", size, 0)
    sd = ImageDraw.Draw(shadow)
    sd.polygon(at([(-0.11, 0.0), (0.11, 0.015), (1.25, 0.20), (1.55, 0.26), (1.45, 0.31), (1.05, 0.26)]), fill=255)
    sd.line(at([(0.29, 0.0), (1.35, 0.36)]), fill=255, width=max(2, int(0.025 * unit * scale)))
    shadow = shadow.resize(image.size, Image.LANCZOS).filter(ImageFilter.GaussianBlur(unit * 0.012))

    base = np.array(image, np.float32)
    s = (np.array(shadow, np.float32) / 255 * 0.55)[..., None]
    base = base * (1 - s) + INK * s
    a = (np.array(small, np.float32) / 255)[..., None]
    # Rim light: the edge facing the sun picks up gold.
    shift = max(2, int(unit * 0.022))
    rim = np.clip(a - np.roll(a, shift, axis=1), 0, 1)
    figure = INK + (GOLD - INK) * rim * 0.95
    base = base * (1 - a) + figure * a
    rng = np.random.default_rng(7)
    base += rng.normal(0, 2.2, base.shape[:2])[..., None] * a
    return Image.fromarray(np.clip(base, 0, 255).astype(np.uint8))


def compose(width, height_px, horizon, focal, centre_x, pitch, seed):
    # Geometry is rendered at 1.5x and scaled down for clean edges.
    ss = 1.5
    w, h = int(width * ss), int(height_px * ss)
    tone, warmth = render(w, h, horizon, focal * ss, centre_x)

    def down(a):
        return np.array(Image.fromarray(a.astype(np.float32), mode="F").resize((width, height_px), Image.BOX))

    image = printed(down(tone), down(warmth), pitch, seed)

    def project(x, y, depth):
        return width * centre_x + focal * x / depth, horizon * height_px - focal * (y - CAMERA_HEIGHT) / depth

    return traveller(image, project)


CROPS = {
    # name: width, height, horizon, focal length, horizontal centre, halftone pitch
    "wide": (1920, 1200, 0.585, 1600, 0.52, 7.2),
    "phone": (780, 1456, 0.645, 1352, 0.53, 5.6),
}


def main():
    draft = "--draft" in sys.argv
    OUT.mkdir(parents=True, exist_ok=True)
    for name, (w, h, horizon, focal, centre, pitch) in CROPS.items():
        if draft:
            w, h, focal, pitch = w // 2, h // 2, focal // 2, pitch * 0.6
        image = compose(w, h, horizon, focal, centre, pitch, seed=len(name))
        if draft:
            path = Path(sys.argv[sys.argv.index("--draft") + 1]) / f"hero-{name}.png"
            image.save(path)
            print(path)
            continue
        image.save(OUT / f"hero-{name}.avif", quality=52, speed=4)
        image.save(OUT / f"hero-{name}.webp", quality=68, method=6)
        image.save(OUT / f"hero-{name}.jpg", quality=70, optimize=True, progressive=True)
        for ext in ("avif", "webp", "jpg"):
            f = OUT / f"hero-{name}.{ext}"
            print(f"{f.name}: {w}x{h}, {f.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
