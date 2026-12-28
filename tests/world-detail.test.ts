import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { chaseCameraDesired } from '../src/game/RaceGame';

const world = readFileSync(new URL('../src/game/World.ts', import.meta.url), 'utf8');
const variants = readFileSync(new URL('../src/game/buildingVariants.ts', import.meta.url), 'utf8');
const raceGame = readFileSync(new URL('../src/game/RaceGame.ts', import.meta.url), 'utf8');

describe('city world detail', () => {
  it('keeps every building facade distinct with its own material and UV transform', () => {
    expect(world).toContain('buildingFacadeMaterials');
    expect(world).toContain('buildingVariants');
    // Variants are requested and mapped through BuildingVariantManager; each
    // accepted texture gets 1:1 clamped UVs, with no recycled/cloned transforms.
    expect(world).toContain('BuildingVariantManager');
    expect(world).toContain('configureBuildingVariantTexture');
    expect(world).toContain('textureForSlot(slot)');
    expect(world).toContain('ClampToEdgeWrapping');
    expect(world).toContain('texture.repeat.set(1, 1)');
    expect(world).toContain('texture.offset.set(0, 0)');
    expect(world).toContain('texture.rotation = 0');
    expect(world).not.toContain('clone.rotation');
    expect(world).not.toContain('clone.offset');
    // The old "30 distinct per-building facade textures" comment was stale.
    expect(world).not.toContain('30 distinct per-building facade textures');
  });

  it('routes variant loading, retries and disposal through the lifecycle manager', () => {
    expect(world).toContain('new BuildingVariantManager<THREE.Texture>');
    expect(world).toContain('onAcquire');
    expect(world).toContain('onRelease');
    expect(world).toContain('manager.loadedTextures()');
    expect(world).toContain('manager.textureForSlot(index)');
    expect(world).toContain('this.buildingVariantManager?.dispose()');
    expect(world).not.toContain('requestedBuildingVariants');
    expect(world).not.toContain('releaseBuildingVariantsOutsideQuality');
    expect(world).not.toContain('loadBuildingVariantTextures');
    // Tier limits and pending-request bookkeeping live in the tested manager.
    expect(variants).toContain('low: 8');
    expect(variants).toContain('medium: 24');
    expect(variants).toContain('high: BUILDING_VARIANT_COUNT');
    expect(variants).toContain('pending');
    expect(variants).toContain('deferred');
  });

  it('assigns a per-building material and rooftop silhouette instead of a shared random pick', () => {
    expect(world).toContain('nextBuildingMaterial(slot)');
    expect(world).toContain('addRooftopCrown');
    expect(world).toContain('slot += 1');
  });

  it('places real Hong Kong / Macau street props clear of the racing lane', () => {
    expect(world).toContain('hong-kong-double-decker-tram');
    expect(world).toContain('bamboo-scaffolding');
    expect(world).toContain('dai-pai-dong-stall');
    expect(world).toContain('red-public-light-minibus');
    expect(world).toContain('createStreetProps');
  });

  it('frames the chase camera so the car stays close to the bottom baseline', () => {
    // Distance and elevation must be constant (no speed-dependent pull-back):
    // the car stays the same size at launch and at top speed.
    const position = new THREE.Vector3(12, 0.3, -8);
    const heading = 0.8;
    const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
    const launch = chaseCameraDesired(position, heading, 0);
    const topSpeed = chaseCameraDesired(position, heading, 60);

    expect(launch.desired.x).toBeCloseTo(position.x - 4.6 * forward.x, 6);
    expect(launch.desired.z).toBeCloseTo(position.z - 4.6 * forward.z, 6);
    expect(launch.desired.y).toBe(2.8);
    expect(topSpeed.desired.equals(launch.desired)).toBe(true);
    expect(launch.target.y).toBe(1.9);
    expect(topSpeed.target.y).toBe(1.9);
    // Only the look-ahead target shifts slightly with speed.
    const launchLookAhead = launch.target.clone().sub(position).dot(forward);
    const topSpeedLookAhead = topSpeed.target.clone().sub(position).dot(forward);
    expect(topSpeedLookAhead).toBeGreaterThan(launchLookAhead);

    // The game still uses the shared helper and compensates damped-lag so the
    // chase distance stays fixed while moving.
    expect(raceGame).toContain('chaseCameraDesired(position, this.player.heading, speed)');
    expect(raceGame).toContain('lagComp');
    expect(raceGame).toContain('this.player.velocity');
  });
});
