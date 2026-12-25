import * as THREE from 'three';

export interface CollisionBody {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
}

/** Push a car back onto the road without killing its forward momentum. */
export function resolveTrackCollision(body: CollisionBody, right: THREE.Vector3, lateral: number, limit: number): boolean {
  const absoluteLateral = Math.abs(lateral);
  if (absoluteLateral <= limit) return false;
  const side = Math.sign(lateral) || 1;
  const correction = (absoluteLateral - limit) * side;
  body.position.addScaledVector(right, -correction);
  const lateralVelocity = body.velocity.dot(right);
  if (lateralVelocity * side > 0) {
    body.velocity.addScaledVector(right, -lateralVelocity * 1.15);
  }
  // Keep most tangential speed and add a small inward escape impulse.
  body.velocity.multiplyScalar(0.94);
  body.velocity.addScaledVector(right, -side * 0.9);
  return true;
}

/** Separate overlapping cars with a small escape impulse instead of repeated heavy damping. */
export function resolveCarCollision(a: CollisionBody, b: CollisionBody): boolean {
  const delta = b.position.clone().sub(a.position);
  delta.y = 0;
  const distance = delta.length();
  if (distance >= 3) return false;
  const normal = distance < 0.0001 ? new THREE.Vector3(1, 0, 0) : delta.normalize();
  const overlap = 3 - Math.max(distance, 0.0001);
  const correction = Math.max(0, overlap - 0.12);
  a.position.addScaledVector(normal, -correction * 0.5);
  b.position.addScaledVector(normal, correction * 0.5);

  const relative = b.velocity.clone().sub(a.velocity).dot(normal);
  if (relative < 0) {
    const impulse = Math.min(8, -relative * 0.85 + 1.2);
    a.velocity.addScaledVector(normal, -impulse);
    b.velocity.addScaledVector(normal, impulse);
  }
  const escape = Math.min(2.2, overlap * 0.8);
  a.velocity.addScaledVector(normal, -escape);
  b.velocity.addScaledVector(normal, escape);
  a.velocity.multiplyScalar(0.96);
  b.velocity.multiplyScalar(0.96);
  return true;
}
