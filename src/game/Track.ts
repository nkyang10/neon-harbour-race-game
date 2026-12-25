import * as THREE from 'three';
import type { RouteId } from './types';

export const ROAD_WIDTH = 16;
export const SIDEWALK_WIDTH = 3.2;
export const CHECKPOINT_COUNT = 6;
export const ROUTE_SCALE = 1.45;

export const ROUTE_OPTIONS: readonly { id: RouteId; label: string; description: string }[] = [
  { id: 'harbour', label: 'HARBOUR LOOP', description: 'Waterfront sweep and long straights' },
  { id: 'causeway', label: 'CAUSEWAY RUN', description: 'Fast bends and a technical return' },
  { id: 'central', label: 'CENTRAL CROSS', description: 'Dense city corners and technical sectors' },
];

const ROUTE_POINTS: Record<RouteId, readonly (readonly [number, number])[]> = {
  harbour: [
    [0, 0], [100, -20], [180, -90], [190, -190], [130, -260], [30, -280],
    [-70, -250], [-140, -180], [-160, -80], [-120, 10], [-50, 45],
  ],
  causeway: [
    [0, 0], [120, 10], [220, -45], [235, -145], [180, -235], [75, -265],
    [-35, -235], [-120, -165], [-145, -65], [-95, 35], [-35, 65],
  ],
  central: [
    [0, 0], [75, 35], [155, 15], [205, -65], [170, -155], [85, -195],
    [0, -165], [-75, -105], [-115, -15], [-75, 65], [-25, 80],
  ],
};

export interface TrackSample {
  point: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  progress: number;
}

export interface TrackProjection {
  index: number;
  point: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  lateral: number;
  progress: number;
  distance: number;
}

/**
 * A closed, arc-length parameterised street circuit. All gameplay is expressed
 * in metres; the track's y coordinate is kept at road level.
 */
export class RaceTrack {
  readonly curve: THREE.CatmullRomCurve3;
  readonly samples: TrackSample[];
  readonly length: number;
  readonly sampleCount = 512;
  readonly route: RouteId;

  constructor(route: RouteId = 'harbour') {
    this.route = route;
    const points = ROUTE_POINTS[route].map(([x, z]) => new THREE.Vector3(x * ROUTE_SCALE, 0, z * ROUTE_SCALE));

    this.curve = new THREE.CatmullRomCurve3(points, true, 'catmullrom', 0.35);
    this.length = this.curve.getLength();
    this.samples = Array.from({ length: this.sampleCount }, (_, index) => {
      const progress = index / this.sampleCount;
      const point = this.curve.getPointAt(progress);
      const tangent = this.curve.getTangentAt(progress).normalize();
      const right = new THREE.Vector3(tangent.z, 0, -tangent.x).normalize();
      return { point, tangent, right, progress };
    });
  }

  /**
   * Project onto the closest segment of the closed centreline polyline.
   * Clamping each segment's interpolation parameter handles points beyond its
   * endpoints, while the final segment wraps back to sample zero.
   */
  nearest(position: THREE.Vector3): TrackProjection {
    let bestIndex = 0;
    let bestT = 0;
    let bestX = this.samples[0].point.x;
    let bestZ = this.samples[0].point.z;
    let bestDistanceSquared = Number.POSITIVE_INFINITY;

    for (let index = 0; index < this.samples.length; index += 1) {
      const nextIndex = (index + 1) % this.samples.length;
      const start = this.samples[index].point;
      const end = this.samples[nextIndex].point;
      const segmentX = end.x - start.x;
      const segmentZ = end.z - start.z;
      const segmentLengthSquared = segmentX * segmentX + segmentZ * segmentZ;
      const t = segmentLengthSquared > 0
        ? THREE.MathUtils.clamp(
          ((position.x - start.x) * segmentX + (position.z - start.z) * segmentZ) / segmentLengthSquared,
          0,
          1,
        )
        : 0;
      const closestX = start.x + segmentX * t;
      const closestZ = start.z + segmentZ * t;
      const dx = position.x - closestX;
      const dz = position.z - closestZ;
      const distanceSquared = dx * dx + dz * dz;
      if (distanceSquared < bestDistanceSquared) {
        bestDistanceSquared = distanceSquared;
        bestIndex = index;
        bestT = t;
        bestX = closestX;
        bestZ = closestZ;
      }
    }

    const nextIndex = (bestIndex + 1) % this.samples.length;
    const tangent = this.samples[bestIndex].tangent.clone()
      .lerp(this.samples[nextIndex].tangent, bestT)
      .normalize();
    const right = new THREE.Vector3(tangent.z, 0, -tangent.x).normalize();
    const point = new THREE.Vector3(bestX, 0, bestZ);
    const progress = ((bestIndex + bestT) / this.samples.length) % 1;
    const dx = position.x - bestX;
    const dz = position.z - bestZ;
    return {
      index: bestIndex,
      point,
      tangent,
      right,
      lateral: dx * right.x + dz * right.z,
      progress,
      distance: Math.sqrt(bestDistanceSquared),
    };
  }

  pointAt(progress: number, lateral = 0): THREE.Vector3 {
    const wrapped = ((progress % 1) + 1) % 1;
    const point = this.curve.getPointAt(wrapped);
    const tangent = this.curve.getTangentAt(wrapped).normalize();
    const right = new THREE.Vector3(tangent.z, 0, -tangent.x).normalize();
    return point.addScaledVector(right, lateral);
  }

  tangentAt(progress: number): THREE.Vector3 {
    const wrapped = ((progress % 1) + 1) % 1;
    return this.curve.getTangentAt(wrapped).normalize();
  }

  rightAt(progress: number): THREE.Vector3 {
    const tangent = this.tangentAt(progress);
    return new THREE.Vector3(tangent.z, 0, -tangent.x).normalize();
  }

  headingAt(progress: number): number {
    const tangent = this.tangentAt(progress);
    return Math.atan2(tangent.x, tangent.z);
  }
}
