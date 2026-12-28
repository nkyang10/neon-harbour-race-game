import { publicUrl } from '../baseUrl';
import * as THREE from 'three';
import type { Quality, RouteId, TimeOfDay } from './types';
import { CHECKPOINT_COUNT, RaceTrack, ROAD_WIDTH, SIDEWALK_WIDTH } from './Track';
import { ARMCO_BLACK, MACAU_BARRIER_COLOR_RED, MACAU_BARRIER_COLOR_WHITE, macauBarrierColor } from './barriers';

const MAX_RAIN_DROPS = 700;
const TEXTURE_ANISOTROPY = 4;
const GENERATED_FACADE_REPEAT_X = 2;
const GENERATED_FACADE_REPEAT_Y = 3;
const BUILDING_VARIANT_COUNT = 96;
const BUILDING_VARIANT_LIMITS: Record<Quality, number> = {
  low: 8,
  medium: 24,
  high: BUILDING_VARIANT_COUNT,
};
const BUILDING_VARIANT_WORLD_REPEAT_X = 1;
const BUILDING_VARIANT_WORLD_REPEAT_Y = 1;
const CITY_ASSETS = {
  sky: publicUrl('/assets/realistic/city/hong_kong_night_skyline_panorama.png'),
  road: publicUrl('/assets/realistic/city/wet_asphalt_seamless.png'),
  facadeVariants: [
    publicUrl('/assets/realistic/city/hong_kong_facade_01_seamless.png'),
    publicUrl('/assets/realistic/city/hong_kong_facade_02_seamless.png'),
    publicUrl('/assets/realistic/city/hong_kong_facade_03_seamless.png'),
  ] as const,
  facadeRoughnessVariants: [
    publicUrl('/assets/realistic/city/hong_kong_facade_01_roughness.png'),
    publicUrl('/assets/realistic/city/hong_kong_facade_02_roughness.png'),
    publicUrl('/assets/realistic/city/hong_kong_facade_03_roughness.png'),
  ] as const,
  facadeBumpVariants: [
    publicUrl('/assets/realistic/city/hong_kong_facade_01_bump.png'),
    publicUrl('/assets/realistic/city/hong_kong_facade_02_bump.png'),
    publicUrl('/assets/realistic/city/hong_kong_facade_03_bump.png'),
  ] as const,
  facade: publicUrl('/assets/realistic/city/neon_building_facade_seamless.png'),
  buildingVariants: Array.from(
    { length: BUILDING_VARIANT_COUNT },
    (_, index) => publicUrl(`/assets/realistic/city/variants/building_variant_${String(index).padStart(2, '0')}.png`),
  ),
  originalRoad: publicUrl('/assets/dark_asphalt_seamless.png'),
  originalFacade: publicUrl('/assets/neon_building_facade.png'),
  scenery: {
    peakTower: publicUrl('/assets/scenery/peak_tower.png'),
    hkcec: publicUrl('/assets/scenery/hkcec_waterfront.png'),
    macauTower: publicUrl('/assets/scenery/macau_tower.png'),
    waterfront: publicUrl('/assets/scenery/tsimshatsui_pier.png'),
  },
} as const;

/**
 * Pick evenly distributed facade variants for a quality tier. Low and medium
 * load a small representative subset instead of all 96 512px textures at
 * startup; high keeps the full distinct set.
 */
export function buildingVariantIndices(quality: Quality, count = BUILDING_VARIANT_COUNT): number[] {
  if (count <= 0) return [];
  const selected = Math.min(count, BUILDING_VARIANT_LIMITS[quality] ?? count);
  if (selected >= count) return Array.from({ length: count }, (_, index) => index);
  return Array.from({ length: selected }, (_, index) => Math.min(count - 1, Math.floor((index * count) / selected)));
}

interface BuildingPlacement {
  position: THREE.Vector3;
  right: THREE.Vector3;
  heading: number;
  depth: number;
  frontage: number;
  height: number;
  side: number;
  slot: number;
}

function seededRandom(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function canvasTexture(
  width: number,
  height: number,
  draw: (context: CanvasRenderingContext2D) => void,
  colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to create a procedural texture');
  draw(context);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = colorSpace;
  return texture;
}

function configureColorTexture(texture: THREE.Texture, repeatX = 1, repeatY = 1): void {
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = TEXTURE_ANISOTROPY;
  texture.needsUpdate = true;
}

function configureDataTexture(texture: THREE.Texture, repeatX = 1, repeatY = 1): void {
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = TEXTURE_ANISOTROPY;
  texture.needsUpdate = true;
}

function makeAsphaltTexture(): THREE.CanvasTexture {
  const random = seededRandom(41);
  const texture = canvasTexture(128, 128, (context) => {
    context.fillStyle = '#171b25';
    context.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 1500; i += 1) {
      const shade = Math.floor(20 + random() * 28);
      context.fillStyle = `rgb(${shade},${shade + 2},${shade + 7})`;
      const size = random() > 0.92 ? 2 : 1;
      context.fillRect(random() * 128, random() * 128, size, size);
    }
  });
  configureColorTexture(texture, 3, 55);
  return texture;
}

function makeFacadeTexture(seed: number): THREE.CanvasTexture {
  const random = seededRandom(seed);
  const texture = canvasTexture(256, 512, (context) => {
    context.fillStyle = '#111522';
    context.fillRect(0, 0, 256, 512);
    context.fillStyle = '#1c2332';
    for (let x = 0; x < 256; x += 32) context.fillRect(x, 0, 3, 512);
    for (let y = 0; y < 512; y += 42) context.fillRect(0, y, 256, 3);
    const windowColors = ['#ffd58a', '#8de7ff', '#ff8fc7', '#b7c9ff', '#29384e'];
    for (let row = 0; row < 12; row += 1) {
      for (let column = 0; column < 7; column += 1) {
        const lit = random() > 0.42;
        context.fillStyle = lit ? windowColors[Math.floor(random() * windowColors.length)] : '#101827';
        context.globalAlpha = lit ? 0.45 + random() * 0.5 : 0.8;
        context.fillRect(column * 36 + 7, row * 42 + 9, 22, 23);
        context.globalAlpha = 1;
      }
    }
    context.fillStyle = '#26334a';
    context.fillRect(0, 498, 256, 14);
  });
  configureColorTexture(texture);
  return texture;
}

function makeWetnessTexture(): THREE.CanvasTexture {
  const random = seededRandom(73);
  const texture = canvasTexture(128, 128, (context) => {
    const image = context.createImageData(128, 128);
    for (let index = 0; index < image.data.length; index += 4) {
      // Roughness is data, not color: keep this map linear and grayscale.
      const value = Math.floor(120 + random() * 100);
      image.data[index] = value;
      image.data[index + 1] = value;
      image.data[index + 2] = value;
      image.data[index + 3] = 255;
    }
    context.putImageData(image, 0, 0);
  }, THREE.NoColorSpace);
  configureDataTexture(texture, 3, 55);
  return texture;
}

function makeSignTexture(text: string, color: string, vertical = false): THREE.CanvasTexture {
  return canvasTexture(vertical ? 160 : 320, vertical ? 320 : 160, (context) => {
    context.fillStyle = '#080b17';
    context.fillRect(0, 0, context.canvas.width, context.canvas.height);
    context.strokeStyle = color;
    context.lineWidth = 7;
    context.shadowColor = color;
    context.shadowBlur = 20;
    context.strokeRect(9, 9, context.canvas.width - 18, context.canvas.height - 18);
    context.fillStyle = color;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.shadowBlur = 24;
    if (vertical) {
      context.font = 'bold 60px Arial';
      const characters = text.split('');
      const startY = context.canvas.height / 2 - ((characters.length - 1) * 48) / 2;
      characters.forEach((character, index) => context.fillText(character, 80, startY + index * 48));
    } else {
      context.font = 'bold 48px Arial, sans-serif';
      context.fillText(text, 160, 82);
    }
  });
}

/** Hong Kong-inspired night city with procedural and optional image fallbacks. */
export class CityWorld {
  readonly scene = new THREE.Scene();
  readonly track: RaceTrack;

  private rain?: THREE.Points;
  private rainPositions?: Float32Array;
  private rainCount = 0;
  private readonly random = seededRandom(90210);
  private readonly neonLights: THREE.PointLight[] = [];
  private readonly waterLines: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>[] = [];
  private roadMaterial: THREE.MeshStandardMaterial | null = null;
  private roadTexture: THREE.Texture | null = null;
  private facadeMaterials: THREE.MeshStandardMaterial[] = [];
  private proceduralFacadeTextures: THREE.Texture[] = [];
  private generatedFacadeTextures: (THREE.Texture | null)[] = CITY_ASSETS.facadeVariants.map(() => null);
  private facadeRoughnessTextures: (THREE.Texture | null)[] = CITY_ASSETS.facadeVariants.map(() => null);
  private facadeBumpTextures: (THREE.Texture | null)[] = CITY_ASSETS.facadeVariants.map(() => null);
  private fallbackFacadeTexture: THREE.Texture | null = null;
  // One material + texture per on-track building, so no two facades render the
  // same painted windows, shopfronts or tint. Rebuilt together with the city.
  private buildingFacadeMaterials: THREE.MeshStandardMaterial[] = [];
  private buildingVariantTextures: (THREE.Texture | null)[] = CITY_ASSETS.buildingVariants.map(() => null);
  private readonly requestedBuildingVariants = new Set<number>();
  private buildingMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly buildingDetails: THREE.Object3D[] = [];
  private readonly streetDetailMeshes: THREE.Object3D[] = [];
  private readonly highDetailMeshes: THREE.Object3D[] = [];
  private quality: Quality = 'high';
  private timeOfDay: TimeOfDay = 'night';
  private disposed = false;
  private skyMesh: THREE.Mesh<THREE.SphereGeometry, THREE.Material> | null = null;
  private skyShaderMaterial: THREE.ShaderMaterial | null = null;
  private skyMaterial: THREE.MeshBasicMaterial | null = null;
  private environmentTexture: THREE.Texture | null = null;
  private readonly ownedTextures = new Set<THREE.Texture>();
  private hemisphereLight: THREE.HemisphereLight | null = null;
  private directionalLight: THREE.DirectionalLight | null = null;
  private harborGlow: THREE.PointLight | null = null;
  private streetBulbMaterial: THREE.MeshStandardMaterial | null = null;
  private barrierLampMaterial: THREE.MeshBasicMaterial | null = null;
  private barrierLightGroups: THREE.Group[] = [];
  private barrierWallMaterials: THREE.MeshStandardMaterial[] = [];
  private landmarkAnchor: THREE.Group | null = null;
  private landmarkMaterial: {
    glass: THREE.MeshStandardMaterial;
    concrete: THREE.MeshStandardMaterial;
    silver: THREE.MeshStandardMaterial;
  } | null = null;

  constructor(quality: Quality = 'high', route: RouteId = 'harbour', timeOfDay: TimeOfDay = 'night') {
    this.quality = quality;
    this.timeOfDay = timeOfDay;
    this.track = new RaceTrack(route);
    this.scene.background = new THREE.Color(0x050817);
    this.scene.fog = new THREE.FogExp2(0x080d20, 0.0027);
    this.createSky();
    this.createLighting();
    this.createGroundAndHarbor();
    this.createRoad();
    this.createCity();
    this.createStreetLights();
    this.createCheckpoints();
    this.createRain();
    this.createMacauBarrierWalls();
    this.createHongKongLandmarks();
    this.createMacauSkyline();
    this.createStreetProps();
    this.setQuality(quality);
    this.setTimeOfDay(timeOfDay);
    this.loadGeneratedTextures();
    this.loadSceneryPlates();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    // The environment is not found by RaceGame's scene traversal, so release
    // it here. Three.js disposal is idempotent if the scene traversal repeats it.
    const environmentTexture = this.environmentTexture;
    this.environmentTexture = null;
    if (environmentTexture && this.scene.environment === environmentTexture) {
      this.scene.environment = null;
      this.scene.environmentIntensity = 1;
    }
    environmentTexture?.dispose();
    if (environmentTexture) this.ownedTextures.delete(environmentTexture);

    this.skyShaderMaterial?.dispose();
    this.skyShaderMaterial = null;
    this.skyMaterial?.dispose();
    this.skyMaterial = null;
    for (const texture of this.ownedTextures) texture.dispose();
    this.ownedTextures.clear();

    // Route changes detach cars and props before disposing a world. This
    // releases the old circuit's GPU resources without touching those shared
    // vehicle assets.
    this.scene.traverse((object) => {
      const renderable = object as THREE.Mesh;
      renderable.geometry?.dispose();
      const material = renderable.material as THREE.Material | THREE.Material[] | undefined;
      if (!material) return;
      const list = Array.isArray(material) ? material : [material];
      for (const item of list) {
        item.dispose();
        for (const value of Object.values(item)) {
          if (value instanceof THREE.Texture) value.dispose();
        }
      }
    });
    this.scene.clear();
  }

  private ownTexture<T extends THREE.Texture>(texture: T): T {
    this.ownedTextures.add(texture);
    return texture;
  }

  private releaseTexture(texture: THREE.Texture | null): void {
    if (!texture) return;
    texture.dispose();
    this.ownedTextures.delete(texture);
  }

  setQuality(quality: Quality): void {
    this.quality = quality;
    this.rainCount = quality === 'high' ? MAX_RAIN_DROPS : quality === 'medium' ? 280 : 0;
    for (const mesh of this.streetDetailMeshes) mesh.visible = quality !== 'low';
    for (const mesh of this.highDetailMeshes) mesh.visible = quality === 'high';
    if (this.rain && this.rainPositions) {
      this.rain.geometry.setDrawRange(0, this.rainCount);
      this.rain.visible = this.rainCount > 0;
    }
    for (let index = 0; index < this.neonLights.length; index += 1) {
      this.neonLights[index].visible = this.timeOfDay === 'night'
        && (quality === 'high' ? index < 5 : quality === 'medium' ? index < 2 : false);
    }
    if (this.buildingFacadeMaterials.length > 0) {
      this.releaseBuildingVariantsOutsideQuality();
      this.loadBuildingVariantTextures();
    }
  }

  /** Switch between the neon night look and a brighter daytime circuit. */
  setTimeOfDay(timeOfDay: TimeOfDay): void {
    this.timeOfDay = timeOfDay;
    const day = timeOfDay === 'day';
    this.scene.background = new THREE.Color(day ? 0x9bc7e8 : 0x050817);
    this.scene.fog = new THREE.FogExp2(day ? 0xb9d5e8 : 0x080d20, day ? 0.0018 : 0.0027);
    this.scene.environmentIntensity = day ? 0.15 : 0.35;

    if (this.skyShaderMaterial) {
      this.skyShaderMaterial.uniforms.topColor.value.set(day ? 0x6fa8dc : 0x020510);
      this.skyShaderMaterial.uniforms.bottomColor.value.set(day ? 0xd5e9f5 : 0x182044);
      this.skyShaderMaterial.uniformsNeedUpdate = true;
    }
    this.applySkyMaterial();

    if (this.hemisphereLight) {
      this.hemisphereLight.color.set(day ? 0xd9edff : 0x40547e);
      this.hemisphereLight.groundColor.set(day ? 0x7c8790 : 0x090b14);
      this.hemisphereLight.intensity = day ? 1.6 : 0.72;
    }
    if (this.directionalLight) {
      this.directionalLight.color.set(day ? 0xfff1d0 : 0x8ba5ff);
      this.directionalLight.intensity = day ? 3 : 0.85;
      this.directionalLight.position.set(-120, day ? 220 : 180, 90);
    }
    if (this.harborGlow) {
      this.harborGlow.color.set(day ? 0x8bd5ff : 0x1c8da8);
      this.harborGlow.intensity = day ? 8 : 32;
    }
    if (this.roadMaterial) {
      this.roadMaterial.map = day ? null : this.roadTexture;
      this.roadMaterial.color.set(day ? 0x9aa7b4 : 0xffffff);
      this.roadMaterial.roughness = day ? 0.82 : 0.58;
      this.roadMaterial.metalness = day ? 0.06 : 0.24;
      this.roadMaterial.envMapIntensity = day ? 0.25 : 0.7;
      this.roadMaterial.needsUpdate = true;
    }
    this.applyFacadeMaterials();
    for (let index = 0; index < this.neonLights.length; index += 1) {
      this.neonLights[index].visible = !day
        && (this.quality === 'high' ? index < 5 : this.quality === 'medium' ? index < 2 : false);
    }
    if (this.streetBulbMaterial) {
      this.streetBulbMaterial.emissiveIntensity = day ? 0.25 : 3;
      this.streetBulbMaterial.needsUpdate = true;
    }
    if (this.landmarkMaterial) {
      this.landmarkMaterial.glass.emissiveIntensity = day ? 0.32 : 0.75;
      this.landmarkMaterial.glass.color.set(day ? 0x68a7b8 : 0x407e92);
      this.landmarkMaterial.glass.needsUpdate = true;
      this.landmarkMaterial.concrete.color.set(day ? 0xc8d2d5 : 0xaeb8bd);
      this.landmarkMaterial.concrete.needsUpdate = true;
      this.landmarkMaterial.silver.color.set(day ? 0xeff3f6 : 0xdbe4e9);
      this.landmarkMaterial.silver.needsUpdate = true;
    }
    if (this.barrierLampMaterial) {
      this.barrierLampMaterial.color.set(day ? 0xd63732 : 0xff4e3c);
    }
    if (this.rain?.material instanceof THREE.PointsMaterial) {
      this.rain.material.opacity = day ? 0.18 : 0.48;
    }
  }

  private applySkyMaterial(): void {
    if (!this.skyMesh) return;
    const material = this.timeOfDay === 'night' && this.skyMaterial
      ? this.skyMaterial
      : this.skyShaderMaterial;
    if (material && this.skyMesh.material !== material) {
      this.skyMesh.material = material;
      if (material === this.skyShaderMaterial) material.uniformsNeedUpdate = true;
    }
  }

  update(dt: number, elapsed: number, cameraPosition: THREE.Vector3): void {
    if (this.rain && this.rainPositions && this.rainCount > 0) {
      const positions = this.rainPositions;
      for (let index = 0; index < this.rainCount; index += 1) {
        const offset = index * 3;
        positions[offset + 1] -= dt * 34;
        positions[offset] += dt * 3.5;
        const dx = positions[offset] - cameraPosition.x;
        const dz = positions[offset + 2] - cameraPosition.z;
        if (positions[offset + 1] < 0 || dx * dx + dz * dz > 70 * 70) {
          positions[offset] = cameraPosition.x + (this.random() - 0.5) * 90;
          positions[offset + 1] = 12 + this.random() * 28;
          positions[offset + 2] = cameraPosition.z + (this.random() - 0.5) * 90;
        }
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
    }

    // Slow moving harbor glints are deliberately cheap line segments rather
    // than a reflective planar render target.
    for (let index = 0; index < this.waterLines.length; index += 1) {
      const lines = this.waterLines[index];
      lines.position.x = Math.sin(elapsed * 0.18 + index) * 5;
      lines.material.opacity = 0.16 + Math.sin(elapsed * 0.7 + index) * 0.05;
    }
  }

  private createSky(): void {
    const skyShaderMaterial = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x020510) },
        bottomColor: { value: new THREE.Color(0x182044) },
      },
      vertexShader: `
        varying vec3 vWorldPosition;
        void main() {
          vec4 worldPosition = modelMatrix * vec4(position, 1.0);
          vWorldPosition = worldPosition.xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 bottomColor;
        varying vec3 vWorldPosition;
        void main() {
          float h = normalize(vWorldPosition).y;
          vec3 color = mix(bottomColor, topColor, smoothstep(-0.12, 0.72, h));
          gl_FragColor = vec4(color, 1.0);
        }
      `,
    });
    this.skyShaderMaterial = skyShaderMaterial;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(850, 32, 16), skyShaderMaterial);
    sky.name = 'sky-dome';
    sky.renderOrder = -1000;
    this.skyMesh = sky;
    this.scene.add(sky);

    const starPositions: number[] = [];
    for (let i = 0; i < 240; i += 1) {
      const angle = this.random() * Math.PI * 2;
      const height = 100 + this.random() * 500;
      const radius = 650;
      starPositions.push(Math.cos(angle) * radius, height, Math.sin(angle) * radius);
    }
    const starsGeometry = new THREE.BufferGeometry();
    starsGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
    this.scene.add(new THREE.Points(
      starsGeometry,
      new THREE.PointsMaterial({ color: 0x9db9ff, size: 1.5, transparent: true, opacity: 0.65, depthWrite: false }),
    ));

    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(18, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0xb9c9ff, fog: false }),
    );
    moon.position.set(-260, 190, -430);
    this.scene.add(moon);
  }

  private createLighting(): void {
    const hemisphere = new THREE.HemisphereLight(0x40547e, 0x090b14, 0.72);
    this.hemisphereLight = hemisphere;
    this.scene.add(hemisphere);
    const moonLight = new THREE.DirectionalLight(0x8ba5ff, 0.85);
    this.directionalLight = moonLight;
    moonLight.position.set(-120, 180, 90);
    this.scene.add(moonLight);
    const harborGlow = new THREE.PointLight(0x1c8da8, 32, 300, 1.5);
    this.harborGlow = harborGlow;
    harborGlow.position.set(260, 30, -120);
    this.scene.add(harborGlow);
  }

  private createGroundAndHarbor(): void {
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(520, 760),
      new THREE.MeshStandardMaterial({ color: 0x111522, roughness: 0.96, metalness: 0.08 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -0.28, -100);
    this.scene.add(ground);

    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(650, 1400),
      new THREE.MeshStandardMaterial({
        color: 0x062b46,
        emissive: 0x031a2c,
        emissiveIntensity: 0.55,
        metalness: 0.72,
        roughness: 0.24,
      }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(575, -0.42, -100);
    this.scene.add(water);

    const seawall = new THREE.Mesh(
      new THREE.BoxGeometry(5, 2.2, 760),
      new THREE.MeshStandardMaterial({ color: 0x242b3a, roughness: 0.8 }),
    );
    seawall.position.set(252, 0.65, -100);
    this.scene.add(seawall);

    for (let line = 0; line < 7; line += 1) {
      const positions: number[] = [];
      for (let i = 0; i < 22; i += 1) {
        const x = 275 + this.random() * 300;
        const z = -430 + this.random() * 650;
        positions.push(x, -0.34, z, x + 8 + this.random() * 22, -0.34, z + (this.random() - 0.5) * 3);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      const material = new THREE.LineBasicMaterial({ color: line % 2 ? 0x1c8da8 : 0x7155a5, transparent: true, opacity: 0.2 });
      const lines = new THREE.LineSegments(geometry, material);
      this.waterLines.push(lines);
      this.scene.add(lines);
    }
  }

  private createRibbon(offset: number, width: number, y: number, material: THREE.Material): THREE.Mesh {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const segments = this.track.sampleCount;
    for (let i = 0; i <= segments; i += 1) {
      const progress = (i % segments) / segments;
      const center = this.track.pointAt(progress);
      const right = this.track.rightAt(progress);
      const leftEdge = center.clone().addScaledVector(right, offset - width / 2);
      const rightEdge = center.clone().addScaledVector(right, offset + width / 2);
      positions.push(leftEdge.x, y, leftEdge.z, rightEdge.x, y, rightEdge.z);
      uvs.push(0, i / segments, 1, i / segments);
      if (i < segments) {
        const a = i * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    this.scene.add(mesh);
    return mesh;
  }

  private createRoad(): void {
    const asphaltTexture = this.ownTexture(makeAsphaltTexture());
    const wetnessTexture = this.ownTexture(makeWetnessTexture());
    this.roadTexture = asphaltTexture;
    this.roadMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: asphaltTexture,
      roughnessMap: wetnessTexture,
      roughness: 0.58,
      metalness: 0.24,
      envMapIntensity: 0.7,
    });
    this.createRibbon(0, ROAD_WIDTH, 0.02, this.roadMaterial);
    const sidewalkMaterial = new THREE.MeshStandardMaterial({ color: 0x272e38, roughness: 0.70, metalness: 0.08 });
    this.createRibbon(-(ROAD_WIDTH / 2 + SIDEWALK_WIDTH / 2), SIDEWALK_WIDTH, 0.13, sidewalkMaterial);
    this.createRibbon(ROAD_WIDTH / 2 + SIDEWALK_WIDTH / 2, SIDEWALK_WIDTH, 0.13, sidewalkMaterial);
    const curbMaterial = new THREE.MeshStandardMaterial({ color: 0x596372, roughness: 0.58, metalness: 0.12 });
    this.createRibbon(-ROAD_WIDTH / 2 - 0.12, 0.24, 0.17, curbMaterial);
    this.createRibbon(ROAD_WIDTH / 2 + 0.12, 0.24, 0.17, curbMaterial);

    const lineMaterial = new THREE.MeshStandardMaterial({
      color: 0xc5d5e5,
      emissive: 0x6b8299,
      emissiveIntensity: 0.45,
      roughness: 0.5,
    });
    this.createRibbon(-ROAD_WIDTH / 2 + 0.38, 0.13, 0.055, lineMaterial);
    this.createRibbon(ROAD_WIDTH / 2 - 0.38, 0.13, 0.055, lineMaterial);
    this.createLaneDashes();
  }

  private createLaneDashes(): void {
    const dashCount = Math.max(40, Math.floor(this.track.length / 10));
    const geometry = new THREE.BoxGeometry(0.16, 0.025, 3.1);
    const material = new THREE.MeshStandardMaterial({ color: 0xf2d37a, emissive: 0x8a6820, emissiveIntensity: 0.6 });
    const dashes = new THREE.InstancedMesh(geometry, material, dashCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < dashCount; i += 1) {
      const progress = i / dashCount;
      const point = this.track.pointAt(progress);
      dummy.position.set(point.x, 0.075, point.z);
      dummy.rotation.set(0, this.track.headingAt(progress), 0);
      dummy.updateMatrix();
      dashes.setMatrixAt(i, dummy.matrix);
    }
    dashes.instanceMatrix.needsUpdate = true;
    this.scene.add(dashes);

    const laneMaterial = new THREE.MeshStandardMaterial({ color: 0x9baabd, emissive: 0x35465c, emissiveIntensity: 0.35 });
    const laneDashes = new THREE.InstancedMesh(geometry, laneMaterial, dashCount * 2);
    let index = 0;
    for (const offset of [-ROAD_WIDTH / 4, ROAD_WIDTH / 4]) {
      for (let i = 0; i < dashCount; i += 1) {
        const progress = i / dashCount;
        const point = this.track.pointAt(progress, offset);
        dummy.position.set(point.x, 0.07, point.z);
        dummy.rotation.set(0, this.track.headingAt(progress), 0);
        dummy.updateMatrix();
        laneDashes.setMatrixAt(index, dummy.matrix);
        index += 1;
      }
    }
    laneDashes.instanceMatrix.needsUpdate = true;
    this.scene.add(laneDashes);
  }

  private createCity(): void {
    // Keep the three original textures as the low-quality fallback layer.
    const facadeTextures = [makeFacadeTexture(11), makeFacadeTexture(29), makeFacadeTexture(73)]
      .map((texture) => this.ownTexture(texture));
    this.proceduralFacadeTextures = facadeTextures;
    this.facadeMaterials = facadeTextures.map((texture) => new THREE.MeshStandardMaterial({
      map: texture,
      emissiveMap: texture,
      // A restrained tint keeps bright facade pixels from clipping to white.
      emissive: 0x40516f,
      emissiveIntensity: 0.18,
      roughness: 0.82,
      metalness: 0.18,
    }));
    this.applyFacadeMaterials();
    // Real Hong Kong shopfront trades seen on tenement streets: noodle shops,
    // herbalists, opticians and pawnbrokers hang their own projecting signs.
    const signTexts = [
      '霓虹', 'NOODLE', '拉麵', 'HERBS', '九龍', 'OPTICIAN', '24H', '港島',
      'TEA', 'PAWN', 'LAUNDRY', 'DRUGSTORE', 'CAFE', 'HARDWARE', 'BAKERY', 'TAILOR',
    ];
    const signColors = ['#ff4fa3', '#55e7ff', '#ffd166', '#a78bfa', '#62ffb0', '#ff8a4c'];
    const roofTints = [0x151b28, 0x1d2636, 0x24202a, 0x1a2a2e, 0x2b2333, 0x1e2a3a];
    const variantTextures = this.buildingVariantTextures;
    const onTrackMaterials = this.facadeMaterials;
    const buildingMaterials: THREE.MeshStandardMaterial[] = [];
    const nextProcedural = seededRandom(8841);
    const tintJitter = (slot: number, axis: number): number => {
      const mixed = Math.sin((slot + 1) * (12.9898 + axis * 3.1337)) * 43758.5453;
      return 0.86 + (mixed - Math.floor(mixed)) * 0.26;
    };
    const palette: [number, number, number][] = [
      [1.0, 0.97, 0.92], [0.92, 1.0, 0.96], [1.03, 0.9, 1.0], [0.96, 0.92, 1.06],
      [1.06, 1.0, 0.86], [0.88, 0.96, 1.04], [1.0, 0.86, 0.9], [0.92, 0.9, 1.02],
    ];
    const nextBuildingMaterial = (slot: number): THREE.MeshStandardMaterial => {
      const material = new THREE.MeshStandardMaterial({
        color: 0xd9d2c6,
        roughness: 0.8,
        metalness: 0.14,
        emissive: 0x2a2f44,
        emissiveIntensity: 0.16,
      });
      // One painted canvas per slot, 1:1 UV, no recycling transforms. When a
      // slot's texture has not arrived yet, show the shared fallback material
      // until the loader fills it in.
      const source = variantTextures[slot] ?? null;
      if (source) {
        material.map = source;
        material.emissiveMap = source;
      } else {
        const shared = onTrackMaterials[slot % onTrackMaterials.length];
        material.map = shared.map;
        material.emissiveMap = shared.emissiveMap;
      }
      const tint = palette[slot % palette.length];
      material.color.setRGB(0.78 * tint[0] * tintJitter(slot, 0), 0.78 * tint[1] * tintJitter(slot, 1), 0.78 * tint[2] * tintJitter(slot, 2));
      material.emissive.setRGB(0.16 * tint[0], 0.19 * tint[1], 0.28 * tint[2]);
      material.needsUpdate = true;
      buildingMaterials.push(material);
      return material;
    };
    void nextProcedural;
    const placements: BuildingPlacement[] = [];
    const trackBounds = {
      minX: Number.POSITIVE_INFINITY,
      maxX: Number.NEGATIVE_INFINITY,
      minZ: Number.POSITIVE_INFINITY,
      maxZ: Number.NEGATIVE_INFINITY,
    };
    for (const sample of this.track.samples) {
      trackBounds.minX = Math.min(trackBounds.minX, sample.point.x);
      trackBounds.maxX = Math.max(trackBounds.maxX, sample.point.x);
      trackBounds.minZ = Math.min(trackBounds.minZ, sample.point.z);
      trackBounds.maxZ = Math.max(trackBounds.maxZ, sample.point.z);
    }
    // Route points are scaled independently of the city. Derive culling from
    // the actual circuit instead of retaining fixed harbour-era world bounds.
    const placementMargin = ROAD_WIDTH / 2 + SIDEWALK_WIDTH + 36;
    const roadClearance = ROAD_WIDTH / 2 + SIDEWALK_WIDTH + 4.5;

    let slot = 0;
    for (let i = 0; i < this.track.sampleCount; i += 12) {
      const progress = i / this.track.sampleCount;
      const center = this.track.pointAt(progress);
      const right = this.track.rightAt(progress);
      const heading = this.track.headingAt(progress);
      for (const side of [-1, 1]) {
        const depth = 10 + this.random() * 13;
        const frontage = 13 + this.random() * 15;
        const height = 18 + this.random() * 58;
        // A generous gap keeps facades off the course and sidewalk at every turn.
        const offset = roadClearance + depth / 2 + this.random() * 5;
        const position = center.clone().addScaledVector(right, side * offset);
        if (
          position.x < trackBounds.minX - placementMargin
          || position.x > trackBounds.maxX + placementMargin
          || position.z < trackBounds.minZ - placementMargin
          || position.z > trackBounds.maxZ + placementMargin
        ) continue;
        // Check the whole footprint, not just its centre: corners of large boxes
        // can swing over another leg of the loop at tight bends.
        const footprint = this.buildingClearOfTrack(position, right, heading, depth, frontage, roadClearance);
        if (!footprint) continue;
        // Shape variety: vary ratios so silhouettes read as slim tong lau or
        // broad office slabs, not identical boxes.
        const aspect = this.random();
        const finalDepth = aspect < 0.35 ? depth * 0.72 : aspect > 0.7 ? depth * 1.26 : depth;
        const finalFrontage = aspect < 0.35 ? frontage * 1.3 : aspect > 0.7 ? frontage * 0.8 : frontage;
        const rise = this.random();
        const finalHeight = rise < 0.3 ? 14 + this.random() * 12 : rise < 0.78 ? 28 + this.random() * 26 : 58 + this.random() * 34;
        // Slot index = order of successful placements; stays in sync with the
        // material list built by onTrackMaterials.
        const material = buildingMaterials[slot] ?? nextBuildingMaterial(slot);
        const building = new THREE.Mesh(
          new THREE.BoxGeometry(finalDepth, finalHeight, finalFrontage),
          material,
        );
        building.position.set(position.x, finalHeight / 2 - 0.2, position.z);
        building.rotation.y = heading;
        this.scene.add(building);
        placements.push({
          position: position.clone(),
          right: right.clone(),
          heading,
          depth: finalDepth,
          frontage: finalFrontage,
          height: finalHeight,
          side,
          slot,
        });

        // Unique rooftop silhouette per building: parapet, stepped setback,
        // water-tank crown, sloped mansard or antenna mast.
        const roofTint = roofTints[Math.floor(this.random() * roofTints.length)];
        const roofMaterial = new THREE.MeshStandardMaterial({ color: roofTint, roughness: 0.9 });
        const roof = new THREE.Mesh(new THREE.BoxGeometry(finalDepth + 0.5, 0.5, finalFrontage + 0.5), roofMaterial);
        roof.position.set(position.x, finalHeight + 0.05, position.z);
        roof.rotation.y = heading;
        this.scene.add(roof);
        this.addRooftopCrown(position, heading, finalDepth, finalFrontage, finalHeight, roofTint, slot);

        if (this.random() > 0.55) {
          const antenna = new THREE.Mesh(
            new THREE.CylinderGeometry(0.08, 0.12, 5 + this.random() * 5, 6),
            new THREE.MeshStandardMaterial({ color: 0x53647a, metalness: 0.8 }),
          );
          antenna.position.set(position.x, finalHeight + 3, position.z);
          this.scene.add(antenna);
          const beacon = new THREE.Mesh(
            new THREE.SphereGeometry(0.22, 8, 6),
            new THREE.MeshBasicMaterial({ color: 0xff315c }),
          );
          beacon.position.set(position.x, finalHeight + 6, position.z);
          this.scene.add(beacon);
        }

        if (i % 24 === 0 || this.random() > 0.62) {
          const vertical = this.random() > 0.55;
          // Each building draws its own sign word, colour and side of the street.
          const signIndex = (slot * 5 + Math.floor(this.random() * signTexts.length)) % signTexts.length;
          const colorIndex = (slot * 3 + Math.floor(this.random() * signColors.length)) % signColors.length;
          const texture = this.ownTexture(makeSignTexture(
            signTexts[signIndex],
            signColors[colorIndex],
            vertical,
          ));
          const sign = new THREE.Sprite(new THREE.SpriteMaterial({
            map: texture,
            transparent: true,
            depthWrite: false,
            fog: true,
          }));
          const signPosition = position.clone().addScaledVector(right, -side * (finalDepth / 2 + 0.35));
          sign.position.set(signPosition.x, finalHeight * (0.45 + this.random() * 0.35), signPosition.z);
          sign.scale.set(vertical ? 3.2 : 7.6, vertical ? 7.2 : 3.8, 1);
          this.scene.add(sign);

          if (this.neonLights.length < 12 && this.random() > 0.72) {
            const color = new THREE.Color(signColors[colorIndex]);
            const light = new THREE.PointLight(color, 18, 38, 1.6);
            light.position.copy(sign.position);
            this.neonLights.push(light);
            this.scene.add(light);
          }
        }
        slot += 1;
      }
    }

    // Distant skyline across the harbor.
    for (let i = 0; i < 28; i += 1) {
      const height = 25 + this.random() * 85;
      // Distant blocks cycle through the distinct variant materials too.
      const building = new THREE.Mesh(
        new THREE.BoxGeometry(14 + this.random() * 18, height, 14 + this.random() * 20),
        buildingMaterials[i % Math.max(1, buildingMaterials.length)] ?? onTrackMaterials[i % onTrackMaterials.length],
      );
      building.position.set(390 + this.random() * 190, height / 2 - 0.4, -440 + this.random() * 650);
      this.scene.add(building);
    }
    this.buildingMaterials = buildingMaterials;
    this.buildingFacadeMaterials = buildingMaterials;
    this.createFacadeDetails(placements);
  }

  /**
   * Sample the building footprint perimeter against the circuit centreline.
   * Rejects a block if any corner or edge midpoint is closer than the road,
   * sidewalk and a generous safety gap. This stops roofs and walls from
   * overhanging the course when the track doubles back on itself.
   */
  private buildingClearOfTrack(
    center: THREE.Vector3,
    right: THREE.Vector3,
    heading: number,
    depth: number,
    frontage: number,
    clearance: number,
  ): boolean {
    const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
    const depthDirections: [number, number][] = [
      [-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5],
      [0, -0.5], [0, 0.5], [-0.5, 0], [0.5, 0],
    ];
    for (const [dx, dz] of depthDirections) {
      const point = center.clone()
        .addScaledVector(right, dx * depth)
        .addScaledVector(forward, dz * frontage);
      if (this.track.nearest(point).distance < clearance) return false;
    }
    return true;
  }

  /** Shared instanced details keep street-level density cheap on mobile. */
  /** Per-building rooftop silhouette so skyline profiles are not identical boxes. */
  private addRooftopCrown(
    position: THREE.Vector3,
    heading: number,
    depth: number,
    frontage: number,
    height: number,
    roofTint: number,
    slot: number,
  ): void {
    const crown = new THREE.Group();
    crown.name = `rooftop-${slot}`;
    crown.position.copy(position);
    crown.position.y = height + 0.3;
    crown.rotation.y = heading;
    const choice = slot % 5;
    if (choice === 3) {
      // Setback penthouse block: stepped silhouette for offices and hotels.
      const capW = depth * 0.56;
      const capD = frontage * 0.52;
      const capH = 4 + (slot % 4) * 1.8;
      const material = new THREE.MeshStandardMaterial({ color: roofTint, roughness: 0.85 });
      const cap = new THREE.Mesh(new THREE.BoxGeometry(capW, capH, capD), material);
      cap.position.y = capH / 2;
      crown.add(cap);
      const lip = new THREE.Mesh(new THREE.BoxGeometry(capW + 0.6, 0.35, capD + 0.6), material);
      lip.position.y = capH + 0.1;
      crown.add(lip);
    } else if (choice === 4) {
      // Rooftop water tank on four legs: classic Hong Kong building crown.
      const tankMaterial = new THREE.MeshStandardMaterial({ color: 0x7b8c94, roughness: 0.6, metalness: 0.4 });
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.1 + (slot % 3) * 0.3, 1.3 + (slot % 3) * 0.3, 2.6, 10), tankMaterial);
      tank.position.y = 3.6;
      crown.add(tank);
      for (const [lx, lz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.3, 0.14), tankMaterial);
        leg.position.set(lx, 1.15, lz);
        crown.add(leg);
      }
    } else if (choice === 2) {
      // Slanted mansard crown: old tenement buildings keep pitched roofs.
      const slope = new THREE.Mesh(
        new THREE.CylinderGeometry(Math.min(depth, frontage) * 0.44, Math.min(depth, frontage) * 0.56, 2.8, 4),
        new THREE.MeshStandardMaterial({ color: roofTint, roughness: 0.88 }),
      );
      slope.rotation.y = Math.PI / 4;
      slope.position.y = 1.4;
      slope.scale.set(depth / Math.min(depth, frontage), 1, frontage / Math.min(depth, frontage));
      crown.add(slope);
    } else if (choice === 1) {
      // Parapet lip around the roof edge with a small vent stack.
      const parapet = new THREE.Mesh(new THREE.BoxGeometry(depth + 0.4, 0.9, frontage + 0.4), new THREE.MeshStandardMaterial({ color: roofTint, roughness: 0.9 }));
      parapet.position.y = 0.45;
      crown.add(parapet);
      const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 1.6, 8), new THREE.MeshStandardMaterial({ color: 0x82929a, roughness: 0.55, metalness: 0.5 }));
      vent.position.set((slot % 3 - 1) * 1.6, 1.1 + 0.45, (slot % 4 - 1.5) * 1.2);
      crown.add(vent);
    } else {
      // Flat roof with two thin railings and a raised cornice.
      const cornice = new THREE.Mesh(new THREE.BoxGeometry(depth + 0.2, 0.3, frontage + 0.2), new THREE.MeshStandardMaterial({ color: roofTint, roughness: 0.92 }));
      cornice.position.y = 0.15;
      crown.add(cornice);
    }
    this.scene.add(crown);
    this.buildingDetails.push(crown);
  }

  /**
   * Per-building details. Windows, AC units, laundry racks and balconies are
   * added directly to each facade group with its own palette instead of one
   * global instanced layer, so neighbouring buildings do not repeat the same
   * rhythm.
   */
  private createFacadeDetails(placements: BuildingPlacement[]): void {
    if (placements.length === 0) return;
    const palette = [0x55e7ff, 0xff4fa3, 0xffd166, 0xa78bfa, 0x62ffb0, 0xff8a4c];
    const group = new THREE.Group();
    group.name = 'per-building-facade-details';
    placements.forEach((placement, index) => {
      const local = new THREE.Group();
      local.name = `facade-kit-${index}`;
      local.position.copy(placement.position);
      local.rotation.y = placement.heading;
      const accent = palette[(placement.slot * 3 + index) % palette.length];
      // Ground-floor shopfront awning stripe along the frontage.
      const shopMat = new THREE.MeshStandardMaterial({
        color: index % 3 === 0 ? 0x1a2430 : index % 3 === 1 ? 0x2a2228 : 0x16262e,
        roughness: 0.66,
        metalness: 0.16,
      });
      const shopfront = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 2.5, placement.frontage * (0.55 + (index % 4) * 0.08)),
        shopMat,
      );
      shopfront.position.set(0, 1.25, 0);
      local.add(shopfront);
      const neonStrip = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.16, placement.frontage * (0.4 + (index % 3) * 0.1)),
        new THREE.MeshBasicMaterial({ color: accent, fog: true }),
      );
      neonStrip.position.set(0, 2.65, 0);
      local.add(neonStrip);

      // Aircon units: each building emits a different number in different bays.
      const acMaterial = new THREE.MeshStandardMaterial({ color: 0x89918e, roughness: 0.72, metalness: 0.28 });
      const floors = Math.max(2, Math.floor(placement.height / 7));
      const acUnits = index % 3 === 0 ? 3 : index % 3 === 1 ? 2 : 1;
      for (let k = 0; k < acUnits; k += 1) {
        const along = ((index * 0.37 + k * 0.43) % 1 - 0.5) * placement.frontage * 0.8;
        const ac = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.42, 0.72 + (index % 3) * 0.2), acMaterial);
        // Local coordinates: front wall is at +depth/2 along local Z (negative X
        // in local space after rotation is the street-facing side).
        ac.position.set(-placement.side * (placement.depth / 2 + 0.24), 3.4 + k * 2.6 + (index % 3) * 0.7, along);
        local.add(ac);
      }

      // Concrete balconies with clothes racks, unique per building footprint.
      const slabMat = new THREE.MeshStandardMaterial({ color: 0x626b6c, roughness: 0.78, metalness: 0.08 });
      const railMat = new THREE.MeshStandardMaterial({ color: 0x9aa39d, roughness: 0.48, metalness: 0.55 });
      const balconyRows = Math.max(1, Math.min(3, 1 + (index % 3)));
      for (let row = 0; row < balconyRows; row += 1) {
        const along = ((index * 0.29 + row * 0.51) % 1 - 0.5) * placement.frontage * 0.7;
        const y = 4.2 + row * 3.1 + (index % 2) * 0.6;
        const slab = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.12, 2.4), slabMat);
        slab.position.set(-placement.side * (placement.depth / 2 + 0.38), y, along);
        local.add(slab);
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.7, 2.4), railMat);
        rail.position.set(-placement.side * (placement.depth / 2 + 0.72), y + 0.35, along);
        local.add(rail);
        if ((index + row) % 3 === 0) {
          // Laundry hanging below the rail: a tong lau street staple.
          const clothColors = [0xc05a6e, 0x5ea0b8, 0xc4b484, 0x7cbf9a];
          for (let clothes = 0; clothes < 3; clothes += 1) {
            const cloth = new THREE.Mesh(
              new THREE.BoxGeometry(0.07, 0.5, 0.36),
              new THREE.MeshStandardMaterial({ color: clothColors[(clothes + index) % clothColors.length], roughness: 0.9 }),
            );
            cloth.position.set(-placement.side * (placement.depth / 2 + 0.55), y - 0.35, along + (clothes - 1) * 0.55);
            local.add(cloth);
          }
        }
      }
      this.scene.add(local);
      group.add(local);
    });
    this.scene.add(group);
    this.buildingDetails.push(group);
    this.streetDetailMeshes.push(group);
  }

  private createStreetLights(): void {
    const count = Math.floor(this.track.sampleCount / 16) * 2;
    const poleGeometry = new THREE.CylinderGeometry(0.09, 0.14, 6.2, 7);
    const poleMaterial = new THREE.MeshStandardMaterial({ color: 0x526077, metalness: 0.75, roughness: 0.35 });
    const poles = new THREE.InstancedMesh(poleGeometry, poleMaterial, count);
    const bulbGeometry = new THREE.BoxGeometry(0.85, 0.14, 0.3);
    const bulbMaterial = new THREE.MeshStandardMaterial({
      color: 0xffe6ad,
      emissive: 0xffc56b,
      emissiveIntensity: 3,
    });
    this.streetBulbMaterial = bulbMaterial;
    const bulbs = new THREE.InstancedMesh(bulbGeometry, bulbMaterial, count);
    const dummy = new THREE.Object3D();
    let index = 0;
    for (let i = 0; i < this.track.sampleCount; i += 16) {
      const progress = i / this.track.sampleCount;
      const center = this.track.pointAt(progress);
      const right = this.track.rightAt(progress);
      for (const side of [-1, 1]) {
        const position = center.clone().addScaledVector(right, side * (ROAD_WIDTH / 2 + 1.8));
        dummy.position.set(position.x, 3.1, position.z);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        poles.setMatrixAt(index, dummy.matrix);
        dummy.position.set(position.x - right.x * side * 0.35, 6.15, position.z - right.z * side * 0.35);
        dummy.rotation.set(0, this.track.headingAt(progress), 0);
        dummy.updateMatrix();
        bulbs.setMatrixAt(index, dummy.matrix);
        index += 1;
      }
    }
    poles.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    this.scene.add(poles, bulbs);

    for (let i = 0; i < 4; i += 1) {
      const progress = i / 4;
      const point = this.track.pointAt(progress);
      const light = new THREE.PointLight(0xffc56b, 22, 42, 1.6);
      light.position.set(point.x, 6, point.z);
      this.neonLights.push(light);
      this.scene.add(light);
    }
  }

  private createCheckpoints(): void {
    for (let i = 0; i < CHECKPOINT_COUNT; i += 1) {
      const progress = i / CHECKPOINT_COUNT;
      const point = this.track.pointAt(progress);
      const gate = new THREE.Group();
      gate.position.copy(point);
      gate.rotation.y = this.track.headingAt(progress);
      const color = i === 0 ? 0x55e7ff : i % 2 === 0 ? 0xff4fa3 : 0xa78bfa;
      const material = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: i === 0 ? 0.9 : 0.55,
        metalness: 0.2,
        roughness: 0.55,
      });
      // Low trackside posts: the road ahead stays open instead of a tall frame
      // or floating banner crossing the chase camera.
      for (const side of [-1, 1]) {
        const pole = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.5, 0.22), material);
        pole.position.set(side * (ROAD_WIDTH / 2 + 0.55), 0.75, 0);
        gate.add(pole);
      }
      if (i === 0) {
        const startMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x55e7ff, emissiveIntensity: 0.6 });
        for (let stripe = -1; stripe <= 1; stripe += 1) {
          const bar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, ROAD_WIDTH * 0.42), startMaterial);
          bar.position.set(stripe * 0.6, 0.06, 0);
          gate.add(bar);
        }
      }
      this.scene.add(gate);
    }
  }

  private createRain(): void {
    this.rainPositions = new Float32Array(MAX_RAIN_DROPS * 3);
    for (let i = 0; i < MAX_RAIN_DROPS; i += 1) {
      const offset = i * 3;
      this.rainPositions[offset] = (this.random() - 0.5) * 90;
      this.rainPositions[offset + 1] = this.random() * 40;
      this.rainPositions[offset + 2] = (this.random() - 0.5) * 90;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    geometry.setDrawRange(0, this.rainCount);
    this.rain = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        color: 0x8db7d9,
        size: 0.14,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      }),
    );
    this.scene.add(this.rain);
  }

  /** Macau/Guia-inspired streetside Armco walls: red-white bands lead, green accents echo the race circuit. */
  private createMacauBarrierWalls(): void {
    // Many short tangent segments follow the curved road edge, so the Armco
    // wraps around bends instead of cutting across them in stiff straight runs.
    const segments = 192;
    const geometry = new THREE.BoxGeometry(0.18, 0.72, this.track.length / segments * 1.06);
    const redMaterial = new THREE.MeshStandardMaterial({
      color: MACAU_BARRIER_COLOR_RED,
      emissive: 0x5f1716,
      emissiveIntensity: 0.35,
      metalness: 0.25,
      roughness: 0.42,
    });
    const whiteMaterial = new THREE.MeshStandardMaterial({
      color: MACAU_BARRIER_COLOR_WHITE,
      emissive: 0x423a2b,
      emissiveIntensity: 0.28,
      metalness: 0.18,
      roughness: 0.48,
    });
    const greenMaterial = new THREE.MeshStandardMaterial({
      color: macauBarrierColor(3),
      emissive: 0x071e1a,
      emissiveIntensity: 0.3,
      metalness: 0.15,
      roughness: 0.5,
    });
    const darkPostMaterial = new THREE.MeshStandardMaterial({
      color: ARMCO_BLACK,
      metalness: 0.55,
      roughness: 0.55,
    });
    // Bold alternating red/white stripe pairs read clearly along a bend;
    // the green band is a Macau/Guia-style accent kept subordinate.
    const materials = [redMaterial, whiteMaterial, redMaterial, whiteMaterial, greenMaterial];
    this.barrierWallMaterials = [redMaterial, whiteMaterial, greenMaterial];
    const walls = new THREE.Group();
    walls.name = 'macau-style-armco-barriers';
    const dummy = new THREE.Object3D();
    for (let side of [-1, 1]) {
      for (let band = 0; band < 5; band += 1) {
        const material = materials[band % materials.length];
        const mesh = new THREE.InstancedMesh(geometry, material, Math.ceil(segments / 5));
        let index = 0;
        for (let segment = band; segment < segments; segment += 5) {
          const progress = segment / segments;
          const edge = this.track.pointAt(progress, side * (ROAD_WIDTH / 2 + 0.52));
          dummy.position.set(edge.x, 0.42, edge.z);
          dummy.rotation.set(0, this.track.headingAt(progress), 0);
          dummy.updateMatrix();
          mesh.setMatrixAt(index, dummy.matrix);
          index += 1;
        }
        // Bands have unequal segment counts; drop unused identity instances so
        // nothing stray renders at the world origin.
        mesh.count = index;
        mesh.instanceMatrix.needsUpdate = true;
        walls.add(mesh);
      }
      const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.28, 1.22, 0.28), darkPostMaterial, segments);
      let postIndex = 0;
      for (let segment = 0; segment < segments; segment += 1) {
        const progress = segment / segments;
        const edge = this.track.pointAt(progress, side * (ROAD_WIDTH / 2 + 0.57));
        dummy.position.set(edge.x, 0.65, edge.z);
        dummy.rotation.set(0, this.track.headingAt(progress), 0);
        dummy.updateMatrix();
        posts.setMatrixAt(postIndex, dummy.matrix);
        postIndex += 1;
      }
      posts.instanceMatrix.needsUpdate = true;
      walls.add(posts);
    }
    this.scene.add(walls);

    // Warning lights at every second corner feel like a street circuit temporary wall.
    this.barrierLampMaterial = new THREE.MeshBasicMaterial({ color: 0xff4e3c, fog: true });
    const lampGeometry = new THREE.SphereGeometry(0.16, 8, 6);
    const lamps = new THREE.InstancedMesh(lampGeometry, this.barrierLampMaterial, 12);
    for (let index = 0; index < 12; index += 1) {
      const progress = (index / 12 + 0.015) % 1;
      const side = index % 2 === 0 ? -1 : 1;
      const edge = this.track.pointAt(progress, side * (ROAD_WIDTH / 2 + 0.52));
      dummy.position.set(edge.x, 1.18, edge.z);
      dummy.updateMatrix();
      lamps.setMatrixAt(index, dummy.matrix);
    }
    lamps.instanceMatrix.needsUpdate = true;
    this.scene.add(lamps);
    this.barrierLightGroups.push(walls);
  }

  /** Recognizable Hong Kong landmarks placed on the route for scale and to vary the skyline. */
  private createHongKongLandmarks(): void {
    const concrete = new THREE.MeshStandardMaterial({ color: 0xaeb8bd, metalness: 0.16, roughness: 0.7 });
    const glass = new THREE.MeshStandardMaterial({
      color: 0x407e92,
      emissive: 0x1e5d83,
      emissiveIntensity: 0.65,
      metalness: 0.8,
      roughness: 0.18,
    });
    const gold = new THREE.MeshStandardMaterial({
      color: 0xc39b48,
      emissive: 0x3e2a10,
      emissiveIntensity: 0.45,
      metalness: 0.72,
      roughness: 0.26,
    });
    const silver = new THREE.MeshStandardMaterial({ color: 0xdbe4e9, metalness: 0.6, roughness: 0.36 });
    const roofGlow = new THREE.MeshStandardMaterial({
      color: 0x84b6ce,
      emissive: 0x2f6d99,
      emissiveIntensity: 0.8,
      metalness: 0.45,
      roughness: 0.32,
    });
    const landmark = new THREE.Group();
    landmark.name = 'hong-kong-landmarks';
    const progress = 0.42;
    const center = this.track.pointAt(progress);
    const right = this.track.rightAt(progress);
    const heading = this.track.headingAt(progress);
    const hkcec = new THREE.Group();
    hkcec.name = 'Hong Kong Convention and Exhibition Centre';
    hkcec.position.copy(center).addScaledVector(right, -ROAD_WIDTH / 2 - SIDEWALK_WIDTH - 13);
    hkcec.rotation.y = heading + 0.2;
    const podium = new THREE.Mesh(new THREE.BoxGeometry(17, 4.2, 12), concrete);
    podium.position.y = 2.1;
    const glassBase = new THREE.Mesh(new THREE.BoxGeometry(16, 3.3, 11), glass);
    glassBase.position.y = 5.6;
    const roofCurve = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 12, 24, 1, false, 0, Math.PI), roofGlow);
    roofCurve.rotation.z = Math.PI / 2;
    roofCurve.rotation.x = Math.PI / 2;
    roofCurve.position.set(0, 7.3, 0);
    roofCurve.scale.set(1, 1.05, 0.47);
    const roofRim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 8, 24, Math.PI), silver);
    roofRim.rotation.x = Math.PI / 2;
    roofRim.position.set(0, 7.3, 0);
    roofRim.scale.set(9, 5.3, 1);
    hkcec.add(podium, glassBase, roofCurve, roofRim);
    landmark.add(hkcec);
    this.scene.add(landmark);
    this.landmarkAnchor = landmark;
    this.landmarkMaterial = { glass, concrete, silver };

    // Peak Tor / Hong Kong Island ridge and the wok-shaped Peak Tower.
    const peak = new THREE.Group();
    peak.name = 'Peak Tower';
    peak.position.copy(this.track.pointAt(0.73)).addScaledVector(right, ROAD_WIDTH + 23);
    peak.rotation.y = heading - 0.45;
    const ridge = new THREE.Mesh(new THREE.ConeGeometry(18, 29, 7, 1), new THREE.MeshStandardMaterial({ color: 0x1a342e, roughness: 0.97 }));
    ridge.position.set(2, 10, 1);
    ridge.scale.set(1, 1, 0.7);
    peak.add(ridge);
    const pier = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 2.15, 11, 12), concrete);
    pier.position.set(-2.8, 7.5, 1);
    peak.add(pier);
    const wok = new THREE.Mesh(new THREE.SphereGeometry(7.8, 32, 16), new THREE.MeshStandardMaterial({ color: 0x546574, metalness: 0.75, roughness: 0.3 }));
    wok.scale.set(1.23, 0.24, 0.72);
    wok.position.set(-2.8, 13.2, 1);
    peak.add(wok);
    const wokDome = new THREE.Mesh(new THREE.ConeGeometry(4.5, 2.6, 24), gold);
    wokDome.scale.z = 0.76;
    wokDome.position.set(-2.8, 14.9, 1);
    peak.add(wokDome);
    const peakFlare = new THREE.MeshBasicMaterial({ color: 0xb0d8ea, transparent: true, opacity: 0.5, depthWrite: false });
    const wokRim = new THREE.Mesh(new THREE.TorusGeometry(7.9, 0.13, 8, 32), peakFlare);
    wokRim.rotation.x = Math.PI / 2;
    wokRim.scale.set(1.23, 0.72, 1);
    wokRim.position.set(-2.8, 13.43, 1);
    peak.add(wokRim);
    this.scene.add(peak);

    // Tsim Sha Tsui pier silhouette and the light-coloured Clock Tower.
    const pierGroup = new THREE.Group();
    pierGroup.name = 'Tsim Sha Tsui waterfront pier and Clock Tower';
    pierGroup.position.copy(this.track.pointAt(0.19)).addScaledVector(right, 35);
    pierGroup.rotation.y = heading + 0.7;
    const clockTower = new THREE.Mesh(new THREE.BoxGeometry(3.4, 18, 3.4), silver);
    clockTower.position.y = 9;
    pierGroup.add(clockTower);
    const clockCap = new THREE.Mesh(new THREE.ConeGeometry(2, 3.1, 8), new THREE.MeshStandardMaterial({ color: 0xc66d4d, metalness: 0.5, roughness: 0.42 }));
    clockCap.position.y = 19.6;
    pierGroup.add(clockCap);
    const clockFaceMaterial = new THREE.MeshBasicMaterial({ color: 0xffe4a1 });
    for (const face of [[0, 0, 1.8], [0, 0, -1.8], [1.8, 0, 0], [-1.8, 0, 0]]) {
      const faceMesh = new THREE.Mesh(new THREE.CircleGeometry(1.1, 24), clockFaceMaterial);
      faceMesh.position.set(face[0], 11.6, face[2]);
      if (Math.abs(face[0]) > 1) faceMesh.rotation.y = Math.PI / 2;
      pierGroup.add(faceMesh);
    }
    for (let step = 0; step < 3; step += 1) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(16 - step * 3, 2.2, 6), concrete);
      pier.position.set(0, 0.8, 8 + step * 4.5);
      pierGroup.add(pier);
    }
    this.scene.add(pierGroup);
    this.scene.userData.landmarks = [hkcec, peak, pierGroup];
  }

  /** Macau-inspired gold hotel/observation tower and a second skyline cluster. */
  private createMacauSkyline(): void {
    const gold = new THREE.MeshStandardMaterial({
      color: 0xc79a49,
      emissive: 0x4d3211,
      emissiveIntensity: 0.65,
      metalness: 0.72,
      roughness: 0.25,
    });
    const goldGlass = new THREE.MeshStandardMaterial({
      color: 0x567e95,
      emissive: 0x1a4d70,
      emissiveIntensity: 0.6,
      metalness: 0.7,
      roughness: 0.22,
    });
    const skyline = new THREE.Group();
    skyline.name = 'macau-inspired-harbour-tower';
    const progress = 0.60;
    const center = this.track.pointAt(progress);
    const right = this.track.rightAt(progress);
    skyline.position.copy(center).addScaledVector(right, 57);
    skyline.rotation.y = this.track.headingAt(progress) + 0.4;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 3.5, 36, 16), goldGlass);
    stem.position.y = 18;
    skyline.add(stem);
    for (let tier = 0; tier < 4; tier += 1) {
      const disc = new THREE.Mesh(new THREE.TorusGeometry(3.4 + tier * 1.7, 0.3, 8, 32), gold);
      disc.rotation.x = Math.PI / 2;
      disc.position.y = 8 + tier * 6.9;
      skyline.add(disc);
    }
    const crown = new THREE.Mesh(new THREE.ConeGeometry(4.4, 9.5, 16), gold);
    crown.position.y = 40.5;
    skyline.add(crown);
    this.scene.add(skyline);
    this.scene.userData.landmarks.push(skyline);
    for (let index = 0; index < 8; index += 1) {
      const block = new THREE.Mesh(new THREE.BoxGeometry(12 + this.random() * 11, 20 + this.random() * 35, 11 + this.random() * 12), goldGlass);
      const progress = (0.62 + index * 0.048) % 1;
      const point = this.track.pointAt(progress).addScaledVector(this.track.rightAt(progress), 84 + this.random() * 28);
      block.position.set(point.x, block.geometry.parameters.height / 2 - 0.3, point.z);
      block.rotation.y = 0.3 + this.random() * 0.5;
      this.scene.add(block);
    }
  }

  /** Load optional Hong Kong/Macau scenery plates; failing images leave the procedural landmarks intact. */
  /**
   * Street-side objects researched from real Hong Kong / Macau streetscapes:
   * - a Hong Kong double-decker electric tram (the 1904-built light tram),
   * - a red public light minibus (PLB) at a roadside stop,
   * - bamboo scaffolding over a tong lau shopfront (a signature HK streetscape),
   * - dai pai dong mobile stalls with tin roofs and folding stools,
   * - a red post box and a palm tree.
   * Placed along the sidewalk, clear of the racing lane, mostly visible at
   * medium/high quality.
   */
  private createStreetProps(): void {
    const props = new THREE.Group();
    props.name = 'hk-macau-street-props';
    const rail = (progress: number, side: number, lateral: number): THREE.Vector3 =>
      this.track.pointAt(progress, side * lateral);

    // 1) Double-decker tram parked on the sidewalk edge (skip while racing).
    const tram = new THREE.Group();
    tram.name = 'hong-kong-double-decker-tram';
    const tramBodyMat = new THREE.MeshStandardMaterial({ color: 0x2c7a4a, roughness: 0.45, metalness: 0.25 });
    const tramTrimMat = new THREE.MeshStandardMaterial({ color: 0xe6d27a, roughness: 0.5, metalness: 0.3 });
    const tramWindowMat = new THREE.MeshStandardMaterial({
      color: 0xfff1b5, emissive: 0xffd67a, emissiveIntensity: 0.7, roughness: 0.35,
    });
    const lower = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.5, 7.5), tramBodyMat);
    lower.position.y = 1.45;
    tram.add(lower);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.2, 7.0), tramBodyMat);
    upper.position.y = 3.85;
    tram.add(upper);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.25, 7.7), tramTrimMat);
    roof.position.y = 5.0;
    tram.add(roof);
    for (const zStep of [-3.0, -1.5, 0, 1.5, 3.0]) {
      for (const deckY of [1.4, 3.6]) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.9, 0.9), tramWindowMat);
        win.position.set(0, deckY, zStep);
        tram.add(win);
      }
    }
    const tramPole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 6), new THREE.MeshStandardMaterial({ color: 0x4a5670, metalness: 0.8 }));
    tramPole.position.set(0, 5.7, -2.2);
    tramPole.rotation.x = 0.6;
    tram.add(tramPole);
    const tramSpot = rail(0.35, 1, ROAD_WIDTH / 2 + SIDEWALK_WIDTH + 1.7);
    tram.position.set(tramSpot.x, 0, tramSpot.z);
    tram.rotation.y = this.track.headingAt(0.35);
    props.add(tram);

    // 2) Hong Kong red public light minibus at a curb stop.
    const minibus = new THREE.Group();
    minibus.name = 'red-public-light-minibus';
    const redBody = new THREE.MeshStandardMaterial({ color: 0xc9312f, roughness: 0.4, metalness: 0.3 });
    const darkGlass = new THREE.MeshStandardMaterial({ color: 0x2a3c44, roughness: 0.2, metalness: 0.4 });
    const busBody = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.4, 5.6), redBody);
    busBody.position.y = 1.5;
    minibus.add(busBody);
    const busRoof = new THREE.Mesh(new THREE.BoxGeometry(2.28, 0.2, 5.7), redBody);
    busRoof.position.y = 2.8;
    minibus.add(busRoof);
    const busWindshield = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.95, 0.15), darkGlass);
    busWindshield.position.set(0, 1.9, 2.82);
    minibus.add(busWindshield);
    for (const wx of [-1.0, 1.0]) {
      const sideWindow = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 3.9), darkGlass);
      sideWindow.position.set(wx * 1.02, 1.9, -0.2);
      minibus.add(sideWindow);
    }
    const headlightMat = new THREE.MeshBasicMaterial({ color: 0xffe89a });
    for (const hx of [-0.7, 0.7]) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), headlightMat);
      lamp.position.set(hx, 1.1, 2.84);
      minibus.add(lamp);
    }
    const minibusSpot = rail(0.62, -1, ROAD_WIDTH / 2 + SIDEWALK_WIDTH + 1.6);
    minibus.position.set(minibusSpot.x, 0, minibusSpot.z);
    minibus.rotation.y = this.track.headingAt(0.62);
    props.add(minibus);

    // 3) Bamboo scaffolding shell wrapped over a tong lau frontage.
    const scaffold = new THREE.Group();
    scaffold.name = 'bamboo-scaffolding';
    const bambooMat = new THREE.MeshStandardMaterial({ color: 0xb3a27a, roughness: 0.85 });
    const scaffoldSpot = rail(0.26, -1, ROAD_WIDTH / 2 + SIDEWALK_WIDTH + 5.2);
    scaffold.position.set(scaffoldSpot.x, 0, scaffoldSpot.z);
    scaffold.rotation.y = this.track.headingAt(0.26);
    const scaffoldW = 12;
    const scaffoldD = 4.6;
    const bayStep = 1.5;
    for (let h = 0; h <= 10; h += 1) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 10.5, 5), bambooMat);
      pole.position.set((-1.1) * scaffoldW / 2 + h * bayStep, 5.2, 0);
      if (pole.position.x > scaffoldW * 0.55) {
        pole.position.x = scaffoldW * 0.55;
      }
      scaffold.add(pole);
    }
    for (let depthStep = 0; depthStep < 3; depthStep += 1) {
      for (let lvl = 1.4; lvl < 10; lvl += 1.9) {
        const plank = new THREE.Mesh(new THREE.BoxGeometry(scaffoldW * 0.9, 0.07, 0.42), bambooMat);
        plank.position.set(0, lvl, (depthStep - 1) * scaffoldD / 3);
        scaffold.add(plank);
      }
      for (let xPos = -scaffoldW * 0.42; xPos <= scaffoldW * 0.42; xPos += 1.7) {
        const upright = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 9.8, 5), bambooMat);
        upright.position.set(xPos, 4.9, (depthStep - 1) * scaffoldD / 3);
        scaffold.add(upright);
      }
    }
    // Nets over the bamboo: green construction net screen.
    const netMat = new THREE.MeshStandardMaterial({
      color: 0x4c8d67, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false, roughness: 0.9,
    });
    for (let dt = -1; dt <= 1; dt += 2) {
      const net = new THREE.Mesh(new THREE.BoxGeometry(scaffoldW * 0.86, 8.8, 0.06), netMat);
      net.position.set(0, 4.6, dt * (scaffoldD / 2));
      scaffold.add(net);
    }
    props.add(scaffold);

    // 4) Dai pai dong: two mobile tin-roof street food stalls with stools.
    const stallSpots: [number, number][] = [[0.12, 1], [0.47, -1], [0.81, 1]];
    const stallMat = new THREE.MeshStandardMaterial({ color: 0x3d5c58, roughness: 0.6, metalness: 0.2 });
    const tinMat = new THREE.MeshStandardMaterial({ color: 0x8b9894, roughness: 0.35, metalness: 0.5 });
    const warmLightMat = new THREE.MeshBasicMaterial({ color: 0xffc36b });
    stallSpots.forEach(([progress, side], idx) => {
      const stall = new THREE.Group();
      stall.name = `dai-pai-dong-stall-${idx}`;
      const cart = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.2, 1.6), stallMat);
      cart.position.y = 0.7;
      stall.add(cart);
      const tin = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.12, 2.1), tinMat);
      tin.position.y = 2.45;
      stall.add(tin);
      for (const px of [-1.15, 1.15]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.6, 6), tinMat);
        post.position.set(px, 1.75, -0.7);
        stall.add(post);
      }
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), warmLightMat);
      lantern.position.set(0, 2.28, 0.9);
      stall.add(lantern);
      for (const sx of [-1.6, 1.6]) {
        const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.42, 8), stallMat);
        stool.position.set(sx, 0.42, 1.3);
        stall.add(stool);
      }
      const pos = rail(progress, side, ROAD_WIDTH / 2 + SIDEWALK_WIDTH + 2.4);
      stall.position.set(pos.x, 0.06, pos.z);
      stall.rotation.y = this.track.headingAt(progress);
      props.add(stall);
      const glow = new THREE.PointLight(0xffb65e, 9, 14, 1.8);
      glow.position.set(pos.x, 1.9, pos.z);
      props.add(glow);
    });

    // 5) Red cast-iron post box and a potted palm: Macau/HK street furniture.
    const postboxMat = new THREE.MeshStandardMaterial({ color: 0xc33428, roughness: 0.42, metalness: 0.35 });
    const boxSpot = rail(0.54, 1, ROAD_WIDTH / 2 + SIDEWALK_WIDTH + 1.2);
    const postbox = new THREE.Group();
    postbox.name = 'hong-kong-red-post-box';
    const box = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 1.5, 12), postboxMat);
    box.position.y = 0.85;
    postbox.add(box);
    const boxCap = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), postboxMat);
    boxCap.position.y = 1.6;
    postbox.add(boxCap);
    postbox.position.set(boxSpot.x, 0.04, boxSpot.z);
    props.add(postbox);

    // Palm tree planter: Hong Kong / Macau promenade signature.
    const palmTrunkMat = new THREE.MeshStandardMaterial({ color: 0x5b4a38, roughness: 0.92 });
    const palmLeafMat = new THREE.MeshStandardMaterial({ color: 0x25573b, roughness: 0.8, side: THREE.DoubleSide });
    const planterMat = new THREE.MeshStandardMaterial({ color: 0x6f6a5e, roughness: 0.85 });
    const palmSpots: [number, number][] = [[0.08, -1], [0.3, 1], [0.71, 1], [0.93, -1]];
    palmSpots.forEach(([progress, side], idx) => {
      const palm = new THREE.Group();
      palm.name = `promenade-palm-${idx}`;
      const planter = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 0.5, 10), planterMat);
      planter.position.y = 0.25;
      palm.add(planter);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.22, 3.8 + idx * 0.4, 8), palmTrunkMat);
      trunk.position.y = 2.3 + idx * 0.2;
      trunk.rotation.z = 0.06 * (idx % 2 === 0 ? 1 : -1);
      palm.add(trunk);
      for (let frond = 0; frond < 7; frond += 1) {
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 1.9), palmLeafMat);
        leaf.position.set(Math.cos(frond * 0.9) * 0.6, 4.2 + idx * 0.2, Math.sin(frond * 0.9) * 0.6);
        leaf.rotation.y = frond * 0.9;
        leaf.rotation.x = 0.5;
        palm.add(leaf);
      }
      const pos = rail(progress, side, ROAD_WIDTH / 2 + SIDEWALK_WIDTH + 1.4);
      palm.position.set(pos.x, 0.04, pos.z);
      props.add(palm);
    });

    this.scene.add(props);
    this.highDetailMeshes.push(props);
  }

  private loadSceneryPlates(): void {
    let loader: THREE.TextureLoader;
    try {
      loader = new THREE.TextureLoader();
    } catch {
      return;
    }
    for (const [name, path] of Object.entries(CITY_ASSETS.scenery)) {
      this.loadTextureWithFallback(loader, [path], (texture) => {
        configureColorTexture(texture);
        const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, fog: true });
        const plate = new THREE.Sprite(material);
        plate.name = `scenery-${name}`;
        plate.scale.set(name === 'waterfront' ? 36 : 26, name === 'waterfront' ? 16 : 18, 1);
        const anchor = this.scene.userData.landmarks;
        const target = Array.isArray(anchor) ? anchor[Math.min(anchor.length - 1, name === 'peakTower' ? 1 : name === 'hkcec' ? 0 : name === 'waterfront' ? 2 : anchor.length - 1)] : null;
        if (target instanceof THREE.Object3D) {
          plate.position.copy(target.position);
          plate.position.y += name === 'waterfront' ? 9 : 14;
        } else {
          plate.position.set(0, 16, 30);
        }
        this.scene.add(plate);
      });
    }
  }
  private loadGeneratedTextures(): void {
    let loader: THREE.TextureLoader;
    try {
      loader = new THREE.TextureLoader();
    } catch {
      // TextureLoader can fail synchronously in restricted browser contexts.
      return;
    }

    // Each chain stops at the first available asset, so a missing realistic
    // asset naturally falls back to the original or procedural texture.
    this.loadTextureWithFallback(loader, [CITY_ASSETS.sky], (texture) => this.useSkyTexture(texture));
    this.loadTextureWithFallback(
      loader,
      [CITY_ASSETS.road, CITY_ASSETS.originalRoad],
      (texture) => this.useRoadTexture(texture),
    );
    this.loadGeneratedFacadeTextures(loader);
    this.loadBuildingVariantTextures(loader);
  }

  /** 30 distinct per-building facade textures; each maps to one material slot. */
  private loadBuildingVariantTextures(loader?: THREE.TextureLoader): void {
    const count = CITY_ASSETS.buildingVariants.length;
    if (count === 0) return;
    let textureLoader = loader;
    for (const index of buildingVariantIndices(this.quality, count)) {
      if (this.requestedBuildingVariants.has(index)) continue;
      if (!textureLoader) {
        try {
          textureLoader = new THREE.TextureLoader();
        } catch {
          return;
        }
      }
      // Mark before loading so concurrent setQuality/loadGeneratedTextures
      // calls cannot request the same variant twice.
      this.requestedBuildingVariants.add(index);
      const path = CITY_ASSETS.buildingVariants[index];
      this.loadTextureWithFallback(textureLoader, [path], (texture) => {
        configureColorTexture(texture, BUILDING_VARIANT_WORLD_REPEAT_X, BUILDING_VARIANT_WORLD_REPEAT_Y);
        texture.wrapS = THREE.ClampToEdgeWrapping;
        texture.wrapT = THREE.ClampToEdgeWrapping;
        texture.repeat.set(1, 1);
        texture.needsUpdate = true;
        this.applyBuildingVariantTexture(index, texture);
      });
    }
  }

  /** Drop facade textures that the current quality tier no longer uses. */
  private releaseBuildingVariantsOutsideQuality(): void {
    const keep = new Set(buildingVariantIndices(this.quality, CITY_ASSETS.buildingVariants.length));
    const released: THREE.Texture[] = [];
    for (let index = 0; index < this.buildingVariantTextures.length; index += 1) {
      if (keep.has(index)) continue;
      const texture = this.buildingVariantTextures[index];
      this.buildingVariantTextures[index] = null;
      this.requestedBuildingVariants.delete(index);
      if (texture) released.push(texture);
    }
    this.applyBuildingVariants();
    for (const texture of released) this.releaseTexture(texture);
  }

  /** Assign this variant to its slot and refresh every building facade. */
  private applyBuildingVariantTexture(index: number, texture: THREE.Texture | null): void {
    if (!texture) return;
    const allowed = buildingVariantIndices(this.quality, CITY_ASSETS.buildingVariants.length);
    if (!allowed.includes(index)) {
      // A previous quality tier may still finish loading after the player
      // drops to a cheaper setting. Discard those extras immediately.
      this.requestedBuildingVariants.delete(index);
      this.releaseTexture(texture);
      return;
    }
    // Direct 1:1 painted texture per slot; clamping keeps one city block
    // painted exactly once across its face.
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.repeat.set(1, 1);
    texture.offset.set(0, 0);
    texture.rotation = 0;
    texture.needsUpdate = true;
    this.buildingVariantTextures[index] = texture;
    this.applyBuildingVariants();
  }

  /**
   * Full quality maps each facade slot to its own image. Reduced quality tiers
   * cycle the smaller loaded set across buildings so every facade still gets a
   * painted texture instead of collapsing back to the shared fallback.
   */
  private applyBuildingVariants(): void {
    const day = this.timeOfDay === 'day';
    const loaded = this.buildingVariantTextures.filter((texture): texture is THREE.Texture => texture !== null);
    if (loaded.length === 0) return;
    for (let index = 0; index < this.buildingFacadeMaterials.length; index += 1) {
      const material = this.buildingFacadeMaterials[index];
      const texture = this.buildingVariantTextures[index] ?? loaded[index % loaded.length];
      material.map = texture;
      material.emissiveMap = day ? null : texture;
      material.emissiveIntensity = day ? 0 : 0.22;
      material.roughness = day ? 0.88 : 0.72;
      material.metalness = day ? 0.04 : 0.12;
      material.envMapIntensity = day ? 0.2 : 0.45;
      material.needsUpdate = true;
    }
  }

  private loadGeneratedFacadeTextures(loader: THREE.TextureLoader): void {
    let remaining = CITY_ASSETS.facadeVariants.length;
    let loaded = 0;
    const complete = (): void => {
      remaining -= 1;
      if (this.disposed || remaining > 0 || loaded > 0) return;
      // Preserve the previous single-image behavior when no new variant exists.
      this.loadTextureWithFallback(
        loader,
        [CITY_ASSETS.facade, CITY_ASSETS.originalFacade],
        (texture) => this.useFacadeTexture(texture),
      );
    };
    CITY_ASSETS.facadeVariants.forEach((path, index) => {
      this.loadTextureWithFallback(loader, [path], (texture) => {
        loaded += 1;
        this.useFacadeVariantTexture(index, texture);
        this.loadTextureWithFallback(
          loader,
          [CITY_ASSETS.facadeRoughnessVariants[index]],
          (roughness) => this.useFacadeDataTexture(index, roughness, 'roughness'),
        );
        this.loadTextureWithFallback(
          loader,
          [CITY_ASSETS.facadeBumpVariants[index]],
          (bump) => this.useFacadeDataTexture(index, bump, 'bump'),
        );
      }, complete);
    });
  }

  private loadTextureWithFallback(
    loader: THREE.TextureLoader,
    paths: readonly string[],
    onLoad: (texture: THREE.Texture) => void,
    onSettled?: () => void,
  ): void {
    let finished = false;
    const settle = (): void => {
      if (finished) return;
      finished = true;
      onSettled?.();
    };
    const loadNext = (index: number): void => {
      if (this.disposed || index >= paths.length) {
        settle();
        return;
      }
      let settled = false;
      const fail = (): void => {
        if (settled) return;
        settled = true;
        loadNext(index + 1);
      };
      try {
        loader.load(paths[index], (texture) => {
          if (settled) {
            texture.dispose();
            return;
          }
          settled = true;
          if (this.disposed) {
            texture.dispose();
            settle();
            return;
          }
          this.ownedTextures.add(texture);
          onLoad(texture);
          settle();
        }, undefined, fail);
      } catch {
        fail();
      }
    };
    loadNext(0);
  }

  private useSkyTexture(texture: THREE.Texture): void {
    if (!this.skyMesh) {
      this.releaseTexture(texture);
      return;
    }
    configureColorTexture(texture);
    texture.mapping = THREE.EquirectangularReflectionMapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const previousMaterial = this.skyMesh.material;
    this.skyMaterial = material;
    this.applySkyMaterial();
    if (previousMaterial !== this.skyShaderMaterial && previousMaterial !== material) previousMaterial.dispose();

    // A low-intensity environment gives the wet road subtle reflections without
    // making the city look like a mirror. The renderer caches its PMREM conversion.
    if (this.environmentTexture && this.environmentTexture !== texture) {
      this.releaseTexture(this.environmentTexture);
    }
    this.environmentTexture = texture;
    this.scene.environment = texture;
    this.scene.environmentIntensity = this.timeOfDay === 'day' ? 0.15 : 0.35;
  }

  private useRoadTexture(texture: THREE.Texture): void {
    const material = this.roadMaterial;
    if (!material) {
      this.releaseTexture(texture);
      return;
    }
    configureColorTexture(texture, 3, 55);
    this.roadTexture = texture;
    const day = this.timeOfDay === 'day';
    material.map = day ? null : texture;
    material.color.set(day ? 0x9aa7b4 : 0xffffff);
    material.roughness = day ? 0.82 : 0.58;
    material.metalness = day ? 0.06 : 0.24;
    material.envMapIntensity = day ? 0.25 : 0.7;
    material.needsUpdate = true;
  }

  private useFacadeTexture(texture: THREE.Texture): void {
    if (this.facadeMaterials.length === 0) {
      this.releaseTexture(texture);
      return;
    }
    configureColorTexture(texture, 1.5, 2.5);
    this.fallbackFacadeTexture = texture;
    this.applyFacadeMaterials();
  }

  private useFacadeVariantTexture(index: number, texture: THREE.Texture): void {
    configureColorTexture(texture, GENERATED_FACADE_REPEAT_X, GENERATED_FACADE_REPEAT_Y);
    this.generatedFacadeTextures[index] = texture;
    this.applyFacadeMaterials();
  }

  private useFacadeDataTexture(index: number, texture: THREE.Texture, target: 'roughness' | 'bump'): void {
    configureDataTexture(texture, GENERATED_FACADE_REPEAT_X, GENERATED_FACADE_REPEAT_Y);
    if (target === 'roughness') this.facadeRoughnessTextures[index] = texture;
    else this.facadeBumpTextures[index] = texture;
    this.applyFacadeMaterials();
  }

  private applyFacadeMaterials(): void {
    const day = this.timeOfDay === 'day';
    const generatedIndices = this.generatedFacadeTextures
      .map((texture, index) => texture ? index : -1)
      .filter((index) => index >= 0);
    for (let index = 0; index < this.facadeMaterials.length; index += 1) {
      const material = this.facadeMaterials[index];
      // One loaded image is shared by every material; multiple images are
      // cycled instead of collapsing the city back to a single flat grid.
      const generatedIndex = generatedIndices.length === 0
        ? -1
        : generatedIndices.length === 1
          ? generatedIndices[0]
          : generatedIndices[index % generatedIndices.length];
      const texture = generatedIndex >= 0
        ? this.generatedFacadeTextures[generatedIndex]
        : this.fallbackFacadeTexture ?? this.proceduralFacadeTextures[index % this.proceduralFacadeTextures.length] ?? null;
      const roughness = generatedIndex >= 0 ? this.facadeRoughnessTextures[generatedIndex] : null;
      const bump = generatedIndex >= 0 ? this.facadeBumpTextures[generatedIndex] : null;
      material.map = texture;
      material.emissiveMap = day ? null : texture;
      material.roughnessMap = roughness;
      material.bumpMap = bump;
      material.bumpScale = day ? 0.025 : 0.055;
      material.color.set(day ? 0xb8c4d0 : 0xffffff);
      material.emissive.set(day ? 0x000000 : 0x40516f);
      material.emissiveIntensity = day ? 0 : 0.22;
      material.roughness = day ? 0.88 : 0.72;
      material.metalness = day ? 0.04 : 0.12;
      material.envMapIntensity = day ? 0.2 : 0.45;
      material.needsUpdate = true;
    }
    // Per-building materials keep their per-slot texture clones; only the
    // day/night lighting terms are refreshed here.
    const day2 = this.timeOfDay === 'day';
    const loadedVariants = this.buildingVariantTextures.filter((texture): texture is THREE.Texture => texture !== null);
    for (let index = 0; index < this.buildingFacadeMaterials.length; index += 1) {
      const material = this.buildingFacadeMaterials[index];
      const variant = this.buildingVariantTextures[index]
        ?? (loadedVariants.length > 0 ? loadedVariants[index % loadedVariants.length] : null);
      if (variant) material.map = variant;
      material.emissiveMap = day2 || !material.map ? null : material.map;
      material.emissiveIntensity = day2 ? 0 : 0.22;
      material.roughness = day2 ? 0.88 : 0.72;
      material.metalness = day2 ? 0.04 : 0.12;
      material.envMapIntensity = day2 ? 0.2 : 0.45;
      material.needsUpdate = true;
    }
  }
}
