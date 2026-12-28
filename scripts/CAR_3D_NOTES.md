# Local car reference and Hunyuan3D GLB

## Result

- Reference image: `public/assets/realistic/car/car_reference.png`
- GLB: `public/models/car_sports.glb`
- Machine-readable run report (including both complete workflows): `public/models/car_3d_manifest.json`
- Reproducer: `scripts/generate_car_3d.py`
- Server: `http://192.168.1.162:8188` only. All models were already installed locally. No Meshy, Tencent, Rodin, cloud API, or external billing nodes were used.

The existing `hong_kong_sports_car_hero.png` was not used because it is a busy neon street scene rather than a clean isolated object reference. A new plain-background reference was generated instead.

## Reference image

### Prompt and settings

Positive prompt:

> Photorealistic studio product shot of one sleek generic sports car, front three-quarter side view, entire car fully visible and centered, plain uniform light gray seamless background, soft even studio lighting, subtle contact shadow, clean isolated object, no environment, no people, no drivers, no text, no letters, no numbers, no logos, no badges, no brand marks, no watermark

Negative prompt:

> busy street, city, buildings, rain, neon, people, pedestrians, drivers, readable text, letters, numbers, logos, badges, emblems, brand marks, watermark, multiple cars, cropped car, cluttered background

- Models: `z_image_turbo_int8_convrot.safetensors`, `qwen_3_4b_fp8_mixed.safetensors` (`qwen_image`), and `ae.safetensors`.
- Dimensions: 1024 x 1024; seed: 824675; steps: 8; CFG: 2.0; sampler: `res_multistep`; scheduler: `simple`; denoise: 1.0.
- ComfyUI prompt ID: `02dcf11d-8b1b-41a8-ab89-44a68eb37253`.
- `node_errors`: `{}`. History: `status_str: success`, `completed: true`.
- Source output: `car_reference_00001_.png` (`type: output`, `subfolder: ""`).
- Saved reference: `public/assets/realistic/car/car_reference.png`, 627058 bytes, validated as a 1024 x 1024 PNG.

### Exact reference API workflow

```json
{
  "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "z_image_turbo_int8_convrot.safetensors", "weight_dtype": "default"}},
  "2": {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": ["1", 0], "shift": 3.0}},
  "3": {"class_type": "CLIPLoader", "inputs": {"clip_name": "qwen_3_4b_fp8_mixed.safetensors", "type": "qwen_image", "device": "default"}},
  "4": {"class_type": "CLIPTextEncode", "inputs": {"text": "Photorealistic studio product shot of one sleek generic sports car, front three-quarter side view, entire car fully visible and centered, plain uniform light gray seamless background, soft even studio lighting, subtle contact shadow, clean isolated object, no environment, no people, no drivers, no text, no letters, no numbers, no logos, no badges, no brand marks, no watermark", "clip": ["3", 0]}},
  "5": {"class_type": "CLIPTextEncode", "inputs": {"text": "busy street, city, buildings, rain, neon, people, pedestrians, drivers, readable text, letters, numbers, logos, badges, emblems, brand marks, watermark, multiple cars, cropped car, cluttered background", "clip": ["3", 0]}},
  "6": {"class_type": "VAELoader", "inputs": {"vae_name": "ae.safetensors"}},
  "7": {"class_type": "EmptySD3LatentImage", "inputs": {"width": 1024, "height": 1024, "batch_size": 1}},
  "8": {"class_type": "KSampler", "inputs": {"seed": 824675, "steps": 8, "cfg": 2.0, "sampler_name": "res_multistep", "scheduler": "simple", "denoise": 1.0, "model": ["2", 0], "positive": ["4", 0], "negative": ["5", 0], "latent_image": ["7", 0]}},
  "9": {"class_type": "VAEDecode", "inputs": {"samples": ["8", 0], "vae": ["6", 0]}},
  "10": {"class_type": "SaveImage", "inputs": {"images": ["9", 0], "filename_prefix": "car_reference"}}
}
```

## Image-to-3D mesh

### Upload and settings

The reference was uploaded to ComfyUI input subfolder `car_3d` as `car_3d/car_reference.png` (upload asset ID `bc888ffb-3cb4-4d19-9afc-4cfa9ad81c88`). `object_info` was fetched again after upload before validating `LoadImage`.

- DiT: `hunyuan3D-dit-v2-1-fp16.ckpt`; VAE: `Hunyuan3D-vae-v2-1-fp16.ckpt`.
- Mesh seed: 824675; steps: 20; guidance scale: 5.0; attention: `sdpa`.
- VAE decode: `box_v: 1.01`, `octree_resolution: 256`, `num_chunks: 8000`, `mc_level: 0.0`, `mc_algo: mc`, `enable_flash_vdm: true`, `force_offload: false`.
- Postprocess: remove floaters and degenerate faces, reduce to at most 40000 faces, smooth normals.
- ComfyUI prompt ID: `ba846c8f-49dd-4328-98a4-87c5e8e51db0`.
- `node_errors`: `{}`. History: `status_str: success`, `completed: true`.
- Source output: `car_sports_00001_.glb` (`type: output`, `subfolder: ""`).
- Saved GLB: `public/models/car_sports.glb`, 960128 bytes.

### Exact mesh API workflow

```json
{
  "1": {"class_type": "LoadImage", "inputs": {"image": "car_3d/car_reference.png"}},
  "2": {"class_type": "Hy3D21MeshGenerator", "inputs": {"model": "hunyuan3D-dit-v2-1-fp16.ckpt", "image": ["1", 0], "steps": 20, "guidance_scale": 5.0, "seed": 824675, "attention_mode": "sdpa"}},
  "3": {"class_type": "Hy3D21VAELoader", "inputs": {"model_name": "Hunyuan3D-vae-v2-1-fp16.ckpt"}},
  "4": {"class_type": "Hy3D21VAEDecode", "inputs": {"vae": ["3", 0], "latents": ["2", 0], "box_v": 1.01, "octree_resolution": 256, "num_chunks": 8000, "mc_level": 0.0, "mc_algo": "mc", "enable_flash_vdm": true, "force_offload": false}},
  "5": {"class_type": "Hy3D21PostprocessMesh", "inputs": {"trimesh": ["4", 0], "remove_floaters": true, "remove_degenerate_faces": true, "reduce_faces": true, "max_facenum": 40000, "smooth_normals": true}},
  "6": {"class_type": "Hy3D21ExportMesh", "inputs": {"trimesh": ["5", 0], "filename_prefix": "car_sports", "file_format": "glb"}}
}
```

Every node and input in both workflows was checked against `/api/object_info`; required inputs, optional inputs, enum values, numeric ranges, and socket links were validated. None of the nodes is marked as an external API node.

## GLB validation

The downloaded file was checked locally with Python's standard library (no mesh packages are installed):

- Header magic `glTF`, version 2, declared length equals actual length: 960128 bytes.
- Chunks: JSON 1012 bytes and BIN 959088 bytes.
- glTF asset version `2.0`; one mesh, one node, three accessors, and three buffer views.
- One triangle primitive with POSITION and NORMAL attributes: 19962 vertices and 120000 indices = 40000 triangles.
- POSITION bounds are finite and nonempty; the index accessor is a nonempty triangle list.
- The file contains zero materials, textures, and images. It is therefore a valid geometry-only GLB, not a textured car asset.

## Limitations

- This is a single-view Hunyuan3D reconstruction, not a multi-view scan; hidden surfaces and fine details may be approximate.
- The export has no UVs, materials, or textures. A game integration must supply a material or accept the default material.
- The reference and resulting car are generic; they do not exactly reproduce the existing neon hero artwork.
- The modest 20-step/256-resolution/40000-face settings prioritize a reasonable local job over maximum detail.
- Orientation, scale, and pivot still need to be checked during game integration; no game source was changed here.
- No local `trimesh`, `numpy`, `PIL`, or `pygltflib` installation was available, so validation used the GLB container and accessor structure rather than a third-party mesh loader.

## Reproduce

```bash
python3 scripts/generate_car_3d.py --only reference --timeout 1800
python3 scripts/generate_car_3d.py --only mesh --timeout 3600
# Or run both sequentially:
python3 scripts/generate_car_3d.py --timeout 3600
```

The script writes the run report to `public/models/car_3d_manifest.json`. Both generation jobs completed without failures.

The script loads the ComfyUI skill's standard-library helper from
`~/.dsh/skills/comfyui/scripts/comfyui.py` by default; set
`NEON_COMFYUI_HELPER` to point at another checkout. A missing helper or server
setup error is recorded as a `setup` failure in the run report instead of
aborting with a traceback. Manifest `file` fields are repo-relative
(`public/...`), not absolute developer paths.
