#!/usr/bin/env python3
"""Generate the game's local ComfyUI art assets.

The ComfyUI server and models are local-only.  The script validates the API
workflow against /api/object_info before queueing each job, downloads the
result, and uses a small standard-library PNG pass to mirror texture edges so
the asphalt and facade tiles are seamless.  No third-party Python packages
are required.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import shutil
import struct
import sys
import tempfile
import zlib
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUTPUT = ROOT / "public" / "assets"
HELPER = Path(os.environ.get(
    "NEON_COMFYUI_HELPER",
    str(Path.home() / ".dsh/skills/comfyui/scripts/comfyui.py"),
)).expanduser()
DEFAULT_URL = "http://192.168.1.162:8188"

MODEL = {
    "unet": "z_image_turbo_int8_convrot.safetensors",
    "clip": "qwen_3_4b_fp8_mixed.safetensors",
    "vae": "ae.safetensors",
}

ASSETS = [
    {
        "id": "key_art",
        "filename": "neon_hong_kong_key_art.png",
        "width": 1280,
        "height": 720,
        "seed": 731942,
        "prefix": "race_key_art",
        "seamless": False,
        "prompt": (
            "Cinematic wide-angle night game key art of a futuristic street race "
            "through dense Hong Kong, a sleek sports car speeding along rain-slick "
            "asphalt beneath towering skyscrapers, dense magenta and cyan neon "
            "signs, atmospheric haze, dramatic reflections, high detail, no readable "
            "text, no logos, no people, space for a game loading interface"
        ),
    },
    {
        "id": "asphalt",
        "filename": "dark_asphalt_seamless.png",
        "width": 1024,
        "height": 1024,
        "seed": 184207,
        "prefix": "race_asphalt",
        "seamless": True,
        "prompt": (
            "Seamless dark asphalt texture for a racing game, top-down flat lay, "
            "coarse black and gray aggregate, fine cracks, subtle oil stains and "
            "rain-darkened patches, even lighting, tileable game texture, no vehicles, "
            "no buildings, no readable text, no logos"
        ),
    },
    {
        "id": "facade",
        "filename": "neon_building_facade.png",
        "width": 1024,
        "height": 1024,
        "seed": 590113,
        "prefix": "race_facade",
        "seamless": True,
        "prompt": (
            "Seamless dark building facade texture for a neon racing game, flat "
            "architectural surface, black concrete and metal panels, narrow cyan and "
            "magenta neon strips, weathered grime, subtle window shapes, even lighting, "
            "tileable game texture, no perspective, no readable text, no logos"
        ),
    },
]


def load_comfyui_client():
    """Load the skill's standard-library client without installing anything."""
    if not HELPER.is_file():
        raise RuntimeError(f"ComfyUI helper not found: {HELPER}")
    spec = importlib.util.spec_from_file_location("local_comfyui_client", HELPER)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Cannot load ComfyUI helper: {HELPER}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.ComfyUIClient


def make_workflow(asset: dict[str, Any]) -> dict[str, Any]:
    """Build the verified local Z-Image Turbo API-format workflow."""
    return {
        "1": {
            "class_type": "UNETLoader",
            "inputs": {"unet_name": MODEL["unet"], "weight_dtype": "default"},
        },
        "2": {
            "class_type": "ModelSamplingAuraFlow",
            "inputs": {"model": ["1", 0], "shift": 3.0},
        },
        "3": {
            "class_type": "CLIPLoader",
            "inputs": {
                "clip_name": MODEL["clip"],
                "type": "qwen_image",
                "device": "default",
            },
        },
        "4": {
            "class_type": "CLIPTextEncode",
            "inputs": {"text": asset["prompt"], "clip": ["3", 0]},
        },
        "5": {
            "class_type": "ConditioningZeroOut",
            "inputs": {"conditioning": ["4", 0]},
        },
        "6": {
            "class_type": "VAELoader",
            "inputs": {"vae_name": MODEL["vae"]},
        },
        "7": {
            "class_type": "EmptySD3LatentImage",
            "inputs": {
                "width": asset["width"],
                "height": asset["height"],
                "batch_size": 1,
            },
        },
        "8": {
            "class_type": "KSampler",
            "inputs": {
                "seed": asset["seed"],
                "steps": 8,
                "cfg": 1.0,
                "sampler_name": "res_multistep",
                "scheduler": "simple",
                "denoise": 1.0,
                "model": ["2", 0],
                "positive": ["4", 0],
                "negative": ["5", 0],
                "latent_image": ["7", 0],
            },
        },
        "9": {
            "class_type": "VAEDecode",
            "inputs": {"samples": ["8", 0], "vae": ["6", 0]},
        },
        "10": {
            "class_type": "SaveImage",
            "inputs": {"images": ["9", 0], "filename_prefix": asset["prefix"]},
        },
    }


def is_link(value: Any) -> bool:
    return (
        isinstance(value, list)
        and len(value) == 2
        and isinstance(value[0], str)
        and isinstance(value[1], int)
    )


def validate_workflow(info: dict[str, Any], workflow: dict[str, Any]) -> None:
    """Check node names, required inputs, enums, ranges, and socket links."""
    for node_id, node in workflow.items():
        class_type = node.get("class_type")
        schema = info.get(class_type)
        if not isinstance(schema, dict):
            raise ValueError(f"Node {node_id} has unknown class {class_type!r}")
        if schema.get("api_node"):
            raise ValueError(f"Node {node_id} is an external API node; local only")
        inputs = node.get("inputs", {})
        input_schema = schema.get("input", {})
        required = input_schema.get("required", {})
        optional = input_schema.get("optional", {})
        missing = sorted(set(required) - set(inputs))
        if missing:
            raise ValueError(f"Node {node_id} ({class_type}) missing {missing}")
        for name, value in inputs.items():
            spec = required.get(name, optional.get(name))
            if spec is None:
                raise ValueError(f"Node {node_id} has unknown input {name!r}")
            if is_link(value):
                target_id, output_index = value
                target = workflow.get(target_id)
                if target is None:
                    raise ValueError(f"Node {node_id} input {name} links to missing node")
                target_schema = info.get(target.get("class_type"), {})
                outputs = target_schema.get("output", [])
                if output_index < 0 or output_index >= len(outputs):
                    raise ValueError(f"Node {node_id} input {name} has bad socket link")
                continue
            if not isinstance(spec, list) or not spec:
                continue
            choices = spec[0]
            if isinstance(choices, list) and choices and all(
                isinstance(choice, str) for choice in choices
            ):
                if value not in choices:
                    raise ValueError(
                        f"Node {node_id} input {name}={value!r} is not one of {choices}"
                    )
            if len(spec) > 1 and isinstance(spec[1], dict):
                limits = spec[1]
                if isinstance(value, (int, float)) and not isinstance(value, bool):
                    if "min" in limits and value < limits["min"]:
                        raise ValueError(f"Node {node_id} input {name} below minimum")
                    if "max" in limits and value > limits["max"]:
                        raise ValueError(f"Node {node_id} input {name} above maximum")


def validate_models(client: Any) -> None:
    for folder, key in (
        ("diffusion_models", "unet"),
        ("text_encoders", "clip"),
        ("vae", "vae"),
    ):
        installed = client.models(folder)
        if MODEL[key] not in installed:
            raise ValueError(f"Required local model {MODEL[key]} missing from {folder}")


def png_chunk(kind: bytes, payload: bytes) -> bytes:
    checksum = zlib.crc32(kind + payload) & 0xFFFFFFFF
    return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", checksum)


def read_png(path: Path) -> tuple[int, int, int, int, bytes]:
    """Read a non-interlaced 8-bit grayscale/RGB/alpha PNG into raw rows."""
    data = path.read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"Not a PNG file: {path}")
    pos = 8
    header = None
    compressed = bytearray()
    while pos + 12 <= len(data):
        length = struct.unpack(">I", data[pos : pos + 4])[0]
        kind = data[pos + 4 : pos + 8]
        payload = data[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if kind == b"IHDR":
            header = struct.unpack(">IIBBBBB", payload)
        elif kind == b"IDAT":
            compressed.extend(payload)
        elif kind == b"IEND":
            break
    if header is None:
        raise ValueError(f"PNG has no IHDR: {path}")
    width, height, depth, color_type, compression, filter_method, interlace = header
    channels = {0: 1, 2: 3, 4: 2, 6: 4}.get(color_type)
    if depth != 8 or channels is None or compression != 0 or filter_method != 0 or interlace != 0:
        raise ValueError(f"Unsupported PNG format in {path}: {header}")
    stride = width * channels
    raw = zlib.decompress(bytes(compressed))
    if len(raw) != height * (stride + 1):
        raise ValueError(f"Unexpected PNG data length in {path}")
    rows = []
    previous = bytearray(stride)
    cursor = 0
    for _ in range(height):
        filter_type = raw[cursor]
        cursor += 1
        row = bytearray(raw[cursor : cursor + stride])
        cursor += stride
        for index in range(stride):
            left = row[index - channels] if index >= channels else 0
            up = previous[index]
            upper_left = previous[index - channels] if index >= channels else 0
            if filter_type == 0:
                predictor = 0
            elif filter_type == 1:
                predictor = left
            elif filter_type == 2:
                predictor = up
            elif filter_type == 3:
                predictor = (left + up) // 2
            elif filter_type == 4:
                estimate = left + up - upper_left
                distances = (abs(estimate - left), abs(estimate - up), abs(estimate - upper_left))
                predictor = (left, up, upper_left)[distances.index(min(distances))]
            else:
                raise ValueError(f"Unsupported PNG filter {filter_type} in {path}")
            row[index] = (row[index] + predictor) & 0xFF
        rows.append(bytes(row))
        previous = row
    return width, height, color_type, channels, b"".join(rows)


def write_png(path: Path, width: int, height: int, color_type: int, channels: int, pixels: bytes) -> None:
    stride = width * channels
    raw = bytearray()
    for y in range(height):
        raw.append(0)  # PNG filter: None
        raw.extend(pixels[y * stride : (y + 1) * stride])
    header = struct.pack(">IIBBBBB", width, height, 8, color_type, 0, 0, 0)
    path.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + png_chunk(b"IHDR", header)
        + png_chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + png_chunk(b"IEND", b"")
    )


def mirror_tile(source: Path, destination: Path) -> None:
    """Mirror opposite edges exactly, producing a repeatable texture tile."""
    width, height, color_type, channels, pixels = read_png(source)
    stride = width * channels
    rows = [pixels[y * stride : (y + 1) * stride] for y in range(height)]
    output = bytearray(height * stride)
    for y in range(height):
        source_row = rows[min(y, height - 1 - y)]
        destination_row = bytearray(stride)
        for x in range(width):
            source_x = min(x, width - 1 - x)
            start = x * channels
            source_start = source_x * channels
            destination_row[start : start + channels] = source_row[
                source_start : source_start + channels
            ]
        output[y * stride : (y + 1) * stride] = destination_row
    write_png(destination, width, height, color_type, channels, bytes(output))
    verify_seamless(destination)


def verify_seamless(path: Path) -> None:
    width, height, _, channels, pixels = read_png(path)
    stride = width * channels
    if pixels[:stride] != pixels[(height - 1) * stride :]:
        raise ValueError(f"Top and bottom edges do not match: {path}")
    for y in range(height):
        row = pixels[y * stride : (y + 1) * stride]
        if row[:channels] != row[-channels:]:
            raise ValueError(f"Left and right edges do not match at row {y}: {path}")


def generate_one(client: Any, asset: dict[str, Any], output_dir: Path, timeout: float) -> dict[str, Any]:
    workflow = make_workflow(asset)
    validate_workflow(client.object_info(), workflow)
    queued = client.queue(workflow)
    if queued.get("node_errors"):
        raise RuntimeError(f"ComfyUI node_errors: {queued['node_errors']}")
    prompt_id = str(queued["prompt_id"])
    print(f"queued {asset['id']}: {prompt_id}", flush=True)
    item = client.wait(prompt_id, timeout=timeout, poll_interval=2)
    status = item.get("status") or {}
    if status.get("completed") is not True and status.get("status_str") != "success":
        raise RuntimeError(f"ComfyUI job {prompt_id} did not complete: {status}")
    with tempfile.TemporaryDirectory(prefix=".comfyui-", dir=output_dir) as temporary:
        files = client.download_history(item, temporary)
        if len(files) != 1:
            raise RuntimeError(f"Expected one output for {asset['id']}, got {files}")
        source = Path(files[0]["path"])
        destination = output_dir / asset["filename"]
        if asset["seamless"]:
            mirror_tile(source, destination)
            postprocess = "mirrored opposite edges; verified seamless"
        else:
            shutil.copyfile(source, destination)
            postprocess = "none"
    return {
        "file": asset["filename"],
        "width": asset["width"],
        "height": asset["height"],
        "prompt": asset["prompt"],
        "seed": asset["seed"],
        "steps": 8,
        "sampler": "res_multistep",
        "scheduler": "simple",
        "comfyui_prompt_id": prompt_id,
        "postprocess": postprocess,
        "bytes": (output_dir / asset["filename"]).stat().st_size,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default=DEFAULT_URL)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--timeout", type=float, default=1800)
    parser.add_argument("--only", choices=[asset["id"] for asset in ASSETS])
    args = parser.parse_args(argv)
    output_dir = args.output_dir.resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    selected = [asset for asset in ASSETS if args.only is None or asset["id"] == args.only]
    results = []
    failures = []
    try:
        client_class = load_comfyui_client()
        client = client_class(args.url)
        validate_models(client)
        info = client.object_info()
        for asset in selected:
            validate_workflow(info, make_workflow(asset))
        for asset in selected:
            try:
                result = generate_one(client, asset, output_dir, args.timeout)
                results.append(result)
                print(f"saved {output_dir / asset['filename']}", flush=True)
            except Exception as error:  # continue with the other independent assets
                failures.append({"id": asset["id"], "error": str(error)})
                print(f"FAILED {asset['id']}: {error}", file=sys.stderr, flush=True)
    except Exception as error:
        failures.append({"id": "setup", "error": str(error)})
        print(f"FAILED setup: {error}", file=sys.stderr)
    if args.only is None:
        manifest = {
            "generator": "Local ComfyUI Z-Image Turbo",
            "server": args.url,
            "models": MODEL,
            "assets": results,
            "failures": failures,
            "regenerate": "python3 scripts/generate_assets.py",
        }
        (output_dir / "manifest.json").write_text(
            json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
        )
    if failures:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
