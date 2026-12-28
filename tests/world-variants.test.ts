import { describe, expect, it } from 'vitest';
import { buildingVariantIndices } from '../src/game/World';

describe('quality-aware building facade variants', () => {
  it('loads only a smaller, evenly spread subset on low and medium quality', () => {
    const low = buildingVariantIndices('low', 96);
    const medium = buildingVariantIndices('medium', 96);
    expect(low).toEqual([0, 12, 24, 36, 48, 60, 72, 84]);
    expect(medium).toHaveLength(24);
    expect(medium).toEqual(Array.from({ length: 24 }, (_, index) => index * 4));
  });

  it('keeps every distinct facade on high quality', () => {
    const high = buildingVariantIndices('high', 96);
    expect(high).toHaveLength(96);
    expect(high[0]).toBe(0);
    expect(high[95]).toBe(95);
    expect(new Set(high).size).toBe(96);
  });

  it('handles empty and small asset sets without out-of-range indices', () => {
    expect(buildingVariantIndices('low', 0)).toEqual([]);
    const lowSmall = buildingVariantIndices('low', 10);
    expect(lowSmall).toHaveLength(8);
    expect(new Set(lowSmall).size).toBe(8);
    expect(lowSmall.every((index) => index >= 0 && index < 10)).toBe(true);
    expect(buildingVariantIndices('medium', 5)).toEqual([0, 1, 2, 3, 4]);
    for (const quality of ['low', 'medium', 'high'] as const) {
      expect(buildingVariantIndices(quality, 37).every((index) => index >= 0 && index < 37)).toBe(true);
    }
  });
});
