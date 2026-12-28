import * as THREE from 'three';
import { RaceCar } from './Car';
import type { CarControls, CarTelemetry } from './Car';
import { getCarSpec } from './Cars';
import type { CarSpec } from './Cars';
import { resolveCarCollision, resolveTrackCollision } from './collision';
import { approachThrottle, gearForSpeed, rpmForGear } from './drivetrain';
import { loadCarModelTemplate, loadNeonLanternTemplate, loadTrafficModelTemplates } from './ModelLoader';
import type { TrafficModelTemplates } from './ModelLoader';
import { CityWorld } from './World';
import { CHECKPOINT_COUNT, RaceTrack, ROAD_WIDTH, SIDEWALK_WIDTH } from './Track';
import { recommendedQuality } from '../settings';
import {
  driftComboCommentary,
  eventCommentary,
  finishCommentary,
  getCheckpointName,
  lapCommentary,
  positionCommentary,
} from './RaceText';
import { DEFAULT_RACE_STATE } from './types';
import type {
  GameEvent,
  GameMode,
  GamePhase,
  CarId,
  Quality,
  RouteId,
  RaceGameOptions,
  RaceResult,
  RaceState,
  TouchControl,
  TimeOfDay,
} from './types';

interface AICar {
  car: RaceCar;
  lane: number;
  cruiseSpeed: number;
  startProgress: number;
  lap: number;
  lastProgress: number;
  distance: number;
  finished: boolean;
  finishTime: number;
  traffic: boolean;
}

export interface MinimapPoint {
  x: number;
  y: number;
}

export interface MinimapCar extends MinimapPoint {
  heading: number;
  player: boolean;
  traffic: boolean;
}

export interface MinimapData {
  track: MinimapPoint[];
  cars: MinimapCar[];
}

type RaceGameOptionsWithCallbacks = RaceGameOptions & {
  onPause?: () => void;
  onResume?: () => void;
  onQuit?: () => void;
};

const clamp = THREE.MathUtils.clamp;
/** Largest single-frame forward progress delta accepted as real driving. */
export const MAX_CHECKPOINT_STEP = 0.25;

function normalizeAngle(angle: number): number {
  return THREE.MathUtils.euclideanModulo(angle + Math.PI, Math.PI * 2) - Math.PI;
}

/**
 * True when progress moved across a checkpoint target in the racing direction.
 * Progress grows along the circuit and wraps from 1 back to 0. Reverse motion
 * and implausible jumps (more than a quarter of the lap) never count.
 */
export function crossedCheckpoint(previous: number, current: number, target: number): boolean {
  const forwardDelta = (current - previous + 1) % 1;
  if (forwardDelta <= 0 || forwardDelta > MAX_CHECKPOINT_STEP) return false;
  if (target === 0) return current < previous;
  if (previous <= current) return previous < target && current >= target;
  return target > previous || target <= current;
}

/**
 * Keyboard steering in the game-wide steering convention: +1 turns the car
 * toward screen-left in the chase view (increasing heading), -1 toward
 * screen-right. With the camera behind the car, increasing heading rotates
 * forward toward +X, which is screen-left, so A/Left adds +1 and D/Right
 * subtracts 1.
 */
export function keyboardSteer(keys: ReadonlySet<string>): number {
  const left = keys.has('a') || keys.has('arrowleft');
  const right = keys.has('d') || keys.has('arrowright');
  return (left ? 1 : 0) - (right ? 1 : 0);
}

/**
 * Fixed chase framing: 4.6 behind the car and aimed ahead along its heading.
 * Exported so tests can project steering through the exact camera basis the
 * game renders with.
 */
export function chaseCameraDesired(
  position: THREE.Vector3,
  heading: number,
  speed: number,
): { desired: THREE.Vector3; target: THREE.Vector3 } {
  const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const desired = new THREE.Vector3().copy(position).addScaledVector(forward, -4.6);
  desired.y = 2.8;
  const target = new THREE.Vector3().copy(position).addScaledVector(forward, 5.2 + Math.min(speed, 60) * 0.02);
  target.y = 1.9;
  return { desired, target };
}

export const ARROW_OR_SPACE_KEYS: ReadonlySet<string> = new Set([
  'arrowup',
  'arrowdown',
  'arrowleft',
  'arrowright',
  ' ',
]);

function isElementTarget(target: EventTarget | null): target is Element {
  return typeof Element !== 'undefined' && target instanceof Element;
}

const TEXT_INPUT_TYPES = new Set([
  'range',
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'color',
  'file',
  'image',
  'hidden',
]);

const INTERACTIVE_SELECTOR = 'button, summary, a, input, select, textarea, [contenteditable]:not([contenteditable="false"])';

/** True only for targets where keystrokes are real text entry (not sliders or buttons). */
export function isTextEntryTarget(target: EventTarget | null): boolean {
  if (!isElementTarget(target)) return false;
  if (typeof HTMLTextAreaElement !== 'undefined' && target instanceof HTMLTextAreaElement) return true;
  if (typeof HTMLInputElement !== 'undefined' && target instanceof HTMLInputElement) {
    return !TEXT_INPUT_TYPES.has(target.type.toLowerCase());
  }
  if (typeof HTMLElement !== 'undefined' && target instanceof HTMLElement && target.isContentEditable) return true;
  return target.closest('[contenteditable]:not([contenteditable="false"])') !== null;
}

/** Interactive controls own their keyboard activation, scrolling and slider keys. */
export function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!isElementTarget(target) || typeof target.closest !== 'function') return false;
  return target.closest(INTERACTIVE_SELECTOR) !== null;
}

/**
 * Only an active race swallows Arrow/Space browser defaults, and only when the
 * event target is not an interactive control. This keeps Space activating a
 * focused START/Resume button, arrow scrolling in menus and range/select
 * keyboard interaction working while preserving steering/nitro on the canvas.
 */
export function shouldPreventGameDefault(phase: GamePhase, key: string, target: EventTarget | null): boolean {
  if (isTextEntryTarget(target) || isInteractiveTarget(target)) return false;
  if (phase !== 'racing' && phase !== 'countdown') return false;
  return ARROW_OR_SPACE_KEYS.has(key.toLowerCase());
}

/**
 * Self-contained Three.js race simulation. The UI owns DOM and audio; this
 * class owns the canvas, simulation, input and render loop.
 */
export class RaceGame {
  private readonly canvas: HTMLCanvasElement;
  private readonly options: RaceGameOptionsWithCallbacks;
  private world: CityWorld;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly player: RaceCar;
  private readonly rivals: AICar[] = [];
  private readonly traffic: AICar[] = [];
  private trafficTemplates: TrafficModelTemplates | null = null;
  private lanternTemplate: THREE.Group | null = null;
  private lanternMetalMaterial: THREE.MeshStandardMaterial | null = null;
  private lanternGlowMaterial: THREE.MeshBasicMaterial | null = null;
  private lanternGlowGeometry: THREE.SphereGeometry | null = null;
  private lanternProceduralGeometries: THREE.BufferGeometry[] = [];
  private readonly cityProps: THREE.Group[] = [];
  private cityPropsCreated = false;

  private state: RaceState;
  private mode: GameMode = 'street';
  private quality: Quality;
  private carSpec: CarSpec;
  private route: RouteId;
  private timeOfDay: TimeOfDay;
  private animationId: number | null = null;
  private lastFrameTime = 0;
  private stateAccumulator = 0;
  private elapsed = 0;
  private disposed = false;

  private readonly keys = new Set<string>();
  private readonly touch: Record<TouchControl, number | boolean> = {
    throttle: 0,
    brake: 0,
    nitro: false,
    drift: false,
  };
  private gyroSteer = 0;
  private lastEmittedSteer = 0;
  private throttleHold = 0;
  private gear = 1;
  private rpm = 1000;

  private raceTime = 0;
  private countdown = 3;
  private countdownLast = 3;
  private phaseBeforePause: 'countdown' | 'racing' = 'racing';
  private playerLap = 0;
  private nextCheckpoint = 1;
  private lastPlayerProgress = 0;
  private playerProgress = 0;
  private topSpeed = 0;
  private driftScore = 0;
  private combo = 1;
  private comboTimer = 0;
  private crashCooldown = 0;
  private nitroEventCooldown = 0;
  private messageTimer = 0;
  private finished = false;
  private lastAnnouncedPosition = 1;

  private readonly cameraTarget = new THREE.Vector3();
  private minimapBounds = { minX: 0, maxX: 1, minZ: 0, maxZ: 1 };

  constructor(canvas: HTMLCanvasElement, options: RaceGameOptions) {
    this.canvas = canvas;
    this.options = options;
    this.quality = options.quality ?? recommendedQuality();
    this.carSpec = getCarSpec(options.car ?? 'neon');
    this.route = options.route ?? 'harbour';
    this.timeOfDay = options.timeOfDay ?? 'night';
    this.world = new CityWorld(this.quality, this.route, this.timeOfDay);
    this.world.setTimeOfDay(this.timeOfDay);
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: this.quality !== 'low',
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.timeOfDay === 'day' ? 1.35 : 1.12;
    this.renderer.setClearColor(0x050817, 1);

    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 1200);
    this.player = new RaceCar(this.carSpec.color, true);
    this.player.setSpec(this.carSpec);
    this.world.scene.add(this.player.group);

    const rivalColors = [0xff4fa3, 0xffd166, 0xa78bfa];
    const rivalLanes = [5.25, 1.75, -5.25];
    for (let i = 0; i < 3; i += 1) {
      this.rivals.push(this.createAICar(rivalColors[i], rivalLanes[i], 30 + i * 1.5, 0, false));
    }
    const trafficColors = [0x65758c, 0xf2b632, 0x4c9a8a, 0xf2b632, 0xc4c9d4];
    const trafficLanes = [-4, 3, -2, 4, 0];
    const trafficProgress = [0.18, 0.36, 0.55, 0.73, 0.88];
    for (let i = 0; i < trafficColors.length; i += 1) {
      this.traffic.push(this.createAICar(
        trafficColors[i],
        trafficLanes[i],
        13 + (i % 3) * 1.5,
        trafficProgress[i],
        true,
      ));
    }

    this.state = {
      ...DEFAULT_RACE_STATE,
      car: this.carSpec.id,
      route: this.route,
      timeOfDay: this.timeOfDay,
      totalCheckpoints: CHECKPOINT_COUNT,
      bestTime: this.readBestTime(this.mode),
    };
    this.calculateMinimapBounds();
    this.resetRace(this.mode);
    this.state.phase = 'menu';
    this.state.message = '';
    this.bindEvents();
    this.resize();
    this.updateCamera(1, true);
    this.emitState();
    void this.loadCarModels();
    this.animationId = requestAnimationFrame(this.animate);
  }

  start(mode: GameMode): void {
    if (this.disposed) return;
    // Cancel any menu/intro voice so it cannot bleed into the countdown.
    this.options.audio?.stopVoice?.();
    this.resetRace(mode);
    this.state.phase = 'countdown';
    this.state.countdown = 3;
    this.state.message = 'GET READY';
    this.countdown = 3;
    this.countdownLast = 3;
    this.announceEvent({ type: 'countdown', value: 3 }, 1);
    void this.options.audio?.unlock();
    this.options.audio?.startMusic(mode);
    this.emitState();
  }

  pause(): void {
    if (this.disposed || (this.state.phase !== 'racing' && this.state.phase !== 'countdown')) return;
    this.phaseBeforePause = this.state.phase;
    this.state.phase = 'paused';
    this.state.message = 'PAUSED';
    this.keys.clear();
    this.throttleHold = 0;
    this.options.audio?.setEngine(0, 0, 0);
    this.options.audio?.setSkid(0);
    this.options.audio?.stopMusic();
    this.options.onPause?.();
    this.emitState();
  }

  resume(): void {
    if (this.disposed || this.state.phase !== 'paused') return;
    this.state.phase = this.phaseBeforePause;
    this.state.message = this.state.phase === 'countdown' ? 'GET READY' : '';
    this.lastFrameTime = 0;
    this.options.audio?.startMusic(this.mode);
    this.options.onResume?.();
    this.emitState();
  }

  restart(): void {
    this.start(this.mode);
  }

  quit(): void {
    if (this.disposed) return;
    this.resetRace(this.mode);
    this.state.phase = 'menu';
    this.state.message = '';
    this.state.countdown = 3;
    this.options.audio?.stopVoice?.();
    this.options.audio?.setEngine(0, 0, 0);
    this.options.audio?.setSkid(0);
    this.options.audio?.stopMusic();
    this.options.onQuit?.();
    this.emitState();
  }

  setQuality(quality: Quality): void {
    if (this.disposed) return;
    this.quality = quality;
    this.world.setQuality(quality);
    this.renderer.setPixelRatio(this.pixelRatio());
    this.resize();
    this.applyTrafficModels();
    this.updateCityProps();
  }

  setCar(car: CarId): void {
    if (this.disposed || car === this.carSpec.id || this.state.phase !== 'menu') return;
    this.carSpec = getCarSpec(car);
    this.player.setSpec(this.carSpec);
    this.state.car = car;
    this.emitState();
  }

  /** Rebuild the circuit while preserving the current cars and race mode. */
  setRoute(route: RouteId): void {
    if (this.disposed || route === this.route || this.state.phase !== 'menu') return;
    const previousWorld = this.world;
    const carGroups = [this.player.group, ...this.rivals.map((ai) => ai.car.group), ...this.traffic.map((ai) => ai.car.group)];
    for (const group of carGroups) previousWorld.scene.remove(group);
    for (const prop of this.cityProps) previousWorld.scene.remove(prop);
    previousWorld.dispose();

    this.route = route;
    this.world = new CityWorld(this.quality, this.route, this.timeOfDay);
    for (const group of carGroups) this.world.scene.add(group);
    this.cityProps.length = 0;
    this.cityPropsCreated = false;
    this.calculateMinimapBounds();
    this.resetRace(this.mode);
    this.state.phase = 'menu';
    this.state.message = '';
    this.state.route = route;
    this.updateCamera(1, true);
    this.applyTrafficModels();
    void this.loadLanternModel();
    this.emitState();
  }

  setTimeOfDay(timeOfDay: TimeOfDay): void {
    if (this.disposed) return;
    this.timeOfDay = timeOfDay;
    this.world.setTimeOfDay(timeOfDay);
    this.renderer.toneMappingExposure = timeOfDay === 'day' ? 1.35 : 1.12;
    this.state.timeOfDay = timeOfDay;
    this.emitState();
  }

  setTouchControl(control: TouchControl, value: number | boolean): void {
    this.touch[control] = value;
  }

  setGyroSteer(value: number): void {
    this.gyroSteer = clamp(value, -1, 1);
  }

  /** Normalized track and car positions for a lightweight UI minimap. */
  getMinimapData(): MinimapData {
    const bounds = this.minimapBounds;
    const width = Math.max(1, bounds.maxX - bounds.minX);
    const height = Math.max(1, bounds.maxZ - bounds.minZ);
    const normalize = (point: THREE.Vector3): MinimapPoint => ({
      x: (point.x - bounds.minX) / width,
      y: (point.z - bounds.minZ) / height,
    });
    const track = this.world.track.samples
      .filter((_, index) => index % 8 === 0)
      .map((sample) => normalize(sample.point));
    const cars: MinimapCar[] = [
      { ...normalize(this.player.group.position), heading: this.player.heading, player: true, traffic: false },
      ...this.rivals.map((ai) => ({
        ...normalize(ai.car.group.position),
        heading: ai.car.heading,
        player: false,
        traffic: false,
      })),
      ...this.traffic.map((ai) => ({
        ...normalize(ai.car.group.position),
        heading: ai.car.heading,
        player: false,
        traffic: true,
      })),
    ];
    return { track, cars };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.animationId !== null) cancelAnimationFrame(this.animationId);
    this.animationId = null;
    this.unbindEvents();
    this.options.audio?.stopMusic();
    // Detach everything RaceGame owns before the world traverses the scene:
    // shared car-template geometries and lantern resources are released once,
    // by their actual owners, instead of by World.dispose()'s scene traversal.
    const cars = [this.player, ...this.rivals.map((ai) => ai.car), ...this.traffic.map((ai) => ai.car)];
    for (const car of cars) {
      this.world.scene.remove(car.group);
      car.dispose();
    }
    for (const prop of this.cityProps) this.world.scene.remove(prop);
    this.cityProps.length = 0;
    this.world.dispose();
    this.disposeLanternResources();
    this.renderer.dispose();
  }

  private disposeLanternResources(): void {
    this.lanternMetalMaterial?.dispose();
    this.lanternMetalMaterial = null;
    this.lanternGlowMaterial?.dispose();
    this.lanternGlowMaterial = null;
    this.lanternGlowGeometry?.dispose();
    this.lanternGlowGeometry = null;
    for (const geometry of this.lanternProceduralGeometries) geometry.dispose();
    this.lanternProceduralGeometries = [];
  }

  private createAICar(
    color: number,
    lane: number,
    cruiseSpeed: number,
    startProgress: number,
    traffic: boolean,
  ): AICar {
    const car = new RaceCar(color);
    this.world.scene.add(car.group);
    return {
      car,
      lane,
      cruiseSpeed,
      startProgress,
      lap: 0,
      lastProgress: startProgress,
      distance: 0,
      finished: false,
      finishTime: 0,
      traffic,
    };
  }

  private async loadCarModels(): Promise<void> {
    // The optional prop must never hold up player or traffic integration.
    void this.loadLanternModel();
    try {
      const [playerTemplate, trafficTemplates] = await Promise.all([
        loadCarModelTemplate(),
        loadTrafficModelTemplates(),
      ]);
      if (this.disposed) return;
      if (playerTemplate) {
        // Share the existing player geometry across the player and rivals.
        const cars = [this.player, ...this.rivals.map((ai) => ai.car)];
        for (const car of cars) {
          if (this.disposed) return;
          car.setModel(playerTemplate);
        }
      }
      this.trafficTemplates = trafficTemplates;
      this.applyTrafficModels();
    } catch {
      // Parsing or cloning failures leave the procedural cars in place.
    }
  }

  private async loadLanternModel(): Promise<void> {
    try {
      const template = await loadNeonLanternTemplate();
      if (this.disposed) return;
      this.lanternTemplate = template;
      this.createCityProps();
    } catch {
      if (!this.disposed) this.createCityProps();
    }
  }

  private applyTrafficModels(): void {
    if (this.quality === 'low') {
      for (const ai of this.traffic) ai.car.setModel(null);
      return;
    }
    const templates = this.trafficTemplates;
    if (!templates) return;
    this.traffic.forEach((ai, index) => {
      const template = index % 2 === 0 ? templates.sedan : templates.taxi;
      if (!template) return;
      try {
        ai.car.setModel(template);
      } catch {
        // A bad clone leaves this traffic car on its procedural fallback.
      }
    });
  }

  private createCityProps(): void {
    if (this.cityPropsCreated || this.disposed) return;
    this.cityPropsCreated = true;
    // Route switches rebuild the prop groups; keep their GPU resources shared
    // so switching circuits does not accumulate materials or geometries.
    const metal = this.lanternMetalMaterial ?? (this.lanternMetalMaterial = new THREE.MeshStandardMaterial({
      color: 0x171a24,
      metalness: 0.82,
      roughness: 0.28,
      emissive: 0x220806,
      emissiveIntensity: 0.22,
    }));
    const glowMaterial = this.lanternGlowMaterial ?? (this.lanternGlowMaterial = new THREE.MeshBasicMaterial({
      color: 0xff6254,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    const progresses = [0.04, 0.29, 0.54, 0.79];
    for (let index = 0; index < progresses.length; index += 1) {
      const side = index % 2 === 0 ? -1 : 1;
      const progress = progresses[index];
      // Push lantern props past the sidewalk so they never block the chase view.
      const point = this.world.track.pointAt(
        progress,
        side * (ROAD_WIDTH / 2 + SIDEWALK_WIDTH + 2.6),
      );
      const prop = new THREE.Group();
      prop.name = 'neon-lantern-prop';
      prop.position.set(point.x, 0.13, point.z);
      prop.rotation.y = this.world.track.headingAt(progress);

      let visual: THREE.Object3D;
      try {
        if (!this.lanternTemplate) throw new Error('Lantern template unavailable');
        visual = this.lanternTemplate.clone(true);
        visual.traverse((object) => {
          if (object instanceof THREE.Mesh) object.material = metal;
        });
      } catch {
        visual = this.createProceduralLantern(metal);
      }
      prop.add(visual, this.createLanternGlow(glowMaterial));
      this.world.scene.add(prop);
      this.cityProps.push(prop);
    }
    this.updateCityProps();
  }

  private createProceduralLantern(material: THREE.Material): THREE.Group {
    const group = new THREE.Group();
    if (this.lanternProceduralGeometries.length === 0) {
      this.lanternProceduralGeometries = [
        new THREE.CylinderGeometry(0.28, 0.36, 0.22, 8),
        new THREE.CylinderGeometry(0.09, 0.14, 3.25, 8),
        new THREE.CylinderGeometry(0.32, 0.42, 0.82, 6),
        new THREE.ConeGeometry(0.48, 0.32, 6),
        new THREE.SphereGeometry(0.09, 8, 6),
      ];
    }
    const heights = [0.11, 1.85, 3.75, 4.31, 4.55];
    this.lanternProceduralGeometries.forEach((geometry, index) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.y = heights[index];
      group.add(mesh);
    });
    return group;
  }

  private createLanternGlow(material: THREE.MeshBasicMaterial): THREE.Group {
    const group = new THREE.Group();
    const geometry = this.lanternGlowGeometry ?? (this.lanternGlowGeometry = new THREE.SphereGeometry(0.28, 12, 8));
    const core = new THREE.Mesh(geometry, material);
    core.position.y = 4.0;
    core.scale.set(1, 1.35, 1);
    core.userData.lanternGlow = true;
    const light = new THREE.PointLight(0xff6b4a, 8, 15, 2);
    light.position.y = 4.0;
    group.add(core, light);
    return group;
  }

  private updateCityProps(): void {
    const count = this.quality === 'high' ? 4 : this.quality === 'medium' ? 2 : 0;
    this.cityProps.forEach((prop, index) => {
      const visible = index < count;
      prop.visible = visible;
      prop.traverse((object) => {
        if (object instanceof THREE.PointLight) object.visible = visible && this.quality === 'high';
      });
    });
  }

  private resetRace(mode: GameMode): void {
    this.mode = mode;
    this.raceTime = 0;
    this.countdown = 3;
    this.countdownLast = 3;
    this.phaseBeforePause = 'racing';
    this.playerLap = 0;
    this.nextCheckpoint = 1;
    this.lastPlayerProgress = 0;
    this.playerProgress = 0;
    this.topSpeed = 0;
    this.driftScore = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.crashCooldown = 0;
    this.nitroEventCooldown = 0;
    this.messageTimer = 0;
    this.finished = false;
    this.lastAnnouncedPosition = 1;
    this.keys.clear();
    this.touch.throttle = 0;
    this.touch.brake = 0;
    this.touch.nitro = false;
    this.touch.drift = false;
    this.gyroSteer = 0;
    this.throttleHold = 0;
    this.gear = 1;
    this.rpm = 1000;

    this.state = {
      ...DEFAULT_RACE_STATE,
      phase: 'countdown',
      car: this.carSpec.id,
      gear: this.gear,
      rpm: this.rpm,
      mode,
      route: this.route,
      timeOfDay: this.timeOfDay,
      totalLaps: mode === 'time' ? 1 : 2,
      totalCheckpoints: CHECKPOINT_COUNT,
      totalRacers: 4,
      bestTime: this.readBestTime(mode),
      countdown: 3,
      message: 'GET READY',
    };

    this.placeCar(this.player, 0, -1.75);
    for (const ai of this.rivals) {
      ai.lap = 0;
      ai.lastProgress = 0;
      ai.distance = 0;
      ai.finished = false;
      ai.finishTime = 0;
      this.placeCar(ai.car, 0, ai.lane);
    }
    for (const ai of this.traffic) {
      ai.lap = 0;
      ai.lastProgress = ai.startProgress;
      ai.distance = 0;
      ai.finished = false;
      ai.finishTime = 0;
      this.placeCar(ai.car, ai.startProgress, ai.lane);
    }
    this.updateCamera(1, true);
    // A restart during a race must not let the previous engine/skid loops play
    // through the countdown.
    this.options.audio?.setEngine(0, 0, 0);
    this.options.audio?.setSkid(0);
  }

  private placeCar(car: RaceCar, progress: number, lane: number): void {
    car.setTransform(this.world.track.pointAt(progress, lane), this.world.track.headingAt(progress));
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('resize', this.onResize);
  }

  private unbindEvents(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.onResize);
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (isTextEntryTarget(event.target)) return;
    const key = event.key.toLowerCase();
    if (key === 'escape') {
      event.preventDefault();
      // The host may already own Escape (the supplied main.ts does). Only
      // toggle here when an explicit pause callback was supplied.
      if (this.options.onPause) {
        if (this.state.phase === 'paused') this.resume();
        else this.pause();
      }
      return;
    }
    if (ARROW_OR_SPACE_KEYS.has(key)) {
      // Focused controls own Space/arrows (activation, scrolling, slider
      // adjustment); only swallow their browser defaults while racing on canvas.
      const racing = this.state.phase === 'racing' || this.state.phase === 'countdown';
      if (isInteractiveTarget(event.target) || !racing) return;
      event.preventDefault();
    }
    this.keys.add(key);
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.key.toLowerCase());
  };

  private readonly onBlur = (): void => {
    this.keys.clear();
  };

  private readonly onResize = (): void => {
    this.resize();
  };

  private readonly animate = (time: number): void => {
    if (this.disposed) return;
    const dt = this.lastFrameTime === 0 ? 0 : Math.min((time - this.lastFrameTime) / 1000, 0.05);
    this.lastFrameTime = time;
    this.elapsed += dt;

    if (this.state.phase === 'countdown') this.updateCountdown(dt);
    else if (this.state.phase === 'racing') this.updateRace(dt);

    this.world.update(dt, this.elapsed, this.camera.position);
    this.updateCamera(dt);
    this.renderer.render(this.world.scene, this.camera);
    this.emitSteer();

    this.stateAccumulator += dt;
    if (this.stateAccumulator >= 0.08) {
      this.stateAccumulator = 0;
      this.emitState();
    }
    this.animationId = requestAnimationFrame(this.animate);
  };

  private updateCountdown(dt: number): void {
    this.countdown = Math.max(0, this.countdown - dt);
    const next = Math.ceil(this.countdown);
    if (next !== this.countdownLast && next > 0) {
      this.countdownLast = next;
      this.state.countdown = next;
      this.announceEvent({ type: 'countdown', value: next }, 1);
    }
    if (this.countdown <= 0) {
      this.state.phase = 'racing';
      this.state.countdown = 0;
      this.phaseBeforePause = 'racing';
      this.announceEvent({ type: 'go' }, 1);
      this.emitState();
    }
  }

  private updateRace(dt: number): void {
    this.raceTime += dt;
    this.state.time = this.raceTime;
    this.crashCooldown = Math.max(0, this.crashCooldown - dt);
    this.nitroEventCooldown = Math.max(0, this.nitroEventCooldown - dt);
    if (this.messageTimer > 0) {
      this.messageTimer -= dt;
      if (this.messageTimer <= 0) this.state.message = '';
    }

    this.updateThrottle(dt);
    const controls = this.getPlayerControls();
    const wantsNitro = controls.nitro && this.state.nitro > 0;
    this.player.boosting = wantsNitro;
    if (wantsNitro) {
      this.state.nitro = Math.max(0, this.state.nitro - dt * 24);
      if (this.nitroEventCooldown <= 0) {
        this.nitroEventCooldown = 0.7;
        this.announceEvent({ type: 'nitro' }, 0.7);
      }
    } else {
      this.state.nitro = Math.min(100, this.state.nitro + dt * 3.5);
    }

    const telemetry = this.player.update(dt, controls);
    this.topSpeed = Math.max(this.topSpeed, telemetry.speed * 3.6);
    let projection = this.world.track.nearest(this.player.group.position);
    this.handleTrackCollision(this.player, projection, true);
    projection = this.world.track.nearest(this.player.group.position);
    this.playerProgress = projection.progress;
    this.handleCheckpoints(projection.progress);
    if (this.finished) {
      this.emitState();
      return;
    }
    this.updateDrift(dt, telemetry, controls);

    for (const ai of this.rivals) this.updateAI(ai, dt);
    for (const ai of this.traffic) this.updateAI(ai, dt);
    this.handleCarCollisions();

    this.state.speed = telemetry.speed * 3.6;
    this.updateDrivetrain(dt, controls.throttle);
    this.state.lap = Math.min(this.playerLap + 1, this.state.totalLaps);
    this.state.position = this.calculatePosition();
    if (this.state.position !== this.lastAnnouncedPosition) {
      this.lastAnnouncedPosition = this.state.position;
      if (this.messageTimer <= 0) {
        this.setMessage(positionCommentary(this.state.position, this.state.totalRacers), 1);
      }
    }
    this.state.driftScore = Math.floor(this.driftScore);
    this.state.combo = this.combo;
    this.options.audio?.setEngine(this.state.speed, this.state.rpm, controls.throttle);
    this.options.audio?.setSkid(telemetry.drifting ? 1 : 0);
  }

  private getPlayerControls(): CarControls {
    const key = (...names: string[]): boolean => names.some((name) => this.keys.has(name));
    let steer = keyboardSteer(this.keys);
    steer += this.gyroSteer;
    const throttle = this.throttleHold;
    let brake = key('s', 'arrowdown') ? 1 : 0;
    if (typeof this.touch.brake === 'number') brake = Math.max(brake, this.touch.brake);
    if (this.touch.brake === true) brake = 1;
    const nitro = key(' ', 'spacebar')
      || this.touch.nitro === true
      || (typeof this.touch.nitro === 'number' && this.touch.nitro > 0.5);
    const drift = key('shift')
      || this.touch.drift === true
      || (typeof this.touch.drift === 'number' && this.touch.drift > 0.5);
    return {
      throttle: clamp(throttle, 0, 1),
      brake: clamp(brake, 0, 1),
      steer: clamp(steer, -1, 1),
      nitro,
      drift,
    };
  }

  private throttleInput(): number {
    const key = (...names: string[]): boolean => names.some((name) => this.keys.has(name));
    let input = key('w', 'arrowup') ? 1 : 0;
    if (typeof this.touch.throttle === 'number') input = Math.max(input, this.touch.throttle);
    if (this.touch.throttle === true) input = 1;
    return clamp(input, 0, 1);
  }

  private updateThrottle(dt: number): void {
    this.throttleHold = approachThrottle(this.throttleHold, this.throttleInput(), dt);
  }

  private updateDrivetrain(dt: number, throttle: number): void {
    this.gear = gearForSpeed(this.state.speed, this.gear);
    const targetRpm = rpmForGear(this.state.speed, this.gear, throttle);
    this.rpm = THREE.MathUtils.lerp(this.rpm, targetRpm, 1 - Math.exp(-10 * dt));
    this.state.gear = this.gear;
    this.state.rpm = this.rpm;
  }

  private updateAI(ai: AICar, dt: number): void {
    const projection = this.world.track.nearest(ai.car.group.position);
    const previousProgress = ai.lastProgress;
    ai.distance += ai.car.velocity.length() * dt;
    if (!ai.traffic && !ai.finished && previousProgress > 0.75 && projection.progress < 0.25
      && ai.distance > this.world.track.length * 0.45) {
      ai.lap += 1;
      if (ai.lap >= this.state.totalLaps) {
        ai.finished = true;
        ai.finishTime = this.raceTime;
      }
    }
    ai.lastProgress = projection.progress;

    if (ai.finished) {
      ai.car.update(dt, { throttle: 0, brake: 1, steer: 0, drift: false, nitro: false });
      this.handleTrackCollision(ai.car, this.world.track.nearest(ai.car.group.position), false);
      return;
    }

    const speed = ai.car.velocity.length();
    const lookahead = Math.max(5, Math.min(24, Math.floor(5 + speed * 0.38)));
    const targetProgress = (projection.progress + lookahead / this.world.track.sampleCount) % 1;
    const target = this.world.track.pointAt(targetProgress, ai.lane);
    const desiredHeading = Math.atan2(
      target.x - ai.car.group.position.x,
      target.z - ai.car.group.position.z,
    );
    const difference = normalizeAngle(desiredHeading - ai.car.heading);
    const corner = Math.abs(difference);
    const recovery = projection.distance > ROAD_WIDTH * 0.65;
    const targetSpeed = recovery ? 10 : ai.cruiseSpeed * (corner > 0.45 ? 0.52 : corner > 0.2 ? 0.78 : 1);
    const controls: CarControls = {
      throttle: speed < targetSpeed ? 1 : 0,
      brake: speed > targetSpeed + 4 ? 1 : 0,
      steer: clamp(difference * 1.7, -1, 1),
      drift: !ai.traffic && corner > 0.34 && speed > 18,
      nitro: false,
    };
    ai.car.update(dt, controls);
    this.handleTrackCollision(ai.car, this.world.track.nearest(ai.car.group.position), false);
  }

  private handleTrackCollision(
    target: RaceCar,
    projection: ReturnType<RaceTrack['nearest']>,
    isPlayer: boolean,
  ): void {
    const limit = ROAD_WIDTH / 2 - 1.15;
    const collided = resolveTrackCollision(
      { position: target.group.position, velocity: target.velocity },
      projection.right,
      projection.lateral,
      limit,
    );
    if (collided && isPlayer) this.registerCrash();
  }

  private registerCrash(): void {
    if (this.crashCooldown > 0) return;
    this.crashCooldown = 0.65;
    this.combo = 1;
    this.comboTimer = 0;
    this.announceEvent({ type: 'crash' }, 0.8);
  }

  private handleCarCollisions(): void {
    const cars = [this.player, ...this.rivals.map((ai) => ai.car), ...this.traffic.map((ai) => ai.car)];
    for (let i = 0; i < cars.length; i += 1) {
      for (let j = i + 1; j < cars.length; j += 1) {
        const a = cars[i];
        const b = cars[j];
        const collided = resolveCarCollision(
          { position: a.group.position, velocity: a.velocity },
          { position: b.group.position, velocity: b.velocity },
        );
        if (collided && (a === this.player || b === this.player)) this.registerCrash();
      }
    }
  }

  private handleCheckpoints(progress: number): void {
    const previous = this.lastPlayerProgress;
    const delta = (progress - previous + 1) % 1;
    this.lastPlayerProgress = progress;
    if (delta > MAX_CHECKPOINT_STEP) return;
    const target = this.nextCheckpoint / CHECKPOINT_COUNT;
    if (!crossedCheckpoint(previous, progress, target)) return;

    if (this.nextCheckpoint === 0) {
      this.playerLap += 1;
      this.nextCheckpoint = 1;
      this.state.checkpoint = 0;
      const nextLap = this.playerLap + 1;
      if (this.playerLap < this.state.totalLaps) {
        this.announceEvent(
          { type: 'lap', value: nextLap },
          1.5,
          lapCommentary(nextLap, this.state.totalLaps),
        );
      }
      if (this.playerLap >= this.state.totalLaps) {
        this.finishRace();
      } else {
        this.emitState();
      }
      return;
    }

    this.state.checkpoint = this.nextCheckpoint;
    this.nextCheckpoint = (this.nextCheckpoint + 1) % CHECKPOINT_COUNT;
    if (this.nextCheckpoint === 0) this.state.checkpoint = CHECKPOINT_COUNT;
    const checkpoint = this.state.checkpoint;
    this.announceEvent(
      { type: 'checkpoint', value: checkpoint },
      1.4,
      `CHECKPOINT ${checkpoint}/${CHECKPOINT_COUNT} — ${getCheckpointName(checkpoint)}`,
    );
    this.emitState();
  }

  private updateDrift(dt: number, telemetry: CarTelemetry, controls: CarControls): void {
    const previousCombo = this.combo;
    if (telemetry.drifting) {
      this.comboTimer += dt;
      this.combo = Math.min(5, 1 + Math.floor(this.comboTimer / 1.5));
      this.driftScore += Math.abs(telemetry.lateralSpeed) * dt * 12 * this.combo;
    } else if (!controls.drift) {
      this.comboTimer = 0;
      this.combo = 1;
    }
    if (this.combo > previousCombo && this.messageTimer <= 0) {
      this.setMessage(driftComboCommentary(this.combo, Math.floor(this.driftScore)), 1);
    }
  }

  private calculatePosition(): number {
    const playerProgress = this.playerLap + this.playerProgress;
    let position = 1;
    for (const ai of this.rivals) {
      if (ai.finished) {
        if (!this.finished || ai.finishTime <= this.raceTime) position += 1;
      } else if (ai.lap + ai.lastProgress > playerProgress + 0.002) {
        position += 1;
      }
    }
    return clamp(position, 1, 4);
  }

  private finishRace(): void {
    if (this.finished) return;
    this.finished = true;
    const position = this.calculatePosition();
    const previousBest = this.readBestTime(this.mode);
    const newRecord = previousBest === null || this.raceTime < previousBest;
    if (newRecord) this.writeBestTime(this.mode, this.raceTime);
    const bestTime = newRecord ? this.raceTime : previousBest;
    const result: RaceResult = {
      mode: this.mode,
      time: this.raceTime,
      bestTime,
      position,
      topSpeed: Math.round(this.topSpeed),
      driftScore: Math.floor(this.driftScore),
      checkpoints: Math.min(
        this.playerLap * CHECKPOINT_COUNT + this.state.checkpoint,
        this.state.totalLaps * CHECKPOINT_COUNT,
      ),
      newRecord,
    };
    this.state.phase = 'finished';
    this.state.result = result;
    this.state.bestTime = bestTime;
    this.state.position = position;
    const finishText = finishCommentary(this.raceTime);
    this.setMessage(position === 1 ? `VICTORY // ${finishText}` : finishText, 2);
    this.options.audio?.setEngine(0, 0, 0);
    this.options.audio?.setSkid(0);
    this.options.audio?.stopMusic();
    this.emitEvent({ type: 'finish', value: this.raceTime });
    this.emitState();
  }

  private setMessage(message: string, duration: number): void {
    this.state.message = message;
    this.messageTimer = duration;
  }

  private announceEvent(event: GameEvent, duration: number, commentary = eventCommentary(event)): void {
    if (commentary) this.setMessage(commentary, duration);
    this.emitEvent(event);
  }

  private updateCamera(dt: number, snap = false): void {
    const position = this.player.group.position;
    const desired = new THREE.Vector3();
    const target = new THREE.Vector3();
    if (this.state.phase === 'menu') {
      const angle = this.elapsed * 0.08;
      desired.set(position.x + Math.sin(angle) * 18, 8, position.z + Math.cos(angle) * 18);
      target.set(position.x, 1, position.z);
    } else {
      const speed = this.player.velocity.length();
      // Fixed chase framing: distance and height do not grow with speed, so
      // the car stays the same size from launch through top speed instead of
      // receding as the throttle opens. Only the look-ahead target shifts a
      // touch with speed to keep the horizon ahead of the nose.
      const pose = chaseCameraDesired(position, this.player.heading, speed);
      desired.copy(pose.desired);
      target.copy(pose.target);
    }
    const factor = snap ? 1 : 1 - Math.exp(-5 * Math.max(dt, 0));
    // Full feed-forward for the chase offset: a damped lerp toward a moving
    // world-space target trails the car by roughly velocity/5, which is why
    // the gap visibly grew from launch to top speed. Compensate by targeting
    // where the damped camera will settle: desired + velocity * (1-f)/(5*dt…)
    // Equivalently, lead the target by velocity/factor * dt worth of chasing.
    if (this.state.phase === 'racing' || this.state.phase === 'countdown') {
      // Steady-state lag for c_{n+1}=c_n+(d-c_n)*f with d moving v*dt is
      // v*dt*(1-f)/f. Cancel it exactly by shifting desired forward.
      const lagComp = dt > 0 ? dt * (1 - factor) / factor : 0;
      desired.addScaledVector(this.player.velocity, lagComp);
      target.addScaledVector(this.player.velocity, lagComp);
    }
    this.camera.position.lerp(desired, factor);
    this.cameraTarget.lerp(target, factor);
    this.camera.lookAt(this.cameraTarget);
  }

  private resize(): void {
    const width = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const height = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private pixelRatio(): number {
    const deviceRatio = window.devicePixelRatio || 1;
    if (this.quality === 'low') return 1;
    if (this.quality === 'medium') return Math.min(deviceRatio, 1.5);
    return Math.min(deviceRatio, 2);
  }

  private calculateMinimapBounds(): void {
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (const sample of this.world.track.samples) {
      minX = Math.min(minX, sample.point.x);
      maxX = Math.max(maxX, sample.point.x);
      minZ = Math.min(minZ, sample.point.z);
      maxZ = Math.max(maxZ, sample.point.z);
    }
    this.minimapBounds = { minX, maxX, minZ, maxZ };
  }

  private bestTimeKey(mode: GameMode): string {
    // Route geometry changed; short-circuit records are not comparable.
    return `neon-harbour-best-v2-${this.route}-${mode}`;
  }

  private readBestTime(mode: GameMode): number | null {
    try {
      const value = Number.parseFloat(localStorage.getItem(this.bestTimeKey(mode)) ?? '');
      return Number.isFinite(value) && value > 0 ? value : null;
    } catch {
      return null;
    }
  }

  private writeBestTime(mode: GameMode, time: number): void {
    try {
      localStorage.setItem(this.bestTimeKey(mode), time.toFixed(3));
    } catch {
      // Storage can be unavailable in private browsing; the race still works.
    }
  }

  private emitState(): void {
    this.options.onState({
      ...this.state,
      result: this.state.result ? { ...this.state.result } : undefined,
    });
    this.emitSteer();
  }

  /** Publish steering only when it changes and only while a race is live. */
  private emitSteer(): void {
    const active = this.state.phase === 'racing' || this.state.phase === 'countdown';
    const steer = active ? this.getPlayerControls().steer : 0;
    if (steer === this.lastEmittedSteer) return;
    this.lastEmittedSteer = steer;
    this.options.onSteer?.(steer);
  }

  private emitEvent(event: GameEvent): void {
    this.options.onEvent(event);
  }
}
