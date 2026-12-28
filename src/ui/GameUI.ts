import '../styles.css';
import { CAR_OPTIONS } from '../game/Cars';
import { publicUrl } from '../baseUrl';
import { ROUTE_OPTIONS } from '../game/Track';
import { getCheckpointName, getModeTagline, getRaceBriefing } from '../game/RaceText';
import { DEFAULT_RACE_STATE } from '../game/types';
import type { CarId, GameMode, GyroStatus, Quality, RaceState, RouteId, TimeOfDay, TouchControl } from '../game/types';

/** Callbacks used by the interface to communicate with the race controller. */
export interface UICallbacks {
  onStart(mode: GameMode): void;
  onResume(): void;
  onRestart(): void;
  onQuit(): void;
  onPause(): void;
  onQualityChange(quality: Quality): void;
  onCarChange(car: CarId): void;
  onRouteChange(route: RouteId): void;
  onTimeOfDayChange(timeOfDay: TimeOfDay): void;
  onGyroToggle(): void;
  /** Volume is normalized to the range 0–1. */
  onVolumeChange(volume: number): void;
  onMuteChange(muted: boolean): void;
  onUiSound?(): void;
  /** Touch controls are boolean; steering comes from gyro or keyboard input. */
  onTouch(control: TouchControl, value: number | boolean): void;
}

export interface MinimapPoint {
  x: number;
  y: number;
}

export interface MinimapCarData {
  x: number;
  y: number;
  heading: number;
  player: boolean;
  traffic: boolean;
}

export interface MinimapData {
  track: MinimapPoint[];
  cars: MinimapCarData[];
}

export interface UISettings {
  volume?: number;
  muted?: boolean;
  quality?: Quality;
  car?: CarId;
  route?: RouteId;
  timeOfDay?: TimeOfDay;
}

interface ActiveTouch {
  control: TouchControl;
  element: HTMLButtonElement;
  startX: number;
  startY: number;
}

/** Pointer release remembered just long enough to classify the click it generates. */
interface PointerRelease {
  pointerId: number;
  moved: boolean;
  at: number;
}

interface MinimapTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

const FALLBACK_MINIMAP_PATH = 'M42 142C18 112 34 82 62 60C88 50 102 24 132 38C164 52 154 88 132 102C108 118 126 150 94 154C70 158 58 150 42 142Z';
const TOUCH_DRAG_THRESHOLD_PX = 8;
const DRAG_CLICK_SUPPRESSION_MS = 400;
const NON_TEXT_INPUT_TYPES = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'color', 'image', 'hidden']);

const MODE_DETAILS: Record<GameMode, { label: string; description: string }> = {
  street: { label: getRaceBriefing('street').title, description: getModeTagline('street') },
  time: { label: getRaceBriefing('time').title, description: getModeTagline('time') },
  drift: { label: getRaceBriefing('drift').title, description: getModeTagline('drift') },
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

const formatTime = (seconds: number): string => {
  const totalMilliseconds = Math.max(0, Math.floor((Number.isFinite(seconds) ? seconds : 0) * 1000));
  const minutes = Math.floor(totalMilliseconds / 60000);
  const secs = Math.floor((totalMilliseconds % 60000) / 1000);
  const milliseconds = totalMilliseconds % 1000;
  return `${minutes}:${secs.toString().padStart(2, '0')}.${milliseconds.toString().padStart(3, '0')}`;
};

const formatScore = (value: number): string =>
  Math.round(Number.isFinite(value) ? value : 0).toLocaleString('en-US');

const settingsMarkup = (): string => `
  <div class="nh-settings" role="group" aria-label="Race settings">
    <div class="nh-settings__heading"><span>SETTINGS</span><i aria-hidden="true"></i></div>
    <label class="nh-setting nh-setting--volume">
      <span class="nh-setting__label">MASTER VOLUME <output data-volume-output>65%</output></span>
      <input data-setting="volume" type="range" min="0" max="1" step="0.01" value="0.65" aria-label="Master volume" />
    </label>
    <div class="nh-setting__row">
      <button class="nh-mute" type="button" data-setting="mute" aria-pressed="false">
        <span data-mute-icon aria-hidden="true">◉</span><span data-mute-label>SOUND ON</span>
      </button>
      <label class="nh-quality">
        <span>QUALITY</span>
        <select data-setting="quality" aria-label="Graphics quality">
          <option value="low">LOW</option>
          <option value="medium">MEDIUM</option>
          <option value="high" selected>HIGH</option>
        </select>
      </label>
    </div>
  </div>
`;

/**
 * Neon Harbour's dependency-free interface layer.
 *
 * The root is intentionally pointer-transparent while racing so the 3D canvas
 * remains usable. Interactive controls opt back into pointer events.
 */
export class GameUI {
  private root: HTMLElement;
  private callbacks: UICallbacks;
  private state: RaceState = { ...DEFAULT_RACE_STATE };
  private previousPhase: RaceState['phase'] | null = null;
  private selectedMode: GameMode = DEFAULT_RACE_STATE.mode;
  private selectedCar: CarId = DEFAULT_RACE_STATE.car;
  private selectedRoute: RouteId = DEFAULT_RACE_STATE.route;
  private timeOfDay: TimeOfDay = DEFAULT_RACE_STATE.timeOfDay;
  private gyroStatus: GyroStatus = 'default';
  private volume = 0.65;
  private muted = false;
  private quality: Quality = 'high';
  private lastGameMessage = '';
  private messageTimer: number | null = null;
  private activeTouches = new Map<number, ActiveTouch>();
  /** Pointer ids that rolled beyond the tap threshold during their current press. */
  private draggedPointers = new Set<number>();
  /** Recent pointer releases, newest last, used to match the click they generate. */
  private releasedPointers: PointerRelease[] = [];
  private lastSteer: number | null = null;
  private minimapProvider: (() => MinimapData | null) | null = null;

  private menu!: HTMLElement;
  private hud!: HTMLElement;
  private touchControls!: HTMLElement;
  private countdown!: HTMLElement;
  private pause!: HTMLElement;
  private results!: HTMLElement;
  private message!: HTMLElement;
  private turnCue!: HTMLElement;
  private loading!: HTMLElement;
  private drift!: HTMLElement;
  private resultRecord!: HTMLElement;
  private minimapRoute!: SVGPathElement;
  private minimapRouteHalo!: SVGPathElement;
  private minimapCheckpoints!: SVGGElement;
  private minimapProviderCars!: SVGGElement;
  private minimapCar!: SVGCircleElement;
  private minimapCarNodes: SVGGElement[] = [];

  constructor(root: HTMLElement, callbacks: UICallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.root.classList.add('nh-ui');
    this.root.innerHTML = `
      <section class="nh-menu nh-screen" data-screen="menu" aria-labelledby="nh-title">
        <div class="nh-menu__art" aria-hidden="true"></div>
        <div class="nh-menu__shade" aria-hidden="true"></div>
        <div class="nh-menu__content">
          <header class="nh-brand">
            <div class="nh-brand__mark" aria-hidden="true"><span>NH</span><i></i></div>
            <div class="nh-brand__copy">
              <p class="nh-eyebrow">HONG KONG <span>//</span> NIGHT CIRCUIT</p>
              <h1 id="nh-title">NEON <em>HARBOUR</em></h1>
              <p class="nh-brand__tagline">OWN THE NIGHT. <span>OUTRUN THE CITY.</span></p>
            </div>
            <div class="nh-brand__status"><i aria-hidden="true"></i> CITY ONLINE</div>
          </header>

          <div class="nh-menu__grid">
            <div class="nh-mode-panel">
              <div class="nh-section-label"><span>01</span> CHOOSE YOUR RUN</div>
              <div class="nh-modes" role="group" aria-label="Race mode">
                <button class="nh-mode is-selected" type="button" data-mode="street" aria-pressed="true">
                  <span class="nh-mode__number">01</span>
                  <span class="nh-mode__copy"><strong>STREET RACE</strong><small>${MODE_DETAILS.street.description}</small></span>
                  <span class="nh-mode__arrow" aria-hidden="true">↗</span>
                </button>
                <button class="nh-mode" type="button" data-mode="time" aria-pressed="false">
                  <span class="nh-mode__number">02</span>
                  <span class="nh-mode__copy"><strong>TIME ATTACK</strong><small>${MODE_DETAILS.time.description}</small></span>
                  <span class="nh-mode__arrow" aria-hidden="true">↗</span>
                </button>
                <button class="nh-mode" type="button" data-mode="drift" aria-pressed="false">
                  <span class="nh-mode__number">03</span>
                  <span class="nh-mode__copy"><strong>DRIFT</strong><small>${MODE_DETAILS.drift.description}</small></span>
                  <span class="nh-mode__arrow" aria-hidden="true">↗</span>
                </button>
              </div>
              <div class="nh-mode-panel__note"><span aria-hidden="true">✦</span> THREE WAYS TO OWN THE HARBOUR</div>
            </div>

            <div class="nh-launch-panel">
              <div class="nh-section-label"><span>02</span> READY WHEN YOU ARE</div>
              <div class="nh-car-picker">
                <div class="nh-car-picker__heading"><span>DRIVER</span><small data-car-description></small></div>
                <div class="nh-car-options" role="group" aria-label="Car and character">
                  ${CAR_OPTIONS.map((car) => `
                    <button class="nh-car-option${car.id === this.selectedCar ? ' is-selected' : ''}" type="button" data-car="${car.id}" aria-pressed="${car.id === this.selectedCar}">
                      <span class="nh-car-option__swatch" style="--car-color: #${car.color.toString(16).padStart(6, '0')}" aria-hidden="true"></span>
                      <span class="nh-car-option__copy"><strong>${car.name}</strong><small>${car.character}</small></span>
                      <span class="nh-car-option__stats">TOP ${car.topSpeed} · ACC ${car.acceleration}</span>
                    </button>`).join('')}
                </div>
              </div>
              <div class="nh-run-options">
                <label class="nh-run-option">
                  <span>ROUTE</span>
                  <select data-setting="route" aria-label="Race route">
                    ${ROUTE_OPTIONS.map((route) => `<option value="${route.id}">${route.label}</option>`).join('')}
                  </select>
                  <small data-route-description></small>
                </label>
                <label class="nh-run-option">
                  <span>LIGHTING</span>
                  <select data-setting="time-of-day" aria-label="Time of day">
                    <option value="night">NIGHT</option>
                    <option value="day">DAY</option>
                  </select>
                  <small data-time-description></small>
                </label>
              </div>
              <button class="nh-gyro" type="button" data-action="gyro" aria-pressed="false">
                <span data-gyro-icon aria-hidden="true">◎</span>
                <span data-gyro-label>ENABLE GYRO</span>
                <small data-gyro-description>Touch controls remain available</small>
              </button>
              <div class="nh-mode-briefing">
                <p data-briefing-subtitle></p>
                <strong data-briefing-objective></strong>
                <small data-briefing-tip></small>
                <span data-selected-tagline></span>
              </div>
              <button class="nh-primary nh-start" type="button" data-action="start">
                <span>START ENGINE</span><span class="nh-primary__icon" aria-hidden="true">→</span>
              </button>
              <div class="nh-mode-summary"><span>RUN</span><strong data-selected-mode>STREET RACE</strong><em data-selected-route>HARBOUR LOOP</em></div>
              ${settingsMarkup()}
              <details class="nh-help">
                <summary><span>CONTROLS &amp; KEYBOARD</span><span aria-hidden="true">+</span></summary>
                <div class="nh-help__grid">
                  <div><span class="nh-help__keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span><span>Drive</span></div>
                  <div><span class="nh-help__keys"><kbd>←</kbd><kbd>→</kbd></span><span>Steer</span></div>
                  <div><span class="nh-help__keys"><kbd>SPACE</kbd></span><span>Nitro</span></div>
                  <div><span class="nh-help__keys"><kbd>SHIFT</kbd></span><span>Drift</span></div>
                  <div><span class="nh-help__keys"><kbd>ESC</kbd></span><span>Pause</span></div>
                  <div><span class="nh-help__keys"><kbd>R</kbd></span><span>Restart</span></div>
                </div>
                <p>On touch screens, tilt to steer or use the pedals.</p>
              </details>
            </div>
          </div>

          <footer class="nh-menu__footer">
            <span>22.3193° N / 114.1694° E</span>
            <span>NO BRAKES. JUST NERVE.</span>
            <span data-time-footer>NH // NIGHT RUN</span>
          </footer>
        </div>
      </section>

      <section class="nh-hud" data-screen="hud" aria-label="Race heads-up display" hidden>
        <div class="nh-hud__top">
          <div class="nh-hud__identity">
            <div><strong data-bind="mode">STREET RACE</strong><small><span data-bind="route">HARBOUR LOOP</span> · <span data-bind="time-of-day">NIGHT</span></small></div>
          </div>
          <div class="nh-hud__race-stats">
            <div><span>POSITION</span><strong><b data-bind="position">1</b><small>/<span data-bind="totalRacers">4</span></small></strong></div>
            <div><span>LAP</span><strong><b data-bind="lap">1</b><small>/<span data-bind="totalLaps">2</span></small></strong></div>
            <div class="nh-timer"><span>TIME</span><strong data-bind="time">0:00.000</strong></div>
          </div>
          <button class="nh-icon-button" type="button" data-action="pause" aria-label="Pause race">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14" /></svg>
          </button>
        </div>

        <div class="nh-hud__left">
          <div class="nh-map-card">
            <div class="nh-map-card__heading"><span data-bind="route">HARBOUR LOOP</span><span data-bind="checkpointShort">0/6</span></div>
            <svg class="nh-minimap" viewBox="0 0 180 180" role="img" aria-label="Hong Kong circuit minimap">
              <path class="nh-minimap__grid" d="M0 45H180M0 90H180M0 135H180M45 0V180M90 0V180M135 0V180" />
              <path class="nh-minimap__route-halo" data-minimap-route-halo d="${FALLBACK_MINIMAP_PATH}" />
              <path class="nh-minimap__route" data-minimap-route d="${FALLBACK_MINIMAP_PATH}" />
              <g data-minimap-checkpoints>
                <circle class="nh-minimap__checkpoint" cx="62" cy="60" r="3" />
                <circle class="nh-minimap__checkpoint" cx="132" cy="38" r="3" />
                <circle class="nh-minimap__checkpoint" cx="132" cy="102" r="3" />
                <circle class="nh-minimap__checkpoint" cx="94" cy="154" r="3" />
              </g>
              <circle class="nh-minimap__car" data-minimap-car cx="42" cy="142" r="5" />
              <g data-minimap-provider-cars hidden></g>
            </svg>
            <div class="nh-map-card__footer"><span data-bind="checkpointName">CHECKPOINT</span><strong><span data-bind="checkpoint">0</span> / <span data-bind="totalCheckpoints">6</span></strong></div>
          </div>
        </div>

        <div class="nh-hud__right">
          <div class="nh-speed"><span class="nh-speed__label">VELOCITY</span><div><strong data-bind="speed">0</strong><span>KM/H</span></div></div>
          <div class="nh-gear"><span>GEAR</span><strong data-bind="gear">1</strong></div>
          <div class="nh-bars">
            <div class="nh-bar nh-bar--rpm">
              <div class="nh-bar__label"><span>RPM</span><span data-bind="rpm">0%</span></div>
              <div class="nh-bar__track" data-bar-track="rpm" role="progressbar" aria-label="Engine RPM" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span data-bar="rpm"></span></div>
            </div>
            <div class="nh-bar nh-bar--nitro">
              <div class="nh-bar__label"><span>NITRO</span><span data-bind="nitro">100%</span></div>
              <div class="nh-bar__track" data-bar-track="nitro" role="progressbar" aria-label="Nitro" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><span data-bar="nitro"></span></div>
            </div>
          </div>
        </div>

        <div class="nh-drift" data-drift hidden><span>DRIFT</span><strong>×<span data-bind="combo">1</span></strong><small><span data-bind="driftScore">0</span> PTS</small></div>
      </section>

      <div class="nh-touch" data-touch-controls aria-label="Touch racing controls" hidden>
        <div class="nh-touch__pedals" role="group" aria-label="Pedals and boost">
          <button class="nh-touch__button nh-touch__button--small" type="button" data-touch="brake" aria-label="Brake" aria-pressed="false">BRAKE</button>
          <button class="nh-touch__button nh-touch__button--small" type="button" data-touch="drift" aria-label="Drift" aria-pressed="false">DRIFT</button>
          <button class="nh-touch__button nh-touch__button--nitro" type="button" data-touch="nitro" aria-label="Nitro" aria-pressed="false">NITRO</button>
          <button class="nh-touch__button nh-touch__button--go" type="button" data-touch="throttle" aria-label="Throttle" aria-pressed="false">GO</button>
        </div>
      </div>

      <div class="nh-countdown nh-overlay" data-overlay="countdown" role="status" aria-live="polite" hidden>
        <div class="nh-countdown__card"><span class="nh-eyebrow">HARBOUR START SEQUENCE</span><strong data-bind="countdown">3</strong><span data-bind="countdownLabel">HOLD THE LINE</span></div>
      </div>

      <section class="nh-overlay nh-pause" data-overlay="pause" role="dialog" aria-modal="true" aria-labelledby="nh-pause-title" hidden>
        <div class="nh-panel">
          <p class="nh-eyebrow">RACE SUSPENDED <span>//</span> <span data-bind="pauseMode">STREET RACE</span></p>
          <h2 id="nh-pause-title">PAUSED<span>.</span></h2>
          <p class="nh-panel__intro">Take a breath. The harbour can wait.</p>
          <div class="nh-panel__actions">
            <button class="nh-primary" type="button" data-action="resume"><span>RESUME RACE</span><span aria-hidden="true">→</span></button>
            <button class="nh-secondary" type="button" data-action="restart">RESTART</button>
            <button class="nh-text-button" type="button" data-action="quit">QUIT TO MENU</button>
          </div>
          ${settingsMarkup()}
        </div>
      </section>

      <section class="nh-overlay nh-results" data-overlay="results" role="dialog" aria-modal="true" aria-labelledby="nh-results-title" hidden>
        <div class="nh-panel nh-panel--results">
          <p class="nh-eyebrow">HARBOUR TIMING TOWER <span>//</span> <span data-bind="resultMode">STREET RACE</span></p>
          <div class="nh-results__heading"><h2 id="nh-results-title" data-bind="resultTitle">RACE COMPLETE</h2><span class="nh-record" data-result-record hidden>NEW RECORD</span></div>
          <p class="nh-panel__intro" data-bind="resultSubtitle">The city remembers every clean line.</p>
          <div class="nh-results__stats">
            <div class="nh-results__stat nh-results__stat--wide"><span>TOTAL TIME</span><strong data-bind="resultTime">0:00.000</strong></div>
            <div><span>BEST TIME</span><strong data-bind="resultBest">--:--.---</strong></div>
            <div><span>POSITION</span><strong data-bind="resultPosition">1 / 4</strong></div>
            <div><span>TOP SPEED</span><strong><span data-bind="resultSpeed">0</span> <small>KM/H</small></strong></div>
            <div><span>DRIFT SCORE</span><strong data-bind="resultDrift">0</strong></div>
            <div><span>CHECKPOINTS</span><strong data-bind="resultCheckpoints">0 / 6</strong></div>
          </div>
          <div class="nh-panel__actions nh-panel__actions--row">
            <button class="nh-primary" type="button" data-action="restart"><span>RACE AGAIN</span><span aria-hidden="true">↻</span></button>
            <button class="nh-secondary" type="button" data-action="quit">MAIN MENU</button>
          </div>
        </div>
      </section>

      <div class="nh-message" data-message role="status" aria-live="polite" hidden></div>
      <div class="nh-turn-cue" data-turn-cue aria-hidden="true" hidden><img src="${publicUrl('assets/scenery/turn_arrow_right.png')}" alt="" draggable="false"></div>
      <div class="nh-loading" data-loading role="status" aria-live="polite" hidden>
        <div class="nh-loading__mark" aria-hidden="true">NH</div>
        <p>NEON HARBOUR</p><span>IGNITING THE CITY</span>
        <div class="nh-loading__track" aria-hidden="true"><i></i></div>
      </div>
    `;

    this.menu = this.required<HTMLElement>('[data-screen="menu"]');
    this.hud = this.required<HTMLElement>('[data-screen="hud"]');
    this.touchControls = this.required<HTMLElement>('[data-touch-controls]');
    this.countdown = this.required<HTMLElement>('[data-overlay="countdown"]');
    this.pause = this.required<HTMLElement>('[data-overlay="pause"]');
    this.results = this.required<HTMLElement>('[data-overlay="results"]');
    this.message = this.required<HTMLElement>('[data-message]');
    this.turnCue = this.required<HTMLElement>('[data-turn-cue]');
    this.loading = this.required<HTMLElement>('[data-loading]');
    this.drift = this.required<HTMLElement>('[data-drift]');
    this.resultRecord = this.required<HTMLElement>('[data-result-record]');
    this.minimapRoute = this.required<SVGPathElement>('[data-minimap-route]');
    this.minimapRouteHalo = this.required<SVGPathElement>('[data-minimap-route-halo]');
    this.minimapCheckpoints = this.required<SVGGElement>('[data-minimap-checkpoints]');
    this.minimapProviderCars = this.required<SVGGElement>('[data-minimap-provider-cars]');
    this.minimapCar = this.required<SVGCircleElement>('[data-minimap-car]');

    this.root.addEventListener('click', this.handleClick);
    this.root.addEventListener('input', this.handleInput);
    this.root.addEventListener('change', this.handleChange);
    this.root.addEventListener('pointerdown', this.handlePointerDown);
    // Document capture also catches a release outside the UI if pointer
    // capture is unavailable or fails on iOS.
    this.root.ownerDocument.addEventListener('pointermove', this.handlePointerMove, true);
    this.root.ownerDocument.addEventListener('pointerup', this.handlePointerEnd, true);
    this.root.ownerDocument.addEventListener('pointercancel', this.handlePointerEnd, true);
    this.root.ownerDocument.addEventListener('keydown', this.handleKeyDown);
    this.syncMode();
    this.syncSettings();
  }

  /** Render a new race snapshot without replacing the interactive DOM. */
  update(state: RaceState): void {
    const previousPhase = this.previousPhase;
    this.state = { ...state };
    const activeRoute = ROUTE_OPTIONS.find((route) => route.id === state.route) ?? ROUTE_OPTIONS[0];
    this.root.querySelectorAll<HTMLElement>('[data-bind="route"]').forEach((element) => {
      element.textContent = activeRoute.label;
    });
    this.root.querySelectorAll<HTMLElement>('[data-bind="time-of-day"]').forEach((element) => {
      element.textContent = state.timeOfDay === 'day' ? 'DAY' : 'NIGHT';
    });
    if (state.phase === 'menu' && previousPhase !== 'menu') {
      this.selectedMode = state.mode;
      this.selectedCar = state.car;
      this.selectedRoute = state.route;
      this.timeOfDay = state.timeOfDay;
      this.syncMode();
      this.syncCar();
      this.syncRunOptions();
    } else if (state.phase === 'menu' && state.car !== this.selectedCar) {
      this.selectedCar = state.car;
      this.syncCar();
    }

    this.root.dataset.phase = state.phase;
    this.root.classList.toggle('nh-ui--racing', state.phase === 'racing');
    this.menu.hidden = state.phase !== 'menu';
    this.hud.hidden = state.phase === 'menu';
    this.countdown.hidden = state.phase !== 'countdown';
    this.pause.hidden = state.phase !== 'paused';
    this.results.hidden = state.phase !== 'finished';

    const showTouch = state.phase === 'racing' || state.phase === 'countdown';
    this.touchControls.hidden = !showTouch;
    if (!showTouch) this.releaseTouches();

    this.updateTelemetry(state);
    this.updateOverlays(state);
    this.updateTurnCue();
    this.updateMinimap(state);

    const message = state.message.trim();
    if (!message) {
      // The controller shortens messages on its own timers; clear the element
      // and any pending hide timer as soon as the snapshot has no message.
      if (this.lastGameMessage !== '' || this.messageTimer !== null || !this.message.hidden) this.showMessage('');
    } else if (message !== this.lastGameMessage) {
      this.showMessage(message);
    }
    this.lastGameMessage = message;

    if (previousPhase !== state.phase) this.handlePhaseChange(previousPhase, state.phase);
    this.previousPhase = state.phase;
  }

  /** Show a transient, screen-reader-friendly race message. */
  showMessage(text: string): void {
    const message = text.trim();
    if (this.messageTimer !== null) {
      this.root.ownerDocument.defaultView?.clearTimeout(this.messageTimer);
      this.messageTimer = null;
    }
    if (!message) {
      this.message.hidden = true;
      this.message.classList.remove('is-visible');
      this.message.textContent = '';
      return;
    }
    this.message.textContent = message;
    this.message.hidden = false;
    this.message.classList.remove('is-visible');
    // Restart the entrance animation when messages arrive in quick succession.
    void this.message.offsetWidth;
    this.message.classList.add('is-visible');
    this.messageTimer = this.root.ownerDocument.defaultView?.setTimeout(() => {
      this.message.hidden = true;
      this.message.classList.remove('is-visible');
      this.messageTimer = null;
    }, 2400) ?? null;
  }

  private updateTurnCue(): void {
    const racing = this.state.phase === 'racing' || this.state.phase === 'countdown';
    const steer = racing ? (this.lastSteer ?? 0) : 0;
    const turnLeft = steer > 0.25;
    const turnRight = steer < -0.25;
    this.turnCue.hidden = !racing || (!turnLeft && !turnRight);
    // Steering convention shared with RaceGame: +1 steers screen-left (A /
    // ArrowLeft) and -1 steers screen-right. turn_arrow_right.png points right,
    // so positive values display the mirrored left cue and negative values the
    // base artwork.
    this.turnCue.classList.toggle('nh-turn-cue--left', turnLeft);
    this.turnCue.classList.toggle('nh-turn-cue--right', turnRight);
  }

  /** Called with live steering from gyro or keyboard input; +1 is screen-left. */
  setSteer(steer: number): void {
    const normalized = Number.isFinite(steer) ? Math.max(-1, Math.min(1, steer)) : 0;
    // RaceGame calls this after every rendered frame; skip unchanged values so
    // the dataset write and cue class toggles only happen on real changes.
    if (normalized === this.lastSteer) return;
    this.lastSteer = normalized;
    this.root.dataset.steer = String(normalized);
    this.updateTurnCue();
  }

  /** Toggle the interface loading curtain without affecting the game canvas. */
  setLoading(visible: boolean): void {
    this.loading.hidden = !visible;
    this.root.classList.toggle('nh-ui--loading', visible);
    if (visible) this.releaseTouches();
  }

  /** Reflect saved settings without emitting change callbacks back to the controller. */
  setSettings(settings: UISettings): void {
    if (settings.volume !== undefined && Number.isFinite(settings.volume)) {
      this.volume = clamp(settings.volume, 0, 1);
    }
    if (settings.muted !== undefined) this.muted = settings.muted;
    if (settings.quality === 'low' || settings.quality === 'medium' || settings.quality === 'high') {
      this.quality = settings.quality;
    }
    if (settings.car && CAR_OPTIONS.some((car) => car.id === settings.car)) {
      this.selectedCar = settings.car;
    }
    if (settings.route && ROUTE_OPTIONS.some((route) => route.id === settings.route)) {
      this.selectedRoute = settings.route;
    }
    if (settings.timeOfDay === 'night' || settings.timeOfDay === 'day') {
      this.timeOfDay = settings.timeOfDay;
    }
    this.syncSettings();
  }

  /** Supply live RaceGame minimap data; null data restores the state-based map. */
  setMinimapProvider(provider: () => MinimapData | null): void {
    this.minimapProvider = provider;
    this.updateMinimap(this.state);
  }

  /** Remove listeners, timers, and generated markup when the UI is disposed. */
  destroy(): void {
    this.releaseTouches(false);
    if (this.messageTimer !== null) this.root.ownerDocument.defaultView?.clearTimeout(this.messageTimer);
    this.messageTimer = null;
    this.root.removeEventListener('click', this.handleClick);
    this.root.removeEventListener('input', this.handleInput);
    this.root.removeEventListener('change', this.handleChange);
    this.root.removeEventListener('pointerdown', this.handlePointerDown);
    this.root.ownerDocument.removeEventListener('pointermove', this.handlePointerMove, true);
    this.root.ownerDocument.removeEventListener('pointerup', this.handlePointerEnd, true);
    this.root.ownerDocument.removeEventListener('pointercancel', this.handlePointerEnd, true);
    this.root.ownerDocument.removeEventListener('keydown', this.handleKeyDown);
    this.draggedPointers.clear();
    this.releasedPointers = [];
    this.lastSteer = null;
    this.minimapProvider = null;
    this.minimapCarNodes = [];
    this.root.replaceChildren();
    this.root.classList.remove('nh-ui', 'nh-ui--racing', 'nh-ui--loading');
    delete this.root.dataset.phase;
    delete this.root.dataset.steer;
  }

  private required<T extends Element>(selector: string): T {
    const element = this.root.querySelector<T>(selector);
    if (!element) throw new Error(`GameUI: missing required element ${selector}`);
    return element;
  }

  private eventElement(target: EventTarget | null): Element | null {
    return target instanceof Element ? target : null;
  }

  private setText(name: string, value: string | number): void {
    const text = String(value);
    this.root.querySelectorAll<HTMLElement>(`[data-bind="${name}"]`).forEach((element) => {
      element.textContent = text;
    });
  }

  private setBar(name: 'rpm' | 'nitro', value: number): void {
    const normalized = clamp(value, 0, 100);
    this.root.querySelectorAll<HTMLElement>(`[data-bar="${name}"]`).forEach((element) => {
      element.style.width = `${normalized}%`;
    });
    this.root.querySelectorAll<HTMLElement>(`[data-bar-track="${name}"]`).forEach((element) => {
      element.setAttribute('aria-valuenow', String(Math.round(normalized)));
    });
  }

  private updateTelemetry(state: RaceState): void {
    const rpm = clamp(((state.rpm - 1000) / 6500) * 100, 0, 100);
    const nitro = clamp(state.nitro, 0, 100);
    const checkpoint = Math.max(0, Math.round(state.checkpoint));
    const checkpointName = checkpoint > 0 ? getCheckpointName(checkpoint) : 'CHECKPOINT';
    this.setText('mode', MODE_DETAILS[state.mode].label);
    this.setText('speed', Math.round(clamp(state.speed, 0, 999)));
    this.setText('rpm', `${Math.round(clamp(rpm, 0, 100))}%`);
    this.setText('nitro', `${Math.round(nitro)}%`);
    this.setText('gear', Math.max(1, Math.round(state.gear || 1)));
    this.setText('lap', Math.max(1, Math.round(state.lap)));
    this.setText('totalLaps', Math.max(1, Math.round(state.totalLaps)));
    this.setText('checkpoint', checkpoint);
    this.setText('totalCheckpoints', Math.max(1, Math.round(state.totalCheckpoints)));
    this.setText('checkpointShort', `${checkpoint}/${Math.max(1, Math.round(state.totalCheckpoints))}`);
    this.setText('checkpointName', checkpointName);
    this.root.querySelectorAll<HTMLElement>('[data-bind="checkpointName"]').forEach((element) => {
      element.title = checkpointName;
    });
    this.setText('position', Math.max(1, Math.round(state.position)));
    this.setText('totalRacers', Math.max(1, Math.round(state.totalRacers)));
    this.setText('time', formatTime(state.time));
    this.setText('combo', Math.max(1, Math.round(state.combo)));
    this.setText('driftScore', formatScore(state.driftScore));
    this.setBar('rpm', rpm);
    this.setBar('nitro', nitro);
    this.drift.hidden = state.phase === 'menu' || (state.combo <= 1 && state.driftScore <= 0);
  }

  private updateOverlays(state: RaceState): void {
    const countdown = Math.max(0, state.countdown);
    this.setText('countdown', countdown > 0 ? Math.ceil(countdown) : 'GO!');
    this.setText('countdownLabel', countdown > 0 ? 'HOLD THE LINE' : 'GO GO GO');
    this.setText('pauseMode', MODE_DETAILS[state.mode].label);

    const result = state.result;
    this.setText('resultMode', MODE_DETAILS[state.mode].label);
    this.setText('resultTitle', result?.newRecord ? 'NEW HARBOUR RECORD' : 'RACE COMPLETE');
    this.setText('resultSubtitle', result?.newRecord ? 'A new line through the night. The harbour is yours.' : 'The city remembers every clean line.');
    this.setText('resultTime', formatTime(result?.time ?? state.time));
    const bestTime = result?.bestTime ?? state.bestTime;
    this.setText('resultBest', bestTime == null ? '--:--.---' : formatTime(bestTime));
    this.setText('resultPosition', `${result?.position ?? state.position} / ${state.totalRacers}`);
    this.setText('resultSpeed', Math.round(result?.topSpeed ?? state.speed));
    this.setText('resultDrift', formatScore(result?.driftScore ?? state.driftScore));
    this.setText('resultCheckpoints', `${result?.checkpoints ?? state.checkpoint} / ${state.totalLaps * state.totalCheckpoints}`);
    this.resultRecord.hidden = !result?.newRecord;
    this.results.classList.toggle('is-record', Boolean(result?.newRecord));
  }

  private updateMinimap(state: RaceState): void {
    const data = this.readMinimapProvider();
    const track = data?.track.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y)) ?? [];
    if (data && track.length > 1) {
      this.renderProviderMinimap(data, track);
      return;
    }
    this.renderFallbackMinimap(state);
  }

  private readMinimapProvider(): MinimapData | null {
    if (!this.minimapProvider) return null;
    try {
      const data = this.minimapProvider();
      if (!data || !Array.isArray(data.track) || !Array.isArray(data.cars)) return null;
      return data;
    } catch {
      return null;
    }
  }

  private renderProviderMinimap(data: MinimapData, track: MinimapPoint[]): void {
    const transform = this.getMinimapTransform(track);
    const path = `${track.map((point, index) => {
      const mapped = this.mapMinimapPoint(point, transform);
      return `${index === 0 ? 'M' : 'L'}${mapped.x.toFixed(2)} ${mapped.y.toFixed(2)}`;
    }).join('')} Z`;
    this.minimapRoute.setAttribute('d', path);
    this.minimapRouteHalo.setAttribute('d', path);
    this.minimapCheckpoints.toggleAttribute('hidden', true);
    this.minimapCar.toggleAttribute('hidden', true);
    this.minimapProviderCars.toggleAttribute('hidden', false);
    this.renderMinimapCars(data.cars, transform);
  }

  private renderFallbackMinimap(state: RaceState): void {
    this.minimapRoute.setAttribute('d', FALLBACK_MINIMAP_PATH);
    this.minimapRouteHalo.setAttribute('d', FALLBACK_MINIMAP_PATH);
    this.minimapCheckpoints.toggleAttribute('hidden', false);
    this.minimapCar.toggleAttribute('hidden', false);
    this.minimapProviderCars.toggleAttribute('hidden', true);
    this.minimapCarNodes.forEach((node) => node.setAttribute('visibility', 'hidden'));
    const totalCheckpoints = Math.max(1, Math.round(state.totalCheckpoints));
    const checkpointProgress = clamp((Math.max(0, state.checkpoint) % totalCheckpoints) / totalCheckpoints, 0, 1);
    const progress = (Math.max(0, state.lap - 1) + checkpointProgress) % 1;
    try {
      const length = this.minimapRoute.getTotalLength();
      const point = this.minimapRoute.getPointAtLength(length * progress);
      this.minimapCar.setAttribute('cx', point.x.toFixed(2));
      this.minimapCar.setAttribute('cy', point.y.toFixed(2));
    } catch {
      // SVG geometry can be unavailable in non-visual test DOMs; the map remains visible.
    }
  }

  private getMinimapTransform(track: MinimapPoint[]): MinimapTransform {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    track.forEach((point) => {
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    });
    const rawWidth = maxX - minX;
    const rawHeight = maxY - minY;
    if (rawWidth < 0.000001 && rawHeight < 0.000001) {
      return { scale: 1, offsetX: 90 - minX, offsetY: 90 - minY };
    }
    const width = Math.max(rawWidth, 0.001);
    const height = Math.max(rawHeight, 0.001);
    const scale = Math.min(144 / width, 144 / height);
    return {
      scale,
      offsetX: (180 - width * scale) / 2 - minX * scale,
      offsetY: (180 - height * scale) / 2 - minY * scale,
    };
  }

  private mapMinimapPoint(point: MinimapPoint, transform: MinimapTransform): MinimapPoint {
    return {
      x: point.x * transform.scale + transform.offsetX,
      y: point.y * transform.scale + transform.offsetY,
    };
  }

  private renderMinimapCars(cars: MinimapCarData[], transform: MinimapTransform): void {
    const validCars = cars.filter((car) =>
      Number.isFinite(car.x) && Number.isFinite(car.y) && Number.isFinite(car.heading));
    while (this.minimapCarNodes.length < validCars.length) {
      this.minimapCarNodes.push(this.createMinimapCarNode());
    }
    this.minimapCarNodes.forEach((node, index) => {
      const car = validCars[index];
      if (!car) {
        node.setAttribute('visibility', 'hidden');
        return;
      }
      const point = this.mapMinimapPoint(car, transform);
      // RaceGame headings are radians; SVG's y-axis points down, so reverse rotation.
      const heading = -(car.heading * 180) / Math.PI;
      node.setAttribute('transform', `translate(${point.x.toFixed(2)} ${point.y.toFixed(2)}) rotate(${heading.toFixed(2)})`);
      node.setAttribute('visibility', 'visible');
      node.setAttribute('class', `nh-minimap__car-marker ${car.player ? 'nh-minimap__car-marker--player' : car.traffic ? 'nh-minimap__car-marker--traffic' : 'nh-minimap__car-marker--rival'}`);
    });
  }

  private createMinimapCarNode(): SVGGElement {
    const namespace = 'http://www.w3.org/2000/svg';
    const document = this.root.ownerDocument;
    const group = document.createElementNS(namespace, 'g');
    const circle = document.createElementNS(namespace, 'circle');
    circle.setAttribute('class', 'nh-minimap__car');
    circle.setAttribute('r', '4');
    const direction = document.createElementNS(namespace, 'path');
    direction.setAttribute('class', 'nh-minimap__car-direction');
    direction.setAttribute('d', 'M0 7L0 12');
    group.append(circle, direction);
    group.setAttribute('aria-hidden', 'true');
    this.minimapProviderCars.append(group);
    return group;
  }

  private handlePhaseChange(previousPhase: RaceState['phase'] | null, phase: RaceState['phase']): void {
    if (phase === 'paused') {
      this.pause.querySelector<HTMLButtonElement>('[data-action="resume"]')?.focus({ preventScroll: true });
    } else if (phase === 'finished') {
      this.results.querySelector<HTMLButtonElement>('[data-action="restart"]')?.focus({ preventScroll: true });
    } else if (phase === 'menu' && previousPhase !== null) {
      this.menu.querySelector<HTMLButtonElement>('[data-action="start"]')?.focus({ preventScroll: true });
    }
  }

  private syncMode(): void {
    this.root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((button) => {
      const selected = button.dataset.mode === this.selectedMode;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    this.root.querySelectorAll<HTMLElement>('[data-selected-mode]').forEach((element) => {
      element.textContent = MODE_DETAILS[this.selectedMode].label;
    });
    const briefing = getRaceBriefing(this.selectedMode);
    const briefingText: Record<string, string> = {
      'data-briefing-subtitle': briefing.subtitle,
      'data-briefing-objective': briefing.objective,
      'data-briefing-tip': briefing.tip,
      'data-selected-tagline': getModeTagline(this.selectedMode),
    };
    Object.entries(briefingText).forEach(([attribute, text]) => {
      this.root.querySelectorAll<HTMLElement>(`[${attribute}]`).forEach((element) => {
        element.textContent = text;
      });
    });
  }

  private syncSettings(): void {
    this.syncVolume();
    this.syncMute();
    this.syncQuality();
    this.syncCar();
    this.syncRunOptions();
    this.syncGyro();
  }

  private syncVolume(): void {
    this.root.querySelectorAll<HTMLInputElement>('[data-setting="volume"]').forEach((input) => {
      input.value = String(this.volume);
    });
    this.root.querySelectorAll<HTMLElement>('[data-volume-output]').forEach((output) => {
      output.textContent = `${Math.round(this.volume * 100)}%`;
    });
  }

  private syncMute(): void {
    this.root.querySelectorAll<HTMLButtonElement>('[data-setting="mute"]').forEach((button) => {
      button.setAttribute('aria-pressed', String(this.muted));
      button.classList.toggle('is-muted', this.muted);
    });
    this.root.querySelectorAll<HTMLElement>('[data-mute-label]').forEach((label) => {
      label.textContent = this.muted ? 'SOUND OFF' : 'SOUND ON';
    });
    this.root.querySelectorAll<HTMLElement>('[data-mute-icon]').forEach((icon) => {
      icon.textContent = this.muted ? '×' : '◉';
    });
  }

  private syncQuality(): void {
    this.root.querySelectorAll<HTMLSelectElement>('[data-setting="quality"]').forEach((select) => {
      select.value = this.quality;
    });
  }

  private syncCar(): void {
    const car = CAR_OPTIONS.find((option) => option.id === this.selectedCar) ?? CAR_OPTIONS[0];
    this.root.querySelectorAll<HTMLButtonElement>('[data-car]').forEach((button) => {
      const selected = button.dataset.car === car.id;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    this.root.querySelectorAll<HTMLElement>('[data-car-description]').forEach((element) => {
      element.textContent = car.description;
    });
  }

  private syncRunOptions(): void {
    const route = ROUTE_OPTIONS.find((option) => option.id === this.selectedRoute) ?? ROUTE_OPTIONS[0];
    this.root.querySelectorAll<HTMLElement>('[data-selected-route]').forEach((element) => {
      element.textContent = route.label;
    });
    this.root.querySelectorAll<HTMLSelectElement>('[data-setting="route"]').forEach((select) => {
      select.value = this.selectedRoute;
    });
    this.root.querySelectorAll<HTMLSelectElement>('[data-setting="time-of-day"]').forEach((select) => {
      select.value = this.timeOfDay;
    });
    this.root.querySelectorAll<HTMLElement>('[data-route-description]').forEach((element) => {
      element.textContent = route.description;
    });
    this.root.querySelectorAll<HTMLElement>('[data-time-description]').forEach((element) => {
      element.textContent = this.timeOfDay === 'day' ? 'Clear daylight and bright harbour reflections' : 'Neon lights and wet-harbour reflections';
    });
    this.root.querySelectorAll<HTMLElement>('[data-time-footer]').forEach((element) => {
      element.textContent = this.timeOfDay === 'day' ? 'NH // DAY RUN' : 'NH // NIGHT RUN';
    });
    this.root.dataset.timeOfDay = this.timeOfDay;
  }

  setGyroStatus(status: GyroStatus): void {
    this.gyroStatus = status;
    this.syncGyro();
  }

  private syncGyro(): void {
    const content: Record<GyroStatus, { icon: string; label: string; description: string }> = {
      default: { icon: '◎', label: 'GYRO DEFAULT', description: 'Tilt to steer · tap to enable' },
      off: { icon: '◎', label: 'ENABLE GYRO', description: 'Touch controls remain available' },
      on: { icon: '◉', label: 'GYRO ON', description: 'Tilt your phone to steer' },
      unsupported: { icon: '×', label: 'GYRO UNAVAILABLE', description: 'Use the touch controls' },
      denied: { icon: '×', label: 'GYRO DENIED', description: 'Motion permission was blocked' },
    };
    const current = content[this.gyroStatus];
    this.root.querySelectorAll<HTMLButtonElement>('[data-action="gyro"]').forEach((button) => {
      button.setAttribute('aria-pressed', String(this.gyroStatus === 'on'));
      button.disabled = this.gyroStatus === 'unsupported';
      button.title = current.description;
    });
    this.root.querySelectorAll<HTMLElement>('[data-gyro-icon]').forEach((element) => {
      element.textContent = current.icon;
    });
    this.root.querySelectorAll<HTMLElement>('[data-gyro-label]').forEach((element) => {
      element.textContent = current.label;
    });
    this.root.querySelectorAll<HTMLElement>('[data-gyro-description]').forEach((element) => {
      element.textContent = current.description;
    });
    this.root.dataset.gyroStatus = this.gyroStatus;
  }

  /**
   * A click synthesized by a pointer is only suppressed when the pointer that
   * generated it rolled beyond the tap threshold. Pointer ids are matched when
   * the browser exposes them on the click; otherwise the most recent release is
   * used, so one finger's drag never swallows another finger's tap. Keyboard
   * activation and element.click() carry no pointer id and report detail 0,
   * so they always pass through.
   */
  private shouldSuppressDragClick(event: MouseEvent): boolean {
    const clickPointerId = (event as PointerEvent).pointerId;
    const pointerGenerated = typeof clickPointerId === 'number' && clickPointerId > 0;
    if (event.detail === 0 && !pointerGenerated) return false;
    const now = performance.now();
    this.releasedPointers = this.releasedPointers.filter((release) => now - release.at <= DRAG_CLICK_SUPPRESSION_MS);
    if (this.releasedPointers.length === 0) return false;
    let index = this.releasedPointers.length - 1;
    if (pointerGenerated) {
      index = this.releasedPointers.findIndex((release) => release.pointerId === clickPointerId);
      if (index < 0) return false;
    }
    const [release] = this.releasedPointers.splice(index, 1);
    return release.moved;
  }

  private handleClick = (event: MouseEvent): void => {
    if (this.shouldSuppressDragClick(event)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const target = this.eventElement(event.target);
    if (target?.closest('button, select')) this.callbacks.onUiSound?.();
    const carButton = target?.closest<HTMLButtonElement>('[data-car]');
    if (carButton && this.root.contains(carButton)) {
      const car = carButton.dataset.car as CarId;
      if (CAR_OPTIONS.some((option) => option.id === car)) {
        this.selectedCar = car;
        this.syncCar();
        this.callbacks.onCarChange(car);
      }
      return;
    }
    const modeButton = target?.closest<HTMLButtonElement>('[data-mode]');
    if (modeButton && this.root.contains(modeButton)) {
      const mode = modeButton.dataset.mode as GameMode;
      if (mode === 'street' || mode === 'time' || mode === 'drift') {
        this.selectedMode = mode;
        this.syncMode();
      }
      return;
    }

    const muteButton = target?.closest<HTMLButtonElement>('[data-setting="mute"]');
    if (muteButton && this.root.contains(muteButton)) {
      this.muted = !this.muted;
      this.syncMute();
      this.callbacks.onMuteChange(this.muted);
      return;
    }

    const actionButton = target?.closest<HTMLButtonElement>('[data-action]');
    if (!actionButton || !this.root.contains(actionButton)) return;
    switch (actionButton.dataset.action) {
      case 'start': this.callbacks.onStart(this.selectedMode); break;
      case 'gyro': this.callbacks.onGyroToggle(); break;
      case 'resume': this.callbacks.onResume(); break;
      case 'restart': this.callbacks.onRestart(); break;
      case 'quit': this.callbacks.onQuit(); break;
      case 'pause': this.callbacks.onPause(); break;
    }
  };

  private handleInput = (event: Event): void => {
    const target = this.eventElement(event.target);
    const input = target?.closest<HTMLInputElement>('[data-setting="volume"]');
    if (!input || !this.root.contains(input)) return;
    this.volume = clamp(Number(input.value), 0, 1);
    this.syncVolume();
    this.callbacks.onVolumeChange(this.volume);
  };

  private handleChange = (event: Event): void => {
    const target = this.eventElement(event.target);
    const select = target?.closest<HTMLSelectElement>('[data-setting]');
    if (!select || !this.root.contains(select)) return;
    this.callbacks.onUiSound?.();
    if (select.dataset.setting === 'quality') {
      const quality = select.value as Quality;
      if (quality !== 'low' && quality !== 'medium' && quality !== 'high') return;
      this.quality = quality;
      this.syncQuality();
      this.callbacks.onQualityChange(quality);
      return;
    }
    if (select.dataset.setting === 'route') {
      const route = select.value as RouteId;
      if (!ROUTE_OPTIONS.some((option) => option.id === route)) return;
      this.selectedRoute = route;
      this.syncRunOptions();
      this.callbacks.onRouteChange(route);
      return;
    }
    if (select.dataset.setting === 'time-of-day') {
      const timeOfDay = select.value as TimeOfDay;
      if (timeOfDay !== 'night' && timeOfDay !== 'day') return;
      this.timeOfDay = timeOfDay;
      this.syncRunOptions();
      this.callbacks.onTimeOfDayChange(timeOfDay);
    }
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    const target = this.eventElement(event.target);
    if (this.isTextEntryTarget(target)) return;
    if (event.repeat) return;
    if (event.defaultPrevented || event.key !== 'Escape') return;
    if (this.state.phase === 'racing' || this.state.phase === 'countdown') {
      event.preventDefault();
      this.callbacks.onPause();
    } else if (this.state.phase === 'paused') {
      event.preventDefault();
      this.callbacks.onResume();
    }
  };

  /**
   * Escape must keep working after focus lands on a slider, select or button,
   * so only true text-entry targets are skipped.
   */
  private isTextEntryTarget(target: Element | null): boolean {
    if (!target) return false;
    if (target.closest('textarea')) return true;
    const editable = target.closest('[contenteditable]');
    if (editable && editable.getAttribute('contenteditable') !== 'false') return true;
    const input = target.closest<HTMLInputElement>('input');
    if (!input) return false;
    const type = (input.getAttribute('type') ?? 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }

  private isTouchControl(value: string | undefined): value is TouchControl {
    return value === 'throttle' || value === 'brake' || value === 'nitro' || value === 'drift';
  }

  private handlePointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    // Each pointer independently owns the pedal it pressed until release.
    // Multiple pointers are allowed so throttle, nitro and drift can be held
    // together. A drag only suppresses the click generated by that same pointer,
    // so rolling a pedal never swallows a pause tap from another finger.
    if (this.activeTouches.has(event.pointerId)) return;
    // A fresh press starts clean; stale drag state only ever belonged to this
    // same pointer id and never to another finger.
    this.draggedPointers.delete(event.pointerId);
    const target = this.eventElement(event.target);
    const button = target?.closest<HTMLButtonElement>('[data-touch]');
    if (!button || !this.root.contains(button) || !this.isTouchControl(button.dataset.touch)) return;
    event.preventDefault();
    const control = button.dataset.touch;
    this.activeTouches.set(event.pointerId, { control, element: button, startX: event.clientX, startY: event.clientY });
    try { button.setPointerCapture(event.pointerId); } catch { /* Capture is an enhancement, not a requirement. */ }
    this.emitTouchState(control);
  };

  private handlePointerMove = (event: PointerEvent): void => {
    const active = this.activeTouches.get(event.pointerId);
    if (!active) return;
    event.preventDefault();
    event.stopPropagation();
    if (Math.hypot(event.clientX - active.startX, event.clientY - active.startY) > TOUCH_DRAG_THRESHOLD_PX) {
      this.draggedPointers.add(event.pointerId);
    }
  };

  private handlePointerEnd = (event: PointerEvent): void => {
    const active = this.activeTouches.get(event.pointerId);
    const rolled = this.draggedPointers.delete(event.pointerId);
    if (active) {
      this.activeTouches.delete(event.pointerId);
      try { active.element.releasePointerCapture(event.pointerId); } catch { /* Capture may already be released. */ }
      this.emitTouchState(active.control);
    }
    if (event.type !== 'pointerup') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    // Remember the release so the click the browser synthesizes next can be
    // attributed to this exact pointer (see shouldSuppressDragClick).
    const now = performance.now();
    this.releasedPointers = this.releasedPointers
      .filter((release) => now - release.at <= DRAG_CLICK_SUPPRESSION_MS && release.pointerId !== event.pointerId);
    this.releasedPointers.push({ pointerId: event.pointerId, moved: rolled, at: now });
  };

  private emitTouchState(control: TouchControl): void {
    const active = [...this.activeTouches.values()].filter((touch) => touch.control === control);
    this.callbacks.onTouch(control, active.length > 0);
    this.root.querySelectorAll<HTMLButtonElement>('[data-touch]').forEach((button) => {
      if (button.dataset.touch !== control) return;
      const pressed = active.some((touch) => touch.element === button);
      button.classList.toggle('is-active', pressed);
      button.setAttribute('aria-pressed', String(pressed));
    });
  }

  private releaseTouches(notify = true): void {
    if (this.activeTouches.size === 0) return;
    for (const [pointerId, touch] of this.activeTouches) {
      try { touch.element.releasePointerCapture(pointerId); } catch { /* Capture may already be released. */ }
    }
    const controls = new Set([...this.activeTouches.values()].map((touch) => touch.control));
    this.activeTouches.clear();
    if (notify) controls.forEach((control) => this.emitTouchState(control));
    else this.root.querySelectorAll<HTMLButtonElement>('[data-touch]').forEach((button) => {
      button.classList.remove('is-active');
      button.setAttribute('aria-pressed', 'false');
    });
  }
}

export default GameUI;
