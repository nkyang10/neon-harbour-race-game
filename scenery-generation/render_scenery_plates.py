#!/usr/bin/env python3
"""Render original Hong Kong / Macau scenic plates with Pillow and numpy.

These are architectural illustrations, not photographs.  They use the bundled
Python runtime (Pillow + numpy) and deterministic geometry, shading and cloud
noise; no cloud or paid image generation is involved.
"""
from __future__ import annotations

import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "assets" / "scenery"
OUT.mkdir(parents=True, exist_ok=True)


def gradient(w: int, h: int, top: tuple[int, int, int], bottom: tuple[int, int, int]) -> Image.Image:
    t = np.linspace(0, 1, h, dtype=np.float32)[:, None, None]
    a = np.array(top, dtype=np.float32)[None, None, :]
    b = np.array(bottom, dtype=np.float32)[None, None, :]
    img = np.broadcast_to(a + (b - a) * t, (h, w, 3)).astype(np.uint8)
    return Image.fromarray(img, "RGB")


def lights(w: int, h: int, seed: int, count: int, y0: float, y1: float, alpha: float) -> Image.Image:
    rng = random.Random(seed)
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    palette = [(253, 223, 150), (111, 246, 235), (255, 102, 155), (175, 168, 255), (246, 234, 214)]
    for _ in range(count):
        x = rng.randrange(10, w - 10)
        y = rng.uniform(y0, y1)
        ww = rng.randrange(1, 7)
        hh = rng.randrange(1, 8)
        color = rng.choice(palette)
        d.rectangle((x, y, x + ww, y + hh), fill=color + (int(rng.randint(110, 250) * alpha),))
    return layer.filter(ImageFilter.GaussianBlur(0.5))


def sky(w: int, h: int, top: tuple[int, int, int], bottom: tuple[int, int, int], seed: int) -> Image.Image:
    base = np.asarray(gradient(w, h, top, bottom), dtype=np.float32).copy()
    rng = np.random.default_rng(seed)
    cloud = Image.fromarray((rng.random((36, 30)) * 255).astype(np.uint8), "L").resize((w, h), Image.Resampling.BICUBIC)
    cloud_a = np.asarray(cloud, dtype=np.float32)[..., None] / 255 - 0.5
    base += cloud_a * np.array([26, 30, 29], dtype=np.float32)[None, None, :]
    return Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), "RGB")


def tower(d: ImageDraw.ImageDraw, x: float, top: float, w: float, base: float, fill, accent=None) -> None:
    d.rectangle((x, top, x + w, base), fill=fill)
    if accent:
        d.line((x + 2, top + 2, x + 2, base - 2), fill=accent, width=max(1, int(w * 0.06)))
    rng = random.Random(int(x * 31 + top * 7))
    for yy in range(int(top + 8), int(base - 5), 13):
        for xx in range(int(x + 5), int(x + w - 4), 9):
            if rng.random() < 0.39:
                d.rectangle((xx, yy, xx + 4, yy + 5), fill=rng.choice([(255, 214, 126), (115, 237, 246), (255, 170, 212), (251, 238, 183), (91, 121, 145)]))
    if w > 12:
        d.line((x + w * 0.5, top + 2, x + w * 0.5, top + 14), fill=accent or (207, 190, 126), width=1)


def hkcec() -> Image.Image:
    w, h = 1024, 512
    im = sky(w, h, (22, 35, 72), (156, 193, 209), 4201).convert("RGBA")
    d = ImageDraw.Draw(im, "RGBA")
    # Distant Hong Kong Island high-rises and ridge.
    ridge = [(0, 305), (130, 238), (256, 202), (390, 262), (520, 220), (726, 285), (1024, 254), (1024, 348), (0, 348)]
    d.polygon(ridge, fill=(32, 46, 61), outline=(34, 65, 67))
    rand = random.Random(702)
    for i in range(22):
        x = i * 44 + rand.randint(-7, 7)
        tw = rand.randint(16, 43)
        top = rand.randint(205, 279)
        tower(d, x, top, tw, 342 + rand.randint(0, 17), rand.choice([(67, 77, 103), (85, 85, 113), (55, 82, 94), (96, 82, 90)]), (237, 211, 137))
    im_rgb = im.convert("RGB")
    im_rgb.paste(lights(w, h, 701, 480, 252, 345, 0.85), (0, 0), lights(w, h, 701, 480, 252, 345, 0.85))
    im = im_rgb.convert("RGBA")
    d = ImageDraw.Draw(im, "RGBA")
    # Bay water and shimmering reflections.
    d.rectangle((0, 342, w, h), fill=(20, 57, 77, 245))
    for i in range(145):
        x = rand.randint(0, w)
        y = rand.randint(361, h - 9)
        length = rand.randint(22, 148)
        color = rand.choice([(18, 114, 132), (48, 93, 122), (133, 99, 146), (246, 187, 142), (62, 162, 161)])
        d.line((x, y, min(w, x + length), y + rand.randint(-2, 2)), fill=color + (rand.randint(20, 90),), width=rand.randint(1, 2))
    # Waterfront convention centre's characteristic curved roof, front-on.
    d.rectangle((275, 327, 685, 348), fill=(75, 90, 99, 255))
    d.rectangle((298, 307, 666, 328), fill=(128, 145, 158, 255))
    d.ellipse((290, 249, 648, 354), fill=(93, 130, 152, 255), outline=(134, 179, 191))
    d.rectangle((290, 304, 648, 348), fill=(51, 77, 100, 255))
    d.arc((303, 235, 639, 346), 195, 345, fill=(174, 205, 223, 255), width=11)
    d.line((320, 262, 618, 262), fill=(211, 235, 244, 255), width=5)
    d.arc((287, 170, 633, 274), 199, 340, fill=(243, 222, 158, 255), width=5)
    for x in range(305, 650, 20):
        d.line((x, 271, x + 13, 329), fill=(196, 223, 233, 82), width=2)
    for x in range(340, 640, 49):
        d.line((x, 276, x, 333), fill=(119, 165, 194, 185), width=2)
    d.rectangle((382, 333, 395, 350), fill=(105, 103, 93, 240))
    d.rectangle((482, 333, 497, 350), fill=(105, 103, 93, 240))
    d.rectangle((537, 331, 554, 350), fill=(105, 103, 93, 240))
    d.rectangle((311, 216, 345, 305), fill=(63, 89, 101, 255))
    d.rectangle((366, 213, 396, 302), fill=(83, 108, 121, 255))
    d.rectangle((319, 236, 345, 248), fill=(174, 218, 235, 214))
    d.rectangle((366, 232, 396, 245), fill=(154, 251, 237, 190))
    im = im.filter(ImageFilter.GaussianBlur(0.35)).convert("RGB")
    im.save(OUT / "hkcec_waterfront.png", optimize=True)
    return im


def peak_tower() -> Image.Image:
    w, h = 1024, 512
    im = sky(w, h, (33, 46, 75), (152, 136, 142), 9301).convert("RGBA")
    d = ImageDraw.Draw(im, "RGBA")
    # Victoria Peak ridge silhouette in layered cool greens.
    d.polygon([(0, 330), (120, 250), (220, 265), (370, 172), (475, 229), (610, 265), (764, 204), (920, 248), (1024, 322), (1024, h), (0, h)], fill=(31, 49, 50, 255))
    d.polygon([(112, 265), (232, 217), (444, 236), (651, 298), (748, 250), (880, 294), (1024, 356), (1024, h), (0, h)], fill=(43, 68, 62, 255))
    rng = random.Random(5301)
    for _ in range(140):
        x = rng.randrange(0, w)
        y = rng.randrange(279, h - 50)
        rr = rng.randrange(5, 28)
        c = rng.choice([(44, 71, 58), (57, 79, 64), (65, 84, 72), (36, 60, 58), (79, 102, 50)])
        d.ellipse((x, y, x + rr, y + rr), fill=c + (110,))
    # Winding Peak Tram line and slender shopping tower base.
    d.polygon([(0, 380), (124, 342), (224, 380), (372, 359), (530, 391), (725, 374), (1024, 412), (1024, 475), (725, 448), (530, 466), (224, 457), (77, 420), (0, 452)], fill=(45, 70, 66, 255))
    d.line((198, 362, 646, 331), fill=(128, 111, 99, 199), width=3)
    d.line((188, 375, 646, 343), fill=(46, 70, 68, 225), width=4)
    d.line((25, 302, 217, 270, 354, 286, 465, 370, 591, 318, 680, 357, 733, 413, 560, 390, 360, 402, 234, 371), fill=(66, 93, 83, 185), width=3)
    # Peak Tower piers and the open wok-shaped roof, inspired by Farrells' description.
    d.rectangle((620, 290, 650, 402), fill=(113, 132, 137, 255))
    d.rectangle((728, 294, 756, 399), fill=(101, 115, 122, 255))
    d.rectangle((665, 301, 711, 315), fill=(142, 167, 174, 255))
    d.rectangle((650, 305, 744, 327), fill=(85, 107, 113, 255))
    d.ellipse((581, 244, 768, 302), fill=(92, 139, 162, 255), outline=(149, 180, 185))
    d.pieslice((569, 239, 779, 321), 190, 353, fill=(91, 134, 155, 255), outline=(172, 205, 211))
    d.arc((570, 192, 780, 309), 194, 352, fill=(200, 183, 137, 255), width=12)
    d.arc((620, 225, 750, 284), 218, 324, fill=(59, 83, 103, 170), width=5)
    d.line((696, 222, 696, 252), fill=(147, 176, 175, 255), width=3)
    d.ellipse((677, 275, 706, 302), fill=(246, 214, 137, 255), outline=(121, 86, 45))
    d.ellipse((682, 280, 701, 297), fill=(85, 113, 115, 255))
    for i in range(5):
        x = 615 + i * 34
        d.line((x, 316, x + 6, 326), fill=(218, 233, 226, 175), width=2)
    im_rgb = im.convert("RGB")
    im_rgb.paste(lights(w, h, 9501, 280, 338, 430, 0.62), (0, 0), lights(w, h, 9501, 280, 338, 430, 0.62))
    im = im_rgb.filter(ImageFilter.GaussianBlur(0.3))
    im.save(OUT / "peak_tower.png", optimize=True)
    return im


def macau_tower() -> Image.Image:
    w, h = 1024, 512
    im = sky(w, h, (25, 36, 67), (99, 114, 138), 11003).convert("RGBA")
    d = ImageDraw.Draw(im, "RGBA")
    rng = random.Random(11003)
    for i in range(20):
        x = i * 53 + rng.randint(-12, 12)
        tw = rng.randint(20, 55)
        top = rng.randint(243, 322)
        color = rng.choice([(72, 79, 104), (103, 80, 89), (57, 86, 95), (93, 90, 109)])
        tower(d, x, top, tw, 384 + rng.randint(1, 30), color, (222, 199, 112))
    d.rectangle((0, 377, w, h), fill=(19, 40, 55, 245))
    for i in range(90):
        x = rng.randint(0, w)
        y = rng.randint(394, h - 8)
        color = rng.choice([(20, 95, 109), (54, 92, 113), (224, 180, 126), (130, 103, 166)])
        d.line((x, y, min(w, x + rng.randint(12, 102)), y + rng.randint(-2, 2)), fill=color + (rng.randint(25, 95),), width=2)
    # Original gold-inspired tower silhouette, not a photo portrait.
    cx, top, base = 520, 99, 400
    d.polygon([(cx - 16, base), (cx - 12, top + 43), (cx + 12, top + 43), (cx + 16, base)], fill=(220, 183, 121, 255), outline=(246, 216, 126))
    for j in range(21):
        y = top + 44 + j * 12
        d.line((cx - 20, y, cx + 20, y - 1), fill=(144, 116, 75, 210), width=2)
        if j % 3 == 0:
            d.rectangle((cx - 13, y - 4, cx + 13, y - 1), fill=(143, 232, 231, 180))
    d.polygon([(cx - 26, top + 64), (cx - 15, top + 12), (cx, top - 2), (cx + 13, top + 13), (cx + 27, top + 66)], fill=(193, 163, 100, 255), outline=(241, 208, 102))
    d.line((cx, top - 1, cx, top - 13), fill=(246, 226, 161, 250), width=2)
    d.ellipse((cx - 10, top + 21, cx + 11, top + 59), fill=(32, 54, 72, 175), outline=(233, 197, 110))
    d.rectangle((cx - 16, base - 7, cx + 16, base + 35), fill=(108, 83, 71, 255))
    # Bridge/viaduct leading west across the water.
    d.line((0, 386, cx - 60, 367), fill=(96, 95, 107, 245), width=7)
    for x in range(133, 495, 56):
        d.rectangle((x, 379, x + 5, 423), fill=(125, 132, 140, 228))
    # Promenade lamps and a hint of Macau street trees.
    for i in range(28):
        x = rng.randint(0, 960)
        y = rng.randint(435, 486)
        d.line((x, y, x - 4, y + 14), fill=(77, 85, 78, 205), width=2)
        d.ellipse((x - 11, y - 12, x + 5, y + 1), fill=(48, 72, 54, 231))
        d.rectangle((x + 21, 423, x + 28, 443), fill=(167, 174, 177, 172))
        d.ellipse((x + 13, 414, x + 32, 431), fill=(253, 228, 149, 208))
    im.convert("RGB").filter(ImageFilter.GaussianBlur(0.35)).save(OUT / "macau_tower.png", optimize=True)
    return im


def tsimshatsui_pier() -> Image.Image:
    w, h = 1024, 512
    im = sky(w, h, (38, 52, 86), (147, 168, 181), 19907).convert("RGBA")
    d = ImageDraw.Draw(im, "RGBA")
    rng = random.Random(19907)
    # Hong Kong waterfront towers and a crescent of distant buildings.
    for i in range(31):
        x = i * 32 + rng.randint(-4, 4)
        tw = rng.randint(20, 48)
        top = rng.randint(131, 316)
        color = rng.choice([(61, 79, 102), (73, 84, 115), (93, 97, 128), (85, 109, 122), (100, 95, 114)])
        tower(d, x, top, tw, 350 + rng.randint(1, 17), color, (239, 202, 133))
    d.rectangle((0, 348, w, h), fill=(19, 58, 84, 255))
    for i in range(130):
        x = rng.randint(0, w)
        y = rng.randint(358, h - 8)
        color = rng.choice([(29, 106, 125), (46, 96, 128), (150, 115, 150), (250, 201, 127), (66, 123, 149)])
        d.line((x, y, min(w, x + rng.randint(20, 130)), y + rng.randint(-2, 2)), fill=color + (rng.randint(25, 87),), width=rng.randint(1, 3))
    # Blue-white civic pier building with pointed panels, drawn horizontally across the waterfront.
    d.polygon([(491, 391), (424, 376), (422, 363), (506, 344), (572, 369), (569, 383)], fill=(191, 208, 221, 255), outline=(226, 240, 244))
    d.polygon([(530, 380), (519, 345), (531, 366), (600, 338), (605, 351)], fill=(169, 192, 214, 255), outline=(215, 237, 240))
    d.line((511, 351, 581, 382), fill=(243, 216, 142, 220), width=4)
    d.line((523, 406, 558, 406), fill=(119, 148, 157, 230), width=4)
    d.rectangle((438, 380, 549, 398), fill=(58, 72, 85, 242))
    for x in range(449, 543, 11):
        d.line((x, 381, x + 4, 394), fill=(152, 197, 206, 192), width=3)
    # Waterfront promenade and ferris wheel edge silhouette.
    d.line((0, 402, 366, 377, 513, 401, w, 419), fill=(83, 85, 90, 232), width=8)
    d.line((0, 396, 366, 370, 513, 396, w, 412), fill=(170, 161, 139, 205), width=3)
    for x in range(32, 950, 68):
        d.rectangle((x, 347, x + 3, 411), fill=(117, 139, 146, 191))
        d.ellipse((x - 8, 345, x + 10, 362), fill=(249, 224, 153, 185))
    # Thin observation wheel rim near the right bank (original silhouette).
    cx, cy, rad = 738, 259, 93
    d.ellipse((cx - rad, cy - rad, cx + rad, cy + rad), outline=(137, 187, 198, 198), width=3)
    for i in range(18):
        a = i * math.tau / 18
        x, y = cx + math.cos(a) * rad, cy + math.sin(a) * rad
        d.line((cx, cy, x, y), fill=(97, 139, 167, 135), width=2)
        box = (x - 12, y - 10, x + 12, y + 11)
        d.rounded_rectangle((x - 10, y - 9, x + 10, y + 9), radius=6, fill=rng.choice([(113, 226, 233), (148, 219, 220), (181, 150, 187), (231, 206, 157)]) + (215,))
    d.rectangle((cx - 6, cy, cx + 9, 377), fill=(98, 118, 124, 255))
    d.line((cx - 42, cy + 94, cx, 368, cx + 42, cy + 94), fill=(152, 175, 182, 220), width=5)
    im_rgb = im.convert("RGB")
    im_rgb.paste(lights(w, h, 19908, 280, 318, 375, 0.65), (0, 0), lights(w, h, 19908, 280, 318, 375, 0.65))
    im = im_rgb.filter(ImageFilter.GaussianBlur(0.3))
    im.save(OUT / "tsimshatsui_pier.png", optimize=True)
    return im


if __name__ == "__main__":
    for render in (hkcec, peak_tower, macau_tower, tsimshatsui_pier):
        image = render()
        print(render.__name__, image.size)
