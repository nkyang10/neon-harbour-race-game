# Local neon city-prop reference and GLB

Generated with the local ComfyUI server at `http://192.168.1.162:8188` only, using installed models and the same validated Hunyuan3D pipeline as the traffic assets. No cloud/API generation nodes or external billing were used.

## Files

- `public/assets/realistic/city/props/neon_lantern_reference.png` — 1024 x 1024 isolated neon lantern reference, 781194 bytes.
- `public/models/city/neon_lantern.glb` — 960892 bytes, 19994 vertices, 40000 triangles.
- `public/models/city/city_prop_3d_manifest.json` — complete prompt, seeds, workflows, prompt IDs, history status, source outputs, and validation results.
- `scripts/generate_city_prop_3d.py` — reproducible local generator; it reuses `scripts/generate_traffic_3d.py` validation and execution functions.

The reference image was visually reviewed: one complete dark metal lantern post with a warm glowing red lantern is centered on a plain charcoal background, with no people or street environment.

## Prompt and seeds

Positive prompt:

> Photorealistic studio product shot of one generic Hong Kong-style neon street lantern post, entire object fully visible and centered, dark metal post with one warm glowing red lantern and a subtle cyan neon accent strip, plain uniform charcoal seamless background, soft even studio lighting, clean isolated object, no environment, no people, no text, no letters, no numbers, no logos, no brand marks, no watermark

Negative prompt:

> busy street, city, buildings, rain, neon, people, pedestrians, drivers, readable text, letters, numbers, logos, badges, emblems, brand marks, watermark, multiple cars, cropped car, cluttered background, deformed, extra wheels, duplicate wheels, malformed body, malformed windows

- Reference seed: `824678`; mesh seed: `824678`.
- Reference prompt ID: `7a785793-64cc-4dbc-982d-dd7725fab008`.
- Reference source output: `neon_lantern_reference_00001_.png`.
- Mesh prompt ID: `d1905427-2bde-4201-abcd-1a3fc78fff30`.
- Mesh source output: `neon_lantern_00001_.glb`.
- Uploaded reference: `city_prop_3d/neon_lantern_reference.png`.

## Settings and validation

- Reference models: `z_image_turbo_int8_convrot.safetensors`, `qwen_3_4b_fp8_mixed.safetensors` (`qwen_image`), and `ae.safetensors`.
- Reference settings: 1024 x 1024, 8 steps, CFG 2.0, `res_multistep`, `simple` scheduler, denoise 1.0.
- Mesh models: `hunyuan3D-dit-v2-1-fp16.ckpt` and `Hunyuan3D-vae-v2-1-fp16.ckpt`.
- Mesh settings: 20 steps, guidance scale 5.0, `sdpa`, octree resolution 256, 8000 chunks, maximum 40000 faces.
- Pipeline: `LoadImage -> Hy3D21MeshGenerator -> Hy3D21VAELoader -> Hy3D21VAEDecode -> Hy3D21PostprocessMesh -> Hy3D21ExportMesh`.
- Every node and input was checked against `/api/object_info`; no node is marked as an external API node. Both jobs returned `node_errors: {}` and successful completed history status.
- The GLB passed local validation of its glTF 2.0 header, JSON/BIN chunks, buffer and accessor bounds, finite POSITION values, triangle indices, and nonempty geometry. It contains one mesh, one node, and no materials, textures, or images.
- An additional parse test using the installed Three.js `GLTFLoader` succeeded: one mesh with 19994 vertices and 40000 triangles.

## Limitations

- This is a single-view Hunyuan3D reconstruction, not a multi-view scan; hidden surfaces and fine details are approximate.
- The GLB is geometry-only. The warm glow and other reference colors are not embedded as materials or textures; a game integration must supply them.
- Orientation, scale, and pivot need integration checks; do not assume a ground-level pivot from the exported coordinates.
- The modest 20-step/256-resolution/40000-face settings prioritize a reasonable local job over maximum detail.
- No game source, existing models, or pre-existing assets were changed.

## Reproduce

```bash
python3 scripts/generate_city_prop_3d.py --timeout 3600
# Individual stages are also supported:
python3 scripts/generate_city_prop_3d.py --only reference
python3 scripts/generate_city_prop_3d.py --only mesh
```

The generator loads the ComfyUI skill's standard-library helper from
`~/.dsh/skills/comfyui/scripts/comfyui.py` by default; set
`NEON_COMFYUI_HELPER` to point at another checkout.
