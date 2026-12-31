import * as THREE from 'three';
import { AudioEngine, type AudioDebugInfo, type MusicId } from '../audio/engine';
import { HamsterBallModel } from '../actors/hamster/model';
import { PlayerController } from '../actors/hamster/controller';
import { createBotControllers, type BotController } from '../actors/hamster/ai';
import {
  BALL,
  CURSOR,
  DEFAULT_STAGE_ID,
  DIFFICULTIES,
  FIXED_DT,
  FIXED_HZ,
  ROUND,
  STORAGE_KEYS,
  secondsToTicks,
  type Difficulty,
  type StageId,
} from '../core/config';
import {
  buildStageOrder,
  loadMatchSettings,
  normalizeMatchSettings,
  saveMatchSettings,
  type MatchSettings,
} from '../core/match-settings';
import { AdaptiveResolution } from '../core/adaptive-resolution';
import { GamepadSource } from '../core/gamepad';
import { KeyboardState } from '../core/input';
import { clamp, clamp01, lerp } from '../core/math';
import { deriveSeed } from '../core/rng';
import { ROSTER } from '../core/roster';
import type { InputState } from '../core/types';
import { APP_VERSION, BUILD_ID } from '../core/version';
import { computeRenderRatio, resolveQuality, type QualityLevel, type VisualQuality } from '../core/visual-quality';
import {
  isFullscreen,
  isFullscreenSupported,
  onFullscreenChange,
  requestFullscreen,
  toggleFullscreen,
} from '../mobile/fullscreen';
import { InstallManager, isStandaloneDisplay } from '../mobile/install';
import { createRotateGate, MobileControls } from '../mobile/joystick';
import {
  hamsterName,
  loadStoredLanguage,
  resolveLanguageState,
  resolveLocale,
  saveStoredLanguage,
  setLocale,
  t,
  type LanguagePreference,
  type Locale,
} from '../i18n';
import { CameraRig, type CameraBall } from '../rendering/camera';
import { Effects } from '../rendering/effects';
import { createEnvironment, type EnvironmentRig } from '../rendering/environment';
import { PALETTE } from '../rendering/palette';
import { MatchSim, type SimEvent, type SimDebugState } from '../round/sim';
import { listStages } from '../stages/registry';
import type { HazardKind, ScreenCallbacks } from '../ui/screens';
import { Hud } from '../ui/hud';
import { Screens } from '../ui/screens';
import { TitleScene } from './title-scene';

export type ScreenName = 'title' | 'stageIntro' | 'countdown' | 'playing' | 'roundResults' | 'matchResults';

export interface GameOptions {
  canvas: HTMLCanvasElement;
  uiRoot: HTMLElement;
  seed: number;
  bootStage: StageId | null;
  qualityLevel: QualityLevel;
  touchMode: boolean;
  qa: boolean;
  /** QA-only drawing-buffer scale (0.25–1); ignored outside qa mode. */
  qaScale: number;
  dev: boolean;
}

export interface HamsterBallDebugState extends SimDebugState {
  screen: ScreenName;
  paused: boolean;
  helpOpen: boolean;
  difficulty: Difficulty;
  seed: number;
  muted: boolean;
  quality: QualityLevel;
  version: string;
  build: string;
  touch: boolean;
  audio: AudioDebugInfo;
  roundsTotal: number;
  roundLength: number;
  setupOpen: boolean;
  matchSettings: MatchSettings;
  languagePreference: LanguagePreference;
  locale: Locale;
  languagePickerOpen: boolean;
}

export interface HamsterBallDebug {
  getDebugState(): HamsterBallDebugState;
  teleport(ballId: number, x: number, z: number): void;
  setVelocity(ballId: number, vx: number, vz: number): void;
  forceKO(ballId: number, cause?: 'fall' | 'crush' | 'ram' | 'sweep' | 'debug'): boolean;
  setTime(t: number): void;
  dash(ballId: number): boolean;
  listStages(): Array<{ id: string; name: string; blurb: string; mechanism: string }>;
  startMatch(): void;
  setRenderScale(scale: number): number;
  skipCountdown(): boolean;
  fastForward(seconds: number): boolean;
}

declare global {
  interface Window {
    __hamsterBall?: HamsterBallDebug;
  }
}

interface ViewBall {
  px: number;
  py: number;
  pz: number;
}

function stageMusic(id: StageId): MusicId {
  return id;
}

function stageHazardIcon(id: StageId): HazardKind {
  switch (id) {
    case 'pantry-press':
      return 'pin';
    case 'counter-push':
      return 'ram';
    case 'sunflower-spin':
      return 'sun';
  }
}

function readStoredFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function readStoredDifficulty(): Difficulty {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.difficulty);
    if (raw && (DIFFICULTIES as readonly string[]).includes(raw)) return raw as Difficulty;
  } catch {
    /* storage may be unavailable */
  }
  return 'NORMAL';
}

/**
 * Wires the renderer, scenes, UI, audio and the fixed-step simulation
 * together, and owns the screen state machine:
 * title → stageIntro → countdown → playing → roundResults → (next | matchResults) → title.
 */
export class Game {
  private readonly opts: GameOptions;
  private quality: VisualQuality;
  private renderer: THREE.WebGLRenderer;
  private canvas: HTMLCanvasElement;
  private readonly scene = new THREE.Scene();
  private env: EnvironmentRig;
  private effects: Effects;
  private titleScene: TitleScene;
  private readonly cameraRig: CameraRig;

  private readonly sim: MatchSim;
  private readonly bots: BotController[];
  private readonly keyboard: KeyboardState;
  private readonly gamepad = new GamepadSource();
  private readonly player: PlayerController;
  private readonly audio = new AudioEngine();
  private readonly install: InstallManager;
  private screens: Screens;
  private readonly hud: Hud;
  private readonly mobile: MobileControls | null = null;
  private readonly rotateGate: {
    el: HTMLElement;
    update(touchMode: boolean): void;
    refreshLanguage(): void;
  };
  private readonly telemetryEl: HTMLElement;

  private readonly models: HamsterBallModel[] = [];
  private readonly viewBalls: ViewBall[];
  private stageVisual: { update(dt: number, t: number): void; dispose(): void } | null = null;

  private difficulty: Difficulty;
  private matchSettings: MatchSettings;
  private readonly bootStageOverride: StageId | null;
  private matchStartStage: StageId;
  private screen: ScreenName = 'title';
  private paused = false;
  private helpOpen = false;
  private introTimer = 0;
  private resultsTimer = 0;
  private goHideTimer = 0;
  private lastCount = 3;

  // gamepad menu navigation (title, help, pause, match results)
  private padMenuRoot: HTMLElement | null = null;
  private padMenuButtons: HTMLButtonElement[] = [];
  private padFocusIndex = 0;
  private padNavActive = false;
  private padDirCode = '0,0';
  private padDirRepeatAt = 0;

  private accumulator = 0;
  private lastFrame = 0;
  private telemetryTimer = 0;
  private telemetryVisible = false;
  private showFps: boolean;
  private readonly fpsEl: HTMLElement;
  private fpsTextTimer = 0;
  private fps = 60;
  private lastPointerActivity = 0;
  private cursorHidden = false;

  private resScale = 1;
  private qaRenderScale: number;
  private adaptive: AdaptiveResolution;
  private lastFrameWorkMs = 0;

  private languagePreference: LanguagePreference;
  private locale: Locale;
  private readonly reducedMotion: boolean;
  private readonly fullscreenSupported: boolean;
  private autoFullscreenArmed = false;
  private fullscreenDeclined = false;
  private readonly stopFullscreenWatch: () => void;
  private rafId = 0;
  private disposed = false;

  constructor(options: GameOptions) {
    this.opts = options;
    this.canvas = options.canvas;
    this.quality = resolveQuality(options.qualityLevel);
    this.qaRenderScale = options.qa ? clamp(options.qaScale, 0.25, 1) : 1;
    // High quality stays at native drawing-buffer resolution; adaptive scaling protects low quality only.
    this.adaptive = new AdaptiveResolution(this.quality.level === 'high' ? { minScale: 1, maxScale: 1 } : {});
    this.difficulty = readStoredDifficulty();
    this.showFps = readStoredFlag(STORAGE_KEYS.fps);
    this.fullscreenSupported = isFullscreenSupported();
    this.matchSettings = loadMatchSettings();
    this.bootStageOverride = options.bootStage ?? null;
    this.matchStartStage = this.bootStageOverride ?? buildStageOrder(this.matchSettings)[0] ?? DEFAULT_STAGE_ID;
    this.reducedMotion =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const initialLanguage = resolveLanguageState(
      window.location.search,
      loadStoredLanguage(),
      this.browserLanguages(),
    );
    this.languagePreference = initialLanguage.preference;
    this.locale = initialLanguage.locale;
    setLocale(this.locale);

    // --- renderer ------------------------------------------------------------
    this.renderer = this.createRenderer(this.canvas);

    // --- scenes --------------------------------------------------------------
    this.env = createEnvironment(this.scene, this.quality);
    this.effects = new Effects(this.scene, this.quality);
    this.effects.reducedMotion = this.reducedMotion;
    this.titleScene = new TitleScene(this.quality);
    this.cameraRig = new CameraRig(16 / 9);
    this.cameraRig.reducedMotion = this.reducedMotion;

    // --- sim + actors -------------------------------------------------------------
    this.sim = new MatchSim({
      seed: options.seed,
      stageOrder: buildStageOrder(this.matchSettings, this.bootStageOverride ?? undefined),
      roundTicksTotal: secondsToTicks(this.matchSettings.roundLength),
    });
    this.bots = createBotControllers(this.difficulty, deriveSeed(options.seed, 'bots'));
    this.viewBalls = ROSTER.map(() => ({ px: 0, py: BALL.radius, pz: 0 }));

    for (const profile of ROSTER) {
      const model = new HamsterBallModel(profile, this.quality);
      model.root.visible = false;
      this.scene.add(model.root);
      this.models.push(model);
    }

    // --- input ------------------------------------------------------------------
    this.keyboard = new KeyboardState(window);
    this.player = new PlayerController(this.keyboard);
    this.keyboard.onAction = (action) => this.handleAction(action);
    this.keyboard.onAnyKey = () => {
      this.unlockAudio();
      if (this.screen === 'stageIntro' && this.introTimer > 0.2) this.skipStageIntro();
    };
    window.addEventListener('keydown', this.handleFlowKey);

    // --- UI -----------------------------------------------------------------------
    this.install = new InstallManager(() => this.syncInstallUi());
    this.screens = new Screens(options.uiRoot, this.createScreenCallbacks(), {
      preference: this.languagePreference,
      locale: this.locale,
      deviceLocale: resolveLocale('auto', this.browserLanguages()),
    });
    this.syncScreenState();
    this.install.start();
    this.stopFullscreenWatch = onFullscreenChange(() => this.handleFullscreenChange());
    this.hud = new Hud(options.uiRoot);

    this.telemetryEl = document.createElement('pre');
    this.telemetryEl.className = 'telemetry';
    this.telemetryEl.hidden = true;
    options.uiRoot.appendChild(this.telemetryEl);

    this.fpsEl = document.createElement('div');
    this.fpsEl.className = 'fps-counter';
    this.fpsEl.hidden = !this.showFps;
    if (this.showFps) this.fpsEl.textContent = '60 FPS';
    options.uiRoot.appendChild(this.fpsEl);

    this.rotateGate = createRotateGate(document.body);

    this.gamepad.onConnectionChange = (connected) => {
      if (connected) this.unlockAudio();
      if (this.screen === 'playing' && !this.hud.root.hidden) {
        this.hud.toast(
          connected ? t('toast.gamepadConnected') : t('toast.gamepadDisconnected'),
          connected ? PALETTE.dash : PALETTE.ink,
        );
      }
    };

    if (options.touchMode) {
      this.mobile = new MobileControls(
        options.uiRoot,
        () => {
          this.unlockAudio();
          this.player.requestDash();
        },
        () => {
          this.unlockAudio();
          this.togglePause();
        },
      );
      this.mobile.hide();
    }

    // Unlock/resume audio on any user gesture. Browsers disagree on which
    // events count as activation (click/keydown on Safari, pointerdown on
    // Chrome), so listen to all of them and retry resume on each one.
    window.addEventListener('pointerdown', this.gestureUnlock, { passive: true });
    window.addEventListener('pointerup', this.gestureUnlock, { passive: true });
    window.addEventListener('touchstart', this.gestureUnlock, { passive: true });
    window.addEventListener('touchend', this.gestureUnlock, { passive: true });
    window.addEventListener('click', this.gestureUnlock, { capture: true, passive: true });
    window.addEventListener('keydown', this.gestureUnlock, { capture: true, passive: true });
    // touch / mouse / keyboard input clears the gamepad selection highlight
    window.addEventListener('pointerdown', this.clearPadOnPointer, { passive: true });
    window.addEventListener('touchstart', this.clearPadOnPointer, { passive: true });
    window.addEventListener('keydown', this.clearPadOnPointer, { capture: true, passive: true });

    // pointer activity reveals the cursor after it has been hidden during fullscreen play
    this.lastPointerActivity = performance.now();
    window.addEventListener('pointermove', this.notePointerActivity, { passive: true });
    window.addEventListener('pointerdown', this.notePointerActivity, { passive: true });
    window.addEventListener('wheel', this.notePointerActivity, { passive: true });

    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibility);

    this.applySize();
    this.rotateGate.update(options.touchMode);

    if (options.bootStage) {
      this.startMatch(options.bootStage, true);
    } else {
      this.showTitle();
    }
  }

  private browserLanguages(): string[] {
    if (typeof navigator !== 'undefined') {
      const languages = Array.isArray(navigator.languages) ? Array.from(navigator.languages) : [];
      if (languages.length > 0) return languages;
      if (navigator.language) return [navigator.language];
    }
    return ['en'];
  }

  private createScreenCallbacks(): ScreenCallbacks {
    return {
      onStart: () => {
        this.unlockAudio();
        this.audio.click();
        this.startMatch(this.matchStartStage, false);
      },
      onSetupOpen: () => {
        this.unlockAudio();
        this.audio.click();
        this.openMatchSetup();
      },
      onSetupClose: () => {
        this.audio.click();
        this.closeMatchSetup();
      },
      onRoundsChange: (delta: number) => this.adjustRounds(delta),
      onRoundLengthChange: (delta: number) => this.adjustRoundLength(delta),
      onStageToggle: (stage: StageId) => this.toggleStage(stage),
      onDifficultySelect: (d: Difficulty) => this.selectDifficulty(d),
      onQualitySelect: (q: QualityLevel) => this.selectQuality(q),
      onLanguageSelect: (preference: LanguagePreference) => this.selectLanguage(preference),
      onOptionsPageChange: (source?: HTMLElement) => this.forceRefreshPadMenu(source),
      onOptions: () => {
        this.unlockAudio();
        this.audio.click();
        this.openOptions();
      },
      onOptionsClose: () => {
        this.audio.click();
        this.closeOptions();
      },
      onInstall: () => {
        this.unlockAudio();
        this.audio.click();
        void this.handleInstallClick();
      },
      onInstallHelpClose: () => {
        this.audio.click();
        this.closeInstallHelp();
      },
      onHelp: () => this.toggleHelp(),
      onSoundSelect: (on: boolean) => this.setSoundOn(on),
      onFpsSelect: (on: boolean) => this.setFpsOn(on),
      onFullscreen: () => {
        void this.handleFullscreenButton();
      },
      onFullscreenDismiss: () => this.dismissFullscreenPrompt(),
      onResume: () => this.togglePause(),
      onQuitToTitle: () => {
        this.audio.click();
        this.quitToTitle();
      },
      onRematch: () => {
        this.audio.click();
        this.screens.hideMatchResults();
        this.startMatch(this.matchStartStage, true);
      },
      onTitle: () => {
        this.audio.click();
        this.quitToTitle();
      },
      onCloseHelp: () => this.closeHelp(),
      onIntroSkip: () => this.skipStageIntro(),
      onResultsAdvance: () => this.advanceFromRoundResults(),
    };
  }

  /** Re-apply persisted state to a freshly constructed Screens instance. */
  private syncScreenState(): void {
    this.screens.setMatchSettings(this.matchSettings);
    this.screens.setDifficultyLabel(this.difficulty);
    this.screens.setQualityLabel(this.quality.level);
    this.screens.setMuted(this.audio.muted);
    this.screens.setFpsLabel(this.showFps);
    this.screens.setFullscreenAvailable(this.fullscreenSupported);
    this.screens.setFullscreenLabel(isFullscreen());
    this.screens.setInstallVisible(this.install.available);
  }

  private selectLanguage(preference: LanguagePreference): void {
    this.unlockAudio();
    this.audio.click();
    this.languagePreference = preference;
    saveStoredLanguage(preference);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('lang')) {
        url.searchParams.delete('lang');
        window.history.replaceState(null, '', url.toString());
      }
    } catch {
      /* history may be unavailable */
    }
    this.locale = resolveLocale(preference, this.browserLanguages());
    setLocale(this.locale);
    this.rebuildScreens();
  }

  /** Replace all DOM screens with a fresh localized instance, preserving current UI state. */
  private rebuildScreens(): void {
    const optionsOpen = this.screens.isOptionsVisible();
    const setupOpen = this.screens.isMatchSetupVisible();
    const installHelpOpen = this.screens.isInstallHelpVisible();
    const promptOpen = this.screens.isFullscreenPromptVisible();
    const helpVisible = this.helpOpen || this.screens.isHelpVisible();
    const pauseVisible = this.screens.isPauseVisible();
    const titleVisible = this.screen === 'title';

    this.screens.destroy();
    this.screens = new Screens(this.opts.uiRoot, this.createScreenCallbacks(), {
      preference: this.languagePreference,
      locale: this.locale,
      deviceLocale: resolveLocale('auto', this.browserLanguages()),
    });
    this.syncScreenState();
    if (titleVisible) this.screens.showTitle();
    else this.screens.hideTitle();
    this.screens.setPause(pauseVisible);
    this.screens.setHelp(helpVisible);
    this.screens.setOptionsVisible(optionsOpen);
    this.screens.setMatchSetupVisible(setupOpen);
    this.screens.setFullscreenPrompt(promptOpen);
    if (installHelpOpen) this.screens.showInstallHelp(this.install.platform);

    this.hud.refreshLanguage();
    this.mobile?.refreshLanguage();
    this.rotateGate.refreshLanguage();
    this.padMenuRoot = null;
    this.padMenuButtons = [];
    this.padFocusIndex = 0;
    this.padNavActive = false;
    this.refreshPadMenu();
  }

  // --- lifecycle -------------------------------------------------------------------

  start(): void {
    this.lastFrame = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onResize);
    window.removeEventListener('keydown', this.handleFlowKey);
    window.removeEventListener('pointerdown', this.gestureUnlock);
    window.removeEventListener('pointerup', this.gestureUnlock);
    window.removeEventListener('touchstart', this.gestureUnlock);
    window.removeEventListener('touchend', this.gestureUnlock);
    window.removeEventListener('click', this.gestureUnlock, true);
    window.removeEventListener('keydown', this.gestureUnlock, true);
    window.removeEventListener('pointerdown', this.clearPadOnPointer);
    window.removeEventListener('touchstart', this.clearPadOnPointer);
    window.removeEventListener('keydown', this.clearPadOnPointer, true);
    window.removeEventListener('pointermove', this.notePointerActivity);
    window.removeEventListener('pointerdown', this.notePointerActivity);
    window.removeEventListener('wheel', this.notePointerActivity);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.setCursorHidden(false);
    this.disarmAutoFullscreen();
    this.stopFullscreenWatch();
    this.install.dispose();
    this.keyboard.dispose();
    this.gamepad.dispose();
    this.stageVisual?.dispose();
    for (const m of this.models) m.dispose();
    this.effects.dispose();
    this.env.dispose();
    this.titleScene.dispose();
    this.audio.dispose();
    this.screens.destroy();
    this.hud.destroy();
    this.fpsEl.remove();
    this.mobile?.hide();
    this.rotateGate.el.remove();
    this.renderer.dispose();
  }

  // --- resize / adaptive resolution --------------------------------------------------------

  private onResize = (): void => {
    this.applySize();
    this.adaptive.reset();
    this.rotateGate.update(this.opts.touchMode);
  };

  private createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: this.quality.antialias,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: this.opts.qa,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setPixelRatio(1);
    return renderer;
  }

  private applySize(): void {
    const cssW = Math.max(1, window.innerWidth);
    const cssH = Math.max(1, window.innerHeight);
    const ratio = computeRenderRatio({
      devicePixelRatio: window.devicePixelRatio || 1,
      cssWidth: cssW,
      cssHeight: cssH,
      quality: this.quality,
      resScale: this.resScale,
      qaScale: this.qaRenderScale,
    });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(Math.max(1, Math.round(cssW * ratio)), Math.max(1, Math.round(cssH * ratio)), false);
    this.cameraRig.resize(cssW / cssH);
  }

  private updateAdaptiveResolution(dt: number, workMs: number): void {
    this.fps = lerp(this.fps, 1 / Math.max(dt, 1e-4), 0.05);
    const active =
      (this.screen === 'countdown' || this.screen === 'playing') &&
      !this.paused &&
      !this.helpOpen &&
      document.visibilityState === 'visible' &&
      document.hasFocus();
    if (this.adaptive.update(dt, { active, workMs })) {
      this.resScale = this.adaptive.scale;
      this.applySize();
    }
  }

  // --- audio helpers ---------------------------------------------------------------------------

  private readonly gestureUnlock = (): void => this.unlockAudio();
  private readonly clearPadOnPointer = (): void => this.clearPadFocus();

  private unlockAudio(): void {
    this.audio.unlock();
  }

  private setSoundOn(on: boolean): void {
    this.audio.unlock();
    const wantMuted = !on;
    if (this.audio.muted !== wantMuted) {
      const muted = this.audio.toggleMute();
      this.screens.setMuted(muted);
      if (!muted) this.audio.click();
    } else if (on) {
      this.audio.click();
    }
  }

  private toggleMute(): void {
    this.setSoundOn(this.audio.muted);
  }

  // --- cursor auto-hide -------------------------------------------------------------------------

  private readonly notePointerActivity = (): void => {
    this.lastPointerActivity = performance.now();
    this.setCursorHidden(false);
  };

  private setCursorHidden(hidden: boolean): void {
    if (this.cursorHidden === hidden) return;
    this.cursorHidden = hidden;
    document.documentElement.classList.toggle('cursor-idle', hidden);
  }

  /** Hide the cursor once the pointer rests during active fullscreen play; any pointer input shows it again. */
  private updateCursorIdle(now: number): void {
    const playing = this.screen === 'playing' && !this.paused && !this.helpOpen;
    const idle = now - this.lastPointerActivity >= CURSOR.idleHideSeconds * 1000;
    this.setCursorHidden(isFullscreen() && playing && idle);
  }

  // --- fullscreen -------------------------------------------------------------------------------

  private shouldAskFullscreen(): boolean {
    if (!this.fullscreenSupported || !this.opts.touchMode || isFullscreen()) return false;
    try {
      return localStorage.getItem(STORAGE_KEYS.fullscreenAsk) !== '0';
    } catch {
      return true;
    }
  }

  private dismissFullscreenPrompt(): void {
    this.fullscreenDeclined = true;
    this.disarmAutoFullscreen();
    try {
      localStorage.setItem(STORAGE_KEYS.fullscreenAsk, '0');
    } catch {
      /* storage may be unavailable */
    }
    this.screens.setFullscreenPrompt(false);
    this.audio.click();
  }

  /**
   * Arm a one-shot first tap that enters fullscreen. Mobile browsers only grant the
   * Fullscreen API from a user gesture, so a home-screen shortcut opened in a browser
   * shell cannot go fullscreen until the player first touches the title screen.
   */
  private armAutoFullscreen(): void {
    if (this.autoFullscreenArmed || this.fullscreenDeclined) return;
    if (!this.opts.touchMode || !this.fullscreenSupported || isStandaloneDisplay() || isFullscreen()) return;
    this.autoFullscreenArmed = true;
    window.addEventListener('click', this.autoFullscreenGesture, { capture: true });
  }

  private disarmAutoFullscreen(): void {
    if (!this.autoFullscreenArmed) return;
    this.autoFullscreenArmed = false;
    window.removeEventListener('click', this.autoFullscreenGesture, { capture: true });
  }

  private readonly autoFullscreenGesture = (): void => {
    const shouldRequest = this.fullscreenSupported && !isFullscreen();
    this.disarmAutoFullscreen();
    if (shouldRequest) void requestFullscreen();
  };

  private async handleFullscreenButton(): Promise<void> {
    this.audio.click();
    const wasPrompt = this.screens.isFullscreenPromptVisible();
    this.screens.setFullscreenPrompt(false);
    if (wasPrompt) await requestFullscreen();
    else await toggleFullscreen();
    this.screens.setFullscreenLabel(isFullscreen());
    this.applySize();
    this.adaptive.reset();
    this.rotateGate.update(this.opts.touchMode);
  }

  private handleFullscreenChange(): void {
    const on = isFullscreen();
    this.screens.setFullscreenLabel(on);
    if (on) {
      this.disarmAutoFullscreen();
      this.screens.setFullscreenPrompt(false);
    }
    this.applySize();
    this.adaptive.reset();
    this.rotateGate.update(this.opts.touchMode);
  }

  private setFpsOn(on: boolean): void {
    this.audio.unlock();
    if (this.showFps !== on) {
      this.showFps = on;
      try {
        localStorage.setItem(STORAGE_KEYS.fps, this.showFps ? '1' : '0');
      } catch {
        /* storage may be unavailable */
      }
      this.screens.setFpsLabel(this.showFps);
      this.fpsEl.hidden = !this.showFps;
      if (this.showFps) {
        this.fpsTextTimer = 0;
        this.fpsEl.textContent = `${Math.round(this.fps)} FPS`;
      }
    }
    this.audio.click();
  }

  private toggleFullscreenFromKey(): void {
    if (this.fullscreenSupported) {
      this.audio.click();
      void toggleFullscreen();
    }
  }

  private openMatchSetup(): void {
    this.screens.setMatchSettings(this.matchSettings);
    this.screens.setMatchSetupVisible(true);
  }

  private closeMatchSetup(): void {
    this.screens.setMatchSetupVisible(false);
  }

  private applyMatchSettings(next: MatchSettings): void {
    this.matchSettings = next;
    saveMatchSettings(next);
    if (!this.bootStageOverride) {
      this.matchStartStage = buildStageOrder(next)[0] ?? DEFAULT_STAGE_ID;
    }
    this.screens.setMatchSettings(next);
  }

  private adjustRounds(delta: number): void {
    this.audio.click();
    const next = normalizeMatchSettings({ ...this.matchSettings, rounds: this.matchSettings.rounds + delta });
    if (next.rounds === this.matchSettings.rounds) return;
    this.applyMatchSettings(next);
  }

  private adjustRoundLength(delta: number): void {
    this.audio.click();
    const next = normalizeMatchSettings({ ...this.matchSettings, roundLength: this.matchSettings.roundLength + delta });
    if (next.roundLength === this.matchSettings.roundLength) return;
    this.applyMatchSettings(next);
  }

  private toggleStage(stage: StageId): void {
    const selected = new Set<StageId>(this.matchSettings.stages);
    if (selected.has(stage)) {
      if (selected.size <= 1) return;
      selected.delete(stage);
    } else {
      selected.add(stage);
    }
    this.audio.click();
    this.applyMatchSettings(normalizeMatchSettings({ ...this.matchSettings, stages: [...selected] }));
  }

  private selectDifficulty(d: Difficulty): void {
    this.unlockAudio();
    if (DIFFICULTIES.includes(d) && d !== this.difficulty) {
      this.difficulty = d;
      try {
        localStorage.setItem(STORAGE_KEYS.difficulty, d);
      } catch {
        /* storage may be unavailable */
      }
      this.screens.setDifficultyLabel(d);
      for (const bot of this.bots) bot.setDifficulty(d);
    }
    this.audio.click();
  }

  private selectQuality(q: QualityLevel): void {
    this.unlockAudio();
    if (q !== this.quality.level) {
      this.quality = resolveQuality(q);
      try {
        localStorage.setItem(STORAGE_KEYS.quality, q);
      } catch {
        /* storage may be unavailable */
      }
      // A manual choice supersedes a boot-only ?quality= override on later loads.
      try {
        const url = new URL(window.location.href);
        if (url.searchParams.has('quality')) {
          url.searchParams.delete('quality');
          window.history.replaceState(null, '', url.toString());
        }
      } catch {
        /* history may be unavailable */
      }
      this.screens.setQualityLabel(q);
      this.rebuildVisuals();
    }
    this.audio.click();
  }

  /** Rebuild GPU/render resources for the new preset while keeping sim/UI state. */
  private rebuildVisuals(): void {
    this.stageVisual?.dispose();
    this.stageVisual = null;
    for (const m of this.models) m.dispose();
    this.models.length = 0;
    this.effects.dispose();
    this.env.dispose();
    this.titleScene.dispose();

    const oldCanvas = this.canvas;
    const oldRenderer = this.renderer;
    oldRenderer.dispose();
    oldRenderer.forceContextLoss();
    const fresh = oldCanvas.cloneNode(false) as HTMLCanvasElement;
    oldCanvas.replaceWith(fresh);
    this.canvas = fresh;
    this.renderer = this.createRenderer(fresh);

    this.env = createEnvironment(this.scene, this.quality);
    this.effects = new Effects(this.scene, this.quality);
    this.effects.reducedMotion = this.reducedMotion;
    this.titleScene = new TitleScene(this.quality);
    for (const profile of ROSTER) {
      const model = new HamsterBallModel(profile, this.quality);
      model.root.visible = false;
      this.scene.add(model.root);
      this.models.push(model);
    }
    this.adaptive = new AdaptiveResolution(this.quality.level === 'high' ? { minScale: 1, maxScale: 1 } : {});
    this.resScale = 1;
    this.lastFrameWorkMs = 0;
    this.adaptive.reset();
    if (this.screen !== 'title') this.attachStageVisual();
    this.applySize();
  }

  private openOptions(): void {
    if (this.screens.isInstallHelpVisible()) return;
    this.screens.setOptionsVisible(true);
  }

  private closeOptions(): void {
    this.screens.setOptionsVisible(false);
    this.screens.hideInstallHelp();
  }

  private closeInstallHelp(): void {
    this.screens.hideInstallHelp();
  }

  private syncInstallUi(): void {
    this.screens.setInstallVisible(this.install.available);
  }

  private async handleInstallClick(): Promise<void> {
    const result = await this.install.promptOrInstructions();
    this.syncInstallUi();
    if (result === 'instructions') {
      this.screens.setOptionsVisible(false);
      this.screens.showInstallHelp(this.install.platform);
    }
  }

  // --- gamepad ---------------------------------------------------------------------------------

  /** Which on-screen menu (if any) the gamepad can navigate right now. */
  private activeMenuRoot(): HTMLElement | null {
    if (this.screens.isLanguagePickerVisible()) return this.screens.languagePickerOverlay;
    if (this.screens.isInstallHelpVisible()) return this.screens.installHelpOverlay;
    if (this.screens.isFullscreenPromptVisible()) return this.screens.fullscreenPrompt;
    if (this.screens.isOptionsVisible()) return this.screens.optionsOverlay;
    if (this.screens.isMatchSetupVisible()) return this.screens.matchSetup;
    if (this.helpOpen || this.screens.isHelpVisible()) return this.screens.helpOverlay;
    if (this.screen === 'title') return this.screens.titleScreen;
    if (this.screen === 'matchResults') return this.screens.matchResults;
    if (this.paused) return this.screens.pauseOverlay;
    return null;
  }

  /** Rebuild the button list when the active menu changes; reset the highlight. */
  private refreshPadMenu(): void {
    const root = this.activeMenuRoot();
    if (root === this.padMenuRoot) return;
    this.clearPadFocus();
    this.padMenuRoot = root;
    this.padMenuButtons = [];
    this.padFocusIndex = 0;
    this.padDirCode = '0,0';
    if (!root) return;
    for (const b of root.querySelectorAll('button')) {
      if (b instanceof HTMLButtonElement && !b.disabled && b.offsetParent !== null) {
        this.padMenuButtons.push(b);
      }
    }
  }

  /** Rebuild the focus list in place (e.g. after switching Options pages), optionally keeping focus on a button. */
  private forceRefreshPadMenu(focusSource?: HTMLElement): void {
    const root = this.activeMenuRoot();
    const navActive = this.padNavActive;
    for (const b of this.padMenuButtons) b.classList.remove('pad-focus');
    this.padMenuRoot = root;
    this.padMenuButtons = [];
    this.padDirCode = '0,0';
    if (!root) {
      this.padFocusIndex = 0;
      this.padNavActive = false;
      return;
    }
    for (const b of root.querySelectorAll('button')) {
      if (b instanceof HTMLButtonElement && !b.disabled && b.offsetParent !== null) {
        this.padMenuButtons.push(b);
      }
    }
    const idx = focusSource instanceof HTMLButtonElement ? this.padMenuButtons.indexOf(focusSource) : -1;
    this.padFocusIndex = idx >= 0 ? idx : 0;
    this.padNavActive = navActive && this.padMenuButtons.length > 0;
    if (this.padNavActive) this.applyPadFocus();
  }

  private padMenuMove(dir: number): void {
    const n = this.padMenuButtons.length;
    if (n === 0) return;
    this.padNavActive = true;
    this.padFocusIndex = (this.padFocusIndex + dir + n) % n;
    this.applyPadFocus();
  }

  private applyPadFocus(): void {
    for (let i = 0; i < this.padMenuButtons.length; i++) {
      this.padMenuButtons[i].classList.toggle('pad-focus', this.padNavActive && i === this.padFocusIndex);
    }
    const b = this.padMenuButtons[this.padFocusIndex];
    if (b && this.padNavActive) b.focus({ preventScroll: true });
  }

  private clearPadFocus(): void {
    for (const b of this.padMenuButtons) b.classList.remove('pad-focus');
    this.padNavActive = false;
  }

  /** Poll the first connected gamepad once per frame and apply its edges. */
  private pollGamepad(): void {
    const gp = this.gamepad.poll();
    if (!gp) {
      if (this.padMenuRoot !== null || this.padMenuButtons.length > 0) {
        this.clearPadFocus();
        this.padMenuRoot = null;
        this.padMenuButtons = [];
      }
      this.padDirCode = '0,0';
      this.player.setGamepad(0, 0);
      return;
    }
    // Capture the screen at entry so one press can never trigger two actions
    // (e.g. skipping the intro and then pausing the new countdown).
    const screen = this.screen;
    if (gp.anyPressed) {
      this.unlockAudio();
      if (screen === 'stageIntro' && this.introTimer > 0.2) this.skipStageIntro();
    }
    if (gp.pausePressed) {
      if (screen === 'title' && this.screens.isMatchSetupVisible()) {
        this.audio.click();
        this.startMatch(this.matchStartStage, false);
      } else if (
        screen === 'title' &&
        !this.screens.isHelpVisible() &&
        !this.screens.isFullscreenPromptVisible() &&
        !this.screens.isOptionsVisible() &&
        !this.screens.isInstallHelpVisible() &&
        !this.screens.isLanguagePickerVisible()
      ) {
        this.audio.click();
        this.openMatchSetup();
      } else if (screen !== 'stageIntro') {
        this.handleAction('pause');
      }
    }

    // --- menu navigation: title, help, pause, match results ---
    this.refreshPadMenu();
    const inMenu = this.padMenuRoot !== null && this.padMenuButtons.length > 0;
    let usedConfirm = false;
    if (inMenu) {
      const dx = gp.x > 0.55 ? 1 : gp.x < -0.55 ? -1 : 0;
      const dy = gp.y > 0.55 ? 1 : gp.y < -0.55 ? -1 : 0;
      const dir = dx !== 0 ? dx : dy > 0 ? -1 : dy !== 0 ? 1 : 0;
      const code = `${dx},${dy}`;
      const now = performance.now();
      if (code !== this.padDirCode) {
        this.padDirCode = code;
        if (dir !== 0) {
          this.padMenuMove(dir);
          this.padDirRepeatAt = now + 380;
        }
      } else if (dir !== 0 && now >= this.padDirRepeatAt) {
        this.padMenuMove(dir);
        this.padDirRepeatAt = now + 170;
      }
      if (gp.backPressed) {
        if (this.screens.isLanguagePickerVisible()) {
          this.screens.hideLanguagePicker();
          this.audio.click();
        } else if (this.screens.isInstallHelpVisible()) {
          this.closeInstallHelp();
          this.audio.click();
        } else if (this.screens.isMatchSetupVisible()) {
          this.closeMatchSetup();
          this.audio.click();
        } else if (this.screens.isOptionsVisible()) {
          this.closeOptions();
          this.audio.click();
        } else if (this.helpOpen || this.screens.isHelpVisible()) this.closeHelp();
        else if (this.paused) this.togglePause();
      }
      if (gp.confirmPressed) {
        usedConfirm = true;
        const btn = this.padMenuButtons[this.padFocusIndex];
        if (btn) btn.click();
      }
    } else {
      this.padDirCode = '0,0';
      if (gp.confirmPressed && screen === 'roundResults') {
        usedConfirm = true;
        this.advanceFromRoundResults();
      }
    }

    // movement and dash belong to active gameplay only; a press that confirmed
    // a menu button must never also buffer a dash
    const inPlay = this.screen === 'playing' && !this.paused && !this.helpOpen;
    if (inPlay) {
      this.player.setGamepad(gp.x, gp.y);
      if (gp.dashPressed && !usedConfirm) this.player.requestDash();
    } else {
      this.player.setGamepad(0, 0);
    }
  }

  // --- input actions ---------------------------------------------------------------------------

  private handleFlowKey = (e: KeyboardEvent): void => {
    if (e.repeat) return;
    if (e.code === 'Enter' || e.code === 'Space') {
      if (this.screen === 'title') {
        if (this.screens.isMatchSetupVisible()) {
          e.preventDefault();
          this.unlockAudio();
          this.audio.click();
          this.startMatch(this.matchStartStage, false);
        } else if (
          !this.screens.isHelpVisible() &&
          !this.screens.isFullscreenPromptVisible() &&
          !this.screens.isOptionsVisible() &&
          !this.screens.isInstallHelpVisible() &&
          !this.screens.isLanguagePickerVisible()
        ) {
          e.preventDefault();
          this.unlockAudio();
          this.audio.click();
          this.openMatchSetup();
        }
      } else if (this.screen === 'roundResults') {
        e.preventDefault();
        this.advanceFromRoundResults();
      }
    }
  };

  private handleAction(
    action: 'pause' | 'restart' | 'mute' | 'help' | 'telemetry' | 'fullscreen',
  ): void {
    this.unlockAudio();
    if (this.screens.isLanguagePickerVisible()) {
      if (action === 'pause') {
        this.screens.hideLanguagePicker();
        this.audio.click();
      }
      return;
    }
    switch (action) {
      case 'pause':
        if (this.screens.isInstallHelpVisible()) {
          this.closeInstallHelp();
          this.audio.click();
        } else if (this.screens.isMatchSetupVisible()) {
          this.closeMatchSetup();
          this.audio.click();
        } else if (this.screens.isOptionsVisible()) {
          this.closeOptions();
          this.audio.click();
        } else if (this.helpOpen) {
          this.closeHelp();
        } else {
          this.togglePause();
        }
        break;
      case 'restart':
        if (this.screen !== 'title') {
          this.audio.click();
          this.startMatch(this.matchStartStage, true);
        }
        break;
      case 'mute':
        this.toggleMute();
        break;
      case 'help':
        this.toggleHelp();
        break;
      case 'telemetry':
        this.telemetryVisible = !this.telemetryVisible;
        this.telemetryEl.hidden = !this.telemetryVisible;
        break;
      case 'fullscreen':
        this.toggleFullscreenFromKey();
        break;
    }
  }

  private togglePause(): void {
    if (this.screen !== 'playing' && this.screen !== 'countdown') return;
    if (this.helpOpen) return;
    this.paused = !this.paused;
    this.screens.setPause(this.paused);
    this.audio.setDuck(this.paused);
    this.player.reset();
    if (this.mobile) this.mobile.setPlaying(!this.paused && this.screen === 'playing');
    this.audio.click();
  }

  private toggleHelp(): void {
    if (this.screen === 'title') {
      if (this.screens.isMatchSetupVisible()) return;
      this.screens.setHelp(!this.screens.isHelpVisible());
      this.audio.click();
      return;
    }
    if (this.paused) return;
    if (this.screen === 'playing' || this.screen === 'countdown') {
      this.helpOpen = !this.helpOpen;
      this.screens.setHelp(this.helpOpen);
      this.audio.setDuck(this.helpOpen);
      this.player.reset();
      if (this.mobile) this.mobile.setPlaying(!this.helpOpen && this.screen === 'playing');
    } else {
      this.helpOpen = !this.helpOpen;
      this.screens.setHelp(this.helpOpen);
    }
    this.audio.click();
  }

  private closeHelp(): void {
    if (!this.helpOpen && !this.screens.isHelpVisible()) return;
    this.helpOpen = false;
    this.screens.setHelp(false);
    if (this.screen === 'playing' || this.screen === 'countdown') {
      this.audio.setDuck(false);
      if (this.mobile) this.mobile.setPlaying(!this.paused && this.screen === 'playing');
    }
    this.audio.click();
  }

  private onVisibility = (): void => {
    if (document.hidden) {
      this.adaptive.reset();
      if (this.screen === 'playing' && !this.paused && !this.helpOpen) this.togglePause();
    }
  };

  // --- screen flow ---------------------------------------------------------------------------------

  private showTitle(): void {
    this.screen = 'title';
    this.paused = false;
    this.helpOpen = false;
    this.screens.hideLanguagePicker();
    this.screens.setOptionsVisible(false);
    this.screens.setMatchSetupVisible(false);
    this.screens.hideInstallHelp();
    this.screens.hideStageIntro();
    this.screens.setCountdown(null);
    this.screens.hideRoundResults();
    this.screens.hideMatchResults();
    this.screens.setPause(false);
    this.screens.setHelp(false);
    this.screens.showTitle();
    const askFullscreen = this.shouldAskFullscreen();
    this.screens.setFullscreenPrompt(askFullscreen);
    if (askFullscreen) this.disarmAutoFullscreen();
    else this.armAutoFullscreen();
    this.hud.hide();
    this.mobile?.hide();
    this.audio.setDuck(false);
    this.audio.stopHum();
    this.audio.playMusic('title');
    this.cameraRig.updateTitle(0);
  }

  private quitToTitle(): void {
    this.showTitle();
  }

  private attachStageVisual(): void {
    if (this.stageVisual) {
      this.stageVisual.dispose();
      this.stageVisual = null;
    }
    this.stageVisual = this.sim.stage.createVisual(this.scene, this.quality);
  }

  private resetViewBalls(snap: boolean): void {
    for (let i = 0; i < this.sim.balls.length; i++) {
      const b = this.sim.balls[i];
      const v = this.viewBalls[i];
      if (snap) {
        v.px = b.x;
        v.py = b.y;
        v.pz = b.z;
      }
    }
  }

  private cameraBalls(): CameraBall[] {
    const alpha = clamp01(this.accumulator / FIXED_DT);
    const out: CameraBall[] = [];
    for (let i = 0; i < this.sim.balls.length; i++) {
      const b = this.sim.balls[i];
      const v = this.viewBalls[i];
      out.push({
        x: lerp(v.px, b.x, alpha),
        y: lerp(v.py, b.y, alpha),
        z: lerp(v.pz, b.z, alpha),
        alive: b.alive,
        supported: b.supported,
      });
    }
    return out;
  }

  private startMatch(startStage: StageId, skipIntro: boolean): void {
    this.screens.hideLanguagePicker();
    this.screens.setFullscreenPrompt(false);
    this.screens.setOptionsVisible(false);
    this.screens.setMatchSetupVisible(false);
    this.screens.hideInstallHelp();
    this.screens.hideTitle();
    this.screens.hideRoundResults();
    this.screens.hideMatchResults();
    this.screens.setHelp(false);
    this.screens.setPause(false);
    this.screens.hideStageIntro();
    this.paused = false;
    this.helpOpen = false;
    this.audio.setDuck(false);
    this.audio.stopHum();

    this.matchStartStage = startStage;
    this.sim.stageOrder = buildStageOrder(this.matchSettings, startStage);
    this.sim.roundTicksTotal = secondsToTicks(this.matchSettings.roundLength);
    this.sim.resetMatch();
    for (const bot of this.bots) {
      bot.setDifficulty(this.difficulty);
      bot.reset();
    }
    this.sim.setupRound(0);
    this.attachStageVisual();
    this.resetViewBalls(true);
    this.accumulator = 0;
    this.goHideTimer = 0;
    this.screens.setCountdown(null);
    this.cameraRig.snapGame(this.cameraBalls(), this.sim.stage);
    this.player.reset();
    this.sim.clearInputs();

    if (skipIntro) {
      this.beginCountdown();
    } else {
      this.enterStageIntro();
    }
  }

  private enterStageIntro(): void {
    this.screen = 'stageIntro';
    this.introTimer = 0;
    this.goHideTimer = 0;
    this.screens.setCountdown(null);
    this.hud.hide();
    this.mobile?.hide();
    const stage = this.sim.stage;
    this.screens.showStageIntro({
      stageName: stage.name,
      blurb: stage.blurb,
      mechanism: stage.mechanism,
      roundIndex: this.sim.roundIndex,
      roundsTotal: this.sim.stageOrder.length,
      accent: stage.accent,
      icon: stageHazardIcon(stage.id),
    });
    this.audio.playMusic(stageMusic(stage.id));
  }

  private skipStageIntro(): void {
    if (this.screen !== 'stageIntro') return;
    this.audio.click();
    this.beginCountdown();
  }

  private beginCountdown(): void {
    this.screen = 'countdown';
    this.screens.hideStageIntro();
    this.screens.setPause(false);
    this.player.reset();
    this.sim.clearInputs();
    this.hud.show();
    this.hud.armHint(10);
    this.lastCount = 3;
    this.screens.setCountdown('3');
    this.audio.countdown(3);
    this.audio.playMusic(stageMusic(this.sim.stage.id));
    this.audio.setDuck(false);
    if (this.sim.stage.id === 'sunflower-spin') this.audio.startHum();
    this.resetViewBalls(true);
  }

  private enterRoundResults(): void {
    this.screen = 'roundResults';
    this.resultsTimer = 0;
    this.goHideTimer = 0;
    this.screens.setCountdown(null);
    this.player.reset();
    this.mobile?.setPlaying(false);
    this.audio.horn();
    this.audio.stopHum();
    this.audio.setDuck(true);
    const nextIndex = this.sim.roundIndex + 1;
    const roundsTotal = this.sim.stageOrder.length;
    let nextStage: { name: string; blurb: string; icon: HazardKind } | null = null;
    if (nextIndex < roundsTotal) {
      const id = this.sim.stageOrder[nextIndex];
      const info = listStages().find((s) => s.id === id);
      if (info) nextStage = { name: info.name, blurb: info.blurb, icon: stageHazardIcon(id) };
    }
    this.screens.showRoundResults({
      roundIndex: this.sim.roundIndex,
      roundsTotal,
      rows: this.sim.standings('round'),
      accent: this.sim.stage.accent,
      nextStage,
    });
  }

  private advanceFromRoundResults(): void {
    if (this.screen !== 'roundResults') return;
    this.audio.click();
    this.screens.hideRoundResults();
    const nextIndex = this.sim.roundIndex + 1;
    if (nextIndex >= this.sim.stageOrder.length) {
      this.enterMatchResults();
      return;
    }
    this.sim.setupRound(nextIndex);
    this.attachStageVisual();
    this.resetViewBalls(true);
    this.cameraRig.snapGame(this.cameraBalls(), this.sim.stage);
    this.enterStageIntro();
  }

  private enterMatchResults(): void {
    this.screen = 'matchResults';
    this.goHideTimer = 0;
    this.screens.setCountdown(null);
    this.mobile?.hide();
    this.hud.hide();
    this.audio.stopHum();
    const rows = this.sim.standings('total');
    const winnerId = this.sim.winnerId();
    this.screens.showMatchResults({ rows, winnerId });
    this.audio.setDuck(false);
    this.audio.playMusic('results');
    this.audio.fanfare();
    const colors =
      winnerId !== null
        ? [ROSTER[winnerId].color, ROSTER[winnerId].colorLight, PALETTE.sunflower, PALETTE.paper, PALETTE.dash]
        : ROSTER.map((r) => r.color).concat(PALETTE.sunflower, PALETTE.paper);
    this.effects.confettiRain(colors, winnerId !== null ? 110 : 70, 12);
  }

  // --- fixed-step simulation ----------------------------------------------------------------------------

  private fixedStep(dt: number): void {
    if (this.screen !== 'countdown' && this.screen !== 'playing') return;

    this.player.tickBuffers(dt);
    if (this.mobile) {
      const joy = this.mobile.joystick.getVector();
      this.player.setJoystick(joy.x, joy.y);
    }
    if (this.screen === 'playing') {
      this.sim.setInput(0, this.player.sample());
      const view = {
        balls: this.sim.balls,
        stage: this.sim.stage,
        playTime: this.sim.playTick * FIXED_DT,
        tick: this.sim.playTick,
      };
      for (const bot of this.bots) {
        const input: InputState = bot.update(dt, view);
        this.sim.setInput(bot.profile.id, input);
      }
    } else {
      this.sim.clearInputs();
    }

    // remember positions for render interpolation
    for (let i = 0; i < this.sim.balls.length; i++) {
      const b = this.sim.balls[i];
      const v = this.viewBalls[i];
      v.px = b.x;
      v.py = b.y;
      v.pz = b.z;
    }

    this.sim.step(dt);
    this.processEvents(this.sim.takeEvents());

    // snap interpolation across teleports and respawns
    for (let i = 0; i < this.sim.balls.length; i++) {
      const b = this.sim.balls[i];
      const v = this.viewBalls[i];
      if (!b.alive || Math.hypot(b.x - v.px, b.z - v.pz) > 1.8 || Math.abs(b.y - v.py) > 1.8) {
        v.px = b.x;
        v.py = b.y;
        v.pz = b.z;
      }
    }

    if (this.screen === 'countdown') {
      if (this.sim.phase === 'playing') {
        this.screen = 'playing';
        this.screens.setCountdown(t('countdown.go'), 'go');
        this.audio.countdown(0);
        this.goHideTimer = 0.75;
        this.mobile?.setPlaying(!this.paused && !this.helpOpen);
      } else {
        const n = Math.ceil(this.sim.countdownTicksLeft / FIXED_HZ);
        if (n >= 1 && n !== this.lastCount) {
          this.lastCount = n;
          this.screens.setCountdown(String(n));
          this.audio.countdown(n);
        }
      }
    } else if (this.screen === 'playing' && this.sim.phase === 'roundOver') {
      this.enterRoundResults();
    }
  }

  private processEvents(events: SimEvent[]): void {
    const camera = this.cameraRig.camera;
    void camera;
    for (const ev of events) {
      switch (ev.type) {
        case 'hit': {
          this.audio.impact(ev.speed);
          const strength = clamp01(ev.speed / 12);
          this.cameraRig.shake(0.12 + strength * 0.4);
          this.effects.ring(ev.x, ev.z, {
            color: PALETTE.paper,
            radius: 1.0 + ev.speed * 0.09,
            life: 0.28,
            opacity: 0.75,
          });
          if (ev.speed > 4) this.effects.dust(ev.x, ev.z, PALETTE.paper);
          this.models[ev.a].pulseImpact(strength);
          this.models[ev.b].pulseImpact(strength);
          break;
        }
        case 'dash': {
          this.audio.dash();
          this.effects.dashPuff(ev.x, ev.z, ROSTER[ev.ballId].color);
          break;
        }
        case 'ko': {
          this.audio.ko();
          const profile = ROSTER[ev.ballId];
          const ball = this.sim.balls[ev.ballId];
          const fx = ball.x;
          const fy = Math.max(ball.y, 0.7);
          const fz = ball.z;
          this.effects.stars(fx, fy, fz, {
            count: 10,
            color: profile.color,
            speed: 5.2,
            size: 0.3,
            life: 0.75,
            up: 4.2,
            gravity: -10,
          });
          this.effects.ring(fx, fz, { color: PALETTE.hazard, radius: 2.8, life: 0.5, opacity: 0.9 });
          this.cameraRig.shake(0.5);
          this.models[ev.ballId].flashKO();
          if (ev.by !== null) {
            const scorer = ROSTER[ev.by];
            this.hud.toast(t('toast.ko', { name: hamsterName(ev.by) }), scorer.color);
          }
          const v = this.viewBalls[ev.ballId];
          v.px = ball.x;
          v.py = ball.y;
          v.pz = ball.z;
          break;
        }
        case 'respawn': {
          this.audio.respawn();
          this.effects.sparkle(ev.x, ev.z, ROSTER[ev.ballId].color);
          const ball = this.sim.balls[ev.ballId];
          const v = this.viewBalls[ev.ballId];
          v.px = ball.x;
          v.py = ball.y;
          v.pz = ball.z;
          break;
        }
        case 'hazard': {
          switch (ev.kind) {
            case 'slam':
              this.audio.slam();
              this.effects.flourPuff(ev.x, ev.z);
              this.cameraRig.shake(0.55);
              break;
            case 'ram': {
              this.audio.ramClank();
              this.effects.dust(ev.x, ev.z, PALETTE.paper);
              this.effects.ring(ev.x, ev.z, { color: PALETTE.hazard, radius: 2.2, life: 0.35, opacity: 0.85 });
              this.cameraRig.shake(0.36);
              break;
            }
            case 'sweep':
              this.audio.sweep();
              this.effects.ring(ev.x, ev.z, { color: PALETTE.sunflower, radius: 1.7, life: 0.3, opacity: 0.8 });
              this.cameraRig.shake(0.16);
              break;
            case 'slamWarn':
              this.audio.creak();
              break;
            case 'ramWarn':
              this.audio.ramHiss();
              break;
          }
          break;
        }
        default:
          break;
      }
    }
  }

  // --- render loop ------------------------------------------------------------------------------------------

  private frame = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.frame);
    const frameStart = performance.now();
    const previousWorkMs = this.lastFrameWorkMs;
    let dt = (now - this.lastFrame) / 1000;
    this.lastFrame = now;
    if (!Number.isFinite(dt) || dt <= 0) dt = FIXED_DT;
    dt = Math.min(dt, 0.1);
    this.updateAdaptiveResolution(dt, previousWorkMs);
    if (this.showFps) {
      this.fpsTextTimer -= dt;
      if (this.fpsTextTimer <= 0) {
        this.fpsTextTimer = 0.25;
        this.fpsEl.textContent = `${Math.round(this.fps)} FPS`;
      }
    }
    this.pollGamepad();
    this.updateCursorIdle(now);

    if (this.screen === 'title') {
      this.screens.hideStageIntro();
      this.titleScene.update(dt, this.reducedMotion);
      this.cameraRig.updateTitle(dt);
      if (this.telemetryVisible) this.updateTelemetry(dt);
      this.renderer.render(this.titleScene.scene, this.cameraRig.camera);
      this.lastFrameWorkMs = performance.now() - frameStart;
      return;
    }

    // UI-flow timers (not part of the simulation)
    if (this.screen === 'stageIntro') {
      this.introTimer += dt;
      this.cameraRig.updateTitle(dt);
      if (this.introTimer >= ROUND.stageIntroDuration) this.beginCountdown();
    } else if (this.screen === 'roundResults') {
      this.resultsTimer += dt;
      if (this.resultsTimer >= ROUND.resultsAutoAdvance) this.advanceFromRoundResults();
    }
    if (this.goHideTimer > 0) {
      this.goHideTimer -= dt;
      if (this.goHideTimer <= 0) this.screens.setCountdown(null);
    }

    const running = this.screen === 'countdown' || this.screen === 'playing';
    if (running && !this.paused && !this.helpOpen) {
      this.accumulator += dt;
      let steps = 0;
      while (this.accumulator >= FIXED_DT && steps < 5) {
        this.fixedStep(FIXED_DT);
        this.accumulator -= FIXED_DT;
        steps++;
        if (this.screen !== 'countdown' && this.screen !== 'playing') break;
      }
      if (steps >= 5) this.accumulator = 0;
    } else {
      this.accumulator = Math.min(this.accumulator, FIXED_DT * 0.5);
    }

    this.renderGame(dt);
    if (this.telemetryVisible) this.updateTelemetry(dt);
    this.renderer.render(this.scene, this.cameraRig.camera);
    this.lastFrameWorkMs = performance.now() - frameStart;
  };

  private renderGame(dt: number): void {
    const alpha = this.screen === 'countdown' || this.screen === 'playing' ? clamp01(this.accumulator / FIXED_DT) : 1;
    const stage = this.sim.stage;
    const running = this.screen === 'countdown' || this.screen === 'playing';

    for (let i = 0; i < this.sim.balls.length; i++) {
      const b = this.sim.balls[i];
      const v = this.viewBalls[i];
      const x = lerp(v.px, b.x, alpha);
      const y = lerp(v.py, b.y, alpha);
      const z = lerp(v.pz, b.z, alpha);
      const nearEdge = b.alive && b.supported && stage.edgeDistance(x, z) < 2.6;
      this.models[i].update(dt, {
        x,
        y,
        z,
        vx: b.vx,
        vy: b.vy,
        vz: b.vz,
        alive: b.alive,
        supported: b.supported,
        invulnerable: b.invulnTicks > 0,
        nearEdge,
      });
    }

    // stage visual time follows play time (fractional tick for smooth motion)
    const playTime = (this.sim.playTick + (running ? alpha : 0)) * FIXED_DT;
    this.stageVisual?.update(dt, playTime);

    this.effects.update(dt, this.cameraRig.camera);
    if (this.screen === 'playing' || this.screen === 'countdown' || this.screen === 'roundResults') {
      this.cameraRig.updateGame(dt, this.cameraBalls(), this.sim.stage);
    }

    const playerBall = this.sim.balls[0];
    const playerSpeed = playerBall.alive ? Math.hypot(playerBall.vx, playerBall.vz) : 0;
    this.audio.update(dt, playerSpeed);

    if (!this.hud.root.hidden) {
      this.hud.update({
        timeLeft: this.sim.roundTicksLeft / FIXED_HZ,
        roundIndex: this.sim.roundIndex,
        roundsTotal: this.sim.stageOrder.length,
        stageName: stage.name,
        stageAccent: stage.accent,
        scores: this.sim.balls.map((b) => b.score),
        roundScores: this.sim.balls.map((b) => b.roundScore),
        dashCooldown: playerBall.dashCooldownTicks / FIXED_HZ,
      });
    }
    if (this.mobile && !this.mobile.root.hidden) {
      this.mobile.updateCooldown(playerBall.dashCooldownTicks / FIXED_HZ, BALL.dashCooldown);
    }
    void clamp;
  }

  private updateTelemetry(dt: number): void {
    this.telemetryTimer -= dt;
    if (this.telemetryTimer > 0) return;
    this.telemetryTimer = 0.12;
    const s = this.sim.getDebugState();
    const lines: string[] = [];
    lines.push(`fps ${this.fps.toFixed(0)}  res ${this.resScale.toFixed(2)}  q ${this.quality.level}`);
    lines.push(`screen ${this.screen}  phase ${s.phase}  paused ${this.paused}`);
    lines.push(`stage ${s.stageId}  round ${s.roundIndex + 1}/${this.sim.stageOrder.length}  t ${s.roundTime.toFixed(2)}  tick ${s.tick}`);
    lines.push(`seed ${this.opts.seed}  rng ${s.rngState}`);
    const au = this.audio.getDebugInfo();
    lines.push(`audio ${au.state}  song ${au.song ?? '-'}  notes ${au.notesScheduled}  muted ${au.muted}`);
    for (const b of s.balls) {
      lines.push(
        `#${b.id} ${b.name.padEnd(7)} (${b.x.toFixed(1)}, ${b.z.toFixed(1)}) v(${b.vx.toFixed(1)}, ${b.vz.toFixed(1)}) ${
          b.alive ? (b.invulnerable ? 'INV' : 'ok ') : 'out'
        } s${b.score} dash ${b.dashCooldown.toFixed(2)}`,
      );
    }
    this.telemetryEl.textContent = lines.join('\n');
  }

  // --- debug hooks ------------------------------------------------------------------------------------------------

  private debugSetRenderScale(scale: number): number {
    const prev = this.qaRenderScale;
    this.qaRenderScale = Number.isFinite(scale) ? clamp(scale, 0.25, 1) : 1;
    this.applySize();
    return prev;
  }

  /** QA-only: finish the countdown synchronously without waiting real time. */
  private debugSkipCountdown(): boolean {
    if (this.screen !== 'countdown' || this.paused || this.helpOpen) return false;
    let guard = 0;
    while (this.screen === 'countdown' && guard++ < 400) this.fixedStep(FIXED_DT);
    return (this.screen as ScreenName) === 'playing';
  }

  /** QA-only: advance active play synchronously without rendering intermediate frames. */
  private debugFastForward(seconds: number): boolean {
    if ((this.screen !== 'playing' && this.screen !== 'countdown') || this.paused || this.helpOpen) return false;
    const safeSeconds = Number.isFinite(seconds) ? clamp(seconds, 0, 30) : 0;
    const steps = Math.round(safeSeconds / FIXED_DT);
    for (let i = 0; i < steps && (this.screen === 'playing' || this.screen === 'countdown'); i++) {
      this.fixedStep(FIXED_DT);
    }
    return true;
  }

  installDebugHooks(): HamsterBallDebug {
    const debug: HamsterBallDebug = {
      getDebugState: (): HamsterBallDebugState => ({
        ...this.sim.getDebugState(),
        screen: this.screen,
        paused: this.paused,
        helpOpen: this.helpOpen,
        difficulty: this.difficulty,
        seed: this.opts.seed,
        muted: this.audio.muted,
        quality: this.quality.level,
        version: APP_VERSION,
        build: BUILD_ID,
        touch: this.opts.touchMode,
        audio: this.audio.getDebugInfo(),
        roundsTotal: this.sim.stageOrder.length,
        roundLength: this.sim.roundTicksTotal / FIXED_HZ,
        setupOpen: this.screens.isMatchSetupVisible(),
        matchSettings: { ...this.matchSettings, stages: [...this.matchSettings.stages] },
        languagePreference: this.languagePreference,
        locale: this.locale,
        languagePickerOpen: this.screens.isLanguagePickerVisible(),
      }),
      teleport: (ballId, x, z) => {
        this.sim.teleport(ballId, x, z);
        const b = this.sim.balls[ballId];
        if (b) {
          const v = this.viewBalls[ballId];
          v.px = b.x;
          v.py = b.y;
          v.pz = b.z;
        }
      },
      setVelocity: (ballId, vx, vz) => {
        this.sim.debugSetVelocity(ballId, vx, vz);
      },
      forceKO: (ballId, cause) => this.sim.forceKO(ballId, cause ?? 'debug'),
      setTime: (t) => this.sim.setTime(t),
      dash: (ballId) => this.sim.debugDash(ballId),
      listStages: () => listStages(),
      startMatch: () => {
        this.startMatch(this.matchStartStage, true);
      },
      setRenderScale: (scale) => this.debugSetRenderScale(scale),
      skipCountdown: () => this.debugSkipCountdown(),
      fastForward: (seconds) => this.debugFastForward(seconds),
    };
    window.__hamsterBall = debug;
    return debug;
  }
}
