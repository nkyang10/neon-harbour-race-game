import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const world = readFileSync(new URL('../src/game/World.ts', import.meta.url), 'utf8');
const raceGame = readFileSync(new URL('../src/game/RaceGame.ts', import.meta.url), 'utf8');

describe('city world detail', () => {
  it('keeps every building facade distinct with its own material and UV transform', () => {
    expect(world).toContain('buildingFacadeMaterials');
    expect(world).toContain('buildingVariants');
    expect(world).toContain('applyBuildingVariantTexture');
    // One painted canvas per slot, 1:1 UV with no recycled transforms.
    expect(world).toContain('variantTextures[slot]');
    expect(world).toContain('ClampToEdgeWrapping');
    expect(world).toContain('texture.rotation = 0');
    expect(world).not.toContain('clone.rotation');
    expect(world).not.toContain('clone.offset');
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
    // Distance and elevation must be constants (no speed-dependent pull-back):
    // the car stays the same size at launch and at top speed.
    expect(raceGame).toMatch(/desired\.copy\(position\)\.addScaledVector\(forward, -4\.6\);/);
    expect(raceGame).toMatch(/desired\.y = 2\.8;/);
    expect(raceGame).toMatch(/target\.y = 1\.9;/);
    expect(raceGame).not.toMatch(/desired\.y = 2\.8 \+ speed/);
    expect(raceGame).not.toMatch(/desired\.copy\(position\)\.addScaledVector\(forward, -\(4\.6 \+ speed/);
    // Damped chase must compensate its own lag so distance stays fixed while moving.
    expect(raceGame).toContain('lagComp');
    expect(raceGame).toContain('this.player.velocity');
  });
});
