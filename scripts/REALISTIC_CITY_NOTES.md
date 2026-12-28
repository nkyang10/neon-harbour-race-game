# Photorealistic Hong Kong city artwork

Generated locally with ComfyUI at `http://192.168.1.162:8188`; no cloud/API
nodes, external services, or billing were used. The installed local models are
`z_image_turbo_int8_convrot.safetensors`, `qwen_3_4b_fp8_mixed.safetensors`, and
`ae.safetensors`. The verified image workflow template was inspected, and all
node names, inputs, enums/ranges, socket links, model references, and the absence
of API nodes were validated against `/api/object_info` before queueing. Jobs ran
sequentially; final `node_errors` were empty, all final histories ended in
`success`, and the final queue was empty.

## Final assets

| File | Dimensions | Seed | ComfyUI prompt ID | Final notes |
| --- | --- | ---: | --- | --- |
| `public/assets/realistic/city/hong_kong_night_skyline_panorama.png` | 2048x1024 | 731904 | `a9fceb8f-9a39-4d94-a9e2-11fc9d6f35b6` | RGB panorama; unchanged during the material revisions |
| `public/assets/realistic/city/wet_asphalt_seamless.png` | 1024x1024 | 528273 | `ee4b61ef-81a0-4dc2-9cd4-ed54110548e1` | Dark RGB asphalt; mirrored and exact seamless edges verified |
| `public/assets/realistic/city/neon_building_facade_seamless.png` | 1024x1024 | 914654 | `21bd4ff3-e939-447a-975e-2bde98c3c123` | Dark irregular facade with cyan/magenta strips; postprocessed and mirrored |

All three use 8 steps, `res_multistep`, and the `simple` scheduler. The skyline
uses CFG 2.0, asphalt CFG 1.0, and facade CFG 2.0. Exact prompts, negative
prompts, source output names, byte counts, history statuses, and regeneration
commands are recorded in `public/assets/realistic/city/manifest.json`.

### Skyline prompt

> Photorealistic ultra-wide 2:1 panorama of Hong Kong at night, dense harbor skyline with dozens of layered skyscrapers and illuminated towers across Victoria Harbour, cyan and magenta neon accents, atmospheric haze, reflections on water, cinematic cityscape, high detail, no people, no readable text, no logos

Skyline negative prompt:

> people, pedestrians, readable text, letters, numbers, signs, billboards, logos, brand marks, watermark, cartoon, illustration

### Asphalt prompt

> Photorealistic seamless material texture, top-down orthographic very dark charcoal, almost black rain-wet asphalt, fine gray aggregate stones, subtle irregular puddles and water sheen, uniform flat lighting, no perspective, no objects, no people, no visible text, no watermark, no letters, no numbers, no logos, no rings, tileable

Asphalt negative prompt:

> perspective, horizon, road markings, lane lines, objects, cars, people, visible text, watermark, words, letters, numbers, logos, glyphs, labels, signage, bright, light gray, white, circular rings, studio lighting, vignette

The final asphalt was visually reviewed as dark, fine-grained, and free of
readable text, letters, numbers, logos, or a watermark. Opposite edges were
mirrored and checked pixel-for-pixel for exact seamlessness.

### Facade prompt

> Photorealistic seamless architectural material texture, flat frontal orthographic dark building facade at night, irregular grid of small dark windows with a few softly lit rooms, uneven window spacing and varied blinds, subtle concrete and metal panels, restrained thin cyan and magenta neon strips along a few vertical edges, deep charcoal shadows, realistic architectural photography, no perspective, no objects, no people, no readable text, no watermark, tileable

Facade negative prompt:

> perspective, horizon, street, cars, people, readable text, letters, numbers, signs, logos, watermark, bright uniform window grid, cartoon, illustration, excessive neon

The facade postprocess applies a gentle exposure lift, adds a deterministic
restrained cyan interior accent while retaining the generated magenta edge
accents, and then mirrors opposite edges. This is intentional reproducible
postprocessing, not an external service. The final preview has dark irregular
windows, both cyan and magenta neon strips, no perspective, and no readable text;
exact seamless edge checks pass.

## Visual review and preserved fallbacks

The API jobs themselves completed without failures. Visual review required the
following revisions; intermediate images were not treated as final deliverables:

- Initial asphalt prompt ID `40e1c3c3-ec2f-42ef-b1e0-8bce992cf1eb` had a faint
  watermark/text artifact. Intermediate prompt ID
  `76927ca3-25d8-416d-a54e-7a1731b2c0b1` removed visible text but was too bright
  and had ring-like artifacts. Final prompt ID
  `ee4b61ef-81a0-4dc2-9cd4-ed54110548e1` is the dark clean version.
- Initial facade prompt ID `230d6e14-6398-4399-b862-566c4393a35a` was an overly
  bright uniform window grid with insufficient magenta. Intermediate prompt ID
  `d36d97e8-0ad0-4cd4-8695-e50a6b12081c` was darker and irregular but had only
  magenta accents; prompt ID `f28b87c5-2878-49bf-8763-33a4b24628d1` produced
  cyan dots without a balanced strip pattern. Final prompt ID
  `21bd4ff3-e939-447a-975e-2bde98c3c123` uses the documented postprocess for
  balanced restrained cyan/magenta accents.

Preserved fallback files are:

- `public/assets/realistic/city/wet_asphalt_seamless_fallback_initial.png`
- `public/assets/realistic/city/wet_asphalt_seamless_fallback.png`
- `public/assets/realistic/city/neon_building_facade_seamless_fallback_initial.png`
- `public/assets/realistic/city/neon_building_facade_seamless_fallback.png`

The generator copies an existing destination to its fallback before replacing
it, writes candidates in a temporary directory, validates dimensions and seams,
and only then atomically replaces the destination. Thus a queue, history,
download, or postprocess failure leaves the prior destination available.

## Regeneration

From the repository root, regenerate all three assets and rewrite the manifest:

```bash
python3 scripts/generate_realistic_city.py
```

To regenerate only a material and preserve the other manifest entries, use:

```bash
python3 scripts/generate_realistic_city.py --only asphalt
python3 scripts/generate_realistic_city.py --only facade
```

`--only` preserves previous manifest entries for assets that were not selected
and for a selected asset whose regeneration fails (its old image is still on
disk). Helper loading is guarded: the script uses the ComfyUI skill helper at
`~/.dsh/skills/comfyui/scripts/comfyui.py` by default (set
`NEON_COMFYUI_HELPER` to override); a missing helper or unreachable server is
reported as a `setup` failure and the manifest is still written.

The skyline can be regenerated independently with
`python3 scripts/generate_realistic_city.py --only skyline`; it was not
regenerated during the asphalt/facade revisions. Its final SHA-256 remained
`f8b3a6f50f52d9670ea1140901790a1ea13831183f29d1bc428476e150a88982`.
