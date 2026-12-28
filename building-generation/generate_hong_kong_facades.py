#!/usr/bin/env python3
"""Create original, tileable Hong Kong facade art and finish it locally.

The LAN ComfyUI server currently has no image text-to-image checkpoint.  This
script therefore draws original architectural source art deterministically and
uses only local ComfyUI image nodes for grain/sharpening.  It never queues an
API/cloud node.  Existing city assets are never overwritten.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import math
import os
import sys
import tempfile
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "public" / "assets" / "realistic" / "city"
SOURCE = ROOT / "building-generation" / "source"
HELPER = Path(os.environ.get(
    "NEON_COMFYUI_HELPER",
    str(Path.home() / ".dsh/skills/comfyui/scripts/comfyui.py"),
)).expanduser()
URL = "http://192.168.1.162:8188"
SIZE = 1024
DATA_SIZE = 512
FONT = "/System/Library/Fonts/Supplemental/Arial.ttf"

VARIANTS = [
    {
        "id": "01",
        "seed": 41027,
        "base": (102, 111, 112),
        "trim": (157, 157, 139),
        "glass": (24, 39, 50),
        "neon": ((34, 218, 238), (255, 70, 157)),
        "shops": ("24H", "NOODLE", "TEA"),
        "bays": 4,
        "floors": 5,
    },
    {
        "id": "02",
        "seed": 82131,
        "base": (83, 94, 105),
        "trim": (137, 145, 148),
        "glass": (19, 31, 43),
        "neon": ((255, 70, 157), (92, 225, 255)),
        "shops": ("HK", "LAUNDRY", "RAMEN"),
        "bays": 5,
        "floors": 6,
    },
    {
        "id": "03",
        "seed": 129037,
        "base": (116, 103, 99),
        "trim": (166, 151, 132),
        "glass": (27, 35, 45),
        "neon": ((255, 193, 82), (70, 220, 255)),
        "shops": ("CAFE", "MARKET", "24H"),
        "bays": 4,
        "floors": 5,
    },
]

REFERENCES = [
    "https://unsplash.com/photos/colorful-residential-buildings-in-hong-kong-uf5c3K8PUo4",
    "https://unsplash.com/photos/dense-apartment-buildings-in-hong-kong-vuw4Jdq1-PQ",
    "https://www.discoverhongkong.com/eng/arts/discover-hong-kong-iconic-neon-signs.html",
]


def load_client_class() -> Any:
    if not HELPER.is_file():
        raise RuntimeError(f"ComfyUI helper not found: {HELPER}")
    spec = importlib.util.spec_from_file_location("local_comfyui_client", HELPER)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"ComfyUI helper not found: {HELPER}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.ComfyUIClient


def periodic_noise(width: int, height: int, cells: int, rng: np.random.Generator) -> np.ndarray:
    """Bilinear noise on a wrapping grid, suitable for a repeating tile."""
    grid = rng.random((cells, cells), dtype=np.float32)
    x = np.arange(width, dtype=np.float32) * cells / width
    y = np.arange(height, dtype=np.float32) * cells / height
    x0 = np.floor(x).astype(np.int32)
    y0 = np.floor(y).astype(np.int32)
    tx = x - x0
    ty = y - y0
    tx = tx * tx * (3 - 2 * tx)
    ty = ty * ty * (3 - 2 * ty)
    x1 = (x0 + 1) % cells
    y1 = (y0 + 1) % cells
    x0 %= cells
    y0 %= cells
    a = grid[y0[:, None], x0[None, :]]
    b = grid[y0[:, None], x1[None, :]]
    c = grid[y1[:, None], x0[None, :]]
    d = grid[y1[:, None], x1[None, :]]
    return (a * (1 - tx)[None, :] + b * tx[None, :]) * (1 - ty)[:, None] + (
        c * (1 - tx)[None, :] + d * tx[None, :]
    ) * ty[:, None]


def font(size: int) -> ImageFont.FreeTypeFont:
    try:
        return ImageFont.truetype(FONT, size)
    except OSError:
        return ImageFont.load_default()


def wrapped_rectangle(
    draw: ImageDraw.ImageDraw, box: tuple[float, float, float, float], fill: Any, outline: Any = None, width: int = 1
) -> None:
    """Draw a rectangle and wrapped copies so edge-crossing details tile."""
    x0, y0, x1, y1 = box
    for ox in (-SIZE, 0, SIZE):
        for oy in (-SIZE, 0, SIZE):
            if x1 + ox < 0 or x0 + ox > SIZE or y1 + oy < 0 or y0 + oy > SIZE:
                continue
            draw.rectangle((x0 + ox, y0 + oy, x1 + ox, y1 + oy), fill=fill, outline=outline, width=width)


def wrapped_line(draw: ImageDraw.ImageDraw, points: list[tuple[float, float]], fill: Any, width: int = 1) -> None:
    for ox in (-SIZE, 0, SIZE):
        for oy in (-SIZE, 0, SIZE):
            draw.line([(x + ox, y + oy) for x, y in points], fill=fill, width=width)


def draw_ac(draw: ImageDraw.ImageDraw, x: float, y: float, scale: float, rng: np.random.Generator) -> None:
    w, h = 46 * scale, 30 * scale
    wrapped_rectangle(draw, (x, y, x + w, y + h), (70, 76, 78), (28, 34, 38), 2)
    wrapped_rectangle(draw, (x + 5, y + 5, x + w - 5, y + h - 5), (113, 119, 117), None)
    draw.ellipse((x + 8, y + 7, x + 25 * scale, y + h - 7), outline=(40, 47, 49), width=2)
    for line in range(3):
        yy = y + 8 + line * 6 * scale
        wrapped_line(draw, [(x + 29 * scale, yy), (x + w - 6, yy)], (50, 57, 59), 1)
    wrapped_line(draw, [(x + w - 4, y + h), (x + w - 4, y + h + 34 * scale)], (40, 45, 47), 2)
    if rng.random() > 0.5:
        wrapped_line(draw, [(x + 4, y + h + 8), (x - 18, y + h + 20)], (40, 45, 47), 2)


def draw_window(
    draw: ImageDraw.ImageDraw,
    x: float,
    y: float,
    w: float,
    h: float,
    variant: dict[str, Any],
    rng: np.random.Generator,
    balcony: bool,
) -> None:
    frame = variant["trim"]
    glass = variant["glass"]
    wrapped_rectangle(draw, (x - 5, y - 5, x + w + 5, y + h + 5), (40, 47, 50), None)
    wrapped_rectangle(draw, (x, y, x + w, y + h), glass, frame, 3)
    # Uneven blinds, reflections, and mullions prevent a uniform grid.
    if rng.random() > 0.42:
        blind = int(35 + rng.random() * 55)
        wrapped_rectangle(draw, (x + 3, y + 3, x + w - 3, y + blind), (blind + 18, blind + 22, blind + 24), None)
    wrapped_line(draw, [(x + w * 0.52, y + 2), (x + w * 0.52, y + h - 2)], frame, 2)
    wrapped_line(draw, [(x + 2, y + h * 0.58), (x + w - 2, y + h * 0.58)], (50, 62, 68), 2)
    wrapped_line(draw, [(x + 7, y + h - 7), (x + w * 0.42, y + 8)], (70, 92, 103), 2)
    wrapped_rectangle(draw, (x - 8, y + h + 5, x + w + 8, y + h + 11), frame, None)
    if balcony:
        wrapped_rectangle(draw, (x - 13, y + h - 4, x + w + 13, y + h + 9), (70, 76, 75), None)
        wrapped_line(draw, [(x - 12, y + h - 30), (x + w + 12, y + h - 30)], (154, 161, 153), 3)
        for bar in range(6):
            xx = x - 10 + bar * (w + 20) / 5
            wrapped_line(draw, [(xx, y + h - 30), (xx, y + h + 5)], (120, 130, 126), 2)
        if rng.random() > 0.45:
            wrapped_line(draw, [(x - 8, y + h - 42), (x + w + 8, y + h - 42)], (180, 180, 165), 1)
            for cloth in range(3):
                cx = x + 8 + cloth * w / 3
                color = [(190, 90, 105), (90, 145, 180), (190, 175, 125)][cloth]
                wrapped_rectangle(draw, (cx, y + h - 41, cx + 13, y + h - 20), color, None)


def draw_shopfront(image: Image.Image, variant: dict[str, Any], rng: np.random.Generator) -> None:
    draw = ImageDraw.Draw(image, "RGBA")
    top = SIZE - 154
    wrapped_rectangle(draw, (28, top, SIZE - 28, SIZE - 28), (24, 29, 34, 255), (120, 125, 119, 255), 3)
    shop_w = (SIZE - 56) / 3
    for index, label in enumerate(variant["shops"]):
        x = 28 + index * shop_w
        wrapped_rectangle(draw, (x + 8, top + 48, x + shop_w - 8, SIZE - 38), (18, 30, 38, 255), (90, 105, 108, 255), 2)
        wrapped_rectangle(draw, (x + 17, top + 62, x + shop_w - 17, SIZE - 70), (30, 50, 50, 255), None)
        wrapped_line(draw, [(x + shop_w * 0.52, top + 62), (x + shop_w * 0.52, SIZE - 70)], (130, 140, 137, 255), 2)
        neon = variant["neon"][index % 2]
        # Layered strokes make a restrained glow without a bloom pass.
        for pad, alpha in ((10, 25), (5, 60), (0, 220)):
            wrapped_rectangle(draw, (x + 12 - pad, top + 10 - pad, x + shop_w - 12 + pad, top + 42 + pad), (*neon, alpha), None)
        wrapped_rectangle(draw, (x + 12, top + 10, x + shop_w - 12, top + 42), (12, 18, 25, 255), (*neon, 255), 2)
        draw.text((x + shop_w / 2, top + 26), label, font=font(22), fill=(*neon, 255), anchor="mm")
        # A vertical projecting sign on one shopfront.
        if index == 1:
            sx = x + shop_w - 24
            wrapped_rectangle(draw, (sx, top - 176, sx + 30, top + 4), (12, 18, 25, 255), (*neon, 255), 2)
            for char_index, char in enumerate(label[:4]):
                draw.text((sx + 15, top - 145 + char_index * 36), char, font=font(20), fill=(*neon, 255), anchor="mm")
    # Wet pavement reflection immediately below the shopfront band.
    for streak in range(28):
        x = float(rng.random() * SIZE)
        y = float(SIZE - 28 + rng.random() * 24)
        color = variant["neon"][streak % 2]
        wrapped_line(draw, [(x, y), (x + float(rng.random() * 8 - 4), min(SIZE - 2, y + 18))], (*color, 45), 2)


def make_source(variant: dict[str, Any]) -> Image.Image:
    rng = np.random.default_rng(variant["seed"])
    width = height = SIZE
    coarse = periodic_noise(width, height, 5, rng)
    medium = periodic_noise(width, height, 23, rng)
    fine = periodic_noise(width, height, 97, rng)
    base = np.asarray(variant["base"], dtype=np.float32)
    noise = (coarse - 0.5) * 30 + (medium - 0.5) * 18 + (fine - 0.5) * 10
    array = np.clip(base[None, None, :] + noise[:, :, None], 0, 255).astype(np.uint8)
    image = Image.fromarray(array, "RGB")
    draw = ImageDraw.Draw(image, "RGBA")
    margin = 30
    bottom = SIZE - 174
    cell_w = (width - margin * 2) / variant["bays"]
    cell_h = (bottom - margin) / variant["floors"]

    # Concrete columns and floor slabs are deliberately irregular.
    for bay in range(variant["bays"] + 1):
        x = margin + bay * cell_w
        wrapped_rectangle(draw, (x - 5, margin - 8, x + 5, bottom), (*variant["trim"], 180), None)
    for floor in range(variant["floors"] + 1):
        y = margin + floor * cell_h
        wrapped_rectangle(draw, (margin - 8, y - 5, width - margin + 8, y + 5), (*variant["trim"], 190), None)

    for floor in range(variant["floors"]):
        for bay in range(variant["bays"]):
            x = margin + bay * cell_w + 14
            y = margin + floor * cell_h + 17
            w = cell_w - 28
            h = cell_h * float(0.40 + rng.random() * 0.12)
            balcony = rng.random() > 0.60
            draw_window(draw, x, y, w, h, variant, rng, balcony)
            if rng.random() > 0.28:
                draw_ac(draw, x + w - 52, y + h + 17, 0.72 + rng.random() * 0.25, rng)
            if rng.random() > 0.62:
                pipe_x = x + (8 if rng.random() > 0.5 else w - 8)
                wrapped_line(draw, [(pipe_x, y - 12), (pipe_x, y + h + 65)], (40, 48, 50, 220), 3)
                for joint in range(3):
                    wrapped_rectangle(draw, (pipe_x - 4, y + 18 + joint * 40, pipe_x + 4, y + 23 + joint * 40), (130, 135, 128, 255), None)
            # Dark rain streaks below sills and AC units.
            for streak in range(2):
                sx = x + float(rng.random() * w)
                wrapped_line(draw, [(sx, y + h + 12), (sx + float(rng.random() * 6 - 3), y + h + 50 + rng.random() * 35)], (30, 38, 40, 45), 2)

    # A few vertical neon accents, kept away from the edges.
    for index in range(2):
        x = margin + cell_w * (1.2 + index * 1.7)
        color = variant["neon"][index]
        wrapped_line(draw, [(x, margin + 30), (x, bottom - 30)], (*color, 150), 3)
        wrapped_line(draw, [(x + 4, margin + 30), (x + 4, bottom - 30)], (*color, 35), 8)
    draw_shopfront(image, variant, rng)

    # Fine aggregate and wet concrete variation, then exact edge matching.
    array = np.asarray(image).astype(np.float32)
    grain = rng.normal(0, 2.2, (height, width, 1))
    array = np.clip(array + grain, 0, 255).astype(np.uint8)
    array[-1, :, :] = array[0, :, :]
    array[:, -1, :] = array[:, 0, :]
    return Image.fromarray(array, "RGB")


def data_maps(image: Image.Image, variant: dict[str, Any]) -> tuple[Image.Image, Image.Image]:
    """Make linear roughness and height maps from the original color art."""
    rng = np.random.default_rng(variant["seed"] + 991)
    small = image.resize((DATA_SIZE, DATA_SIZE), Image.Resampling.LANCZOS)
    gray = np.asarray(small.convert("L"), dtype=np.float32) / 255.0
    noise = periodic_noise(DATA_SIZE, DATA_SIZE, 37, rng)
    roughness = np.clip(0.86 - (1.0 - gray) * 0.38 + (noise - 0.5) * 0.08, 0.24, 0.96)
    height = np.clip(0.48 + (gray - 0.5) * 0.55 + (noise - 0.5) * 0.12, 0.0, 1.0)
    roughness[-1, :] = roughness[0, :]
    roughness[:, -1] = roughness[:, 0]
    height[-1, :] = height[0, :]
    height[:, -1] = height[:, 0]
    return Image.fromarray((roughness * 255).astype(np.uint8), "L"), Image.fromarray((height * 255).astype(np.uint8), "L")


def validate_workflow(info: dict[str, Any], workflow: dict[str, Any]) -> None:
    for node_id, node in workflow.items():
        schema = info.get(node["class_type"])
        if not schema or schema.get("api_node"):
            raise ValueError(f"Node {node_id} is unknown or external")
        required = schema.get("input", {}).get("required", {})
        missing = set(required) - set(node["inputs"])
        if missing:
            raise ValueError(f"Node {node_id} missing {sorted(missing)}")


def finish_with_comfyui(client: Any, source: Path, variant: dict[str, Any], temporary: Path) -> tuple[Path, dict[str, Any]]:
    uploaded = client.upload(source, overwrite=True)
    workflow = {
        "1": {"class_type": "LoadImage", "inputs": {"image": uploaded["name"]}},
        "2": {"class_type": "ImageAddNoise", "inputs": {"image": ["1", 0], "seed": variant["seed"] + 7, "strength": 0.035}},
        "3": {"class_type": "ImageSharpen", "inputs": {"image": ["2", 0], "sharpen_radius": 1, "sigma": 1.0, "alpha": 0.35}},
        "4": {"class_type": "SaveImage", "inputs": {"images": ["3", 0], "filename_prefix": f"hong_kong_facade_{variant['id']}_finish"}},
    }
    validate_workflow(client.object_info(), workflow)
    queued = client.queue(workflow)
    if queued.get("node_errors"):
        raise RuntimeError(str(queued["node_errors"]))
    prompt_id = str(queued["prompt_id"])
    item = client.wait(prompt_id, timeout=180, poll_interval=1)
    files = client.download_history(item, temporary)
    if len(files) != 1:
        raise RuntimeError(f"Expected one ComfyUI output, got {len(files)}")
    return Path(files[0]["path"]), {"prompt_id": prompt_id, "status": item.get("status"), "node_errors": queued.get("node_errors", {})}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--skip-comfyui", action="store_true", help="Use deterministic source art without queueing local jobs")
    parser.add_argument("--url", default=URL)
    args = parser.parse_args()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    SOURCE.mkdir(parents=True, exist_ok=True)
    client = None
    probe_error: str | None = None
    if not args.skip_comfyui:
        try:
            client = load_client_class()(args.url)
            # Read-only checks are intentionally separate from the finishing jobs.
            client.status()
            print("ComfyUI models:", {folder: client.models(folder) for folder in ("checkpoints", "diffusion_models")}, flush=True)
        except Exception as error:
            # An unreachable server or missing helper must not block the
            # deterministic source art, fallback plates, and data maps.
            client = None
            probe_error = str(error)
            print(f"ComfyUI probe failed; using deterministic plates: {error}", file=sys.stderr, flush=True)
    manifest: dict[str, Any] = {
        "generator": "Original deterministic architectural art + local ComfyUI image finishing",
        "server": args.url,
        "text_to_image": "unavailable: no installed compatible checkpoint/diffusion model",
        "cloud_nodes_used": False,
        "references": REFERENCES,
        "variants": [],
    }
    for variant in VARIANTS:
        identifier = variant["id"]
        source = SOURCE / f"hong_kong_facade_{identifier}_source.png"
        image = make_source(variant)
        image.save(source, optimize=True)
        finished = source
        job: dict[str, Any] = {"skipped": True}
        if client is not None:
            try:
                with tempfile.TemporaryDirectory(prefix=f"facade_{identifier}_", dir=ROOT / "building-generation") as temp:
                    finished, job = finish_with_comfyui(client, source, variant, Path(temp))
                    with Image.open(finished) as processed:
                        processed = processed.convert("RGB").resize((SIZE, SIZE), Image.Resampling.LANCZOS)
                        array = np.asarray(processed).copy()
                        array[-1, :, :] = array[0, :, :]
                        array[:, -1, :] = array[:, 0, :]
                        image = Image.fromarray(array, "RGB")
            except Exception as error:  # Keep the original source as a usable fallback.
                job = {"error": str(error)}
                image = Image.open(source).convert("RGB")
                print(f"ComfyUI finishing failed for {identifier}: {error}", file=sys.stderr, flush=True)
        elif probe_error is not None:
            job = {"skipped": True, "probe_error": probe_error}
        color_path = OUTPUT / f"hong_kong_facade_{identifier}_seamless.png"
        image.save(color_path, optimize=True)
        roughness, height = data_maps(image, variant)
        roughness_path = OUTPUT / f"hong_kong_facade_{identifier}_roughness.png"
        height_path = OUTPUT / f"hong_kong_facade_{identifier}_bump.png"
        roughness.save(roughness_path, optimize=True)
        height.save(height_path, optimize=True)
        manifest["variants"].append({
            "id": identifier,
            "seed": variant["seed"],
            "source": str(source.relative_to(ROOT)),
            "color": str(color_path.relative_to(ROOT)),
            "roughness": str(roughness_path.relative_to(ROOT)),
            "bump": str(height_path.relative_to(ROOT)),
            "dimensions": [SIZE, SIZE],
            "data_dimensions": [DATA_SIZE, DATA_SIZE],
            "design": "weathered concrete, irregular windows, balconies, AC units, pipes, shopfronts, restrained neon",
            "comfyui": job,
        })
        print(f"saved {color_path}", flush=True)
    manifest_path = ROOT / "building-generation" / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
