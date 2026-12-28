#!/usr/bin/env python3
"""Experimental (WIP) architectural plate studies for the racing world.

This file is a work-in-progress drawing bench, not the generator for the shipped
scenery.  The maintained generator is scenery-generation/render_scenery_plates.py,
which renders the plates used from public/assets/scenery/.  None of the studies
here are imported by the game.

The studies below draw deterministic geometry, shading, optics, and procedural
materials in Pillow/NumPy; no photographs, traced silhouettes, downloaded image
textures, or generated people are used.  Outputs go only to
scenery-generation/source/ studies; this script never writes public/assets,
never calls ComfyUI, and maintains no manifest.

Run from the repository root with Python 3 + Pillow + NumPy:
  python3 scenery-generation/generate_scenery.py
  python3 scenery-generation/generate_scenery.py --only tst
"""

from __future__ import annotations

import argparse
import math
import random
from pathlib import Path
from typing import Any, Callable

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "scenery-generation" / "source"
R = Image.Resampling.LANCZOS


def rgb(c: Any) -> tuple[int, int, int]:
    return tuple(int(max(0, min(255, round(v)))) for v in c[:3])


def mix(a: Any, b: Any, t: float) -> tuple[int, int, int]:
    return rgb([x + (y - x) * t for x, y in zip(a, b)])


def smooth(x: Any) -> Any:
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def canvas(w: int, h: int, bg: Any) -> Image.Image:
    return Image.new("RGB", (w, h), rgb(bg))


def poly(d: ImageDraw.ImageDraw, points: Any, fill: Any, outline: Any = None, width: int = 1) -> None:
    d.polygon([(int(round(x)), int(round(y))) for x, y in points], fill=fill, outline=outline, width=width)


def line(d: ImageDraw.ImageDraw, points: Any, fill: Any, width: int = 1) -> None:
    d.line([(int(round(x)), int(round(y))) for x, y in points], fill=fill, width=width)


def ellipse(d: ImageDraw.ImageDraw, box: Any, fill: Any = None, outline: Any = None, width: int = 1) -> None:
    d.ellipse(tuple(int(round(v)) for v in box), fill=fill, outline=outline, width=width)


def paste_alpha(dst: Image.Image, src: Image.Image, x0: int, y0: int) -> None:
    """Centerpaste with clipping; directly modifying dst is intentional."""
    x0 -= src.width // 2
    y0 -= src.height // 2
    box = (max(0, -x0), max(0, -y0), min(src.width, dst.width - x0), min(src.height, dst.height - y0))
    if box[2] > box[0] and box[3] > box[1]:
        dst.paste(src, (x0 + box[0], y0 + box[1]), box)


def noise(w: int, h: int, seed: int, octaves: tuple[tuple[int, int, float], ...]) -> np.ndarray:
    """Seeded band-limited cloud noise over any w/h, normalized to [-1, 1]."""
    r = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float32)
    for gw, gh, weight in octaves:
        a = r.standard_normal((max(2, gh), max(2, gw)), dtype=np.float32)
        im = Image.fromarray(a, "F").resize((w, h), Image.Resampling.BICUBIC)
        out += np.asarray(im) * weight
    return np.tanh(out / max(0.0001, np.std(out)) * 0.85)


def gradient(w: int, h: int, stops: list[tuple[float, Any]], horizontal: bool = False) -> Image.Image:
    stops = sorted(stops)
    t = np.linspace(0, 1, w if horizontal else h, dtype=np.float32)
    pos = np.array([s[0] for s in stops], np.float32)
    colors = np.array([s[1][:3] for s in stops], np.float32)
    e = np.stack([np.interp(t, pos, colors[:, i]) for i in range(3)], axis=-1)
    if horizontal:
        array = np.broadcast_to(e[None, :, :], (h, w, 3)).astype(np.uint8).copy()
    else:
        array = np.broadcast_to(e[:, None, :], (h, w, 3)).astype(np.uint8).copy()
    return Image.fromarray(array, "RGB")


def haze(im: Image.Image, amount: float, color: Any) -> Image.Image:
    a = np.asarray(im, np.float32)
    return Image.fromarray(np.clip(a * (1 - amount) + np.array(color[:3], np.float32) * amount, 0, 255).astype(np.uint8), "RGB")


def overlay(im: Image.Image, base: Image.Image, mask: Image.Image | np.ndarray) -> Image.Image:
    a = np.asarray(im, np.float32)
    b = np.asarray(base, np.float32)
    m = np.asarray(mask, np.float32)
    if m.ndim == 2:
        m = m[..., None]
    return Image.fromarray(np.clip(a * (1 - m) + b * m, 0, 255).astype(np.uint8), "RGB")


def gaussian(im: Image.Image, pixels: float) -> Image.Image:
    if pixels <= 1.25:
        return im.filter(ImageFilter.GaussianBlur(pixels))
    small = im.resize((max(1, im.width // 2), max(1, im.height // 2)), R)
    return small.filter(ImageFilter.GaussianBlur(pixels / 2)).resize(im.size, Image.Resampling.BICUBIC)


def light_glow(im: Image.Image, lights: list[tuple[float, float, float, tuple[int, int, int], float]], strength: float = 0.95) -> None:
    w, h = im.size
    layer = Image.new("RGB", (w, h), (0, 0, 0))
    d = ImageDraw.Draw(layer)
    for x, y, radius, color, power in lights:
        if power <= 0.001:
            continue
        c = rgb([v * power for v in color])
        for scale, gain in ((2.6, 0.20), (1.25, 0.42), (0.39, 1.0)):
            rr = max(0.6, radius * scale)
            d.ellipse((x - rr, y - rr * 1.24, x + rr, y + rr * 1.24), fill=rgb([v * gain for v in c]))
    layer = layer.resize((w // 2, h // 2), R)
    layer = layer.filter(ImageFilter.GaussianBlur(0.42 if w >= 1024 else 0.25))
    layer = layer.resize((w, h), Image.Resampling.BICUBIC)
    im.paste(Image.blend(im, Image.fromarray(np.maximum(np.asarray(im), np.asarray(layer)), "RGB"), strength))


def finish_material(im: Image.Image, seed: int, grain: float = 1.5, soft: float = 0.22) -> Image.Image:
    """Local material grain, fine focus and restrained optics unique to each plate."""
    a = np.asarray(im.convert("RGB"), np.float32)
    h, w = a.shape[:2]
    rng = np.random.default_rng(seed)
    if soft > 0:
        b = gaussian(im, soft)
        a = a * 0.92 + np.asarray(b, np.float32) * 0.08
    if grain:
        n = rng.normal(0, grain, (h, w, 1)).astype(np.float32)
        chroma = rng.normal(0, grain * 0.28, (h, w, 3)).astype(np.float32)
        a = a + n + chroma
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx, ny = (xx / (w - 1) * 2 - 1), (yy / (h - 1) * 2 - 1)
    vignette = 1 - 0.055 * np.clip((nx * nx * 0.48 + ny * ny * 0.56) - 0.19, 0, 2)
    a = np.clip(a * vignette[:, :, None], 0, 255).astype(np.uint8)
    return Image.fromarray(a, "RGB")


# ---------------------------------------------------------------------------
# Mutable water / coastal imagery shared by the HKCEC, promenade and riverfront.
# ---------------------------------------------------------------------------


def water(
    d: ImageDraw.ImageDraw, im: Image.Image, width: int, y0: float, seed: int,
    top: Any, deep: Any, front: Any, glints: list[tuple[float, float, float, float, Any]],
    horizon_lights: list[tuple[float, float, float, float, tuple[int, int, int]]],
) -> None:
    """Layered gradient, ripples with perspective, and fragmented specular pools."""
    rng = random.Random(seed)
    h = im.height - y0
    d.rectangle((0, y0, width, im.height), fill=top)
    wg = gradient(width, int(h), [(0, top), (0.19, deep), (0.81, mix(deep, front, 0.35)), (1, front)])
    im.paste(wg, (0, int(y0)))
    for _ in range(2500):
        y = im.height - (im.height - y0) * rng.random() ** 2.05
        f = max(0.01, (y - y0) / h)
        x = rng.uniform(0, width)
        length = rng.uniform(4, 31) * f ** 1.25 + 1
        col = mix(deep, (157, 204, 225), rng.uniform(0.2, 0.65)) if rng.random() < 0.72 else mix(deep, top, rng.uniform(0.32, 1))
        d.line([(x - length, y + rng.uniform(-1.1, 1.1)), (x + length, y + rng.uniform(-1.0, 1.0))], col, width=1 if f < 0.38 else 2)
    for cx, ry, spread, count, tint in glints:
        for _ in range(count):
            f = rng.random() ** 1.48
            y = y0 + ry * f * h
            x = cx + rng.gauss(0, 1) * spread * (0.2 + f * 0.96)
            ll = rng.uniform(1.5, 3.5 + 23 * f)
            col = mix(deep, tint, rng.uniform(0.26, 0.68))
            d.line([(x - ll, y), (x + ll * rng.uniform(0.27, 0.93), y + rng.uniform(-1, 1))], col, width=1 if f < 0.43 else rng.choice((1, 1, 2)))
    for ix, fx, power, spread, i_color in horizon_lights:
        for _ in range(int(85 * power)):
            f = rng.random() ** 1.64
            yy = y0 + 2 + f * h * 0.92
            xx = ix + (fx - ix) * f + rng.gauss(0, spread * (0.18 + f))
            ll = rng.uniform(1.5, 3 + 22 * f)
            c = rgb(i_color)
            d.line([(xx - ll, yy), (xx + ll * 0.61, yy)], mix(deep, c, 0.47), width=1 if f < 0.42 else 2)


def coastal_haze(im: Image.Image, horizon: int, seed: int) -> None:
    rng = random.Random(seed)
    d = ImageDraw.Draw(im, "RGBA")
    for _ in range(42):
        x = rng.uniform(0, im.width)
        y = rng.uniform(horizon - 170, horizon + 40)
        w, h = rng.uniform(80, 390), rng.uniform(8, 47)
        d.ellipse((x - w, y - h, x + w, y + h), fill=(230, 236, 237, rng.randint(6, 16)))
    im.paste(gaussian(im, 4))


def small_tree(d: ImageDraw.ImageDraw, rng: random.Random, x: float, y: float, s: float, season: int) -> None:
    """An individual irregular canopy, layered dark foliage and lit specular clusters."""
    palettes = [(88, 126, 43), (117, 133, 47), (46, 85, 42), (147, 144, 55), (34, 68, 38), (136, 142, 63)]
    pal = palettes[season % len(palettes)]
    for j in range(rng.randint(5, 9)):
        xx = x + rng.uniform(-s * 0.58, s * 0.58)
        yy = y - rng.uniform(0, s * 0.65)
        rx, ry = s * rng.uniform(0.36, 0.70), s * rng.uniform(0.24, 0.39)
        col = mix(pal, (30, 50, 35), rng.uniform(0, 0.53))
        d.ellipse((xx - rx, yy - ry, xx + rx, yy + ry), col)
        for _ in range(3):
            ox, oy = xx + rng.uniform(-rx, rx) * 0.73, yy - rng.uniform(-ry, ry) * 0.7
            d.ellipse((ox - rx * 0.35, oy - ry * 0.21, ox + rx * 0.35, oy + ry * 0.28), mix(col, (196, 190, 130), rng.uniform(0.14, 0.38)))


def mullions(
    d: ImageDraw.ImageDraw, box: tuple[float, float, float, float], cols: int, rows: int,
    frame: Any, reflection: tuple[Any, Any, Any], rng: random.Random, bands: bool = False,
    alpha: int = 255, mullion: Any = (105, 126, 140), sill: bool = True,
) -> None:
    x, y, w, h = box
    for r in range(rows):
        for c in range(cols):
            l, t, rr, bb = x + c * w / cols, y + r * h / rows, x + (c + 1) * w / cols, y + (r + 1) * h / rows
            inset = min(w / cols, h / rows) * rng.uniform(0.10, 0.19)
            col = mix(reflection[0], reflection[1], rng.uniform(0, 0.73))
            if bands:
                col = mix(col, reflection[2], smooth(np.linspace(0, 1, max(2, int(bb - t))))[round((bb - t) * (2 if r % 3 == 0 else 1))])
            d.rectangle((l + inset, t + inset, rr - inset, bb - inset * 0.5), fill=col)
            if inset > 2:
                d.line((l + inset + 1, t + inset + 2, l + inset + 1, bb - inset * 0.5 - 1), mix(col, (218, 234, 236), .41), width=1)
                if inset > 4 and rng.random() < 0.30:
                    yy = rng.uniform(t + inset * 2, bb - inset * 2)
                    d.polygon([(l + inset, yy), (rr - inset, yy - rng.uniform(0, 6)), (rr - inset, yy + rng.uniform(3, 12))], fill=mix(col, (206, 224, 233), .19))
            d.rectangle((l, t, rr, bb), outline=frame, width=max(1, round(inset * 0.43)))
            if inset >= 3.1:
                d.rectangle((l - 1, bb - inset * 0.23, rr + 1, bb - inset * 0.01), fill=frame)
    if sill:
        d.rectangle((x, y + h - 3, x + w, y + h), fill=frame)
    if alpha < 255:
        pass  # The pass is drawn directly onto a separately diluted RGBA tile if needed.


def car_units(
    d: ImageDraw.ImageDraw, rng: random.Random, x: float, y: float, w: float, h: float,
    trim: Any, ac_palette: tuple[Any, Any, Any] = ((150, 156, 152), (122, 130, 131), (171, 162, 135)),
) -> None:
    """Condenser, fan guard, compressor cover and brackets, scaled by the caller."""
    ice = rng.choice(ac_palette)
    d.polygon([(x + 4, y + 8), (x, y + 9), (x, y + h - 3), (x + 5, y + h - 6), (x + 6, y + h - 1), (x + w - 5, y + h), (x + w - 5, y + 1)], fill=mix(ice, (36, 39, 41), 0.56))
    d.rectangle((x + 1, y, x + w, y + h), fill=ice, outline=mix(ice, (24, 29, 31), 0.71))
    if w < 13:
        return
    d.rectangle((x + w * .45, y + h * .18, x + w * .91, y + h * .84), outline=mix(ice, (22, 27, 29), 0.69), width=1)
    if w >= 23:
        rr = min(h * .37, w * .26)
        cx, cy = x + w * .25, y + h * .48
        d.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), fill=mix(ice, (24, 28, 31), 0.77), outline=(62, 68, 64), width=1)
        d.ellipse((cx - rr * .64, cy - rr * .64, cx + rr * .64, cy + rr * .64), outline=mix(ice, (171, 182, 173), 0.95), width=max(1, int(w / 26)))
        for j in range(3, -1, -1):
            yy = y + h * (0.19 + .15 * j)
            d.line((x + w * .51, yy, x + w * .86, yy), mix(ice, (50, 56, 57), .64), width=max(1, int(w / 35)))
        for j in range(1, 3):
            xx = x + w * (.39 + j * .085)
            d.line((xx, y + h * .18, xx, y + h * .82), mix(ice, (172, 179, 163), .38), width=1)
        if rng.random() < .29:
            d.line((x + w * .79, y + h - 1, x + w * .75, y + h + max(2, h * .28)), mix(trim, (155, 147, 135), .6), width=2)


def pipe_path(rng: random.Random, x: float, y0: float, y1: float, step: float, amp: float = 11) -> list[tuple[float, float]]:
    pts = []
    side = 0
    y = y0
    pts.append((x, y0))
    while y < y1:
        y = min(y1, y + step * rng.uniform(0.70, 1.45))
        if rng.random() < .40:
            side = rng.choice((-1, 1)) if side == 0 else (side if rng.random() < .77 else -side)
        pts.append((x + side * amp * rng.uniform(.30, 1), y))
    return pts


def rail(d: ImageDraw.ImageDraw, width: int, y: float, rng: random.Random, base: Any, spacing: float = 46,
         height: float = 5, railing: bool = True, posts: bool = True, faces: int = 4, wall: bool = False) -> None:
    """Post-and-bar / foam-armco guardrail with staggered joints and cool specular edges."""
    d.rectangle((0, y - height * .13, width, y + height), fill=base)
    if wall:
        d.rectangle((0, y + height - 3, width, y + height + 8), fill=mix(base, (22, 26, 28), .72))
    for j in range(2):
        yy = y + j * height * .27
        d.rectangle((0, yy, width, yy + max(1, height * .21)), fill=mix(base, (118, 129, 131), .24 if not wall else .11))
        d.line((0, yy + 1, width, yy + 1), mix(base, (197, 210, 212), .41), width=1)
    if railing:
        for j in range(faces):
            yy = y - (j + 1) * height * .38
            d.line((0, yy, width, yy), mix(base, (164, 177, 181), .24 + .12 * j), width=max(1, int(height * .16)))
    if posts:
        xx = rng.uniform(0, spacing)
        while xx < width:
            d.rectangle((xx, y - height * .17, xx + max(1.6, spacing * .078), y + height + (9 if wall else 1)), fill=mix(base, (26, 30, 32), .61))
            d.line((xx + .9, y - height * .12, xx + .9, y + height), fill=mix(base, (179, 200, 198), .30), width=1)
            xx += spacing * rng.uniform(.95, 1.10)


def foam_block(d: ImageDraw.ImageDraw, rng: random.Random, x0: float, x1: float, y: float, h: float, base: Any, faded_col: Any) -> None:
    d.polygon([(x0, y), (x1, y), (x1 + 3, y + h), (x0 - 3, y + h)], fill=base)
    d.line((x0, y + 1, x1, y + 1), fill=mix(base, (176, 190, 192), .51), width=1)
    d.line((x0 + 2, y + h - 3, x1 + 2, y + h - 3), fill=mix(base, faded_col, .36), width=1)
    for _ in range(4):
        xx, yy, ll = rng.uniform(x0 + 1, x1 - 3), rng.uniform(y + 6, y + h - 4), rng.uniform(3, 20)
        d.line((xx, yy, min(x1, xx + ll), yy + rng.uniform(-1.5, 1.5)), mix(base, faded_col if rng.random() < .62 else (194, 204, 206), rng.uniform(.15, .56)), width=1)


def make_barrier() -> Image.Image:
    """Vertical billboard: layered racing Armco and a honey/warning strip below."""
    w, h = 1024, 512
    rng = random.Random(670013)
    im = gradient(w, h, [(0, (116, 136, 145)), (.27, (94, 112, 117)), (.56, (53, 64, 69)), (.68, (44, 48, 50)), (1, (49, 55, 56))])
    d = ImageDraw.Draw(im, "RGBA")
    top = 98
    # A red-hot-graphite edge and a weathered, deep cold-shadow concrete plinth.
    d.rectangle((0, top, w, h), fill=(32, 36, 36, 255))
    d.rectangle((0, top - 7, w, top + 4), fill=(188, 199, 205))
    d.line((0, top + 1, w, top + 1), fill=(218, 230, 233), width=2)
    d.line((0, top + 3, w, top + 3), fill=(91, 101, 105), width=2)
    # The broad curved upper body of the rail has a warm reflected sky, a cool trough, and an underside.
    d.polygon([(0, top + 5), (w, top + 5), (w, top + 70), (0, top + 65)], fill=(48, 55, 57))
    d.line([(0, top + 16), (w, top + 18)], fill=(87, 94, 93), width=9)
    d.line([(0, top + 25), (w, top + 27)], fill=(166, 170, 164), width=3)
    d.line([(0, top + 21), (w, top + 23)], fill=(59, 68, 65), width=3)
    d.polygon([(0, top + 37), (w, top + 39), (w, top + 56), (0, top + 51)], fill=(32, 36, 37))
    d.line((0, top + 35, w, top + 37), fill=(72, 80, 79), width=7)
    # Correct researched Macau arms: alternating black/honey-yellow corrugated strip, not fluorescent red.
    d.rectangle((0, top + 66, w, top + 98), fill=(190, 162, 48))
    for x in range(-10, w + 20, 19):
        d.line((x, top + 66, x + 6, top + 96), fill=(120, 103, 34), width=3)
        d.line((x + 2, top + 66, x + 8, top + 96), fill=(221, 190, 72), width=3)
    # Post shadows and subtle wet vertical streaks run down the panel faces.
    for xx in range(62, w, 128):
        jitter = rng.uniform(-18, 18)
        x = xx + jitter
        d.rectangle((x - 7, top - 2, x + 11, h), fill=(18, 24, 26, 141))
        d.line((x, top - 2, x + .8, h), fill=(179, 190, 204, 107), width=2)
        d.rectangle((x + 2, top + 65, x + 12, top + 102), fill=(19, 22, 25, 224))
        for i in range(2):
            rr = rng.randint(3, 8)
            cy = rng.uniform(top + 18, top + 48)
            d.ellipse((x - rr, cy - rr, x + rr, cy + rr), fill=(73, 83, 83), outline=(182, 189, 183), width=1)
            d.rectangle((x - rr * .2, cy - rr * .5, x + rr * .3, cy + rr * .27), fill=(32, 39, 38))
    # Short segment seams, grime, and light-edge abrasion in perspective.
    for yy in range(top + 11, h, 39):
        for _ in range(10):
            xx, ll = rng.uniform(-25, w - 18), rng.uniform(12, 100)
            d.line([(xx, yy + rng.uniform(-1, 1)), (xx + ll, yy + rng.uniform(-1, 1))], (191, 199, 180, rng.randint(8, 32)), width=rng.choice((1, 1, 2)))
    for j in range(84):
        xx = rng.uniform(0, w)
        y0 = rng.uniform(top + 68, h - 12)
        d.line((xx, y0, xx + rng.uniform(-5, 2), h), fill=(124, 139, 141, rng.randint(7, 34)), width=1)
    d.rectangle((0, 0, w, 69), fill=(0, 0, 0, 0))
    out = im.filter(ImageFilter.GaussianBlur(0.24))
    a = np.asarray(out, np.float32).copy()
    y = np.arange(h, dtype=np.float32)[:, None]
    # Transparent upper edge, broad bright rail, dark dirty concrete base.
    alpha = np.clip((y - 84) / 8, 0, 1)
    out_rgb = a[:, :, :3]
    n = np.random.default_rng(670014).normal(0, 1, (h, w, 1)).astype(np.float32)
    out_rgb += n * 1.25 + noise(w, h, 670016, ((20, 10, .5), (90, 40, .27), (320, 160, .23)))[..., None] * 3.0
    rgb_out = Image.fromarray(np.clip(out_rgb, 0, 255).astype(np.uint8), "RGB")
    # Burnt smoked-amber safety grad on the concrete lower lip. Subtle and original.
    ds = ImageDraw.Draw(rgb_out, "RGBA")
    for i in range(16):
        xx = i * 85 - 42
        col = (210, 161, 69, 220) if i % 2 == 0 else (20, 26, 29, 228)
        ds.polygon([(xx, 412), (xx + 38, 412), (xx + 68, 435), (xx + 30, 436)], fill=col)
    ds.rectangle((0, 436, w, 451), fill=(31, 36, 37, 245))
    ds.rectangle((0, 448, w, 455), fill=(113, 112, 101, 187))
    ds.rectangle((0, 455, w, h), fill=(39, 45, 48, 248))
    for xx in range(48, w, 109):
        ds.line((xx, 399, xx + 8, 454), fill=(18, 24, 25, 218), width=2)
        ds.line((xx + 2, 399, xx + 10, 454), fill=(178, 184, 176, 121), width=1)
    # Engraved-stripe abrasion and damp streaks unify the top and lower cap.
    for _ in range(130):
        x, y, ll = rng.uniform(0, w), rng.uniform(91, h - 5), rng.uniform(3, 62)
        ds.line((x, y, min(w, x + ll), y + rng.randint(-1, 1)), (185, 184, 156, rng.randint(10, 69)), width=1)
    for yy, thick, alpha_line in [(top + 2, 3, 218), (top + 17, 3, 94), (top + 26, 2, 141), (top + 37, 2, 92), (top + 63, 1, 214), (top + 65, 5, 172)]:
        ds.line([(0, yy), (w, yy + rng.uniform(-1, 1))], (203, 211, 206, alpha_line), width=thick)
    out_rgb = out_rgb.filter(ImageFilter.GaussianBlur(.17))
    rgba = np.dstack([np.asarray(out_rgb), (alpha * 255).astype(np.uint8)])
    return Image.fromarray(rgba, "RGBA")


# ---------------------------------------------------------------------------
# 01. HKCEC — layered wing roof, glass bays and waxing Wen Chai waterfront.
# ---------------------------------------------------------------------------


def make_hkcec() -> Image.Image:
    w, h = 1024, 768
    rng = random.Random(533012)
    im = gradient(w, h, [(0, (57, 109, 161)), (.27, (119, 167, 196)), (.48, (185, 205, 213)), (.59, (198, 210, 209)), (.63, (101, 126, 133)), (.85, (27, 59, 77)), (1, (33, 82, 97))])
    d = ImageDraw.Draw(im)
    # Distant Wan Chai massing, warm implausible population of windows, blue haze.
    for layer, (tint, dens, xmax) in enumerate((((144, 170, 187), 51, w), ((107, 133, 151), 43, 920), ((80, 113, 130), 31, 950))):
        bg = gradient(xmax, 350, [(0, tint), (.17, mix(tint, (20, 46, 59), .17)), (.38, tint), (.50, mix(tint, (211, 216, 207), .21)), (.57, tint), (.68, mix(tint, (21, 36, 47), .22)), (1, tint)], horizontal=True)
        tp = Image.new("RGB", (xmax, 350), (0, 0, 0))
        rd = ImageDraw.Draw(tp)
        xx = rng.randint(-11, 3)
        while xx < xmax:
            bw, bh = rng.randint(9, 33), rng.randint(40, 120 + 72 * layer)
            rr, gr, br = rng.randint(-10, 12), rng.randint(-13, 13), rng.randint(-11, 14)
            base = rgb([bg.getpixel((int(xx - 137), 8))[0] + rr, bg.getpixel((int(xx - 137), 8))[1] + gr, bg.getpixel((int(xx - 137), 8))[2] + br])
            rd.rectangle((xx, 350 - bh, xx + bw, 366), fill=base)
            if bh > 120 and rng.random() < .54:
                rd.rectangle((xx + 2, 350 - bh - rng.randint(6, 19), xx + bw - 1, 350 - bh + 3), fill=mix(base, (233, 225, 202), .33))
            for yy in range(350 - bh + 4, 343, dens // 2):
                for x in range(xx + 2, xx + bw - 2, dens):
                    if rng.random() < .75:
                        rd.line((x, yy, x + dens // 3, yy), mix(base, rng.choice(((152, 191, 215), (214, 214, 197), (61, 89, 113))), .47), width=1)
            xx += bw + rng.choice((-2, 0, 0, 1, 6, 10))
        im.paste(tp, (0, 143), Image.composite(tp, Image.new("RGB", tp.size), Image.new("L", tp.size, 0)) if False else None)
        # Blend distant buildings into their local profile through a sky-shaped mask, not a pasted rectangle.
        full = canvas(xmax, 350, tint)
        prof = gradient(xmax, 310, [(0, tint), (1, tint)])
        # Use sky pixels as alpha so all windows/buildings dissolve into layered silhouettes.
        sky = im.crop((0, 143, xmax, 493))
        m = Image.new("L", (xmax, 350), 0)
        mn = np.asarray(m, np.float32).copy()
        arr = np.asarray(tp, np.float32)
        # Coverage is encoded by distance to the backdrop's horizontal profile tint.
        delta = np.abs(arr - np.array(tint, np.float32)).mean(axis=2)
        mask = np.clip(delta * .09, 0, .88)
        im.paste(Image.blend(sky, tp, .95), (0, 143), Image.fromarray((mask * 185).astype(np.uint8), "L"))
    # Large high-rise fills/reflections: 15 blocks with distinct setbacks and luminous curtain walls.
    heights = [16, 38, 25, 10, 58, 27, 39, 21, 55, 18, 36, 21, 15, 30, 0]
    anchors = [-43, 3, 55, 133, 195, 245, 287, 350, 393, 467, 505, 567, 606, 653, 709]
    widths = [31, 36, 48, 43, 59, 31, 41, 19, 42, 41, 49, 33, 14, 42, 45]
    for j, (x0, bw, t) in enumerate(zip(anchors, widths, heights)):
        if x0 < 240:
            continue
        top = 282 - t
        col = mix([(107, 130, 150), (113, 127, 147), (132, 144, 158), (147, 164, 178)] [j % 4], (183, 195, 198), .44)
        d.rectangle((x0, top, x0 + bw, 339), fill=mix(col, (160, 170, 175), .34))
        mullions(d, (x0 + 1, top + 2, bw - 2, 330 - top), max(2, bw // 7), max(5, (330 - top) // 6),
                 mix(col, (72, 98, 110), .52), (col, mix(col, (218, 221, 212), .53), mix(col, (61, 95, 133), .41)), rng, bands=True)
        d.line((x0 + bw, top, x0 + bw, 336), fill=mix(col, (226, 226, 209), .38), width=1)
        if j in (6, 8, 10, 11, 13):
            d.rectangle((x0 + bw * .22, top - 7, x0 + bw * .78, top), fill=mix(col, (89, 121, 135), .55))
            d.line((x0 + bw * .53, top - 18, x0 + bw * .56, top - 6), fill=(149, 161, 165), width=2)
        if j in (4, 8):
            d.polygon([(x0 + bw * .85, top), (x0 + bw + 5, top + 11), (x0 + bw + 4, 331), (x0 + bw, 331)], fill=mix(col, (126, 147, 177), .35))
    # A broad, soft saltwater distance and perspective cloud shelves.
    im = gaussian(im, .38)
    im.paste(haze(im, .15, (178, 205, 220)).crop((0, 0, w, 471)), (0, 0))
    clouds = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    cd = ImageDraw.Draw(clouds, "RGBA")
    for j, (cx, cy, rx, ry) in enumerate([(150, 93, 144, 29), (353, 117, 165, 25), (558, 76, 170, 20), (726, 130, 176, 12), (774, 166, 94, 10), (934, 76, 121, 17)]):
        for k in range(6):
            x, y = cx + rng.uniform(-rx, rx) * .58, cy + rng.uniform(-ry, ry) * .32
            cd.ellipse((x - rx * .43, y - ry * .6, x + rx * .48, y + ry), fill=(249, 243, 224, rng.randint(10, 24)), outline=None)
    im = Image.alpha_composite(im.convert("RGBA"), clouds.filter(ImageFilter.GaussianBlur(3.3))).convert("RGB")
    water(d, im, w, 478, 5102, (99, 141, 151), (48, 87, 102), (42, 84, 104),
          [(492, .37, 97, 285, (167, 206, 217)), (626, .42, 117, 335, (203, 204, 196)), (193, .18, 41, 105, (169, 196, 196))],
          [(548, 263, .22, 12, (185, 197, 187)), (797, 379, .39, 16, (152, 175, 176))])
    # Low arcade: curved apron sticks out at the left, the roof rises to a blade-like tip rightward.
    x0, tipx, waterline = 33, 859, 446
    platform = [(x0, 427), (x0 + 62, 405), (735, 411), (tipx - 13, 428), (tipx + 10, 444), (837, 455), (126, 462), (x0 + 11, 443)]
    d.polygon([(p[0], p[1] + 15) for p in platform], fill=(32, 58, 65))
    d.polygon(platform, fill=(106, 119, 124))
    d.polygon([(34, 441), (106, 460), (838, 451), (852, 438), (825, 446), (119, 453), (39, 434)], fill=(144, 157, 155))
    d.line([(32, 443), (122, 464), (840, 454), (882, 436)], fill=(193, 202, 194), width=3)
    for x in range(34, 866, 19):
        yy = 442 + (x / 880) * 5 + rng.uniform(-1, 1)
        d.line((x, yy + 1, x + 8, yy + 1.0), (137, 150, 147), width=1)
    # Pier foot: blue-black base and grey sheet piling.
    for x in range(126, 864, 13):
        d.line((x, 455 - (x - 126) * .004, x - 1, 473 - (x - 126) * .005), (28, 44, 51) if rng.random() < .51 else (62, 85, 94), width=rng.choice((1, 2)))
    # Main wing's front is a true bank of reflective vertical glazing, with little rectilinear ties.
    glass_polys = [
        [(128, 348), (159, 359), (174, 428), (138, 445)],
        [(178, 339), (249, 366), (258, 437), (178, 447)],
        [(269, 340), (391, 357), (401, 409), (268, 443)],
        [(408, 357), (529, 390), (534, 432), (428, 429)],
        [(535, 377), (610, 393), (617, 430), (538, 428)],
        [(612, 390), (690, 414), (690, 428), (618, 431)],
        [(696, 409), (781, 420), (778, 436), (691, 435)],
    ]
    for i, pp in enumerate(glass_polys):
        xs, ys = zip(*pp)
        x0g, y1g, x1g, y0g = min(xs), max(ys), max(xs), min(ys)
        tile = canvas(w, h, (92, 134, 149))
        td = ImageDraw.Draw(tile)
        mullions(td, (x0g, y0g, x1g - x0g, y1g - y0g), max(4, (x1g - x0g) // 9), max(6, (y1g - y0g) // 9),
                 (81, 110, 122), ((63, 105, 130), (151, 177, 187), (81, 158, 186)), rng, bands=True, sill=True)
        td.multiline_text((x0g + 3, y0g + 5), "", fill=(0, 0, 0))
        mask = Image.new("L", (w, h), 0)
        ImageDraw.Draw(mask).polygon(pp, fill=250)
        im.paste(haze(tile, .11 + 0.014 * i, (154, 189, 200)).crop((x0g, y0g, x1g, y1g)), (x0g, y0g), mask.crop((x0g, y0g, x1g, y1g)))
        # Frames / tensile ties, with alternating blue edges and warm chamfers.
        d.line(pp + [pp[0]], fill=(169, 184, 188), width=4)
        midb = pp[1]
        d.line((midb[0] + 1, midb[1], pp[2][0], pp[2][1]), fill=(107, 138, 148), width=3)
        d.line((pp[0][0] + 5, pp[0][1], pp[0][0] + 17, pp[3][1] - 1), fill=(195, 211, 207), width=3)
    # Podium and ribbed lower foyers, using horizontal revetment lines and fan arches.
    for j in range(4):
        yb = 430 + j * 4
        d.line([(145, 440 + j * 1.1), (173, yb - 8), (260, yb - 3), (400, yb + 2), (515, 434 - j * .6), (700, 436 - j * .7), (778, yb + 5)], fill=[(151, 172, 185), (120, 151, 168), (50, 81, 99), (97, 126, 143)][j], width=2)
    # Metal wings: layered silver lip, sky-facing creamy top, darker feather edge and rib seams.
    roof_base = [(42, 358), (90, 349), (163, 309), (254, 272), (332, 261), (418, 267), (510, 305), (643, 348), (746, 360), (865, 342), (900, 337), (830, 323), (733, 333), (622, 322), (512, 283), (401, 249), (315, 245), (224, 260), (123, 305), (55, 347)]
    d.polygon([(111, 343), (490, 358), (736, 388), (858, 353), (889, 345), (824, 297), (565, 303)], fill=(121, 152, 166))
    d.polygon([(x - 2, y + 13) for x, y in zip([420, 501, 593, 713, 864], [289, 321, 344, 369, 350])] + [(834, 308), (724, 355)], fill=(53, 83, 100))
    d.polygon([(42, 359), (81, 349), (119, 322), (146, 326), (247, 288), (297, 295), (377, 286), (308, 312), (216, 325), (128, 344)], fill=(134, 142, 118))
    d.polygon(roof_base, fill=(176, 186, 184))
    d.polygon([(p[0] + 2, p[1] + 11) for p in roof_base[:11]] + [(800, 357), (863, 345), (864, 342), (790, 354)], fill=(88, 130, 144))
    d.line(roof_base[:11], fill=(233, 237, 223), width=5)
    d.line(roof_base[10:] + [roof_base[0]], fill=(218, 225, 221), width=3)
    # Sweeping wing bar following the roof length. Small rib seams mimic aluminum tiles without booting a texture.
    for i in range(3):
        pts = [(p[0], p[1] + (8, 15, 22)[i] + (30 * math.sin(idx * .15 + .6) if i == 0 else 5 * math.cos(idx * .33))) for idx, p in enumerate(roof_base[1:11])]
        d.line(pts, fill=((199, 207, 191), (134, 166, 173), (70, 106, 118))[i], width=(3, 3, 2)[i])
        for k in range(19):
            x = rng.uniform(132, 875)
            base_y = 304 + 40 * smooth((x - 133) / (860 - 133)) - 13 * smooth((x - 770) / 88)
            y = base_y + rng.uniform(13, 57)
            if y < 376 and rng.random() < .63:
                yy = np.interp(x, [42, 83, 125, 223, 314, 401, 512, 621, 733, 832, 901], [358, 350, 313, 263, 246, 250, 284, 323, 334, 327, 337])
                off = max(rng.uniform(2, 19), min(60, y - yy))
                l = rng.uniform(8, 27)
                d.line((x, yy + off, x + l, yy + off + l * .12), (91, 119, 130) if rng.random() < .72 else (217, 222, 211), width=2)
    # Small polished-night specular strip near the glass bay rims and a warm silver underside lip.
    for (pt0, pt1, c) in [((126, 341), (308, 316), (235, 243, 230)), ((503, 299), (688, 358), (232, 235, 218)), ((709, 365), (850, 347), (209, 224, 226))]:
        d.line([pt0, pt1], c, width=4)
    d.line([(841, 352), (891, 341), (902, 337), (877, 319)], (49, 81, 100), width=4)
    d.line([(731, 389), (865, 366), (894, 349)], (196, 215, 216), width=2)
    # Add minimal violet sign luminescence: no fictional lettering or brand.
    for center, radi, col, pw in [(246, 4.6, (228, 135, 172), .05), (512, 5.2, (174, 214, 230), .075)]:
        d.line((center - radi, 422, center + radi, 422), col, width=2)
    im = finish_material(im, 533013, grain=1.35, soft=.37)
    light_glow(im, [(297, 217, 1.8, (207, 217, 216), .08), (827, 228, 1.8, (255, 225, 194), .07), (647, 403, 2.4, (187, 202, 213), .09)])
    return im


# ---------------------------------------------------------------------------
# 02. Tsim Sha Tsui promenade — reflective glass, slim clock-suggestive tower.
# ---------------------------------------------------------------------------


def make_tst() -> Image.Image:
    w, h = 1024, 768
    rng = random.Random(906141)
    im = gradient(w, h, [(0, (49, 95, 139)), (.20, (99, 145, 165)), (.38, (164, 179, 192)), (.52, (211, 180, 147)), (.59, (149, 167, 167)), (.66, (105, 129, 134)), (1, (53, 96, 110))])
    d = ImageDraw.Draw(im, "RGBA")
    sun_x, sun_y = 782, 285
    for gi, (rr, aa) in enumerate([(114, 19), (76, 31), (42, 47)]):
        d.ellipse((sun_x - rr, sun_y - rr * .7, sun_x + rr, sun_y + rr * .7), fill=(239, 188, 145, aa))
    im = im.filter(ImageFilter.GaussianBlur(.55)).convert("RGB")
    d = ImageDraw.Draw(im, "RGBA")
    # Diagonal gradient-sky clouds, brighter high cloud skirts and a long pastel cirrus shelf.
    for j in range(9):
        cx, cy, rx, ry = rng.uniform(40, 1020), rng.uniform(66, 236), rng.uniform(62, 185), rng.uniform(7, 28)
        for k in range(3):
            yy = cy + rng.uniform(-15, 16)
            d.line((cx - rx, yy, cx + rx, yy + rng.uniform(-6, 6)), fill=(199, 188, 174, rng.randint(9, 24)), width=rng.randint(1, 3))
    # Stacked curtains and ivory horizontal balconies. Some move to asymmetry and chamfered profiles.
    lays = [(39, (134, 150, 169), 128, 47), (86, (102, 126, 148), 132, 57), (124, (82, 110, 129), 144, 66)]
    for layer, (startx, tint, hh, ww) in enumerate(lays):
        xx = startx + rng.randint(0, 25)
        yy = [426, 331, 322]
        while xx < 475:
            ww = [72, 65, 68][layer] + rng.randint(-7, 8)
            ht = hh + rng.randint(-14, 81) + 51 * layer
            top = yy[layer] - ht - (rng.randint(0, 17) if rng.random() < .44 else 0)
            if xx + ww > 463:
                xx += 10
                continue
            col = rgb([tint[0] + rng.randint(-6, 8), tint[1] + rng.randint(-7, 12), tint[2] + rng.randint(-8, 12)])
            face = mix(col, [tint, (173, 176, 162), (112, 141, 148)][layer], .31)
            d.rectangle((xx, top, xx + ww, yy[layer] + 2), fill=mix(col, (100, 114, 127), .48), outline=mix(face, (110, 124, 130), .43))
            d.polygon([(xx + ww, top + rng.randint(8, 20)), (xx + ww + rng.randint(3, 11), top + rng.randint(9, 28)), (xx + ww + rng.randint(2, 7), yy[layer]), (xx + ww, yy[layer])], fill=mix(face, (65, 81, 92), .58))
            floors = max(4, ht // rng.randint(8, 12))
            cols = max(3, ww // rng.randint(6, 11))
            mullions(d, (xx + 2, top + 3, ww - 3, ht - 8), cols, floors, mix(face, (180, 179, 161), .22),
                     (mix(col, (21, 41, 63), .55), mix(col, ((173, 180, 185), (190, 168, 140), (65, 109, 157))[layer]), (143, 198, 207)), rng,
                     bands=True, mullion=mix(col, (143, 161, 165), .45))
            # Light-catching projecting balconies; irregular against cool receding mullions.
            for jj in range(max(1, int(ht / 32))):
                y_bal = top + 8 + jj * rng.randint(20, 31)
                if y_bal > yy[layer] - 18:
                    continue
                x_bb = xx + rng.randint(4, max(5, ww // 3))
                ww_b = rng.randint(ww // 3, ww - 8)
                c_bal = mix(col, (230, 213, 177), rng.uniform(.30, .65))
                d.rectangle((x_bb, y_bal, x_bb + ww_b, y_bal + 7), fill=c_bal, outline=mix(c_bal, (96, 94, 76), .50))
                d.line((x_bb, y_bal + 1, x_bb + ww_b, y_bal + 1), (236, 233, 220), width=2)
                d.line((x_bb + 3, y_bal + 6, x_bb + ww_b - 5, y_bal + 6), (131, 145, 149), width=1)
                for k in range(3):
                    bx = x_bb + k * ww_b / 3.0
                    d.line((bx, y_bal - rng.randint(3, 7), bx + 3, y_bal + 4), (152, 156, 159), width=2)
            if rng.random() < .72:
                tape = hh * rng.uniform(.16, .29)
                d.polygon([(xx, yy[layer] - tape), (xx + ww, yy[layer] - tape - rng.uniform(7, 11)), (xx + ww, yy[layer]), (xx, yy[layer])], fill=mix(col, (78, 94, 102), .54))
                d.line((xx, yy[layer], xx + ww, yy[layer]), fill=mix(col, (214, 205, 180), .49), width=2)
            if rng.random() < .40:
                # Tall vertical service veins, cooling silhouettes and warm recessed balconies.
                for k in range(4):
                    xp = xx + ww - rng.uniform(5, 14)
                    d.line((xp, top, xp, yy[layer]), fill=mix(col, (205, 206, 186), .38), width=2)
            xx += ww + rng.choice((0, 0, 1, 2, 4, 5))
        yy[layer] += 0
    # Hand-built front ensemble: stacked sculptural fins and smooth bronze ribbons above arcade colonnades.
    def warm_slab(x, y, bw, bh, topcol=(175, 148, 113), sidecol=(126, 117, 105), cols=5, rows=7):
        d.polygon([(x, y), (x + 10, y - 6), (x + bw + 14, y - 6), (x + bw, y)], fill=mix(topcol, (230, 198, 155), .42))
        d.polygon([(x + bw, y), (x + bw + 14, y - 6), (x + bw + 12, y + bh - 7), (x + bw, y + bh)], fill=sidecol)
        d.rectangle((x, y, x + bw, y + bh), fill=topcol)
        mullions(d, (x + 5, y + 5, bw - 3, bh - 11), cols, rows, mix(topcol, (75, 79, 82), .53), (mix(topcol, (62, 77, 89), .60), mix(topcol, (220, 198, 170), .70), (139, 166, 192)), rng, bands=True)
        d.line((x, y + bh, x + bw, y + bh), fill=mix(topcol, (212, 197, 167), .66), width=3)
        for i in range(cols):
            xx = x + i * bw / cols
            d.rgba if False else None
            d.line((xx, y, xx, y + bh), fill=mix(topcol, (108, 102, 89), .54), width=2)
            yy = y + bh - 5
            d.line((xx, yy + 5, xx + 6, y + bh + rng.uniform(0, 12)), mix(topcol, (219, 210, 179), .54), width=1)
    warm_slab(44, 385, 76, 112, (146, 145, 127), cols=4, rows=8)
    warm_slab(123, 367, 72, 130, (174, 164, 137), cols=5, rows=10)
    warm_slab(200, 404, 91, 113, (142, 153, 148), cols=6, rows=8)
    warm_slab(301, 390, 100, 147, (151, 142, 126), cols=7, rows=11)
    warm_slab(405, 419, 75, 122, (121, 137, 135), cols=4, rows=9)
    warm_slab(480, 403, 126, 137, (152, 160, 144), cols=8, rows=12)
    warm_slab(764, 396, 101, 148, (160, 163, 148), cols=7, rows=11)
    warm_slab(874, 420, 112, 123, (132, 141, 142), cols=8, rows=9)
    # A separate layered glass podium in front with projecting pale balconies.
    for x, yy, bw, bh, cc in [(6, 470, 191, 61, (84, 130, 154)), (213, 472, 277, 61, (113, 138, 154)), (523, 469, 153, 65, (86, 134, 149)), (686, 473, 64, 60, (220, 183, 150)), (766, 469, 177, 65, (86, 124, 135))]:
        d.rectangle((x, yy, x + bw, yy + bh), fill=cc, outline=(87, 102, 115))
        mullions(d, (x, yy, bw, bh - 5), max(5, bw // 11), 5, (103, 124, 139), (cc, mix(cc, (214, 209, 186), .49), (154, 186, 201)), rng, bands=True)
        d.line((x, yy, x + bw, yy), (215, 218, 204, 234), width=4)
        d.line((x + 2, yy + 5, x + bw - 2, yy + 5), (49, 78, 103, 223), width=3)
    # Slim pale stone clock-like tower: narrow profile, bands, a warm face and steel finial rather than a bulky skyscraper.
    cx, top, base = 626, 243, 484
    d.polygon([(cx - 14, base), (cx - 10, 338), (cx - 4, top + 10), (cx + 3, top + 12), (cx + 10, 334), (cx + 16, base)], fill=(147, 176, 180))
    d.polygon([(cx - 11, base), (cx - 8, 345), (cx - 3, top + 18), (cx + 1, top + 19), (cx + 1, base)], fill=(223, 219, 191))
    d.line((cx - 11, 359, cx + 12, 360), (240, 230, 203), width=4)
    d.line((cx - 12, 370, cx + 12, 371), (105, 139, 158), width=3)
    d.rectangle((cx - 11, 365, cx + 10, 375), fill=(67, 79, 88))
    d.rectangle((cx - 9, 367, cx + 8, 373), fill=(144, 151, 154))
    for xx in range(cx - 10, cx + 11, 4):
        d.line((xx, 367, xx, 373), (208, 195, 152), width=1)
    d.ellipse((cx - 6, 370.5, cx - 2.8, 374.2), fill=(230, 185, 130))
    d.line((cx - 5.2, 372, cx - 2.2, 371), (39, 47, 57), width=1)
    for j in range(9):
        xx = cx - 1 + rng.randint(-3, 3)
        yy = top + 24 + j * 7
        d.line((xx - 1.5, yy, xx - .5, yy + 3), (83, 104, 118), width=1)
    d.line((cx - 3, top + 24, cx, top + 4), (186, 201, 199), width=4)
    d.line((cx + 3, top + 24, cx + 8, 278), (100, 126, 143), width=3)
    d.line((cx + 1, top + 16, cx + 1, top - 10), (218, 222, 220), width=1)
    d.ellipse((cx - 1, top - 12, cx + 2, top - 8), fill=(230, 214, 172))
    for j in range(5):
        d.line((cx - 6 + rng.randint(-2, 2), 400 + j * 11, cx - 4, 406 + j * 11), (133, 160, 178), width=1)
    d.line((cx - 12, base, cx + 12, base), (206, 213, 198), width=3)
    # Shoreline with horizontal reflections, built-up seawall, and an inset crescent cauldron fountain.
    d.rectangle((0, 458, w, 517), fill=(64, 97, 109))
    for j in range(3):
        d.line((0, 465 + j * 4, w, 463 + j * 4 + rng.uniform(-1, 1)), (131, 157, 165) if j != 1 else (205, 202, 167), width=2)
    for _ in range(130):
        x = rng.uniform(0, w)
        d.line((x, 466 + rng.uniform(0, 8), x + rng.uniform(6, 26), 467 + rng.uniform(0, 8)), (100, 121, 131), width=1)
    d.rectangle((0, 479, w, h), fill=(66, 91, 102))
    water(d, im, w, 479, 90567, (92, 119, 124), (47, 77, 90), (31, 59, 77),
          [(748, .39, 88, 245, (243, 179, 121)), (607, .40, 62, 143, (154, 180, 185)), (148, .25, 42, 72, (156, 181, 198))],
          [(280, 381, .49, 12, (224, 185, 132)), (537, 315, .25, 11, (180, 198, 193)), (482, 444, .22, 8, (170, 194, 192))])
    # Avant-garde slim banded glass steeple silhouette on the left bank, installed above a low exhibition block.
    bx, by, bb, bh = 141, 368, 155, 122
    d.rectangle((bx, by, bx + bb, by + bh), fill=(102, 135, 156), outline=(169, 177, 169))
    mullions(d, (bx + 3, by + 6, bb - 6, bh - 15), 17, 8, (111, 147, 166), ((87, 136, 160), (181, 193, 199), (127, 209, 222)), rng, bands=True)
    d.line((bx, by + 2, bx + bb, by + 1), (233, 231, 209), width=4)
    px, py = 272, 473
    d.polygon([(px, py - 43), (px + 42, py + 15), (px + 5, py + 6)], fill=(134, 147, 151))
    d.ellipse((px - 61, py - 14, px + 39, py + 21), fill=(78, 101, 111), outline=(215, 217, 204), width=4)
    d.ellipse((px - 48, py - 10, px + 29, py + 18), fill=(116, 144, 142), outline=(198, 207, 189), width=3)
    d.ellipse((px - 33, py - 6, px + 23, py + 16), fill=(156, 186, 184), outline=(145, 179, 184), width=3)
    d.rectangle((px - 2, py + 8, px + 6, py + 24), fill=(76, 85, 84))
    # Bow rail and modest crowdless civic terraces, with glossy brass light fixtures, no traffic in the water.
    d.line([(0, 514), (79, 515), (207, 510), (283, 506), (330, 506)], fill=(181, 182, 162), width=6)
    for xx in [5, 24, 48, 73, 103, 132, 163, 191, 219, 244, 266, 290, 314]:
        d.rectangle((xx, 506 + rng.randint(-1, 2), xx + 4, 520), fill=(154, 154, 138))
        d.line((xx + 2, 505, xx + 8, 526), (45, 67, 80), width=2)
        d.ellipse((xx - 3, 493, xx + 2, 498), fill=(224, 195, 138), outline=(101, 107, 93))
        d.line((xx, 498, xx + 2, 506), fill=(94, 108, 114), width=2)
    # Dark promenade plinth, wet stone pavement, and ornamental thin rail silhouette.
    yy = [p[1] for p in [(0, 514), (79, 515), (207, 510), (283, 506), (330, 506)]]
    d.polygon([(0, 515), (79, 515), (207, 510), (283, 506), (330, 506), (1023, 497), (1023, 559), (497, 543), (166, 531), (0, 529)], fill=(79, 91, 93))
    d.line([(0, 528), (119, 532), (282, 528), (472, 521), (690, 514), (895, 508), (1023, 503)], fill=(159, 163, 152), width=5)
    d.line([(0, 533), (167, 535), (345, 531), (526, 528), (716, 524), (920, 519), (1023, 516)], fill=(58, 70, 78), width=3)
    for j in range(16):
        xx = rng.uniform(-15, 450)
        y0 = 515 + (xx / 460) * 9 + rng.uniform(0, 20)
        d.line((xx, y0, xx + 36, y0 + rng.uniform(0, 8)), (104, 114, 121), width=rng.choice((1, 2)))
    d.line([(0, 546), (162, 551), (334, 550), (548, 562), (777, 614), (1023, 767)], fill=(148, 134, 104), width=4)
    d.line([(0, 552), (162, 557), (334, 556), (548, 568), (777, 620), (1023, 773)], fill=(58, 109, 134), width=6)
    for j in range(7):
        x = 226 + j * 40
        y = 539 + j * 3
        d.line((x, y, x + rng.uniform(-6, 5), y + 6), (55, 77, 83), width=1)
    im = finish_material(im, 906142, grain=1.3, soft=.32)
    im.paste(haze(im, .10, (188, 197, 201)).crop((0, 183, w, 448)), (0, 183))
    return Image.composite(im, im, gradient(w, h, [(0, (105, 110, 110)), (.42, (255, 255, 255)), (.68, (232, 229, 221)), (1, (245, 250, 249))]))


STUDIES: dict[str, tuple[str, Callable[[], Image.Image]]] = {
    "barrier": ("armco_barrier_source.png", make_barrier),
    "hkcec": ("hkcec_waterfront_source.png", make_hkcec),
    "tst": ("tsim_sha_tsui_promenade_source.png", make_tst),
}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument(
        "--only",
        choices=tuple(STUDIES),
        help="Render one study instead of all three (barrier, hkcec, tst)",
    )
    args = parser.parse_args(argv)
    SRC.mkdir(parents=True, exist_ok=True)
    selected = [args.only] if args.only else list(STUDIES)
    for name in selected:
        filename, render = STUDIES[name]
        image = render()
        destination = SRC / filename
        image.save(destination, optimize=True)
        print(f"{name}: {destination} {image.size}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
