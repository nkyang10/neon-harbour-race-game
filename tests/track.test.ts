import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CHECKPOINT_COUNT, RaceTrack, ROUTE_OPTIONS, ROAD_WIDTH } from '../src/game/Track';

describe('RaceTrack', () => {
  const track = new RaceTrack();

  it('creates a closed, finite circuit with checkpoints', () => {
    expect(track.samples).toHaveLength(track.sampleCount);
    expect(track.length).toBeGreaterThan(500);
    expect(CHECKPOINT_COUNT).toBe(6);
    expect(ROAD_WIDTH).toBeGreaterThan(0);
    const start = track.pointAt(0);
    const end = track.pointAt(1);
    expect(start.distanceTo(end)).toBeLessThan(0.001);
    for (const sample of track.samples) {
      expect(Number.isFinite(sample.point.x)).toBe(true);
      expect(Number.isFinite(sample.point.z)).toBe(true);
    }
  });

  it('projects a point onto the nearest centreline sample', () => {
    const point = track.pointAt(0.37, 2);
    const projection = track.nearest(point);
    expect(projection.progress).toBeCloseTo(0.37, 1);
    expect(projection.distance).toBeLessThan(2);
    expect(projection.lateral).toBeGreaterThan(0);
  });

  it('wraps progress and lateral offsets safely', () => {
    const wrapped = track.pointAt(-0.25, 0);
    const expected = track.pointAt(0.75, 0);
    expect(wrapped.distanceTo(expected)).toBeLessThan(0.001);
    const tangent = track.tangentAt(0.2);
    expect(tangent.length()).toBeCloseTo(1, 5);
    expect(tangent).toBeInstanceOf(THREE.Vector3);
  });

  it('provides distinct selectable circuits', () => {
    const tracks = ROUTE_OPTIONS.map((option) => new RaceTrack(option.id));
    expect(new Set(tracks.map((track) => track.length.toFixed(2))).size).toBe(ROUTE_OPTIONS.length);
    for (const track of tracks) {
      expect(track.length).toBeGreaterThan(1200);
      expect(track.pointAt(0).distanceTo(track.pointAt(1))).toBeLessThan(0.001);
      expect(track.samples.every((sample) => Number.isFinite(sample.point.x) && Number.isFinite(sample.point.z))).toBe(true);
    }
    expect(tracks[0].pointAt(0.2).distanceTo(tracks[1].pointAt(0.2))).toBeGreaterThan(10);
  });
});
