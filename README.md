# NEON HARBOUR

A playable, Hong Kong-inspired night street-racing game built with Three.js, TypeScript, and Vite. It combines real-time 3D city and vehicle systems with photorealistic ComfyUI imagery, locally generated GLB cars/traffic/props, and full race briefings, checkpoint names, and commentary.

## Run

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. For a production build:

```bash
npm run build
npm run preview
```

## Controls

- **W / Up** — accelerate
- **S / Down** — brake / reverse
- **A D / Left Right** — steer
- **Space** — nitro
- **Shift** — drift
- **Esc / P** — pause or resume
- **R** — restart the current race
- **M** — mute

Touch controls appear on mobile and small screens. Hold GO together with NITRO or DRIFT; each pedal accepts its own finger. The game includes Street Race, Time Attack, and Drift modes, AI rivals, traffic, checkpoints, laps, drift scoring, and locally saved best times and settings.

Cantonese voice currently covers the intro and start lines. Final-lap and new-record lines fall back to English. Daytime ambience uses the Causeway bed on every circuit, and Causeway night reuses the Harbour night bed.

The menu also includes **Day/Night lighting** and three selectable circuits: **Harbour Loop**, **Causeway Run**, and **Central Cross**. Best times are saved separately for each route and race mode.

On first run, graphics quality defaults to **Medium** on touch/mobile devices and **High** on desktop; you can override it in Settings. Low and Medium load a reduced set of building facade textures.

## Project structure

- `src/game/` — Three.js world, vehicle physics, AI, and race logic
- `src/game/RaceText.ts` — race briefings, checkpoint names, and commentary
- `src/ui/` — menus, HUD, results, and touch controls
- `src/audio/` — procedural Web Audio engine, effects, and music
- `public/assets/` — generated artwork and asset manifest
- `public/assets/realistic/` — photorealistic car and city asset sets
- `public/models/` — locally generated image-to-3D GLB models
- `public/models/traffic/` and `public/models/city/` — generated traffic and city-prop models
- `tests/` — automated checks
- `ios/` and `capacitor.config.ts` — optional iOS wrapper (see `IOS.md`)

## Verification

```bash
npm test
npm run build
```

The test suite covers track projection, vehicle acceleration/braking/steering, race-state defaults, and full-screen layout. The production build includes the original and photorealistic generated artwork, materials, and PWA manifest.

See `scripts/ASSET_NOTES.md` for the exact ComfyUI prompts and regeneration commands. See `IOS.md` for iPhone packaging instructions.
See `scripts/REALISTIC_CAR_NOTES.md` and `scripts/REALISTIC_CITY_NOTES.md` for the photorealistic visual-upgrade prompts, review history, and regeneration commands.
See `scripts/CAR_3D_NOTES.md` for the local Hunyuan3D image-to-3D workflow and GLB limitations.
See `public/models/traffic/README.md` and `public/models/city/README.md` for the additional 3D traffic and lantern assets.
