import { describe, expect, it } from 'vitest';
import {
  BUILDING_VARIANT_COUNT,
  BuildingVariantManager,
  buildingVariantIndices,
  type BuildingVariantLoader,
} from '../src/game/buildingVariants';
import type { Quality } from '../src/game/types';

const URLS: readonly string[] = Array.from(
  { length: BUILDING_VARIANT_COUNT },
  (_, index) => `/assets/variants/variant-${index}.png`,
);

class FakeTexture {
  readonly index: number;
  readonly label: string;
  disposeCalls = 0;

  constructor(index: number, label = `variant-${index}`) {
    this.index = index;
    this.label = label;
  }

  dispose(): void {
    this.disposeCalls += 1;
  }
}

interface FakeRequest {
  readonly index: number;
  readonly url: string;
  readonly onLoad: (texture: FakeTexture) => void;
  readonly onError: (error?: unknown) => void;
}

class FakeLoader implements BuildingVariantLoader<FakeTexture> {
  readonly requests: FakeRequest[] = [];

  load(
    url: string,
    onLoad: (texture: FakeTexture) => void,
    onError: (error?: unknown) => void,
  ): void {
    const index = URLS.indexOf(url);
    if (index < 0) throw new Error(`Unexpected variant URL: ${url}`);
    this.requests.push({ index, url, onLoad, onError });
  }

  requestsFor(index: number): FakeRequest[] {
    return this.requests.filter((request) => request.index === index);
  }

  latest(index: number): FakeRequest {
    const matches = this.requestsFor(index);
    const request = matches[matches.length - 1];
    if (!request) throw new Error(`Variant ${index} was never requested`);
    return request;
  }

  deliver(request: FakeRequest, texture: FakeTexture): FakeTexture {
    request.onLoad(texture);
    return texture;
  }

  resolve(index: number, label?: string, request = this.latest(index)): FakeTexture {
    return this.deliver(request, new FakeTexture(index, label));
  }

  fail(index: number, request = this.latest(index)): void {
    request.onError(new Error(`Failed to load variant ${index}`));
  }
}

interface Harness {
  manager: BuildingVariantManager<FakeTexture>;
  loader: FakeLoader;
  /** Texture each building slot currently references, mirroring CityWorld.applyBuildingVariants. */
  materials: (FakeTexture | null)[];
  acquired: FakeTexture[];
  released: FakeTexture[];
}

function createHarness(quality: Quality, slots = 4): Harness {
  const loader = new FakeLoader();
  const materials: (FakeTexture | null)[] = Array.from({ length: slots }, () => null);
  const acquired: FakeTexture[] = [];
  const released: FakeTexture[] = [];
  let manager: BuildingVariantManager<FakeTexture>;
  manager = new BuildingVariantManager<FakeTexture>({
    urls: URLS,
    loader,
    quality,
    onChange: () => {
      const loaded = manager.loadedTextures();
      if (loaded.length === 0) {
        // Mirrors CityWorld.applyBuildingVariants: without a kept-tier texture
        // the materials keep referencing whatever was mapped before.
        return;
      }
      for (let slot = 0; slot < materials.length; slot += 1) {
        materials[slot] = manager.textureForSlot(slot) ?? loaded[slot % loaded.length];
      }
    },
    onAcquire: (texture) => acquired.push(texture),
    onRelease: (texture) => released.push(texture),
  });
  return { manager, loader, materials, acquired, released };
}

/** Every material reference must still point at a live (not disposed) texture. */
function expectMaterialsAlive(materials: (FakeTexture | null)[]): void {
  for (const texture of materials) {
    expect(texture).not.toBeNull();
    expect(texture?.disposeCalls).toBe(0);
  }
}

describe('BuildingVariantManager request tiers', () => {
  it('requests low=8, medium=24 and high=96 variants, evenly spread', () => {
    const low = createHarness('low');
    expect(low.loader.requests.map((request) => request.index)).toEqual(buildingVariantIndices('low'));
    expect(low.loader.requests).toHaveLength(8);
    expect(low.manager.pendingCount).toBe(8);

    const medium = createHarness('medium');
    expect(medium.loader.requests.map((request) => request.index)).toEqual(buildingVariantIndices('medium'));
    expect(medium.loader.requests).toHaveLength(24);
    expect(medium.manager.pendingCount).toBe(24);

    const high = createHarness('high');
    expect(high.loader.requests.map((request) => request.index)).toEqual(buildingVariantIndices('high'));
    expect(high.loader.requests).toHaveLength(96);
    expect(high.manager.pendingCount).toBe(96);
  });

  it('requests only missing variants when upgrading and reuses loaded/pending ones', () => {
    const h = createHarness('low');
    const first = h.loader.resolve(0);
    const second = h.loader.resolve(12);

    h.manager.setQuality('medium');
    expect(h.loader.requests).toHaveLength(24);
    expect(h.loader.requestsFor(0)).toHaveLength(1);
    expect(h.loader.requestsFor(12)).toHaveLength(1);

    h.manager.setQuality('high');
    expect(h.loader.requests).toHaveLength(96);
    for (let index = 0; index < BUILDING_VARIANT_COUNT; index += 1) {
      expect(h.loader.requestsFor(index)).toHaveLength(1);
    }
    expect(h.manager.loadedTextures()).toEqual([first, second]);
    expect(h.manager.pendingCount).toBe(94);
  });
});

describe('BuildingVariantManager downgrade safety', () => {
  it('defers release of a mapped texture when the new tier has no texture loaded yet', () => {
    const h = createHarness('high');
    // Variant 1 is not in the low tier (low keeps 0, 12, ... 84).
    const early = h.loader.resolve(1);
    expect(h.materials).toEqual([early, early, early, early]);
    expectMaterialsAlive(h.materials);

    h.manager.setQuality('low');
    expect(h.manager.loadedTextures()).toEqual([]);
    expect(h.manager.deferredCount).toBe(1);
    // Materials still show the old texture, so it must stay alive and owned.
    expect(h.materials).toEqual([early, early, early, early]);
    expectMaterialsAlive(h.materials);
    expect(early.disposeCalls).toBe(0);
    expect(h.released).toEqual([]);

    // A kept low-tier texture arrives: materials are remapped first, then the
    // deferred texture is safe to release.
    const kept = h.loader.resolve(0);
    expect(h.manager.loadedTextures()).toEqual([kept]);
    expect(h.manager.deferredCount).toBe(0);
    expect(h.materials).toEqual([kept, kept, kept, kept]);
    expectMaterialsAlive(h.materials);
    expect(kept.disposeCalls).toBe(0);
    expect(early.disposeCalls).toBe(1);
    expect(h.acquired).toEqual([early, kept]);
    expect(h.released).toEqual([early]);
  });

  it('releases dropped high-tier textures right after remapping to an already-loaded kept texture', () => {
    const h = createHarness('high');
    const kept = h.loader.resolve(0);
    const dropped = h.loader.resolve(1);
    expect(h.materials).toEqual([kept, dropped, kept, dropped]);
    expectMaterialsAlive(h.materials);

    h.manager.setQuality('low');
    expect(h.manager.deferredCount).toBe(0);
    expect(h.materials).toEqual([kept, kept, kept, kept]);
    expectMaterialsAlive(h.materials);
    expect(kept.disposeCalls).toBe(0);
    expect(dropped.disposeCalls).toBe(1);
    expect(h.released).toEqual([dropped]);
  });

  it('reclaims deferred textures when the tier needs them again before a kept texture arrives', () => {
    const h = createHarness('high');
    const early = h.loader.resolve(1);
    h.manager.setQuality('low');
    expect(h.manager.deferredCount).toBe(1);
    expect(early.disposeCalls).toBe(0);

    h.manager.setQuality('high');
    expect(h.manager.deferredCount).toBe(0);
    expect(h.manager.loadedTextures()).toEqual([early]);
    expect(h.materials).toEqual([early, early, early, early]);
    expectMaterialsAlive(h.materials);
    expect(early.disposeCalls).toBe(0);
    expect(h.released).toEqual([]);
    // The already-loaded texture is reused rather than downloaded again.
    expect(h.loader.requestsFor(1)).toHaveLength(1);
  });
});

describe('BuildingVariantManager failure recovery', () => {
  it('clears a failed request without looping and retries on the next quality change', () => {
    const h = createHarness('low');
    expect(h.loader.requestsFor(0)).toHaveLength(1);

    h.loader.fail(0);
    expect(h.manager.pendingCount).toBe(7);
    expect(h.loader.requestsFor(0)).toHaveLength(1); // no tight retry loop

    // Any later setQuality() (even the same tier) retries only the failure.
    h.manager.setQuality('low');
    expect(h.loader.requestsFor(0)).toHaveLength(2);
    expect(h.loader.requestsFor(12)).toHaveLength(1);
    expect(h.loader.requests).toHaveLength(9);
    expect(h.manager.pendingCount).toBe(8);

    const retried = h.loader.resolve(0);
    expect(h.manager.loadedTextures()).toEqual([retried]);
    expect(h.manager.pendingCount).toBe(7);
    expect(h.materials).toEqual([retried, retried, retried, retried]);
  });

  it('makes a failed low-tier variant available again after upgrading to high', () => {
    const h = createHarness('low');
    h.loader.fail(0);
    expect(h.manager.pendingCount).toBe(7);

    h.manager.setQuality('high');
    // 89 missing requests: the failed index 0 retried + 72 high-only variants
    // + the 16 medium variants that are not part of low.
    expect(h.loader.requests).toHaveLength(97);
    expect(h.loader.requestsFor(0)).toHaveLength(2);
    expect(h.loader.requestsFor(12)).toHaveLength(1);
    expect(h.manager.pendingCount).toBe(96);
  });

  it('recovers when the loader throws synchronously', () => {
    let throwOnce = true;
    const loader = new FakeLoader();
    const manager = new BuildingVariantManager<FakeTexture>({
      urls: URLS,
      quality: 'low',
      loader: {
        load: (url, onLoad, onError) => {
          if (throwOnce) {
            throwOnce = false;
            throw new Error('loader unavailable');
          }
          loader.load(url, onLoad, onError);
        },
      },
      onChange: () => {},
    });
    // The synchronous failure of index 0 clears its pending state; the rest of
    // the tier still loads.
    expect(manager.pendingCount).toBe(7);
    expect(loader.requests).toHaveLength(7);
    expect(loader.requestsFor(0)).toHaveLength(0);

    // A later quality change retries it.
    manager.setQuality('low');
    expect(loader.requestsFor(0)).toHaveLength(1);
    expect(manager.pendingCount).toBe(8);
  });
});

describe('BuildingVariantManager request deduplication', () => {
  it('does not duplicate in-flight requests across rapid high -> low -> high toggles', () => {
    const h = createHarness('high');
    expect(h.loader.requests).toHaveLength(96);

    h.manager.setQuality('low');
    h.manager.setQuality('high');
    h.manager.setQuality('low');
    h.manager.setQuality('high');

    expect(h.loader.requests).toHaveLength(96);
    expect(h.manager.pendingCount).toBe(96);
    for (let index = 0; index < BUILDING_VARIANT_COUNT; index += 1) {
      expect(h.loader.requestsFor(index)).toHaveLength(1);
    }

    // The original in-flight request still resolves into its slot.
    const texture = h.loader.resolve(3);
    expect(h.manager.loadedTextures()).toEqual([texture]);
    expect(h.manager.pendingCount).toBe(95);
    expect(texture.disposeCalls).toBe(0);
  });

  it('disposes a duplicate result for a slot that is already filled', () => {
    const h = createHarness('high');
    const request = h.loader.latest(3);
    const first = h.loader.resolve(3);
    expect(h.materials.every((texture) => texture === first)).toBe(true);

    const duplicate = new FakeTexture(3, 'duplicate');
    request.onLoad(duplicate);
    expect(duplicate.disposeCalls).toBe(1);
    expect(first.disposeCalls).toBe(0);
    expect(h.manager.loadedTextures()).toEqual([first]);
    expect(h.materials.every((texture) => texture === first)).toBe(true);
    expect(h.acquired).toEqual([first]);
    expect(h.released).toEqual([]);

    // Re-delivering the very same owned texture object must not dispose it.
    request.onLoad(first);
    expect(first.disposeCalls).toBe(0);
  });

  it('releases a result that finishes after a downgrade and disposes stale duplicates after re-upgrade', () => {
    const h = createHarness('high');
    const oldRequest = h.loader.latest(1); // variant 1 is not kept on low
    h.manager.setQuality('low');
    // The in-flight request survives the downgrade and is still tracked once.
    expect(h.loader.requestsFor(1)).toHaveLength(1);

    // It finishes while low: nothing references it, so it is released at once.
    const stale = new FakeTexture(1, 'stale');
    oldRequest.onLoad(stale);
    expect(stale.disposeCalls).toBe(1);
    expect(h.manager.loadedTextures()).toEqual([]);
    expect(h.manager.deferredCount).toBe(0);
    expect(h.manager.pendingCount).toBe(95);
    expect(h.acquired).toEqual([]);
    expect(h.released).toEqual([]);

    // Returning to high requests the now-missing variant exactly once more.
    h.manager.setQuality('high');
    expect(h.loader.requestsFor(1)).toHaveLength(2);
    expect(h.manager.pendingCount).toBe(96);
    const freshRequest = h.loader.requestsFor(1)[1];

    // A late duplicate/late result from the old request is released and
    // ignored; it neither fills the slot nor clears the new request.
    const lateDuplicate = new FakeTexture(1, 'late-duplicate');
    oldRequest.onLoad(lateDuplicate);
    expect(lateDuplicate.disposeCalls).toBe(1);
    expect(h.manager.pendingCount).toBe(96);
    expect(h.manager.loadedTextures()).toEqual([]);

    // A stale failure from the old request must not clear the new pending one.
    oldRequest.onError(new Error('stale failure'));
    expect(h.manager.pendingCount).toBe(96);

    const fresh = new FakeTexture(1, 'fresh');
    freshRequest.onLoad(fresh);
    expect(h.manager.loadedTextures()).toEqual([fresh]);
    expect(fresh.disposeCalls).toBe(0);
    expect(h.manager.pendingCount).toBe(95);
    expect(h.acquired).toEqual([fresh]);
  });
});

describe('BuildingVariantManager disposal', () => {
  it('releases active, deferred, discarded and late-arriving textures on dispose', () => {
    const h = createHarness('high');
    const early = h.loader.resolve(1); // dropped by low -> deferred
    h.manager.setQuality('low');
    expect(h.manager.deferredCount).toBe(1);
    expect(early.disposeCalls).toBe(0);

    const kept = h.loader.resolve(0); // kept texture arrives, remap + flush
    expect(early.disposeCalls).toBe(1);
    expect(kept.disposeCalls).toBe(0);
    expect(h.manager.deferredCount).toBe(0);

    // A non-kept in-flight result arriving while low is discarded immediately.
    const discardedRequest = h.loader.latest(2);
    const discarded = new FakeTexture(2, 'discarded');
    discardedRequest.onLoad(discarded);
    expect(discarded.disposeCalls).toBe(1);

    // A duplicate success for the kept slot is disposed, keeping the mapped one.
    const duplicate = new FakeTexture(0, 'duplicate');
    h.loader.requestsFor(0)[0].onLoad(duplicate);
    expect(duplicate.disposeCalls).toBe(1);
    expect(kept.disposeCalls).toBe(0);

    // Dispose while one request is still in flight.
    const lateRequest = h.loader.latest(5);
    expect(h.manager.pendingCount).toBeGreaterThan(0);
    h.manager.dispose();
    expect(kept.disposeCalls).toBe(1);
    expect(early.disposeCalls).toBe(1);
    expect(h.manager.loadedTextures()).toEqual([]);
    expect(h.manager.textureForSlot(0)).toBeNull();
    expect(h.manager.pendingCount).toBe(0);
    expect(h.manager.deferredCount).toBe(0);
    expect(h.released).toEqual([early, kept]);
    expect(h.acquired).toEqual([early, kept]);

    // A result that arrives after dispose must be released, not retained.
    const late = new FakeTexture(5, 'late');
    lateRequest.onLoad(late);
    expect(late.disposeCalls).toBe(1);
    expect(h.manager.loadedTextures()).toEqual([]);
    expect(h.acquired).toEqual([early, kept]); // late result was never adopted
    expect(h.released).toEqual([early, kept]);

    // Further quality changes and repeated dispose calls are no-ops.
    h.manager.setQuality('high');
    h.manager.dispose();
    expect(h.loader.requests).toHaveLength(96);
    expect(kept.disposeCalls).toBe(1);
    expect(early.disposeCalls).toBe(1);
  });

  it('releases deferred textures at final dispose when no kept texture ever arrives', () => {
    const h = createHarness('high');
    const dropped = h.loader.resolve(1);
    h.manager.setQuality('low');
    expect(h.manager.deferredCount).toBe(1);
    expect(dropped.disposeCalls).toBe(0);
    expect(h.materials).toEqual([dropped, dropped, dropped, dropped]);

    const lateRequest = h.loader.latest(5);
    h.manager.dispose();
    expect(dropped.disposeCalls).toBe(1);
    expect(h.manager.deferredCount).toBe(0);
    expect(h.manager.pendingCount).toBe(0);
    expect(h.released).toEqual([dropped]);
    // Materials still reference it in this fake harness because no kept texture
    // ever arrived; the world is being torn down at this point.
    expect(h.materials.every((texture) => texture === dropped)).toBe(true);

    const late = new FakeTexture(5, 'late');
    lateRequest.onLoad(late);
    expect(late.disposeCalls).toBe(1);
  });

  it('disposes every texture exactly once when a world is torn down mid-load and after a downgrade', () => {
    const h = createHarness('medium');
    const first = h.loader.resolve(0);
    const second = h.loader.resolve(4); // dropped by low
    const third = h.loader.resolve(8); // dropped by low
    expect(h.acquired).toEqual([first, second, third]);

    h.manager.setQuality('low');
    // Kept first stays active; second and third are remapped away and released.
    expect(second.disposeCalls).toBe(1);
    expect(third.disposeCalls).toBe(1);
    expect(first.disposeCalls).toBe(0);

    // A duplicate delayed result for one of the released variants after the
    // downgrade must not revive or leak it.
    const lateDuplicate = new FakeTexture(4, 'late-duplicate');
    h.loader.requestsFor(4)[0].onLoad(lateDuplicate);
    expect(lateDuplicate.disposeCalls).toBe(1);

    h.manager.dispose();
    expect(first.disposeCalls).toBe(1);
    expect(second.disposeCalls).toBe(1);
    expect(third.disposeCalls).toBe(1);
    expect(h.released).toEqual([second, third, first]);
    expect(h.acquired).toEqual([first, second, third]);
    expect(h.loader.requests).toHaveLength(24);
  });
});
