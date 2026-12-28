import { publicUrl } from '../baseUrl';
import * as THREE from 'three';
import type { CarSpec } from './Cars';

export interface CarControls {
  throttle: number;
  brake: number;
  steer: number;
  drift: boolean;
  nitro: boolean;
}

export interface CarTelemetry {
  forwardSpeed: number;
  lateralSpeed: number;
  speed: number;
  drifting: boolean;
}

type PaintTextureListener = (texture: THREE.Texture) => void;

let sharedPaintTexture: THREE.Texture | null = null;
let sharedPaintLoaded = false;
let sharedPaintFailed = false;
const paintTextureListeners = new Set<PaintTextureListener>();
let sharedGlowTexture: THREE.DataTexture | null = null;

/** A soft radial alpha mask keeps the underglow from looking like a solid tile. */
function getGlowTexture(): THREE.DataTexture {
  if (sharedGlowTexture) return sharedGlowTexture;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = ((x + 0.5) / size) * 2 - 1;
      const dy = ((y + 0.5) / size) * 2 - 1;
      const distance = Math.min(1, Math.hypot(dx, dy));
      const alpha = Math.round(255 * (1 - distance) ** 2);
      const offset = (y * size + x) * 4;
      data[offset] = 255;
      data[offset + 1] = 255;
      data[offset + 2] = 255;
      data[offset + 3] = alpha;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  sharedGlowTexture = texture;
  return texture;
}

/** Load the realistic flake/roughness map once and share it across all cars. */
function useRealisticPaint(listener: PaintTextureListener): void {
  if (typeof document === 'undefined') return;
  if (sharedPaintLoaded && sharedPaintTexture) {
    listener(sharedPaintTexture);
    return;
  }
  if (sharedPaintFailed) return;
  paintTextureListeners.add(listener);
  if (sharedPaintTexture) return;

  sharedPaintTexture = new THREE.TextureLoader().load(
    publicUrl('/assets/realistic/car/dark_metallic_car_paint_seamless.png'),
    (texture) => {
      texture.colorSpace = THREE.NoColorSpace;
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.repeat.set(2, 2);
      sharedPaintLoaded = true;
      const listeners = [...paintTextureListeners];
      paintTextureListeners.clear();
      listeners.forEach((notify) => notify(texture));
    },
    undefined,
    () => {
      // Solid colored paint remains active when the optional texture is absent.
      sharedPaintFailed = true;
      sharedPaintTexture = null;
      paintTextureListeners.clear();
    },
  );
}

function createPaintMaterial(color: number, player: boolean): THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial {
  const paint = player
    ? new THREE.MeshPhysicalMaterial({
      color,
      metalness: 0.78,
      roughness: 0.32,
      clearcoat: 0.65,
      clearcoatRoughness: 0.22,
    })
    : new THREE.MeshStandardMaterial({
      color,
      metalness: 0.72,
      roughness: 0.3,
    });
  useRealisticPaint((texture) => {
    paint.roughnessMap = texture;
    paint.roughness = 0.42;
    paint.envMapIntensity = 1.25;
    paint.needsUpdate = true;
  });
  return paint;
}

/** Procedural sports car with a small, arcade-oriented velocity model. */
export class RaceCar {
  readonly group = new THREE.Group();
  readonly velocity = new THREE.Vector3();
  readonly visual = new THREE.Group();
  heading = 0;
  boosting = false;

  private readonly frontWheels: THREE.Group[] = [];
  private readonly wheels: THREE.Group[] = [];
  private readonly proceduralBody = new THREE.Group();
  private color: number;
  private readonly player: boolean;
  private model: THREE.Object3D | null = null;
  private modelMaterial: THREE.Material | null = null;
  private readonly paintMaterials = new Set<THREE.Material>();
  private readonly ownedMaterials = new Set<THREE.Material>();
  private readonly ownedGeometries = new Set<THREE.BufferGeometry>();
  private underglowMaterial: THREE.MeshBasicMaterial | null = null;
  private engineForce = 23;
  private boostForce = 39;
  private maxForward = 52;
  private turnRate = 1.5;
  private grip = 7.8;
  private wheelSpin = 0;
  private bodyRoll = 0;

  constructor(color: number, player = false) {
    this.color = color;
    this.player = player;
    this.group.name = player ? 'player-car' : 'race-car';
    this.group.add(this.visual);
    this.visual.add(this.proceduralBody);

    const paint = this.ownMaterial(createPaintMaterial(color, player));
    this.paintMaterials.add(paint);
    const dark = this.ownMaterial(new THREE.MeshStandardMaterial({
      color: 0x11151e,
      metalness: 0.45,
      roughness: 0.42,
    }));
    const glass = this.ownMaterial(new THREE.MeshStandardMaterial({
      color: 0x172b3d,
      metalness: 0.65,
      roughness: 0.18,
      emissive: 0x07121e,
      emissiveIntensity: 0.5,
    }));
    const rubber = this.ownMaterial(new THREE.MeshStandardMaterial({ color: 0x090b10, roughness: 0.9 }));
    const rim = this.ownMaterial(new THREE.MeshStandardMaterial({ color: 0x9ba9b8, metalness: 0.9, roughness: 0.2 }));
    const headlight = this.ownMaterial(new THREE.MeshStandardMaterial({
      color: 0xe4f7ff,
      emissive: 0xb9eaff,
      emissiveIntensity: 4,
      roughness: 0.2,
    }));
    const taillight = this.ownMaterial(new THREE.MeshStandardMaterial({
      color: 0xff315c,
      emissive: 0xff123f,
      emissiveIntensity: 3,
      roughness: 0.25,
    }));

    const addBox = (
      width: number,
      height: number,
      depth: number,
      material: THREE.Material,
      x: number,
      y: number,
      z: number,
      parent: THREE.Object3D = this.proceduralBody,
    ): THREE.Mesh => {
      const mesh = new THREE.Mesh(this.ownGeometry(new THREE.BoxGeometry(width, height, depth)), material);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };

    addBox(2.15, 0.48, 4.5, paint, 0, 0.64, 0);
    addBox(2.28, 0.16, 4.15, dark, 0, 0.38, 0);
    addBox(1.72, 0.58, 1.9, glass, 0, 1.08, -0.28);
    addBox(1.58, 0.12, 1.45, paint, 0, 1.42, -0.35);
    addBox(1.95, 0.12, 1.25, paint, 0, 0.91, 1.45);
    addBox(2.18, 0.18, 0.22, dark, 0, 0.48, 2.22);
    addBox(2.18, 0.18, 0.22, dark, 0, 0.48, -2.22);
    addBox(1.85, 0.1, 0.42, dark, 0, 1.02, -2.05);
    addBox(0.12, 0.42, 0.12, dark, -0.72, 0.82, -2.02);
    addBox(0.12, 0.42, 0.12, dark, 0.72, 0.82, -2.02);

    // A subtle underglow and contact shadow make the cars readable at night.
    const underglowMaterial = this.ownMaterial(new THREE.MeshBasicMaterial({
      color,
      map: getGlowTexture(),
      transparent: true,
      opacity: player ? 0.2 : 0.1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    this.underglowMaterial = underglowMaterial;
    const glow = new THREE.Mesh(
      this.ownGeometry(new THREE.PlaneGeometry(2.7, 5.1)),
      underglowMaterial,
    );
    glow.name = 'car-underglow';
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.09;
    this.visual.add(glow);

    const shadow = new THREE.Mesh(
      this.ownGeometry(new THREE.CircleGeometry(1.45, 24)),
      this.ownMaterial(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false })),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.set(1, 1.55, 1);
    shadow.position.y = 0.07;
    this.group.add(shadow);

    for (const x of [-1.12, 1.12]) {
      for (const z of [-1.42, 1.42]) {
        const pivot = new THREE.Group();
        pivot.position.set(x, 0.46, z);
        const tyre = new THREE.Mesh(this.ownGeometry(new THREE.CylinderGeometry(0.43, 0.43, 0.3, 18)), rubber);
        tyre.rotation.z = Math.PI / 2;
        pivot.add(tyre);
        const wheelRim = new THREE.Mesh(this.ownGeometry(new THREE.CylinderGeometry(0.23, 0.23, 0.315, 12)), rim);
        wheelRim.rotation.z = Math.PI / 2;
        pivot.add(wheelRim);
        this.visual.add(pivot);
        this.wheels.push(pivot);
        if (z > 0) this.frontWheels.push(pivot);
      }
    }

    for (const x of [-0.68, 0.68]) {
      addBox(0.5, 0.18, 0.09, headlight, x, 0.76, 2.29, this.visual);
      addBox(0.48, 0.16, 0.09, taillight, x, 0.76, -2.29, this.visual);
    }

    if (player) {
      const headlamp = new THREE.SpotLight(0xc4eaff, 38, 58, Math.PI / 5, 0.55, 1.4);
      headlamp.position.set(0, 1.1, 2.1);
      const target = new THREE.Object3D();
      target.position.set(0, 0, 20);
      this.group.add(target);
      headlamp.target = target;
      this.group.add(headlamp);
    }
  }

  /** Apply a selectable car's paint and handling specification. */
  setSpec(spec: CarSpec): void {
    this.color = spec.color;
    this.engineForce = spec.acceleration;
    this.boostForce = spec.acceleration * 1.7;
    this.maxForward = spec.topSpeed;
    this.turnRate = spec.handling;
    this.grip = spec.grip;
    for (const material of this.paintMaterials) {
      if (material instanceof THREE.MeshStandardMaterial) {
        material.color.setHex(spec.color);
        material.needsUpdate = true;
      }
    }
    this.underglowMaterial?.color.setHex(spec.color);
  }

  private ownMaterial<T extends THREE.Material>(material: T): T {
    this.ownedMaterials.add(material);
    return material;
  }

  private ownGeometry<T extends THREE.BufferGeometry>(geometry: T): T {
    this.ownedGeometries.add(geometry);
    return geometry;
  }

  /**
   * Release per-car GPU resources. Template geometries cloned from cached GLB
   * models are shared with the template and intentionally stay alive.
   */
  dispose(): void {
    for (const material of this.ownedMaterials) material.dispose();
    this.ownedMaterials.clear();
    this.paintMaterials.clear();
    this.modelMaterial = null;
    this.underglowMaterial = null;
    for (const geometry of this.ownedGeometries) geometry.dispose();
    this.ownedGeometries.clear();
  }

  /** Replace only the visual body; physics and the procedural fallback remain intact. */
  setModel(template: THREE.Object3D | null): void {
    if (!template) {
      if (this.model) this.visual.remove(this.model);
      this.model = null;
      if (this.modelMaterial) {
        this.paintMaterials.delete(this.modelMaterial);
        this.ownedMaterials.delete(this.modelMaterial);
        this.modelMaterial.dispose();
        this.modelMaterial = null;
      }
      this.proceduralBody.visible = true;
      for (const wheel of this.wheels) wheel.visible = true;
      return;
    }
    if (this.model) return;
    let model: THREE.Object3D;
    try {
      model = template.clone(true);
    } catch {
      return;
    }
    const meshes: THREE.Mesh[] = [];
    model.traverse((object) => {
      if (object instanceof THREE.Mesh) meshes.push(object);
    });
    if (meshes.length === 0) return;

    // The source GLB has no materials or UVs; the loader supplies planar UVs.
    // Use the same paint treatment as the procedural car, with shared geometry.
    const paint = this.ownMaterial(createPaintMaterial(this.color, this.player));
    this.paintMaterials.add(paint);
    this.modelMaterial = paint;
    for (const mesh of meshes) {
      mesh.material = paint;
    }

    this.proceduralBody.visible = false;
    // This export is one baked mesh, including its wheels. Avoid duplicate
    // procedural wheels; the existing pivots remain available for fallback.
    for (const wheel of this.wheels) wheel.visible = false;
    this.model = model;
    this.visual.add(model);
  }

  setTransform(position: THREE.Vector3, heading: number): void {
    this.group.position.copy(position);
    this.group.position.y = 0.02;
    this.heading = heading;
    this.group.rotation.set(0, heading, 0);
    this.velocity.set(0, 0, 0);
    this.boosting = false;
    this.wheelSpin = 0;
    this.bodyRoll = 0;
    this.visual.rotation.set(0, 0, 0);
  }

  update(dt: number, controls: CarControls): CarTelemetry {
    const step = Math.min(Math.max(dt, 0), 0.05);
    if (step === 0) return this.telemetry(controls);

    let forward = new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
    let right = new THREE.Vector3(Math.cos(this.heading), 0, -Math.sin(this.heading));
    const initialForwardSpeed = this.velocity.dot(forward);
    const lowSpeedSteer = Math.abs(controls.steer) > 0 && (controls.throttle > 0 || controls.brake > 0) ? 0.12 : 0;
    const speedFactor = THREE.MathUtils.clamp(Math.abs(initialForwardSpeed) / 5 + lowSpeedSteer, 0, 1);
    const direction = initialForwardSpeed < -0.5 ? -1 : 1;
    const turnRate = controls.drift ? this.turnRate * 1.37 : this.turnRate;
    this.heading += controls.steer * turnRate * speedFactor * direction * step;
    this.heading = THREE.MathUtils.euclideanModulo(this.heading + Math.PI, Math.PI * 2) - Math.PI;

    forward = new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
    right = new THREE.Vector3(Math.cos(this.heading), 0, -Math.sin(this.heading));

    const throttle = THREE.MathUtils.clamp(controls.throttle, 0, 1);
    const brake = THREE.MathUtils.clamp(controls.brake, 0, 1);
    const forwardSpeed = this.velocity.dot(forward);

    if (throttle > 0) {
      const engine = this.boosting ? this.boostForce : this.engineForce;
      const lowSpeedBoost = forwardSpeed < 0 ? 1.45 : 1;
      this.velocity.addScaledVector(forward, engine * throttle * lowSpeedBoost * step);
    }

    if (brake > 0) {
      const brakeForce = forwardSpeed > 0.5 ? 35 : 12;
      this.velocity.addScaledVector(forward, -brakeForce * brake * step);
    }

    // Rolling resistance and aerodynamic drag keep top speeds bounded without
    // making low-speed manoeuvring feel sluggish.
    const drag = throttle > 0 ? 0.12 : 0.48;
    this.velocity.multiplyScalar(Math.exp(-drag * step));
    const maxForward = this.boosting ? this.maxForward * 1.38 : this.maxForward;
    const currentForward = this.velocity.dot(forward);
    if (currentForward > maxForward) {
      this.velocity.addScaledVector(forward, maxForward - currentForward);
    } else if (currentForward < -14) {
      this.velocity.addScaledVector(forward, -14 - currentForward);
    }

    // Lateral velocity decays at different rates: gripping tyres vs a drift.
    const lateralSpeed = this.velocity.dot(right);
    const grip = controls.drift ? 1.35 : this.grip;
    this.velocity.addScaledVector(right, -lateralSpeed * (1 - Math.exp(-grip * step)));

    if (this.velocity.length() > maxForward) {
      this.velocity.setLength(maxForward);
    }

    this.group.position.addScaledVector(this.velocity, step);
    this.group.position.y = 0.02;
    this.group.rotation.y = this.heading;

    this.wheelSpin += forwardSpeed * step / 0.43;
    for (const wheel of this.wheels) wheel.rotation.x = this.wheelSpin;
    for (const wheel of this.frontWheels) wheel.rotation.y = controls.steer * 0.34;

    const targetRoll = THREE.MathUtils.clamp(-controls.steer * speedFactor * 0.09 - lateralSpeed * 0.004, -0.16, 0.16);
    this.bodyRoll = THREE.MathUtils.lerp(this.bodyRoll, targetRoll, 1 - Math.exp(-8 * step));
    this.visual.rotation.z = this.bodyRoll;
    this.visual.rotation.x = THREE.MathUtils.lerp(this.visual.rotation.x, -throttle * 0.018 + brake * 0.025, 0.15);

    return this.telemetry(controls);
  }

  private telemetry(controls: CarControls): CarTelemetry {
    const forward = new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
    const right = new THREE.Vector3(Math.cos(this.heading), 0, -Math.sin(this.heading));
    const forwardSpeed = this.velocity.dot(forward);
    const lateralSpeed = this.velocity.dot(right);
    return {
      forwardSpeed,
      lateralSpeed,
      speed: this.velocity.length(),
      drifting: controls.drift && Math.abs(lateralSpeed) > 2.2 && this.velocity.length() > 8,
    };
  }
}
