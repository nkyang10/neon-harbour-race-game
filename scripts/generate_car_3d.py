#!/usr/bin/env python3
"""Generate an isolated car reference and a local Hunyuan3D GLB.

Only the ComfyUI server at 192.168.1.162 and models already installed there are
used.  The script validates API-format workflows against /api/object_info,
queues jobs sequentially, checks node_errors/history, downloads outputs, and
validates the GLB container without requiring third-party Python packages.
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
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
MODEL_DIR = ROOT / "public" / "models"
REFERENCE = ROOT / "public" / "assets" / "realistic" / "car" / "car_reference.png"
FINAL_GLB = MODEL_DIR / "car_sports.glb"
MANIFEST = MODEL_DIR / "car_3d_manifest.json"
HELPER = Path(os.environ.get(
    "NEON_COMFYUI_HELPER",
    str(Path.home() / ".dsh/skills/comfyui/scripts/comfyui.py"),
)).expanduser()
DEFAULT_URL = "http://192.168.1.162:8188"

REFERENCE_PROMPT = (
    "Photorealistic studio product shot of one sleek generic sports car, "
    "front three-quarter side view, entire car fully visible and centered, "
    "plain uniform light gray seamless background, soft even studio lighting, "
    "subtle contact shadow, clean isolated object, no environment, no people, "
    "no drivers, no text, no letters, no numbers, no logos, no badges, no "
    "brand marks, no watermark"
)
REFERENCE_NEGATIVE = (
    "busy street, city, buildings, rain, neon, people, pedestrians, drivers, "
    "readable text, letters, numbers, logos, badges, emblems, brand marks, "
    "watermark, multiple cars, cropped car, cluttered background"
)
REFERENCE_SEED = 824675
MESH_SEED = 824675
REFERENCE_MODEL = {
    "unet": "z_image_turbo_int8_convrot.safetensors",
    "clip": "qwen_3_4b_fp8_mixed.safetensors",
    "vae": "ae.safetensors",
}
MESH_MODEL = "hunyuan3D-dit-v2-1-fp16.ckpt"
MESH_VAE = "Hunyuan3D-vae-v2-1-fp16.ckpt"


def load_comfyui_client():
    if not HELPER.is_file():
        raise RuntimeError(f"ComfyUI helper not found: {HELPER}")
    spec = importlib.util.spec_from_file_location("local_comfyui_client", HELPER)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Cannot load ComfyUI helper: {HELPER}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.ComfyUIClient


def _relative(path: Path) -> str:
    """Repo-relative POSIX path for checked-in manifests."""
    return path.relative_to(ROOT).as_posix()


def reference_workflow() -> dict[str, Any]:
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
            "text": REFERENCE_PROMPT, "clip": ["3", 0]}},
        "5": {"class_type": "CLIPTextEncode", "inputs": {
            "text": REFERENCE_NEGATIVE, "clip": ["3", 0]}},
        "6": {"class_type": "VAELoader", "inputs": {
            "vae_name": REFERENCE_MODEL["vae"]}},
        "7": {"class_type": "EmptySD3LatentImage", "inputs": {
            "width": 1024, "height": 1024, "batch_size": 1}},
        "8": {"class_type": "KSampler", "inputs": {
            "seed": REFERENCE_SEED, "steps": 8, "cfg": 2.0,
            "sampler_name": "res_multistep", "scheduler": "simple",
            "denoise": 1.0, "model": ["2", 0], "positive": ["4", 0],
            "negative": ["5", 0], "latent_image": ["7", 0]}},
        "9": {"class_type": "VAEDecode", "inputs": {
            "samples": ["8", 0], "vae": ["6", 0]}},
        "10": {"class_type": "SaveImage", "inputs": {
            "images": ["9", 0], "filename_prefix": "car_reference"}},
    }


def mesh_workflow(image_name: str) -> dict[str, Any]:
    """Single-image Hunyuan3D 2.1 mesh, decode, cleanup, and GLB export graph."""
    return {
        "1": {"class_type": "LoadImage", "inputs": {"image": image_name}},
        "2": {"class_type": "Hy3D21MeshGenerator", "inputs": {
            "model": MESH_MODEL, "image": ["1", 0], "steps": 20,
            "guidance_scale": 5.0, "seed": MESH_SEED,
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
            "trimesh": ["5", 0], "filename_prefix": "car_sports",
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
    if status.get("completed") is not True and status.get("status_str") != "success":
        raise RuntimeError(f"{label} job {prompt_id} did not complete: {status}")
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
    # Temporary download paths are not durable outputs; retain the ComfyUI
    # filename/subfolder/type reference in the run report instead.
    source_record = {key: value for key, value in source_record.items() if key != "path"}
    return {"path": str(source), "bytes": source.stat().st_size,
            "source": source_record}


def png_size(path: Path) -> tuple[int, int]:
    data = path.read_bytes()[:24]
    if data[:8] != b"\x89PNG\r\n\x1a\n" or data[12:16] != b"IHDR":
        raise ValueError(f"Reference is not a PNG: {path}")
    return struct.unpack(">II", data[16:24])


def validate_glb(path: Path) -> dict[str, Any]:
    """Validate GLB header, chunks, JSON asset, and basic mesh payload."""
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
    if document is None or not isinstance(document.get("asset"), dict):
        raise ValueError("GLB has no JSON asset chunk")
    if not document["asset"].get("version"):
        raise ValueError("GLB asset.version is missing")
    if not document.get("meshes") or not document.get("nodes"):
        raise ValueError("GLB has no meshes or nodes")
    accessors = document.get("accessors", [])
    vertices = 0
    triangles = 0
    for mesh in document["meshes"]:
        for primitive in mesh.get("primitives", []):
            attributes = primitive.get("attributes", {})
            position_index = attributes.get("POSITION")
            if position_index is None or position_index >= len(accessors):
                raise ValueError("GLB primitive has no valid POSITION accessor")
            position = accessors[position_index]
            count = position.get("count", 0)
            if count <= 0:
                raise ValueError("GLB POSITION accessor is empty")
            vertices += count
            if "indices" in primitive:
                index_index = primitive["indices"]
                if index_index >= len(accessors):
                    raise ValueError("GLB primitive has an invalid index accessor")
                index_count = accessors[index_index].get("count", 0)
                if index_count <= 0 or index_count % 3:
                    raise ValueError("GLB index accessor is not a nonempty triangle list")
                triangles += index_count // 3
            else:
                triangles += count // 3
    if vertices <= 0 or triangles <= 0:
        raise ValueError("GLB contains no triangle geometry")
    return {"bytes": len(data), "version": version, "chunks": chunks,
            "asset": document["asset"], "meshes": len(document["meshes"]),
            "nodes": len(document["nodes"]),
            "accessors": len(accessors),
            "buffer_views": len(document.get("bufferViews", [])),
            "vertices": vertices, "triangles": triangles,
            "materials": len(document.get("materials", [])),
            "textures": len(document.get("textures", [])),
            "images": len(document.get("images", []))}


def generate_reference(client: Any, info: dict[str, Any], timeout: float,
                       temporary: Path) -> dict[str, Any]:
    workflow = reference_workflow()
    prompt_id, item, queued = run_job(client, workflow, info, timeout, "reference")
    downloaded = download_one(client, item, temporary, "reference", ".png")
    source = Path(downloaded["path"])
    size = png_size(source)
    if size != (1024, 1024):
        raise ValueError(f"Unexpected reference dimensions: {size}")
    REFERENCE.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, REFERENCE)
    return {"prompt": REFERENCE_PROMPT, "negative_prompt": REFERENCE_NEGATIVE,
            "seed": REFERENCE_SEED, "steps": 8, "cfg": 2.0,
            "width": 1024, "height": 1024, "prompt_id": prompt_id,
            "node_errors": queued.get("node_errors", {}),
            "history_status": item.get("status"), "outputs": item.get("outputs", {}),
            "source_output": downloaded["source"], "file": _relative(REFERENCE),
            "bytes": REFERENCE.stat().st_size, "workflow": workflow}


def generate_mesh(client: Any, timeout: float, temporary: Path) -> dict[str, Any]:
    if not REFERENCE.is_file():
        raise ValueError(f"Reference image is missing: {REFERENCE}")
    uploaded = client.upload(REFERENCE, subfolder="car_3d", overwrite=True)
    image_name = uploaded["name"]
    if uploaded.get("subfolder"):
        image_name = uploaded["subfolder"].strip("/") + "/" + image_name
    print(f"uploaded reference: {image_name}", flush=True)
    # Refresh object_info after upload so LoadImage's enum includes the new file.
    info = client.object_info()
    workflow = mesh_workflow(image_name)
    prompt_id, item, queued = run_job(client, workflow, info, timeout, "mesh")
    downloaded = download_one(client, item, temporary, "mesh", ".glb")
    source = Path(downloaded["path"])
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, FINAL_GLB)
    validation = validate_glb(FINAL_GLB)
    return {"image_upload": uploaded, "image_name": image_name,
            "prompt_id": prompt_id, "node_errors": queued.get("node_errors", {}),
            "history_status": item.get("status"), "outputs": item.get("outputs", {}),
            "source_output": downloaded["source"], "file": _relative(FINAL_GLB),
            "bytes": FINAL_GLB.stat().st_size, "glb_validation": validation,
            "workflow": workflow,
            "settings": {"steps": 20, "guidance_scale": 5.0, "seed": MESH_SEED,
                         "octree_resolution": 256, "max_facenum": 40000}}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default=DEFAULT_URL)
    parser.add_argument("--only", choices=("all", "reference", "mesh"), default="all")
    parser.add_argument("--timeout", type=float, default=3600)
    args = parser.parse_args(argv)
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    report: dict[str, Any] = {"server": args.url, "reference": None, "mesh": None,
                              "failures": []}
    if args.only == "mesh" and MANIFEST.is_file():
        try:
            previous = json.loads(MANIFEST.read_text(encoding="utf-8"))
            if isinstance(previous, dict):
                report["reference"] = previous.get("reference")
        except (OSError, json.JSONDecodeError):
            pass
    try:
        client_class = load_comfyui_client()
        client = client_class(args.url)
        validate_models(client)
        info = client.object_info()
        with tempfile.TemporaryDirectory(prefix=".car-3d-", dir=MODEL_DIR) as temp:
            temporary = Path(temp)
            if args.only in ("all", "reference"):
                try:
                    report["reference"] = generate_reference(client, info, args.timeout, temporary)
                    print(f"saved {REFERENCE}", flush=True)
                except Exception as error:
                    report["failures"].append({"stage": "reference", "error": str(error)})
                    print(f"FAILED reference: {error}", file=sys.stderr, flush=True)
                    if args.only == "all":
                        raise
            if args.only in ("all", "mesh") and not any(
                    failure["stage"] == "reference" for failure in report["failures"]):
                try:
                    report["mesh"] = generate_mesh(client, args.timeout, temporary)
                    print(f"saved {FINAL_GLB}", flush=True)
                except Exception as error:
                    report["failures"].append({"stage": "mesh", "error": str(error)})
                    print(f"FAILED mesh: {error}", file=sys.stderr, flush=True)
    except Exception as error:
        report["failures"].append({"stage": "setup", "error": str(error)})
        print(f"FAILED setup: {error}", file=sys.stderr, flush=True)
    MANIFEST.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n",
                        encoding="utf-8")
    print(f"wrote {MANIFEST}", flush=True)
    return 1 if report["failures"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
