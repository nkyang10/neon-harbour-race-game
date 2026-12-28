# Photorealistic car artwork

Generated locally with ComfyUI at `http://192.168.1.162:8188`; no cloud/API
nodes, external services, or billing were used. The installed local models are
`z_image_turbo_int8_convrot.safetensors`, `qwen_3_4b_fp8_mixed.safetensors`, and
`ae.safetensors`. Node schemas, model presence, socket links, input enums/ranges,
and the absence of API nodes were validated before queueing. Jobs ran
sequentially, `node_errors` was empty, both histories ended in `success`, and the
final queue was empty.

## Final assets

| File | Dimensions | Seed | ComfyUI prompt ID | Notes |
| --- | --- | ---: | --- | --- |
| `public/assets/realistic/car/hong_kong_sports_car_hero.png` | 1280x720 | 824674 | `92da5785-a50b-42e1-a76f-e4f1bbd64ff6` | RGB key art; no postprocess |
| `public/assets/realistic/car/dark_metallic_car_paint_seamless.png` | 1024x1024 | 391827 | `62e9b80a-6023-478e-8522-73ffa2844e64` | Single-channel grayscale roughness map; flattened and mirrored |

### Hero prompt

> Photorealistic wide 16:9 game key art, one sleek generic sports car, empty rainy Hong Kong night street, wet asphalt with vivid cyan and magenta neon reflections, dark skyscrapers and blank building facades, cyan and magenta neon light strips, cinematic haze, high detail, upper-left dark negative space for game UI. The car is the only object, with plain unmarked body panels. No people, no pedestrians, no drivers, no signs, no billboards, no readable text, no letters, no numbers, no logos, no badges, no emblems, no brand marks, no watermark

Hero negative prompt:

> people, pedestrians, drivers, signs, billboards, readable text, letters, numbers, logos, badges, emblems, brand marks, watermark

The hero uses 8 steps, CFG 2.0, `res_multistep`, and the `simple` scheduler. The
final preview was visually checked: the street is empty, the car is generic, and
there is no visible readable or garbled signage. The upper-left area remains
available for game UI.

### Paint prompt

> Seamless uniform neutral grayscale roughness map for automotive paint, flat orthographic top-down material swatch, even mid-gray base, fine uniform metallic-flake speckle, consistent roughness across the entire tile, no lighting, no reflections, no highlights, no shadows, no vignette, no gradient, no studio lighting, no perspective, no objects, no readable text, no letters, no logos

The paint uses 8 steps, CFG 1.0, `res_multistep`, and the `simple` scheduler.
Postprocessing converts the generated image to grayscale, subtracts a local
mean (radius 96) to remove broad studio lighting/vignette, scales the remaining
fine detail around mid-gray 128, and mirrors opposite edges for an exactly
seamless tile. The delivered PNG is 8-bit single-channel grayscale, suitable for
a Three.js `roughnessMap` with `NoColorSpace`. Verification found exact matching
edges, pixel values from 114 to 141, and a 4x4 regional-mean range of only
0.0364/255. The filename is retained for integration compatibility.

## Fallbacks and failures

The pre-regeneration images were preserved as:

- `public/assets/realistic/car/hong_kong_sports_car_hero_fallback.png`
- `public/assets/realistic/car/dark_metallic_car_paint_seamless_fallback.png`

The generator also creates a fallback before a job if one does not already
exist, writes to a candidate file, validates it, and only then atomically
replaces the destination. Thus a failed queue, history, download, or
postprocess leaves the prior destination in place. Earlier visual previews that
contained people, sign-like artifacts, or a studio vignette were rejected; the
final API jobs themselves completed without failures. The manifest's `failures`
array is empty.

Helper loading is guarded too: the script loads the ComfyUI skill's
standard-library helper from `~/.dsh/skills/comfyui/scripts/comfyui.py` by
default (set `NEON_COMFYUI_HELPER` to override). If the helper is missing or
the server is unreachable, the error is reported as a `setup` failure; a full
run still writes the manifest with that failure recorded.

## Regeneration

From the repository root, regenerate both assets and rewrite the manifest:

```bash
python3 scripts/generate_realistic_car.py
```

Individual regeneration commands are:

```bash
python3 scripts/generate_realistic_car.py --only hero
python3 scripts/generate_realistic_car.py --only paint
```

Use the full command when you want the manifest's prompt IDs and byte counts to
be rewritten as well. Exact prompts, seeds, dimensions, prompt IDs, source
output names, fallback filenames, and regeneration commands are recorded in
`public/assets/realistic/car/manifest.json`.
