import type { Quality } from './types';

export const BUILDING_VARIANT_COUNT = 96;

/**
 * Number of facade variants downloaded for each quality tier. Low and medium
 * cover the city with a small representative subset; high keeps all 96.
 */
export const BUILDING_VARIANT_LIMITS: Record<Quality, number> = {
  low: 8,
  medium: 24,
  high: BUILDING_VARIANT_COUNT,
};

/**
 * Pick evenly distributed facade variants for a quality tier. Low and medium
 * load a small representative subset instead of all 96 textures at startup;
 * high keeps the full distinct set. Lower tiers reuse (cycle) the loaded
 * subset across building slots.
 */
export function buildingVariantIndices(quality: Quality, count = BUILDING_VARIANT_COUNT): number[] {
  if (count <= 0) return [];
  const selected = Math.min(count, BUILDING_VARIANT_LIMITS[quality] ?? count);
  if (selected >= count) return Array.from({ length: count }, (_, index) => index);
  return Array.from({ length: selected }, (_, index) => Math.min(count - 1, Math.floor((index * count) / selected)));
}

/** Minimal texture contract so tests can use plain fakes instead of WebGL textures. */
export interface DisposableTexture {
  dispose(): void;
}

/** Callback-based texture loader; the world adapts THREE.TextureLoader to it. */
export interface BuildingVariantLoader<T extends DisposableTexture> {
  load(url: string, onLoad: (texture: T) => void, onError: (error?: unknown) => void): void;
}

export interface BuildingVariantManagerOptions<T extends DisposableTexture> {
  /** Candidate texture URLs; an index in this array is the variant index. */
  urls: readonly string[];
  /** Loader for every request; inject a fake loader in tests. */
  loader: BuildingVariantLoader<T>;
  /** Initial quality tier. Requests for that tier start immediately. */
  quality: Quality;
  /**
   * Called synchronously when the active mapping changes. The owner must remap
   * its building materials from textureForSlot()/loadedTextures() before
   * returning. Deferred textures are only released after this has run.
   */
  onChange: () => void;
  /** Called once for each accepted texture, before onChange. */
  onAcquire?: (texture: T) => void;
  /** Called after a texture is disposed so the owner can drop bookkeeping. */
  onRelease?: (texture: T) => void;
}

interface PendingRequest {
  token: symbol;
}

/**
 * Owns the building facade variant textures for a world.
 *
 * Lifecycle rules:
 * - In-flight requests survive quality changes: a rapid high -> low -> high
 *   toggle reuses the pending request instead of downloading the same URL
 *   twice. Late results are accepted only for the request still tracked for
 *   that variant.
 * - Textures removed from the active tier are deferred, not disposed, while
 *   materials may still reference them. They are released only after a kept
 *   texture has been mapped (or a texture deferred from an earlier tier is
 *   reclaimed by an upgrade).
 * - Failed loads clear their pending state immediately (no retry loop); the
 *   next setQuality() call requests the variant again if its tier needs it.
 * - dispose() releases every texture the manager still owns: active, deferred
 *   and in-flight. Results arriving afterwards are disposed on arrival.
 */
export class BuildingVariantManager<T extends DisposableTexture = DisposableTexture> {
  private readonly urls: readonly string[];
  private readonly loader: BuildingVariantLoader<T>;
  private readonly onChange: () => void;
  private readonly onAcquire?: (texture: T) => void;
  private readonly onRelease?: (texture: T) => void;
  /** Active texture per variant index; null when not loaded or released. */
  private readonly active: (T | null)[];
  /** In-flight request token per variant index, kept across quality changes. */
  private readonly pending = new Map<number, PendingRequest>();
  /** Loaded textures removed from the active mapping but possibly still on materials. */
  private readonly deferred = new Map<number, T>();
  private quality: Quality;
  private disposed = false;

  constructor(options: BuildingVariantManagerOptions<T>) {
    this.urls = options.urls;
    this.loader = options.loader;
    this.onChange = options.onChange;
    this.onAcquire = options.onAcquire;
    this.onRelease = options.onRelease;
    this.quality = options.quality;
    this.active = this.urls.map(() => null);
    this.setQuality(options.quality);
  }

  /** Active texture explicitly mapped to this variant slot, if loaded. */
  textureForSlot(slot: number): T | null {
    return this.active[slot] ?? null;
  }

  /** Active textures in index order; lower tiers cycle these across building slots. */
  loadedTextures(): T[] {
    const loaded: T[] = [];
    for (const texture of this.active) {
      if (texture) loaded.push(texture);
    }
    return loaded;
  }

  /** Number of requests currently in flight (diagnostics and tests). */
  get pendingCount(): number {
    return this.pending.size;
  }

  /** Number of loaded textures awaiting a safe release (diagnostics and tests). */
  get deferredCount(): number {
    return this.deferred.size;
  }

  setQuality(quality: Quality): void {
    if (this.disposed) return;
    this.quality = quality;
    const keep = new Set(buildingVariantIndices(quality, this.urls.length));
    let mappingChanged = false;

    // Reclaim textures that were only deferred because the previous tier could
    // not remap materials yet. When this tier needs them again there is no
    // reason to download or dispose them.
    for (const [index, texture] of Array.from(this.deferred)) {
      if (!keep.has(index)) continue;
      this.deferred.delete(index);
      const current = this.active[index];
      if (!current) {
        this.active[index] = texture;
        mappingChanged = true;
      } else if (current !== texture) {
        // An active texture already owns this slot; the deferred copy is stale.
        this.disposeTexture(texture);
      }
    }

    // Detach textures the new tier does not use. They stay alive until the
    // mapping has been refreshed because materials may still reference them.
    for (let index = 0; index < this.active.length; index += 1) {
      if (keep.has(index)) continue;
      const texture = this.active[index];
      if (!texture) continue;
      this.active[index] = null;
      const previous = this.deferred.get(index);
      if (previous && previous !== texture) this.disposeTexture(previous);
      this.deferred.set(index, texture);
      mappingChanged = true;
    }

    // Pending requests are deliberately kept so re-upgrading before they settle
    // reuses them instead of starting a duplicate download.
    if (mappingChanged) this.onChange();
    this.flushDeferred();
    this.requestMissing(keep);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    // Forget in-flight requests; any late result is disposed on arrival.
    this.pending.clear();
    const textures = new Set<T>();
    for (const texture of this.active) {
      if (texture) textures.add(texture);
    }
    this.active.fill(null);
    for (const texture of this.deferred.values()) textures.add(texture);
    this.deferred.clear();
    for (const texture of textures) this.disposeTexture(texture);
  }

  private isKept(index: number): boolean {
    return buildingVariantIndices(this.quality, this.urls.length).includes(index);
  }

  private requestMissing(keep: Set<number>): void {
    for (const index of keep) {
      if (this.active[index] || this.deferred.has(index) || this.pending.has(index)) continue;
      const url = this.urls[index];
      if (url === undefined) continue;
      const token = Symbol(`building-variant-${index}`);
      this.pending.set(index, { token });
      try {
        this.loader.load(
          url,
          (texture) => this.handleTextureLoaded(index, token, texture),
          () => this.handleLoadFailed(index, token),
        );
      } catch {
        // A loader may throw synchronously (for example an unavailable browser
        // API). Clear the pending state so a later quality change can retry.
        this.handleLoadFailed(index, token);
      }
    }
  }

  private handleTextureLoaded(index: number, token: symbol, texture: T): void {
    const pending = this.pending.get(index);
    if (pending?.token !== token) {
      // Duplicate or already-settled result. If it is a texture we already own
      // it must stay alive; otherwise it was never adopted, so release it.
      this.discardUntracked(texture);
      return;
    }
    this.pending.delete(index);
    if (this.disposed) {
      texture.dispose();
      return;
    }
    if (!this.isKept(index)) {
      // Finished loading after a downgrade. Nothing references it, so release
      // it now; an upgrade can request a fresh copy later.
      texture.dispose();
      return;
    }
    if (this.active[index] === texture) {
      // Same texture delivered twice; it is already mapped and owned.
      return;
    }
    if (this.active[index]) {
      // A duplicate success for an already-filled slot: keep the mapped texture.
      texture.dispose();
      return;
    }
    const deferred = this.deferred.get(index);
    if (deferred) {
      // A kept deferred texture should have been reclaimed by setQuality, but
      // if one remains, prefer it and discard the duplicate download.
      this.deferred.delete(index);
      this.active[index] = deferred;
      texture.dispose();
      this.onChange();
      this.flushDeferred();
      return;
    }
    this.active[index] = texture;
    this.onAcquire?.(texture);
    this.onChange();
    this.flushDeferred();
  }

  private handleLoadFailed(index: number, token: symbol): void {
    const pending = this.pending.get(index);
    if (pending?.token !== token) return;
    // Do not auto-retry here: a missing asset would retry forever. The next
    // setQuality() call requests it again if the current tier needs it.
    this.pending.delete(index);
  }

  /** Dispose a texture that is not part of the manager's active/deferred sets. */
  private discardUntracked(texture: T): void {
    if (this.active.includes(texture)) return;
    for (const deferred of this.deferred.values()) {
      if (deferred === texture) return;
    }
    texture.dispose();
  }

  private flushDeferred(): void {
    if (this.deferred.size === 0 || this.loadedTextures().length === 0) return;
    // onChange has already remapped materials to active textures, so the
    // deferred textures are no longer referenced and can be released.
    const textures = Array.from(this.deferred.values());
    this.deferred.clear();
    for (const texture of textures) this.disposeTexture(texture);
  }

  private disposeTexture(texture: T): void {
    try {
      texture.dispose();
    } finally {
      this.onRelease?.(texture);
    }
  }
}
