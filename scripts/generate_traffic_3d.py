#!/usr/bin/env python3
"""Generate isolated traffic references and local Hunyuan3D GLBs.

Only the ComfyUI server at 192.168.1.162 and models already installed there are
used. Workflows are validated against /api/object_info, jobs are queued
sequentially, and downloads are checked as PNG and GLB files. The reusable
functions are also imported by generate_city_prop_3d.py.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import math
import os
import shutil
import struct
import sys
import tempfile
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
TRAFFIC_MODEL_DIR = ROOT / "public" / "models" / "traffic"
TRAFFIC_REFERENCE_DIR = ROOT / "public" / "assets" / "realistic" / "traffic"
TRAFFIC_MANIFEST = TRAFFIC_MODEL_DIR / "traffic_3d_manifest.json"
HELPER = Path(os.environ.get(
    "NEON_COMFYUI_HELPER",
    str(Path.home() / ".dsh/skills/comfyui/scripts/comfyui.py"),
)).expanduser()
DEFAULT_URL = "http://192.168.1.162:8188"

COMMON_NEGATIVE = (
    "busy street, city, buildings, rain, neon, people, pedestrians, drivers, "
    "readable text, letters, numbers, logos, badges, emblems, brand marks, "
    "watermark, multiple cars, cropped car, cluttered background, deformed, "
    "extra wheels, duplicate wheels, malformed body, malformed windows"
)
REFERENCE_MODEL = {
    "unet": "z_image_turbo_int8_convrot.safetensors",
    "clip": "qwen_3_4b_fp8_mixed.safetensors",
    "vae": "ae.safetensors",
}
MESH_MODEL = "hunyuan3D-dit-v2-1-fp16.ckpt"
MESH_VAE = "Hunyuan3D-vae-v2-1-fp16.ckpt"


def asset(
    key: str,
    reference: Path,
    glb: Path,
    prefix: str,
    prompt: str,
    reference_seed: int,
    mesh_seed: int,
    upload_subfolder: str,
) -> dict[str, Any]:
    return {
        "key": key,
        "reference": reference,
        "glb": glb,
        "prefix": prefix,
        "prompt": prompt,
        "negative": COMMON_NEGATIVE,
        "reference_seed": reference_seed,
        "mesh_seed": mesh_seed,
        "upload_subfolder": upload_subfolder,
    }


TRAFFIC_ASSETS = [
    asset(
        "sedan",
        TRAFFIC_REFERENCE_DIR / "sedan_reference.png",
        TRAFFIC_MODEL_DIR / "sedan.glb",
        "sedan",
        "Photorealistic studio product shot of one generic mid-size four-door "
        "sedan, pure side view, entire car fully visible and centered, plain "
        "uniform light gray seamless background, soft even studio lighting, "
        "subtle contact shadow, clean isolated object, no environment, no "
        "people, no drivers, no text, no letters, no numbers, no logos, no "
        "badges, no brand marks, no watermark",
        824676,
        824676,
        "traffic_3d",
    ),
    asset(
        "taxi",
        TRAFFIC_REFERENCE_DIR / "taxi_reference.png",
        TRAFFIC_MODEL_DIR / "taxi.glb",
        "taxi",
        "Photorealistic studio product shot of one generic Hong Kong-style "
        "four-door taxi sedan, pure side view, entire car fully visible and "
        "centered, bright yellow taxi body, dark windows, small blank unlit "
        "roof taxi sign with no writing, plain uniform light gray seamless "
        "background, soft even studio lighting, subtle contact shadow, clean "
        "isolated object, no environment, no people, no drivers, no readable "
        "text, no letters, no numbers, no logos, no badges, no brand marks, "
        "no watermark",
        824677,
        824677,
        "traffic_3d",
    ),
]


def load_comfyui_client():
    if not HELPER.is_file():
        raise RuntimeError(f"ComfyUI helper not found: {HELPER}")
    spec = importlib.util.spec_from_file_location("local_comfyui_client", HELPER)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Cannot load ComfyUI helper: {HELPER}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.ComfyUIClient


def reference_workflow(item: dict[str, Any]) -> dict[str, Any]:
    """Verified local Z-Image Turbo text-to-image graph."""
    return {
        "1": {"class_type": "UNETLoader", "inputs": {
            "unet_name": REFERENCE_MODEL["unet"], "weight_dtype": "default"}},
        "2": {"class_type": "ModelSamplingAuraFlow", "inputs": {
            "model": ["1", 0], "shift": 3.0}},
        "3": {"class_type": "CLIPLoader", "inputs": {
            "clip_name": REFERENCE_MODEL["clip"], "type": "qwen_image",
            "device": "default"}},
        "4": {"class_type": "CLIPTextEncode", "inputs": {
            "text": item["prompt"], "clip": ["3", 0]}},
        "5": {"class_type": "CLIPTextEncode", "inputs": {
            "text": item["negative"], "clip": ["3", 0]}},
        "6": {"class_type": "VAELoader", "inputs": {
            "vae_name": REFERENCE_MODEL["vae"]}},
        "7": {"class_type": "EmptySD3LatentImage", "inputs": {
            "width": 1024, "height": 1024, "batch_size": 1}},
        "8": {"class_type": "KSampler", "inputs": {
            "seed": item["reference_seed"], "steps": 8, "cfg": 2.0,
            "sampler_name": "res_multistep", "scheduler": "simple",
            "denoise": 1.0, "model": ["2", 0], "positive": ["4", 0],
            "negative": ["5", 0], "latent_image": ["7", 0]}},
        "9": {"class_type": "VAEDecode", "inputs": {
            "samples": ["8", 0], "vae": ["6", 0]}},
        "10": {"class_type": "SaveImage", "inputs": {
            "images": ["9", 0], "filename_prefix": item["prefix"] + "_reference"}},
    }


def mesh_workflow(item: dict[str, Any], image_name: str) -> dict[str, Any]:
    """Single-image Hunyuan3D 2.1 mesh, decode, cleanup, and GLB export graph."""
    return {
        "1": {"class_type": "LoadImage", "inputs": {"image": image_name}},
        "2": {"class_type": "Hy3D21MeshGenerator", "inputs": {
            "model": MESH_MODEL, "image": ["1", 0], "steps": 20,
            "guidance_scale": 5.0, "seed": item["mesh_seed"],
            "attention_mode": "sdpa"}},
        "3": {"class_type": "Hy3D21VAELoader", "inputs": {
            "model_name": MESH_VAE}},
        "4": {"class_type": "Hy3D21VAEDecode", "inputs": {
            "vae": ["3", 0], "latents": ["2", 0], "box_v": 1.01,
            "octree_resolution": 256, "num_chunks": 8000, "mc_level": 0.0,
            "mc_algo": "mc", "enable_flash_vdm": True,
            "force_offload": False}},
        "5": {"class_type": "Hy3D21PostprocessMesh", "inputs": {
            "trimesh": ["4", 0], "remove_floaters": True,
            "remove_degenerate_faces": True, "reduce_faces": True,
            "max_facenum": 40000, "smooth_normals": True}},
        "6": {"class_type": "Hy3D21ExportMesh", "inputs": {
            "trimesh": ["5", 0], "filename_prefix": item["prefix"],
            "file_format": "glb"}},
    }


def is_link(value: Any) -> bool:
    return (isinstance(value, list) and len(value) == 2
            and isinstance(value[0], str) and isinstance(value[1], int))


def validate_workflow(info: dict[str, Any], workflow: dict[str, Any]) -> None:
    """Check node names, required/optional inputs, enums, ranges, and links."""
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
            upload_allowed = (len(spec) > 1 and isinstance(spec[1], dict)
                              and spec[1].get("image_upload"))
            if (isinstance(choices, list) and choices
                    and all(isinstance(choice, str) for choice in choices)
                    and value not in choices and not upload_allowed):
                raise ValueError(f"Node {node_id} input {name}={value!r} is not allowed")
            if len(spec) > 1 and isinstance(spec[1], dict):
                limits = spec[1]
                if isinstance(value, (int, float)) and not isinstance(value, bool):
                    if "min" in limits and value < limits["min"]:
                        raise ValueError(f"Node {node_id} input {name} below minimum")
                    if "max" in limits and value > limits["max"]:
                        raise ValueError(f"Node {node_id} input {name} above maximum")


def validate_models(client: Any) -> None:
    for folder, model in (
        ("diffusion_models", REFERENCE_MODEL["unet"]),
        ("text_encoders", REFERENCE_MODEL["clip"]),
        ("vae", REFERENCE_MODEL["vae"]),
        ("diffusion_models", MESH_MODEL),
        ("vae", MESH_VAE),
    ):
        if model not in client.models(folder):
            raise ValueError(f"Required local model {model} missing from {folder}")


def run_job(client: Any, workflow: dict[str, Any], info: dict[str, Any],
            timeout: float, label: str) -> tuple[str, dict[str, Any], dict[str, Any]]:
    validate_workflow(info, workflow)
    queued = client.queue(workflow)
    if queued.get("node_errors"):
        raise RuntimeError(f"{label} node_errors: {queued['node_errors']}")
    prompt_id = str(queued["prompt_id"])
    print(f"queued {label}: {prompt_id}", flush=True)
    item = client.wait(prompt_id, timeout=timeout, poll_interval=2)
    status = item.get("status") or {}
    if status.get("completed") is not True or status.get("status_str") != "success":
        raise RuntimeError(f"{label} job {prompt_id} did not complete successfully: {status}")
    return prompt_id, item, queued


def download_one(client: Any, item: dict[str, Any], temporary: Path,
                 label: str, suffix: str) -> dict[str, Any]:
    files = client.download_history(item, temporary)
    candidates = [Path(file["path"]) for file in files
                  if Path(file["path"]).suffix.lower() == suffix]
    if len(candidates) != 1:
        raise RuntimeError(
            f"Expected one {suffix} output for {label}, got {files}; "
            f"history outputs={item.get('outputs')}"
        )
    source = candidates[0]
    if source.stat().st_size <= 0:
        raise RuntimeError(f"Downloaded {label} output is empty: {source}")
    source_record = next(file for file in files if Path(file["path"]) == source)
    source_record = {key: value for key, value in source_record.items() if key != "path"}
    return {"path": str(source), "bytes": source.stat().st_size,
            "source": source_record}


def png_size(path: Path) -> tuple[int, int]:
    data = path.read_bytes()[:24]
    if data[:8] != b"\x89PNG\r\n\x1a\n" or data[12:16] != b"IHDR":
        raise ValueError(f"Reference is not a PNG: {path}")
    return struct.unpack(">II", data[16:24])


def _accessor_layout(document: dict[str, Any], bin_chunk: bytes,
                     accessor_index: int) -> tuple[dict[str, Any], int, int, int]:
    accessors = document.get("accessors", [])
    if accessor_index < 0 or accessor_index >= len(accessors):
        raise ValueError(f"Invalid accessor index {accessor_index}")
    accessor = accessors[accessor_index]
    view_index = accessor.get("bufferView")
    views = document.get("bufferViews", [])
    if view_index is None or view_index < 0 or view_index >= len(views):
        raise ValueError(f"Accessor {accessor_index} has no valid bufferView")
    view = views[view_index]
    component_sizes = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
    component_type = accessor.get("componentType")
    if component_type not in component_sizes:
        raise ValueError(f"Accessor {accessor_index} has unsupported componentType")
    type_counts = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4,
                   "MAT2": 4, "MAT3": 9, "MAT4": 16}
    axis = accessor.get("type")
    if axis not in type_counts:
        raise ValueError(f"Accessor {accessor_index} has unsupported type {axis!r}")
    count = accessor.get("count", 0)
    if count <= 0:
        raise ValueError(f"Accessor {accessor_index} is empty")
    element_size = component_sizes[component_type] * type_counts[axis]
    stride = view.get("byteStride", element_size)
    if stride < element_size:
        raise ValueError(f"Accessor {accessor_index} has invalid byteStride")
    start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
    end = start + (count - 1) * stride + element_size
    if start < 0 or end > len(bin_chunk):
        raise ValueError(f"Accessor {accessor_index} exceeds BIN chunk")
    return accessor, start, stride, element_size


def _float_positions(document: dict[str, Any], bin_chunk: bytes,
                     accessor_index: int) -> list[tuple[float, float, float]]:
    accessor, start, stride, _ = _accessor_layout(document, bin_chunk, accessor_index)
    if accessor.get("componentType") != 5126 or accessor.get("type") != "VEC3":
        raise ValueError("POSITION accessor is not float VEC3")
    positions = []
    for index in range(accessor["count"]):
        values = struct.unpack_from("<fff", bin_chunk, start + index * stride)
        if not all(math.isfinite(value) for value in values):
            raise ValueError("GLB contains non-finite POSITION values")
        positions.append(values)
    return positions


def _indices(document: dict[str, Any], bin_chunk: bytes,
             accessor_index: int) -> list[int]:
    accessor, start, stride, _ = _accessor_layout(document, bin_chunk, accessor_index)
    component_type = accessor.get("componentType")
    if accessor.get("type") != "SCALAR" or component_type not in (5121, 5123, 5125):
        raise ValueError("Index accessor is not an unsigned scalar integer")
    fmt = {5121: "<B", 5123: "<H", 5125: "<I"}[component_type]
    size = struct.calcsize(fmt)
    return [struct.unpack_from(fmt, bin_chunk, start + index * stride)[0]
            for index in range(accessor["count"])]


def validate_glb(path: Path) -> dict[str, Any]:
    """Validate GLB container, buffer bounds, finite positions, and indices."""
    data = path.read_bytes()
    if len(data) < 20:
        raise ValueError(f"GLB is too small: {len(data)} bytes")
    magic, version, declared_length = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2 or declared_length != len(data):
        raise ValueError(f"Invalid GLB header: magic={magic!r}, version={version}, "
                         f"declared={declared_length}, actual={len(data)}")
    offset = 12
    chunks = []
    document = None
    bin_chunk = None
    while offset < len(data):
        if offset + 8 > len(data):
            raise ValueError("Truncated GLB chunk header")
        length, kind = struct.unpack_from("<I4s", data, offset)
        offset += 8
        if offset + length > len(data):
            raise ValueError("Truncated GLB chunk payload")
        payload = data[offset:offset + length]
        offset += length
        chunks.append({"type": kind.decode("ascii", "replace"), "bytes": length})
        if kind == b"JSON":
            document = json.loads(payload.decode("utf-8").rstrip("\x00 "))
        elif kind == b"BIN\x00":
            bin_chunk = payload
    if document is None or not isinstance(document.get("asset"), dict):
        raise ValueError("GLB has no JSON asset chunk")
    if document["asset"].get("version") != "2.0":
        raise ValueError("GLB asset.version is not 2.0")
    if not document.get("meshes") or not document.get("nodes"):
        raise ValueError("GLB has no meshes or nodes")
    if bin_chunk is None:
        raise ValueError("GLB has no BIN chunk")
    buffers = document.get("buffers", [])
    if not buffers or buffers[0].get("byteLength", 0) > len(bin_chunk):
        raise ValueError("GLB buffer length exceeds BIN chunk")
    for view in document.get("bufferViews", []):
        if view.get("buffer", 0) >= len(buffers):
            raise ValueError("GLB bufferView has invalid buffer index")
        if view.get("byteOffset", 0) + view.get("byteLength", 0) > len(bin_chunk):
            raise ValueError("GLB bufferView exceeds BIN chunk")
    accessors = document.get("accessors", [])
    vertices = 0
    triangles = 0
    overall_min = [math.inf, math.inf, math.inf]
    overall_max = [-math.inf, -math.inf, -math.inf]
    for mesh in document["meshes"]:
        for primitive in mesh.get("primitives", []):
            attributes = primitive.get("attributes", {})
            position_index = attributes.get("POSITION")
            if position_index is None:
                raise ValueError("GLB primitive has no POSITION accessor")
            positions = _float_positions(document, bin_chunk, position_index)
            vertices += len(positions)
            for axis in range(3):
                overall_min[axis] = min(overall_min[axis], min(p[axis] for p in positions))
                overall_max[axis] = max(overall_max[axis], max(p[axis] for p in positions))
            if "indices" in primitive:
                indices = _indices(document, bin_chunk, primitive["indices"])
                if not indices or len(indices) % 3:
                    raise ValueError("GLB index accessor is not a nonempty triangle list")
                if max(indices) >= len(positions):
                    raise ValueError("GLB index exceeds POSITION accessor count")
                triangles += len(indices) // 3
            else:
                if len(positions) % 3:
                    raise ValueError("GLB non-indexed primitive is not a triangle list")
                triangles += len(positions) // 3
    if vertices <= 0 or triangles <= 0:
        raise ValueError("GLB contains no triangle geometry")
    return {"bytes": len(data), "version": version, "chunks": chunks,
            "asset": document["asset"], "meshes": len(document["meshes"]),
            "nodes": len(document["nodes"]), "accessors": len(accessors),
            "buffer_views": len(document.get("bufferViews", [])),
            "vertices": vertices, "triangles": triangles,
            "materials": len(document.get("materials", [])),
            "textures": len(document.get("textures", [])),
            "images": len(document.get("images", [])),
            "position_bounds": {"min": overall_min, "max": overall_max}}


def _relative(path: Path) -> str:
    return path.relative_to(ROOT).as_posix()


def generate_reference(client: Any, info: dict[str, Any], item: dict[str, Any],
                       timeout: float, temporary: Path) -> dict[str, Any]:
    workflow = reference_workflow(item)
    label = item["key"] + " reference"
    prompt_id, history, queued = run_job(client, workflow, info, timeout, label)
    downloaded = download_one(client, history, temporary, label, ".png")
    source = Path(downloaded["path"])
    size = png_size(source)
    if size != (1024, 1024):
        raise ValueError(f"Unexpected reference dimensions: {size}")
    item["reference"].parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, item["reference"])
    return {"prompt": item["prompt"], "negative_prompt": item["negative"],
            "seed": item["reference_seed"], "steps": 8, "cfg": 2.0,
            "width": 1024, "height": 1024, "prompt_id": prompt_id,
            "node_errors": queued.get("node_errors", {}),
            "history_status": history.get("status"),
            "outputs": history.get("outputs", {}),
            "source_output": downloaded["source"], "file": _relative(item["reference"]),
            "bytes": item["reference"].stat().st_size, "workflow": workflow}


def generate_mesh(client: Any, item: dict[str, Any], timeout: float,
                  temporary: Path) -> dict[str, Any]:
    if not item["reference"].is_file():
        raise ValueError(f"Reference image is missing: {item['reference']}")
    uploaded = client.upload(item["reference"], subfolder=item["upload_subfolder"],
                             overwrite=True)
    image_name = uploaded["name"]
    if uploaded.get("subfolder"):
        image_name = uploaded["subfolder"].strip("/") + "/" + image_name
    print(f"uploaded {item['key']} reference: {image_name}", flush=True)
    info = client.object_info()
    workflow = mesh_workflow(item, image_name)
    label = item["key"] + " mesh"
    prompt_id, history, queued = run_job(client, workflow, info, timeout, label)
    downloaded = download_one(client, history, temporary, label, ".glb")
    source = Path(downloaded["path"])
    item["glb"].parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, item["glb"])
    validation = validate_glb(item["glb"])
    return {"image_upload": uploaded, "image_name": image_name,
            "prompt_id": prompt_id, "node_errors": queued.get("node_errors", {}),
            "history_status": history.get("status"), "outputs": history.get("outputs", {}),
            "source_output": downloaded["source"], "file": _relative(item["glb"]),
            "bytes": item["glb"].stat().st_size, "glb_validation": validation,
            "workflow": workflow,
            "settings": {"steps": 20, "guidance_scale": 5.0, "seed": item["mesh_seed"],
                         "octree_resolution": 256, "max_facenum": 40000}}


def run_pipeline(assets: list[dict[str, Any]], manifest: Path, url: str,
                 only: str, timeout: float) -> int:
    """Run the supplied assets sequentially and write a machine-readable report."""
    manifest.parent.mkdir(parents=True, exist_ok=True)
    report: dict[str, Any] = {"server": url, "assets": {}, "failures": []}
    previous: dict[str, Any] = {}
    if only == "mesh" and manifest.is_file():
        try:
            loaded = json.loads(manifest.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                previous = loaded.get("assets", {})
        except (OSError, json.JSONDecodeError):
            pass
    try:
        client_class = load_comfyui_client()
        client = client_class(url)
        validate_models(client)
        info = client.object_info()
        with tempfile.TemporaryDirectory(prefix=".traffic-3d-", dir=manifest.parent) as temp:
            temporary = Path(temp)
            for item in assets:
                key = item["key"]
                asset_report: dict[str, Any] = {}
                report["assets"][key] = asset_report
                if only in ("all", "reference"):
                    try:
                        asset_report["reference"] = generate_reference(
                            client, info, item, timeout, temporary)
                        print(f"saved {item['reference']}", flush=True)
                    except Exception as error:
                        report["failures"].append({"asset": key, "stage": "reference",
                                                   "error": str(error)})
                        print(f"FAILED {key} reference: {error}", file=sys.stderr, flush=True)
                        continue
                if only in ("all", "mesh"):
                    if only == "mesh":
                        old = previous.get(key, {}).get("reference")
                        if not isinstance(old, dict):
                            report["failures"].append({
                                "asset": key, "stage": "mesh",
                                "error": "No previous reference record in manifest"})
                            continue
                        asset_report["reference"] = old
                    try:
                        asset_report["mesh"] = generate_mesh(client, item, timeout, temporary)
                        print(f"saved {item['glb']}", flush=True)
                    except Exception as error:
                        report["failures"].append({"asset": key, "stage": "mesh",
                                                   "error": str(error)})
                        print(f"FAILED {key} mesh: {error}", file=sys.stderr, flush=True)
    except Exception as error:
        report["failures"].append({"stage": "setup", "error": str(error)})
        print(f"FAILED setup: {error}", file=sys.stderr, flush=True)
    manifest.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n",
                        encoding="utf-8")
    print(f"wrote {manifest}", flush=True)
    return 1 if report["failures"] else 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default=DEFAULT_URL)
    parser.add_argument("--only", choices=("all", "reference", "mesh"), default="all")
    parser.add_argument("--asset", choices=("all", "sedan", "taxi"), default="all")
    parser.add_argument("--timeout", type=float, default=3600)
    args = parser.parse_args(argv)
    assets = TRAFFIC_ASSETS if args.asset == "all" else [
        item for item in TRAFFIC_ASSETS if item["key"] == args.asset]
    return run_pipeline(assets, TRAFFIC_MANIFEST, args.url, args.only, args.timeout)


if __name__ == "__main__":
    raise SystemExit(main())
