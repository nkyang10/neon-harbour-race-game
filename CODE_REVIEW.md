# Neon Harbour — Full Code Review and Follow-up Fix Round

**Date:** 2026-12-28
**Repository:** `/Users/mark/Developer/ios-race-car-game`
**Scope:** All hand-written TypeScript/CSS/HTML, tests, iOS Swift wrapper/plist, Xcode/Capacitor config, CI workflow, and Python asset-generation scripts. Generated assets (`public/assets`, `public/models`, `public/audio`), `dist/`, `node_modules/`, `.derived-data/`, and `comfyui-output/` were inspected for references and sizes, not reviewed as code.

**Pre-fix review result (snapshot a26a709):** The uncommitted fixes resolved most of the previous review. One **High** control defect remained: keyboard steering was inverted (D/→ turned the car screen-left). Two **Medium** issues were new/remaining: a CSS font shorthand overrode every button's typography (overlapping mobile pedal labels), and default high quality still eagerly loaded all 96 facade textures. The findings below document that pre-fix snapshot and remain as the review record.

## Fix round applied — 2026-12-28

All High/Medium findings and the actionable Low/Nits were fixed on top of `a26a709`, then verified by an independent read-only reviewer plus live headless-Chrome regression checks.

| ID | Status | Resolution and evidence |
| --- | --- | --- |
| H-1 | **Fixed** | `keyboardSteer()` maps A/← to `+1` (screen-left) and D/→ to `-1` (screen-right); chase-camera NDC tests added in `tests/steering.test.ts`. Live browser: holding D now sets `steer="-1"`, shows the right-pointing cue, and turns screen-right. Gyro axis sign still needs physical-device confirmation (documented in `MotionController.ts`). |
| M-1 | **Fixed** | Button font reset now inherits only `font-family`; component sizes/weights apply. Chrome computed styles: START 12 px/850, secondary 11 px/850, mute 9 px/800; mobile pedals 6–11 px and fit their buttons without overlap. |
| M-2 | **Fixed** | `recommendedQuality()` returns `medium` for touch/mobile and `high` for desktop; `parseQuality` and `RaceGame` use it only as the missing/invalid fallback, so explicit stored settings still win. Mobile first-run requested 24 variants and selected Medium; desktop first-run remained High/96. |
| L-1 | **Fixed** | Drag suppression is per-pointer (`draggedPointers`/`releasedPointers` + click pointer id); a rolled GO finger no longer suppresses a pause tap from another pointer. Behavioral pointer-sequence tests added. |
| L-2 | **Fixed** | `.nh-gear` no longer re-applies safe-area vars inside `.nh-hud__right`; notched emulation now aligns it to the card's right edge. Compact `.nh-hud__left` is 56 px, measured 4 px below the 52 px top bar. |
| L-3 | **Fixed** | Space activates focused buttons (verified focused START); arrows/Space defaults are only swallowed during live racing/countdown on non-interactive targets. P and Escape work after focus enters a range/select/button. |
| L-4 | **Fixed** | Active voice tracking + `stopVoice()` cancels pending/active intro; one shared first-gesture guard removes both listeners; existing music loops stop before uncached track loading; engine/skid audio zeroes at race reset/start. Audio transition tests added. |
| L-5 | **Fixed** | Empty `state.message` hides the banner and clears its timer immediately; pause→resume has no lingering PAUSED pill (browser verified). |
| L-6 | **Fixed** | Extracted `BuildingVariantManager`: token-tracked in-flight requests survive tier changes, deferred textures are remapped before release, failures retry on next `setQuality`, rapid toggles/duplicates are deduped/disposed. 14 lifecycle tests added. |
| L-7 | **Fixed substantially** | Added a runtime `RaceGame` harness (fake World/WebAudio), real audio-transition tests, World manager lifecycle tests, screen-space steering tests and UI behavior/style tests. Full suite grew 17/67 → 22/126; remaining source-string checks are supplementary. |
| L-8 | **Fixed** | Scenery file relabelled/documented as WIP with a real `--only` CLI and no fake ComfyUI claims; `--only` failures preserve old manifest entries; HK generator falls back if the server probe fails; helper loading is guarded and documented; `run_comfy.py` filters unsafe/duplicate names and catches HTTP/OS errors; car manifest paths are repo-relative; PWA icons added (192/512 + full-bleed maskable variants); `@types/node` is explicit. |
| L-9 | **Fixed** | Pages concurrency now uses `cancel-in-progress: false`. |
| Nits | **Fixed** | Dead touch-steer paths removed; `RaceCar.dispose()`/ordered world teardown prevent shared-asset double disposal; `onSteer` deduped and phase-filtered; `crossedCheckpoint` reverse/jump semantics fixed with tests; PWA icons and `@types/node` added. **Still open:** lint configuration (N-7), physical-device gyro sign check, and the previously documented Cantonese/ambience audio coverage limitation. |

**Additional hardening:** independent verification reproduced a pre-existing START hang when `audio.unlock()` never settled. `onStart` no longer awaits audio/gyro initialization; it starts the countdown immediately while those continue opportunistically. Verified with a programmatic START click in headless Chrome without autoplay bypass (entered countdown immediately).

**Fix-round verification:** `npm test` 22 files/**126 tests passed**; `npx tsc --noEmit` clean; `npm run build` passes (JS 728.82 kB, gzip 192.75 kB, CSS 33.85 kB); `npm ci --dry-run` consistent; JSON/py_compile/CLI smoke checks pass; `npm run ios:sync` + simulator Release `xcodebuild` **BUILD SUCCEEDED**; live desktop/mobile browser smoke showed no JS exceptions and confirmed steering direction, Space activation, focus-aware shortcuts, message clearing, first-run defaults, safe areas, typography and two-finger GO+NITRO. Independent verifier verdict: **PASS**, no blocking regressions.

## Re-review — 2026-12-29 (snapshot `67e3762`)

**Verdict:** **No High/Medium regressions and no blocking defects found in the fix commit.** H-1, M-1, M-2 and L-1 through L-6 hold under code inspection and live smoke. Two Low residuals and two non-blocking nits remain; none blocks shipping. Application source was not modified in this pass; only this report was updated.

| ID | Severity | Area | Finding |
| --- | --- | --- | --- |
| R2-L1 | Low | Gyro input | Portrait tilt mapping is inverted relative to the documented DeviceOrientation axes |
| R2-L2 | Low | Keyboard / a11y | Arrow keys do not scroll an overflowing compact menu while initial focus is on `body` |
| R2-N1 | Nit | PWA / HTML | Chrome logs a deprecation warning for the legacy `apple-mobile-web-app-capable` meta tag |
| R2-N2 | Nit | Tests | Actual `CityWorld` integration is still verified by source-string checks and live smoke, not Vitest |

### R2-L1 — Portrait gyro tilt is inverted relative to the documented axes

**Where:** `src/game/MotionController.ts:38-47`, `tests/motion.test.ts:28-33`

The game convention is `+1 = screen-left` (increasing heading) and `-1 = screen-right`; keyboard `A/←` adds `+1`, `D/→` adds `-1`. In portrait (`angle 0`), `calculateGyroSteer` uses `gamma` with `direction = 1`, so a positive gamma delta returns positive steering (screen-left). Per MDN's [DeviceOrientation axes](https://developer.mozilla.org/en-US/docs/Web/API/Device_orientation_events/Orientation_and_motion_data_explained#gamma), positive gamma tilts the device toward the **right**; that should produce screen-right steering (`-1`). The existing portrait unit test encodes the inverted mapping (`gamma 55 → +1`).

The landscape mappings (`angle 90` with `-beta`, `angle 270` with `+beta`) agree with the documented axes and the ScreenOrientation counter-clockwise angle convention, so the primary locked-landscape path looks correct. The defect affects portrait web play (for example when orientation lock is unsupported and the device stays upright) and any direct use of the helper. A physical-device gyro check is still required for iOS quirks; the orientation-specific sign should be reviewed alongside it.

**Suggested fix:** Invert the portrait-primary contribution (`angle 0` → `direction = -1`) and update the portrait test expectation; keep the landscape signs and verify all three orientations on hardware.

### R2-L2 — Arrow keys do not scroll the initial compact menu

**Where:** `src/ui/GameUI.ts:788-796`, `src/styles.css:162-165`, `tests/input.test.ts:346-354`

L-3 removed the global Arrow/Space `preventDefault`, and that part is fixed: focused controls activate with Space, and arrows scroll once focus is inside the scrollable `.nh-menu`. However, on first load focus remains on `body` (`handlePhaseChange` only focuses when `previousPhase !== null`). In compact landscape (headless Chrome 844×390, low quality), `.nh-menu` overflows (`scrollHeight 438`, `clientHeight 390`) while `ArrowDown` with body focus leaves `scrollTop` at `0`; after focusing START, the same key moves `scrollTop` to `40`. The test only asserts `defaultPrevented === false`, so it does not catch the non-scrolling case.

**Suggested fix:** Make the menu programmatically focusable (`tabindex="-1"`) and focus it without scrolling on initial menu entry, or handle menu Arrow/Page keys explicitly while focus is outside the scroll container. Add a live/behavioral assertion that `scrollTop` changes, not only the event default flag.

### Re-review verification

| Check | Result |
| --- | --- |
| `npm test` | 22 files, **126/126 passed** |
| `npm run build` (`tsc --noEmit` + Vite) | Pass; JS 728.82 kB (gzip 192.75 kB), CSS 33.85 kB (gzip 7.24 kB); existing >500 kB chunk warning remains |
| Manifests / plist / Python syntax | `manifest.webmanifest` JSON valid; `plutil -lint` OK; `py_compile` on changed generators OK |
| Lockfile / dependencies / audit | `npm ci --dry-run` consistent; repo-root `npm ls --depth=0` clean; `npm audit --omit=dev` reports 0 vulnerabilities |
| Headless Chrome, low-quality desktop | Menu → countdown → racing; `W+D` set `steer=-1` with right cue, `W+A` set `steer=+1` with left cue; P pause/resume and pointer pause/resume; pause→resume cleared `PAUSED` immediately; R restart reset speed/time/engine state; no JS exceptions |
| Headless Chrome, touch | Dragging GO and immediately tapping pause paused the race (real touch click carried `pointerId=3`; per-pointer suppression behaved as designed); keyboard Space activated a focused START |
| Headless Chrome, route/time/quality switches | Harbour→Causeway→Central, night↔day, low↔medium↔high, and high→low plus route change mid-load ran without JS exceptions |
| Headless Chrome, notched 844×390 | Safe insets L/R 47, bottom 21 applied; top bar bottom 52, minimap top 56; pause visible; `.nh-gear` right edge inside card; button typography START 12 px/850, secondary 11 px/850, mute 9 px/800, pedals 6–11 px/800–900; no label overlap |
| Tooling smoke | Temp-copy facade generator with missing helper + unreachable URL exited 0 and wrote all plates with `probe_error` jobs; `generate_realistic_city.py --only asphalt` against an unreachable server preserved all previous manifest entries; `run_comfy.safe_output_name`/`unique_target_name` sanitized traversal names and resolved duplicate basenames |

Worktree note: this worktree has no local `node_modules`; scripts tested against the repository-root installation. `npm ls` run inside the worktree reports the expected unmet-dependency warning, while the root install is clean.

Not re-run in this pass: physical-device gyro/permission/frame-rate/GPU profiling, and native `xcodebuild` (no native config changed; this worktree has no synced `ios/App/App/public`). Remaining earlier items still open: lint configuration (N-7), physical-device gyro validation, and the documented Cantonese/ambience coverage limitation.

### Non-blocking nits from the re-review

- **R2-N1:** Chrome logs `<meta name="apple-mobile-web-app-capable" content="yes">` as deprecated; add `<meta name="mobile-web-app-capable" content="yes">` alongside it (`index.html:8`). Pre-existing, does not affect runtime behavior.
- **R2-N2:** `tests/world-detail.test.ts` still asserts source strings for `CityWorld`; only `BuildingVariantManager` has runtime lifecycle tests. Live route/disposal/mid-load smoke passed, but a lightweight runtime `CityWorld` test would close the remaining L-7 gap.

## Pre-fix verification baseline (snapshot a26a709)

| Check | Result |
| --- | --- |
| `npm test` (Vitest) | 17 files, **67/67 passed** (290 ms) |
| `npm run build` (`tsc --noEmit` + Vite) | Pass; JS 722.65 kB (gzip 191.19 kB), CSS 33.95 kB, sourcemap 3.44 MB; warning: one chunk > 500 kB |
| `npm audit --omit=dev` | 0 vulnerabilities |
| `plutil -lint ios/App/App/Info.plist` | OK |
| Native compile (`xcodebuild` Release, generic iOS Simulator, `CODE_SIGNING_ALLOWED=NO`) | **BUILD SUCCEEDED** (using the existing synced `ios/App/App/public`) |
| `python3 -m py_compile` on changed generators | Pass |
| Lockfile / package state | `happy-dom@21.0.4` installed and lockfile consistent; `npm ls` clean |
| Headless-Chrome runtime smoke (production `dist`, low quality, SwiftShader) | Menu → countdown → racing → pause/resume worked; no JS exceptions |
| Real two-finger touch (`Input.dispatchTouchEvent`, 844×390) | GO + NITRO both active simultaneously; speed reached ~164 km/h and nitro drained 100→59 in 1.75 s. H-2 verified fixed |
| Route / lighting / quality / quit transitions | Harbour→Central, Night→Day, low↔medium↔high and quit all ran without JS exceptions |
| Low-quality network measurement | 8 of 96 facade variants requested; 4 GLBs; 0 audio requests before first gesture |
| Notched landscape emulation (844×390, insets L/R 47, bottom 21) | Pause button visible; touch controls and main HUD respect insets; `.nh-gear` misplaced inside card (L-2); pedal labels overlap (M-1) |
| Working tree | No source files modified by this review; only this report was rewritten. Generated build artifacts are ignored |

Limitations: no physical iOS device was available, so gyro direction/permission prompts, real frame rate and GPU memory could not be verified. Headless SwiftShader renders high quality slowly, so profiling was done at low quality.

## Findings summary

| ID | Severity | Area | Finding |
| --- | --- | --- | --- |
| H-1 | High | Input / controls | Keyboard steering is reversed: D / Right turns screen-left, A / Left turns screen-right |
| M-1 | Medium | UI / CSS | `.nh-ui button { font: inherit }` overrides all button typography; mobile pedal labels render at 16 px/400 and overlap |
| M-2 | Medium | Performance / iOS | Previous M-1 only fixed `low`/`medium`; default `high` still eagerly loads all 96 facade variants (~30.5 MiB textures) |
| L-1 | Low | Mobile input | Global 400 ms click suppression can swallow a pause tap while a pedal is held/moved; residual of H-2 |
| L-2 | Low | iOS layout | `.nh-gear` double-applies safe-area insets inside `.nh-hud__right`; short-landscape minimap overlaps the top bar by 10 px |
| L-3 | Low | Keyboard / a11y | Space cannot activate focused buttons (e.g. START) and arrows cannot scroll the menu; Escape/P are ignored after focus enters a slider/select |
| L-4 | Low | Audio / UX | Intro voice can overlap countdown or replay; menu loop continues under an uncached race track; restart leaves old engine/skid loops running through countdown |
| L-5 | Low | UI lifecycle | Transient message (`PAUSED`, `FINISH`, …) persists after `state.message` clears; verified after pause→resume |
| L-6 | Low | Resource loading | Quality-tier texture bookkeeping has races: early downgrade can dispose a referenced texture, failed variants are never retried, rapid toggles can duplicate loads |
| L-7 | Low | Tests | M-4 only partially fixed: new tests cover pure helpers and some GameUI behavior; no runtime `RaceGame`/`CityWorld` tests; several assertions remain source-string based |
| L-8 | Low | Dev tooling | Unfinished scenery generator; `--only` failure drops manifest entry; HK generator probe defeats offline fallback; helper-load/docs/path residuals |
| L-9 | Low | CI | Pages workflow uses `cancel-in-progress: true`, which can cancel an in-flight deployment |
| N | Nit | Cleanup | PWA icons/lint/@types, dead touch-steer paths, per-frame DOM writes, double disposal, `crossedCheckpoint` reverse-edge semantics |

## High-severity finding

### H-1 — Keyboard steering is inverted: D / → turns the car screen-left

**Where:** `src/game/RaceGame.ts:770-794` (`getPlayerControls`), `src/game/Car.ts:332-344` (`update`), `src/game/RaceGame.ts:1018-1028` (`updateCamera`), `src/ui/GameUI.ts:478-486` (turn cue), `src/styles.css:451` (cue mirroring), `tests/car.test.ts:35-47`, `tests/layout.test.ts:76-80`

`getPlayerControls` maps the right keys to `steer = +1`:

```ts
const left = key('a', 'arrowleft');
const right = key('d', 'arrowright');
let steer = (right ? 1 : 0) - (left ? 1 : 0);
```

`Car.update` then does `this.heading += controls.steer * turnRate * speedFactor * direction * step`. The chase camera sits behind `forward = (sin h, 0, cos h)` and looks along it (`desired = position - forward * 4.6`, target ahead). For a look-at camera with up `+Y`, the camera's screen-right vector is `(-cos h, 0, sin h)`; increasing `heading` rotates the car's forward vector toward `+X`, which is **screen-left** for this camera. Thus `+1` (D/→) steers left and `-1` (A/←) steers right. The AI is unaffected because it computes steering from heading error in world space.

**Verified live:** with W held at low quality, holding D produced `#ui-root.dataset.steer === "1"`, the turn cue switched to `nh-turn-cue--right` (CSS mirrors the arrow, displaying a left-pointing cue), and the car immediately hit the **left** barrier (runtime message `CRASH`). The existing tests only assert `Math.abs(heading - initialHeading) > 0.1` and regex-match the cue CSS; neither checks a screen-space direction.

**Fix:** Invert the keyboard contribution in `getPlayerControls` at minimum: `let steer = (left ? 1 : 0) - (right ? 1 : 0);`. The current turn-cue CSS/class mapping then remains visually consistent (positive steer currently displays the left arrow). Correct the contradictory comments (`GameUI.ts:480-483` claims positive gyro input means a right turn) and update the cue tests to check real direction. Validate gyro sign on a physical device: if tilting right produces positive steer, `calculateGyroSteer`/its use also needs inversion. Better still, standardize one documented convention (for example `+1 = screen-right`) across `Car`, AI, keyboard, touch and gyro, and add a test that projects a short forward offset before/after steering through the chase camera and asserts NDC x sign.

## Medium-severity findings

### M-1 — `font: inherit` shorthand overrides every button's typography

**Where:** `src/styles.css:114-117`, `:303-315`, `:338-339`, `:415-419`, `:601-603`; touch button labels at `src/ui/GameUI.ts:324-327`

```css
.nh-ui button,
.nh-ui input,
.nh-ui select,
.nh-ui summary { font: inherit; pointer-events: auto; }
```

`.nh-ui button` has specificity `(0,1,1)`, higher than single-class rules such as `.nh-primary`, `.nh-secondary`, `.nh-text-button`, `.nh-mute`, `.nh-touch__button` and `.nh-touch__button--go`. The shorthand resets both `font-size` and `font-weight`, so all of those button typography declarations are dead. Headless-Chrome computed styles confirmed `.nh-start`, `.nh-secondary`, `.nh-mute`, `.nh-touch__button` and `.nh-touch__button--go` are all **16 px / weight 400**, instead of their authored 6–13 px / 700–900 values.

**Verified impact (844×390 emulation, touch controls visible):** the 40 px BRAKE/DRIFT/NITRO circles render 16 px labels; the labels run together as `BRAKEDRIFT NITRO`, overflowing their circles. Pause/resume/restart buttons also lose their intended size and weight. This is primarily a mobile-usability defect (the pedal labels are core controls) and a broad visual regression on desktop.

**Fix:** Do not apply the `font` shorthand to buttons. Use `font-family: inherit` for buttons and keep `font: inherit` only for inputs/selects/summary (or scope the reset so component `font-size`/`font-weight` rules win). Verify computed styles at 844×390 and in desktop pause/menu panels.

### M-2 — Default high quality still eagerly loads all 96 facade variants (previous M-1 partially fixed)

**Where:** `src/game/World.ts:11-16`, `:57-62`, `:1623-1671`; `src/settings.ts:40-42`; `src/game/RaceGame.ts:153`

The new `buildingVariantIndices()` correctly limits *requested* variants: 8 on low, 24 on medium, 96 on high. The low-quality browser run confirmed only 8 variant requests. However the default for missing stored settings (first launch, most mobile users) is still `high`, and `RaceGame` also defaults to `high`. At high quality startup still requests all 96 512×512 PNGs on every route.

Measured payload (textures only): **low ≈ 14.8 MiB / 19 files**, **medium ≈ 17.7 MiB / 35 files**, **high ≈ 30.54 MiB / 107 files** (the 96 variants alone are 17.17 MiB). The prior ~128 MiB VRAM estimate for 96 variants plus mipmaps is unchanged on high. Low quality also still downloads all four GLBs (~3.7 MiB), including traffic templates that `applyTrafficModels()` immediately discards at low.

**Fix:** Default mobile/first-run users to `medium` or `low` (or choose by device capability), or lazy-load high-tier variants only when needed. Consider compressing textures (KTX2/Basis/WebP), loading fewer high-tier variants, and skipping traffic GLBs on low. Re-check `renderer.info.memory` on a physical device.

## Low-severity findings

### L-1 — Multi-touch drag suppression can swallow the pause button

**Where:** `src/ui/GameUI.ts:892-896` (`handleClick`), `:1010`, `:1020-1022` (`handlePointerDown`/`handlePointerMove`)

`handlePointerMove` sets one global `suppressClickUntil = now + 400` whenever any finger moves more than 8 px. `handleClick` drops **all** clicks during that window. Holding/dragging GO (a >8 px thumb roll is normal) and tapping the HUD pause button with the second finger within 400 ms suppresses the pause click. Also, `handlePointerDown` resets `suppressClickUntil = 0` for any new pointer, so a second finger can clear another finger's suppression early. Real two-finger GO+NITRO works (verified), so this is a residual edge case rather than a failure of H-2.

**Fix:** Track `moved` per active pointer and suppress only the click generated by that pointer (or only clicks targeting `[data-touch]` controls); do not clear suppression owned by another pointer. Add a `pointermove`→`pointerup`→`pause click` sequence test.

### L-2 — Safe-area / short-landscape HUD regressions

**Where:** `.nh-gear` at `src/styles.css:396`, `:515`, `:596`; `.nh-hud__right`/gear markup at `src/ui/GameUI.ts:304-306`; compact landscape rules at `src/styles.css:590-593`

- **Double safe-area offset:** `.nh-gear` is nested inside `.nh-hud__right`, which is itself absolutely positioned. Its `right`/`bottom` declarations are therefore relative to the HUD card, not the viewport, yet they add `var(--nh-safe-right/bottom)` again. In notched landscape emulation (insets 47/21), card box was `[683, 272.2 → 785, 359.2]` while gear was `[688.7, 240.6 → 725, 275]`: the badge moved to the card's left corner and overlaps its top border, instead of floating at the card's right edge as on desktop.
- **Minimap overlaps top bar:** keeping the 40 px pause button visible raises the compact top bar to 52 px, but `.nh-hud__left` remains `top: 42px` (`styles.css:593`); measured bar bottom = 52, map top = 42, so the map card paints over the bar's bottom 10 px.

**Fix:** Remove the safe-area additions from `.nh-gear` offsets (keep them viewport-relative only if the markup is moved out of `.nh-hud__right`), or move `.nh-gear` outside the card. Set compact `.nh-hud__left { top: calc(56px + var(--nh-safe-top)); }` (4 px gap). Verify on a notched device/simulator.

### L-3 — Keyboard handling blocks Space activation/scroll and ignores shortcuts after form focus

**Where:** `src/main.ts:207-232`; `src/game/RaceGame.ts:637-654`; `src/ui/GameUI.ts:978-990`; pause settings at `src/ui/GameUI.ts:340-354`

- `main.ts` prevents default for Arrow keys and Space for every non-input/select/textarea target. Confirmed on a focused START button: keydown `Space` becomes `defaultPrevented === true`, no click fires, and the game stays in menu; `Enter` starts the countdown. Focused Resume/Restart/buttons likewise cannot be activated with Space, and an overflowing `.nh-menu` cannot be scrolled with arrow keys. `RaceGame.onKeyDown` has the same global guard.
- Both main and GameUI early-return when the target is `input`/`select`/`textarea`. After dragging the volume slider or choosing quality in the pause overlay, focus stays on that control, so Escape/P/M do nothing until the player clicks elsewhere or tabs out.

**Fix:** Only swallow Space/arrow defaults during `racing`/`countdown` when the target is not an interactive control; exclude `button`, `summary`, `a`, and editable elements. Allow Escape/P/M when focus is on range/select/button (or blur controls after change); only skip real text-entry targets.

### L-4 — Audio transition state is not stopped/reset consistently

**Where:** `src/main.ts:58-68`, `:191-205`; `src/audio/GameAudioManager.ts:153-160`, `:416-435`; `src/game/RaceGame.ts:212-224`, `:552-617`, `:696-711`, `:766-767`; `src/main.ts:216-222`

- **Intro overlap/replay:** the first non-START menu tap starts the ~3 s intro voice, but `onStart` never stops it, so choosing a mode/car then tapping START within that window runs the intro over `GET READY`. Separately, pointerdown and keydown register two independent `{ once: true }` listeners (`main.ts:204-205`); tapping a mode then pressing a key while in menu fires the callback again and replays menu music/intro. The specific first-tap-on-START L-1 case is fixed.
- **Menu loop under countdown:** `startRequestedMusic()`'s uncached branch starts the procedural fallback and waits for `loadSample`, but never stops an existing `musicHandle`. If menu music was already playing, it continues under the countdown until the race track decodes; if the fetch fails, it can continue for the whole race.
- **Restart leaves engine/skid audio:** pressing R while racing calls `start()` → `resetRace()` → countdown, but engine/skid loops are only zeroed on pause/finish/quit and refreshed in `updateRace`. The previous RPM/throttle/skid level therefore plays through the 3-second countdown.

**Fix:** Track voice sources and stop the intro on race start; use one shared first-unlock guard and remove both listeners; stop the current music loop when switching to an uncached requested track; call `audio.setEngine(0, 0, 0)` and `audio.setSkid(0)` from `start()`/`resetRace()`.

### L-5 — Transient message lingers after `state.message` clears

**Where:** `src/ui/GameUI.ts:450-451`, `:458-476`; `src/game/RaceGame.ts:718-721`, `:999-1002`

`GameUI.update` only calls `showMessage` for a non-empty changed message; when `state.message` becomes `""` it updates `lastGameMessage` but leaves the element visible until its own fixed 2.4 s timeout. Verified: pause → resume leaves `#ui-root` in `racing` with `state.message === ""`, while `.nh-message` still shows `PAUSED` (would also happen for a quick FINISH → MAIN MENU transition). RaceGame's shorter message durations are thus not reflected on screen.

**Fix:** When `state.message` is empty, hide the message and clear the timer (or pass the game-side duration into `GameUI`). Add a phase-transition test.

### L-6 — Quality-tier texture bookkeeping has failure/downgrade races

**Where:** `src/game/World.ts:1645-1686`, `:1689-1709`, `:1716-1719`, `:1764-1798`, `:322-326`

- If a non-kept variant finishes loading and populates materials before any kept-tier texture arrives, switching down (`releaseBuildingVariantsOutsideQuality`) hits `loaded.length === 0` and returns without remapping; the released texture is then disposed while still referenced by materials. Three.js re-uploads it on next render, and because it was removed from `ownedTextures`, it will not be disposed with the world (extra GPU allocation until context loss). Buildings also show the removed variant until a kept texture loads.
- `requestedBuildingVariants.add(index)` happens before loading, but failures never remove the index (only successful `applyBuildingVariantTexture` or tier release does). A low-tier variant that 404s is permanently unavailable to every higher tier for that world.
- Rapid high→low→high cycles can start a second request for an index whose old request is still in flight (the downgrade deleted it from the set); when both resolve, the second overwrites `buildingVariantTextures[index]` without disposing the first.

**Fix:** Only dispose released textures after at least one kept texture is available and mapped (or remap to procedural fallback first); remove failed indices in a failure callback; track pending loads/generation tokens so downgrade/upgrade cannot duplicate requests, and release any duplicate texture in `applyBuildingVariantTexture`. Add a fake-loader test for these sequences.

### L-7 — Test coverage remains helper/source-heavy (previous M-4 partially fixed)

**Where:** `tests/race-logic.test.ts:1-29`, `tests/world-variants.test.ts:1-32`, `tests/gameui.test.ts:131-179`, `tests/layout.test.ts:43-80`, `tests/world-detail.test.ts:1-46`

New tests meaningfully improve coverage: settings validation/blocked storage, multi-pointer aggregation, Escape/countdown/repeat, actual reverse/drift telemetry, checkpoint math, and variant-index math. Still open:

- No runtime test instantiates `RaceGame` or `CityWorld`; lap/checkpoint sequencing, finish/new-record/persistence, AI laps/position, restart/countdown transitions, variant loading/disposal and route-switch cleanup are untested.
- `tests/race-logic.test.ts` expects `crossedCheckpoint(0.73, 0.2, 0)` true, but the production delta guard (`RaceGame.ts:899-901`) rejects a 0.47 jump, so that finish case is unreachable in gameplay; deleting the guard would leave all tests green. `tests/world-variants.test.ts` only tests the index helper, not actual load counts.
- `tests/gameui.test.ts` verifies multi-touch via synthetic pointer events, but the pause case dispatches only a `click` (not the real pointerdown→pointerup→click sequence), and the turn-cue test calls `ui.setSteer` directly, not the `RaceGame`→`onSteer` wiring.
- `tests/layout.test.ts` still extracts CSS text with exact regexes (e.g. the compact landscape block); it would miss computed-style regressions such as M-1, H-1 and L-2.

**Fix:** Add a lightweight `RaceGame`/`CityWorld` harness with fake renderer/loader; test reachable checkpoint/lap/finish sequences and resource disposal; add pointerdown/click and keyboard-steer screen-space tests. Keep source greps as supplementary checks only.

### L-8 — Developer tooling residuals

| Where | Issue |
| --- | --- |
| `scenery-generation/generate_scenery.py:1-14`, `:727-731` | Docstring documents `--only`, `--skip-comfyui`, `--rebuild-manifest`, but the file has no argument parser/main; `__main__` only renders `make_tst()` to `scenery-generation/source/...`, ignoring argv and exiting 0. Unused imports and `HELPER`. The working plate generator is `render_scenery_plates.py`. |
| `scripts/generate_realistic_city.py:541-554` | When `--only <id>` fails, the selected asset is excluded from `preserved` and absent from `results`, so its previous manifest entry is dropped even though the old PNG remains. Partial regeneration should preserve old entries for failed selections. |
| `building-generation/generate_hong_kong_facades.py:332-336`, README | `client.status()` / `client.models()` run before any try; with ComfyUI unreachable the script aborts before generating deterministic fallback plates, contradicting the documented "finish failure falls back" behavior. Wrap the probe. |
| `scripts/generate_assets.py:397-402` and sibling generators; `scripts/ASSET_NOTES.md:73-75` | Helper loading occurs outside the guarded try in several scripts (missing helper produces a traceback / aborts before writing a failure report); `spec_from_file_location` check in the facade generator does not catch missing files. Only ASSET_NOTES documents `NEON_COMFYUI_HELPER`; other regeneration notes and `building-generation/README.md` still use machine-specific paths. |
| `audio-generation/run_comfy.py:96-105` | `Path("..").name` is `".."`, so a reported filename of `..` resolves to the parent directory and raises `IsADirectoryError` (not in the caught tuple). Distinct outputs with duplicate basenames overwrite each other, and truncated bodies (`http.client.IncompleteRead`) are not caught. |
| `scripts/generate_car_3d.py:316`, `:340`; `public/models/car_3d_manifest.json:70`, `:251` | Manifests contain absolute developer paths; use repo-relative paths like the traffic/city generators. |

All are dev-only; none affect the shipped game.

### L-9 — Pages workflow cancels in-flight deployments

**Where:** `.github/workflows/deploy-pages.yml:12-14`

`concurrency.group: pages` uses `cancel-in-progress: true`. A push landing while the previous `deploy` job is running cancels that deployment mid-flight; this is a known failure mode for `actions/deploy-pages` and GitHub's Pages starter workflow uses `cancel-in-progress: false`. **Fix:** set `cancel-in-progress: false` for the Pages group (or move deployment to a non-cancelling group).

## Nits / cleanup

- **PWA (N-6):** `public/manifest.webmanifest` still provides only one SVG icon (`sizes: any`); no 192/512 PNG icons and no service worker. Fine for an online-only game, but not a robust install/offline PWA.
- **Lint (N-7):** No ESLint/Prettier/Biome/Ruff config; CI runs only `npm ci`, build and Vitest. Consider adding lint plus Python syntax/static checks.
- **`@types/node`:** `@types/node` is used by tests/tsc but only appears transitively; declare it explicitly in `devDependencies`.
- **Dead steer paths (N-4 residual):** `TouchControl` still includes `'steer'`; `GameUI.isTouchControl`, pointer aggregation and `RaceGame.touch.steer` retain dead steering branches. No DOM emits `data-touch="steer"`.
- **Per-frame DOM writes:** new `onSteer` callback runs after every render in all phases; `GameUI.setSteer` rewrites `dataset.steer` and re-toggles cue classes every frame. Cache last value and emit only during racing/countdown (or early-return when unchanged).
- **Dispose (core-review Nit 6):** `RaceGame.dispose()` runs only on `beforeunload`; it disposes lantern resources a second time via `world.dispose()` scene traversal, clears the scene twice, and disposes module-shared car geometries through cars left in the scene. Harmless today, fragile if recreate/dispose is added later.
- **Checkpoint helper contract:** `crossedCheckpoint(0.3, 0.2, 1/6)` and `(0.5, 0.4, 1/3)` return `true` for reverse motion when `target <= current`; the doc comment says forward-only. The only caller currently rejects ordinary reverse motion via `delta > 0.25`, so no gameplay exploit was found, but tighten the branch and add the missing reverse test.

## Prior CODE_REVIEW.md status

| Prior ID | Status | Evidence |
| --- | --- | --- |
| H-1 motion plist | **Fixed** | `NSMotionUsageDescription` at `Info.plist:36-37`; `plutil` OK. Device prompt still needs physical-device verification. |
| H-2 multi-touch | **Fixed** | Global guard removed; real GO+NITRO touch verified. Residual L-1 click suppression. |
| H-3 pause button | **Fixed** | Pause visible in compact landscape and countdown pause works; new minimap overlap in L-2. |
| M-1 texture load | **Partially fixed** | Low/medium subsets verified; default high unchanged (M-2). |
| M-2 safe areas | **Fixed in code** | Safe-area vars applied across menu/HUD/touch/overlays; verified notched emulation. New double-offset on `.nh-gear` (L-2). |
| M-3 lantern resources | **Fixed** | Shared lantern materials/geometries reused across route switches and disposed once; route switches ran cleanly in browser. |
| M-4 tests | **Partially fixed** | Meaningful helper/UI tests added; runtime gaps remain (L-7). |
| L-1 START intro | **Fixed for stated path** | First START gesture no longer plays menu music/intro; residual intro overlap/replay (L-4). |
| L-2 quit music | **Fixed** | Duplicate stop/start removed from `onQuit`; menu transition handled once. |
| L-3 settings/storage | **Fixed** | Central safe parser/accessors in `src/settings.ts`; all settings load/save use them. |
| L-4 Escape/repeat | **Fixed** | Escape pauses countdown; auto-repeat ignored for P/R/M/Escape. Residual focus-on-form issue (L-3). |
| L-5 dead shadows | **Fixed** | No `castShadow`/`receiveShadow`/`shadowMap` references remain; UI copy updated. |
| L-6 audio coverage | **Still present, documented** | Cantonese final-lap/new-record and route ambience fallbacks unchanged but stated in README and covered by mapping test. Accepted limitation rather than a code fix. |
| L-7 generator portability | **Partially fixed** | `NEON_COMFYUI_HELPER` added; `run_comfy.py` sanitizes normal filenames and catches common HTTP errors. Residuals in L-8. |
| N-1..N-5 | **Fixed** | Dead asset constant, dead traversal, keyboard/touch steer cue wiring, stale touch-steer CSS, and disposed paint material retention all addressed. Minor residuals under Nits. |
| N-6 / N-7 | **Open** | PWA icons and lint config unchanged. |

## Notable strengths

- Strict TypeScript, Vitest, production Vite build and unsigned simulator Release compile all pass.
- Settings validation is now centralized and storage-safe; corrupt/blocked `localStorage` no longer desyncs UI/audio or breaks startup.
- Resource ownership for route switches is markedly improved (shared lantern resources, explicit dispose, ownership bookkeeping in `CityWorld`), and async load callbacks guard disposal.
- Real multi-touch throttle+nitro works, pause is reachable on phones in landscape/countdown, and safe-area handling covers the main HUD/menu/touch surfaces.
- Audio key handling and settings transitions are consistent on the common paths; the app has no JS runtime exceptions in the tested route/time/quality/quit flows.
- Good defensive code around audio context availability, texture fallbacks, GLB validation/normalization, and finite-number clamping in hot paths.

## Recommended fix order

1. **H-1:** invert keyboard steering, align comments/turn-cue tests, and verify/fix gyro sign on a physical device; add a screen-space steering test.
2. **M-1:** fix the button `font` shorthand override and check mobile pedal labels at 844×390.
3. **M-2:** make the default mobile tier cheaper or lazy-load high-tier variants; confirm memory on device.
4. **L-1/L-2/L-3:** mobile pointer suppression and layout regressions; keyboard focus/activation behavior.
5. **L-4/L-5/L-6:** audio transition cleanup, message lifecycle, texture-loader races.
6. **L-7/L-8/L-9:** add runtime race/world tests, clean up generator docs/scripts and CI concurrency.
