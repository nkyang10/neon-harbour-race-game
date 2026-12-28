# Local ComfyUI game art

Generated for the iOS race car game using only the local ComfyUI server at
`http://192.168.1.162:8188` (CUDA). No cloud/API generation nodes or external
billing were used.

## Generated files

All paths below are relative to the repository root.

| File | Dimensions | ComfyUI prompt ID | Postprocess |
| --- | --- | --- | --- |
| `public/assets/neon_hong_kong_key_art.png` | 1280x720 | `7edf943e-5a22-4fc3-8d32-eb3a48a085ed` | Downloaded and renamed; no pixel postprocess |
| `public/assets/dark_asphalt_seamless.png` | 1024x1024 | `0f01f213-3e38-48c0-898e-f9a443cb8271` | Mirrored opposite edges; seamless edges verified |
| `public/assets/neon_building_facade.png` | 1024x1024 | `66a42d61-a17f-4ee3-9959-ac54fedf1314` | Mirrored opposite edges; seamless edges verified |

The machine-readable versions, including byte sizes and prompts, are in
`public/assets/manifest.json`.

## Exact prompts and settings

### `neon_hong_kong_key_art.png`

```text
Cinematic wide-angle night game key art of a futuristic street race through dense Hong Kong, a sleek sports car speeding along rain-slick asphalt beneath towering skyscrapers, dense magenta and cyan neon signs, atmospheric haze, dramatic reflections, high detail, no readable text, no logos, no people, space for a game loading interface
```

- Seed: `731942`
- Size: `1280x720`
- Regenerate: `python3 scripts/generate_assets.py --only key_art`

### `dark_asphalt_seamless.png`

```text
Seamless dark asphalt texture for a racing game, top-down flat lay, coarse black and gray aggregate, fine cracks, subtle oil stains and rain-darkened patches, even lighting, tileable game texture, no vehicles, no buildings, no readable text, no logos
```

- Seed: `184207`
- Size: `1024x1024`
- Regenerate: `python3 scripts/generate_assets.py --only asphalt`

### `neon_building_facade.png`

```text
Seamless dark building facade texture for a neon racing game, flat architectural surface, black concrete and metal panels, narrow cyan and magenta neon strips, weathered grime, subtle window shapes, even lighting, tileable game texture, no perspective, no readable text, no logos
```

- Seed: `590113`
- Size: `1024x1024`
- Regenerate: `python3 scripts/generate_assets.py --only facade`

For all assets, the workflow uses 8 steps, `res_multistep`, `simple` scheduler,
CFG `1.0`, and the verified local Z-Image Turbo stack:

- UNET: `z_image_turbo_int8_convrot.safetensors`
- CLIP: `qwen_3_4b_fp8_mixed.safetensors` (`qwen_image`)
- VAE: `ae.safetensors`

## Regeneration

From `/Users/mark/Developer/ios-race-car-game`:

```bash
# Regenerate all three assets and rewrite public/assets/manifest.json.
python3 scripts/generate_assets.py

# Or regenerate one asset (the full manifest is rewritten only by the full run).
python3 scripts/generate_assets.py --only key_art
python3 scripts/generate_assets.py --only asphalt
python3 scripts/generate_assets.py --only facade
```

The script uses the ComfyUI skill's standard-library HTTP client at
`~/.dsh/skills/comfyui/scripts/comfyui.py` by default; set
`NEON_COMFYUI_HELPER` to point at another checkout of that helper. It validates models and
node schemas before queueing, checks `node_errors`, waits for history
completion, downloads outputs, and writes the final filenames. The texture
postprocess is implemented in the same script with Python's standard library;
Pillow is not required. Use `--url` if the local server address changes.

## Validation and failures

- All three workflows passed local model, node schema, enum, range, and socket
  link validation before queueing.
- All three ComfyUI history entries report `status_str: success` and
  `completed: true`; no `node_errors` were returned.
- The ComfyUI queue had zero pending and zero running jobs after generation.
- Both texture outputs passed exact top/bottom and left/right edge checks.
- Generation failures: none.

The key art is AI-generated and may contain sign lettering or other visual
artifacts despite the prompt; inspect it before using it in a shipped build.
