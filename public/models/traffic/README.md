# Local traffic reference images and GLBs

Generated with the local ComfyUI server at `http://192.168.1.162:8188` only. The installed Z-Image Turbo reference models and Hunyuan3D 2.1 mesh models were used; no cloud/API generation nodes or external billing were used. Jobs ran sequentially.

## Files

- `public/assets/realistic/traffic/sedan_reference.png` — 1024 x 1024 isolated generic sedan reference, 435248 bytes.
- `public/models/traffic/sedan.glb` — 960368 bytes, 19972 vertices, 40000 triangles.
- `public/assets/realistic/traffic/taxi_reference.png` — 1024 x 1024 isolated Hong Kong-style taxi reference, 510488 bytes.
- `public/models/traffic/taxi.glb` — 959888 bytes, 19952 vertices, 40000 triangles.
- `public/models/traffic/traffic_3d_manifest.json` — complete prompts, seeds, workflows, prompt IDs, history status, source outputs, and validation results.
- `scripts/generate_traffic_3d.py` — reproducible local generator and GLB validator.

Both reference images were visually reviewed: each contains one complete vehicle on a plain light-gray background, with no people or street environment. The taxi has a yellow body, dark windows, white roof, and a small blank roof sign.

## Reference prompts and seeds

### Sedan

Positive prompt:

> Photorealistic studio product shot of one generic mid-size four-door sedan, pure side view, entire car fully visible and centered, plain uniform light gray seamless background, soft even studio lighting, subtle contact shadow, clean isolated object, no environment, no people, no drivers, no text, no letters, no numbers, no logos, no badges, no brand marks, no watermark

- Reference seed: `824676`; mesh seed: `824676`.
- Reference prompt ID: `8d559534-15de-45a9-86a1-af361f8a4b9e`.
- Reference source output: `sedan_reference_00001_.png`.
- Mesh prompt ID: `553e81c2-5715-4d08-ba7b-b0c8d923ca60`.
- Mesh source output: `sedan_00001_.glb`.
- Uploaded reference: `traffic_3d/sedan_reference.png`.

### Taxi

Positive prompt:

> Photorealistic studio product shot of one generic Hong Kong-style four-door taxi sedan, pure side view, entire car fully visible and centered, bright yellow taxi body, dark windows, small blank unlit roof taxi sign with no writing, plain uniform light gray seamless background, soft even studio lighting, subtle contact shadow, clean isolated object, no environment, no people, no drivers, no readable text, no letters, no numbers, no logos, no badges, no brand marks, no watermark

- Reference seed: `824677`; mesh seed: `824677`.
- Reference prompt ID: `7ebb9f10-47cf-4897-92ad-fefc9cf3f483`.
- Reference source output: `taxi_reference_00001_.png`.
- Mesh prompt ID: `091277dc-eafe-457f-8fb5-3115ccba96b3`.
- Mesh source output: `taxi_00001_.glb`.
- Uploaded reference: `traffic_3d/taxi_reference.png`.

Shared negative prompt:

> busy street, city, buildings, rain, neon, people, pedestrians, drivers, readable text, letters, numbers, logos, badges, emblems, brand marks, watermark, multiple cars, cropped car, cluttered background, deformed, extra wheels, duplicate wheels, malformed body, malformed windows

## Settings and validation

- Reference models: `z_image_turbo_int8_convrot.safetensors`, `qwen_3_4b_fp8_mixed.safetensors` (`qwen_image`), and `ae.safetensors`.
- Reference settings: 1024 x 1024, 8 steps, CFG 2.0, `res_multistep`, `simple` scheduler, denoise 1.0.
- Mesh models: `hunyuan3D-dit-v2-1-fp16.ckpt` and `Hunyuan3D-vae-v2-1-fp16.ckpt`.
- Mesh settings: 20 steps, guidance scale 5.0, `sdpa`, octree resolution 256, 8000 chunks, maximum 40000 faces.
- Pipeline: `LoadImage -> Hy3D21MeshGenerator -> Hy3D21VAELoader -> Hy3D21VAEDecode -> Hy3D21PostprocessMesh -> Hy3D21ExportMesh`.
- Every node and input was checked against `/api/object_info`; no node is marked as an external API node. All four jobs returned `node_errors: {}` and successful completed history status.
- Each GLB passed local validation of its glTF 2.0 header, JSON/BIN chunks, buffer and accessor bounds, finite POSITION values, triangle indices, and nonempty geometry. Both exports contain one mesh, one node, and no materials, textures, or images.
- An additional parse test using the installed Three.js `GLTFLoader` succeeded for both files: sedan parsed as one mesh with 19972 vertices/40000 triangles; taxi parsed as one mesh with 19952 vertices/40000 triangles.

## Limitations

- These are single-view Hunyuan3D reconstructions, not multi-view scans; hidden surfaces and fine details are approximate.
- The GLBs are geometry-only. A game integration must supply materials or accept default materials; the reference colors are not embedded as textures.
- Orientation, scale, and pivot need integration checks. In particular, the exported POSITION bounds are not centered at the origin, so do not assume a ground-level pivot.
- The modest 20-step/256-resolution/40000-face settings prioritize reasonable local jobs over maximum detail.
- No game source, existing models, or pre-existing assets were changed.

## Reproduce

```bash
python3 scripts/generate_traffic_3d.py --timeout 3600
# Individual stages/assets are also supported:
python3 scripts/generate_traffic_3d.py --asset sedan --only reference
python3 scripts/generate_traffic_3d.py --asset sedan --only mesh
python3 scripts/generate_traffic_3d.py --asset taxi --only all
```

The generator loads the ComfyUI skill's standard-library helper from
`~/.dsh/skills/comfyui/scripts/comfyui.py` by default; set
`NEON_COMFYUI_HELPER` to point at another checkout.
