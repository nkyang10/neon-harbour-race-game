import { publicUrl } from '../baseUrl';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const CAR_MODEL_URL = publicUrl('/models/car_sports.glb');
export const SEDAN_MODEL_URL = publicUrl('/models/traffic/sedan.glb');
export const TAXI_MODEL_URL = publicUrl('/models/traffic/taxi.glb');
export const NEON_LANTERN_MODEL_URL = publicUrl('/models/city/neon_lantern.glb');
export const CAR_MODEL_LENGTH = 4.5;
export const NEON_LANTERN_MODEL_HEIGHT = 4.8;

export interface TrafficModelTemplates {
  readonly sedan: THREE.Group | null;
  readonly taxi: THREE.Group | null;
}

type ModelNormalizer = (scene: THREE.Object3D) => THREE.Group;

const templatePromises = new Map<string, Promise<THREE.Group | null>>();

function browserLoadingAvailable(): boolean {
  return typeof window !== 'undefined'
    && typeof document !== 'undefined'
    && typeof fetch !== 'undefined';
}

/**
 * The image-to-3D exports include a thin rectangular ground slab. Remove its
 * bottom triangles before measuring a model, without altering the source asset.
 * Traffic and prop exports need a slightly broader pass to catch slab side walls;
 * the player keeps the original, conservative filtering behavior.
 */
function removeGeneratedGroundSlab(mesh: THREE.Mesh, thorough = false): void {
  const geometry = mesh.geometry;
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  if (!position || !index || position.count < 3 || index.count < 3) return;

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }

  const height = maxY - minY;
  if (!Number.isFinite(height) || height <= 0) return;
  const slabThreshold = minY + height * 0.04;
  const maxAbsX = Math.max(Math.abs(minX), Math.abs(maxX));
  const maxAbsZ = Math.max(Math.abs(minZ), Math.abs(maxZ));
  const keptIndices: number[] = [];
  let removedTriangles = 0;

  for (let offset = 0; offset < index.count; offset += 3) {
    const a = index.getX(offset);
    const b = index.getX(offset + 1);
    const c = index.getX(offset + 2);
    const ax = position.getX(a);
    const ay = position.getY(a);
    const az = position.getZ(a);
    const bx = position.getX(b);
    const by = position.getY(b);
    const bz = position.getZ(b);
    const cx = position.getX(c);
    const cy = position.getY(c);
    const cz = position.getZ(c);
    const lowVertices = Number(ay < slabThreshold) + Number(by < slabThreshold) + Number(cy < slabThreshold);

    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const normalLength = Math.hypot(nx, ny, nz);
    const horizontal = normalLength > 1e-12 && Math.abs(ny) / normalLength > 0.85;
    const outerEdge = thorough
      ? Math.max(Math.abs(ax), Math.abs(bx), Math.abs(cx)) > maxAbsX * 0.7
        || Math.max(Math.abs(az), Math.abs(bz), Math.abs(cz)) > maxAbsZ * 0.4
      : Math.max(Math.abs(ax), Math.abs(bx), Math.abs(cx)) > maxAbsX * 0.8
        || Math.max(Math.abs(az), Math.abs(bz), Math.abs(cz)) > maxAbsZ * 0.5;
    const inSlab = thorough ? lowVertices > 0 : lowVertices === 3;
    if (inSlab && (horizontal || outerEdge)) {
      removedTriangles += 1;
      continue;
    }
    keptIndices.push(a, b, c);
  }

  if (removedTriangles === 0 || keptIndices.length === 0) return;
  const usedVertices = new Set(keptIndices);
  const bounds = new THREE.Box3();
  const point = new THREE.Vector3();
  for (const vertexIndex of usedVertices) {
    point.set(position.getX(vertexIndex), position.getY(vertexIndex), position.getZ(vertexIndex));
    bounds.expandByPoint(point);
  }
  if (bounds.isEmpty()) return;

  geometry.setIndex(keptIndices);
  geometry.boundingBox = bounds;
  geometry.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere());
  if (geometry.index) geometry.index.needsUpdate = true;
}

/** Supply simple UVs for optional paint/prop maps on UV-less exports. */
function ensurePlanarUVs(mesh: THREE.Mesh, vertical = false): void {
  const geometry = mesh.geometry;
  if (geometry.getAttribute('uv')) return;
  const position = geometry.getAttribute('position');
  if (!position) return;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bounds = geometry.boundingBox;
  if (!bounds || bounds.isEmpty()) return;
  const size = bounds.getSize(new THREE.Vector3());
  const vSize = vertical ? size.y : size.z;
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i += 1) {
    uv[i * 2] = size.x > 0 ? (position.getX(i) - bounds.min.x) / size.x : 0;
    uv[i * 2 + 1] = vSize > 0
      ? ((vertical ? position.getY(i) : position.getZ(i)) - (vertical ? bounds.min.y : bounds.min.z)) / vSize
      : 0;
  }
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
}

function prepareMeshes(scene: THREE.Object3D, thorough: boolean, verticalUVs: boolean): void {
  let meshCount = 0;
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      removeGeneratedGroundSlab(object, thorough);
      ensurePlanarUVs(object, verticalUVs);
      if (!object.geometry.getAttribute('normal')) object.geometry.computeVertexNormals();
      meshCount += 1;
    }
  });
  if (meshCount === 0) throw new Error('The GLB contains no meshes');
}

function normalizeCarModel(
  scene: THREE.Object3D,
  length = CAR_MODEL_LENGTH,
  thorough = false,
): THREE.Group {
  prepareMeshes(scene, thorough, false);

  // The generated cars are Y-up with their length on X and front toward -X.
  // Rotating +90 degrees around Y maps that front to the game's +Z direction.
  const oriented = new THREE.Group();
  oriented.name = 'normalized-car-model';
  oriented.add(scene);
  oriented.rotation.y = Math.PI / 2;
  oriented.updateMatrixWorld(true);

  const bounds = new THREE.Box3().setFromObject(oriented);
  if (bounds.isEmpty()) throw new Error('The car GLB has empty bounds');
  const size = bounds.getSize(new THREE.Vector3());
  if (size.z <= 0 || !Number.isFinite(size.z)) throw new Error('The car GLB has no usable length');
  const scale = length / size.z;
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('The car GLB has an invalid scale');
  const center = bounds.getCenter(new THREE.Vector3());

  oriented.scale.setScalar(scale);
  oriented.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
  oriented.updateMatrixWorld(true);
  oriented.userData.normalizedCar = {
    forward: '+Z',
    sourceFront: '-X',
    length,
    scale,
  };
  return oriented;
}

function normalizeLanternModel(scene: THREE.Object3D): THREE.Group {
  prepareMeshes(scene, true, true);
  const normalized = new THREE.Group();
  normalized.name = 'normalized-neon-lantern';
  normalized.add(scene);
  normalized.updateMatrixWorld(true);

  const bounds = new THREE.Box3().setFromObject(normalized);
  if (bounds.isEmpty()) throw new Error('The lantern GLB has empty bounds');
  const size = bounds.getSize(new THREE.Vector3());
  if (size.y <= 0 || !Number.isFinite(size.y)) throw new Error('The lantern GLB has no usable height');
  const scale = NEON_LANTERN_MODEL_HEIGHT / size.y;
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('The lantern GLB has an invalid scale');
  const center = bounds.getCenter(new THREE.Vector3());
  normalized.scale.setScalar(scale);
  normalized.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
  normalized.updateMatrixWorld(true);
  normalized.userData.normalizedProp = {
    up: '+Y',
    height: NEON_LANTERN_MODEL_HEIGHT,
    scale,
  };
  return normalized;
}

/** Load each GLB once and share its normalized geometry template. */
function loadTemplate(url: string, normalize: ModelNormalizer): Promise<THREE.Group | null> {
  // Vitest and other Node consumers must never start browser asset loading.
  if (!browserLoadingAvailable()) return Promise.resolve(null);
  const cached = templatePromises.get(url);
  if (cached) return cached;
  const promise = Promise.resolve()
    .then(() => new GLTFLoader().loadAsync(url))
    .then((gltf) => normalize(gltf.scene))
    .catch(() => null);
  templatePromises.set(url, promise);
  return promise;
}

/** Load and normalize the existing player GLB once. */
export function loadCarModelTemplate(): Promise<THREE.Group | null> {
  return loadTemplate(CAR_MODEL_URL, (scene) => normalizeCarModel(scene));
}

/** Load sedan and taxi once; either failed asset independently keeps its fallback. */
export function loadTrafficModelTemplates(): Promise<TrafficModelTemplates> {
  if (!browserLoadingAvailable()) return Promise.resolve({ sedan: null, taxi: null });
  return Promise.all([
    loadTemplate(SEDAN_MODEL_URL, (scene) => normalizeCarModel(scene, CAR_MODEL_LENGTH, true)),
    loadTemplate(TAXI_MODEL_URL, (scene) => normalizeCarModel(scene, CAR_MODEL_LENGTH, true)),
  ]).then(([sedan, taxi]) => ({ sedan, taxi }));
}

/** Load the optional city prop once; callers can use a procedural fallback. */
export function loadNeonLanternTemplate(): Promise<THREE.Group | null> {
  return loadTemplate(NEON_LANTERN_MODEL_URL, normalizeLanternModel);
}
