/**
 * Shared tuning numbers for Hamster Ball.
 * Stage-specific numbers live in each stage folder's config file.
 */

export const FIXED_DT = 1 / 60;
export const FIXED_HZ = 60;

/** Convert seconds to whole fixed ticks (rounded). */
export function secondsToTicks(seconds: number): number {
  return Math.round(seconds * FIXED_HZ);
}

export const BALL = {
  radius: 0.55,
  topSpeed: 8.5,
  accel: 24,
  rollingResistance: 7,
  /** Speeds above top speed (dash momentum, shoves) bleed excess at this rate. */
  excessSpeedDecay: 20,
  slipDecay: 8,
  dashSpeed: 17,
  dashDuration: 0.18,
  dashCooldown: 1.5,
  dashCollisionMultiplier: 1.5,
  restitution: 0.7,
  heavyHitSpeed: 9,
  heavyHitStun: 0.2,
  gravity: -22,
  killY: -3.0,
  dashBuffer: 0.12,
} as const;

export const ROUND = {
  length: 60,
  countdown: 3,
  respawnDelay: 1.6,
  invulnerability: 1.0,
  koCreditWindow: 3.0,
  roundsPerMatch: 6,
  resultsAutoAdvance: 6.0,
  stageIntroDuration: 6.0,
} as const;

export const ROUND_DELAY_TICKS = secondsToTicks(ROUND.respawnDelay);
export const INVULNERABLE_TICKS = secondsToTicks(ROUND.invulnerability);
export const KO_CREDIT_TICKS = secondsToTicks(ROUND.koCreditWindow);
export const ROUND_LENGTH_TICKS = secondsToTicks(ROUND.length);
export const COUNTDOWN_TICKS = secondsToTicks(ROUND.countdown);
export const DASH_COOLDOWN_TICKS = secondsToTicks(BALL.dashCooldown);
export const DASH_DURATION_TICKS = Math.ceil(BALL.dashDuration * FIXED_HZ);
export const HEAVY_STUN_TICKS = secondsToTicks(BALL.heavyHitStun);

export const STAGE_IDS = ['pantry-press', 'counter-push', 'sunflower-spin'] as const;
export type StageId = (typeof STAGE_IDS)[number];
export const DEFAULT_STAGE_ID: StageId = 'pantry-press';

export const STAGE_ROTATION: readonly StageId[] = [
  'pantry-press',
  'counter-push',
  'sunflower-spin',
  'pantry-press',
  'counter-push',
  'sunflower-spin',
];

export type Difficulty = 'EASY' | 'NORMAL' | 'HARD';
export const DIFFICULTIES: readonly Difficulty[] = ['EASY', 'NORMAL', 'HARD'];

export interface AiTuning {
  /** Seconds between fresh AI decisions (reaction delay). */
  reaction: number;
  /** Distance from an edge (metres) at which the bot starts steering inward. */
  edgeMargin: number;
  /** Maximum aiming error in radians. */
  aimError: number;
  /** Seconds of prediction used for target and self positions. */
  lookahead: number;
  /** Probability per decision of a deliberate blunder. */
  mistake: number;
}

export const AI_TUNING: Record<Difficulty, AiTuning> = {
  EASY: { reaction: 0.3, edgeMargin: 1.0, aimError: 0.35, lookahead: 0.1, mistake: 0.12 },
  NORMAL: { reaction: 0.2, edgeMargin: 1.4, aimError: 0.18, lookahead: 0.25, mistake: 0.05 },
  HARD: { reaction: 0.1, edgeMargin: 1.8, aimError: 0.06, lookahead: 0.4, mistake: 0.01 },
};

export const STORAGE_KEYS = {
  difficulty: 'hamster-ball-difficulty',
  mute: 'hamster-ball-mute',
  fps: 'hamster-ball-fps',
  fullscreenAsk: 'hamster-ball-fullscreen-ask',
  matchSettings: 'hamster-ball-match',
  quality: 'hamster-ball-quality',
  language: 'hamster-ball-lang',
} as const;

export const CAMERA = {
  fov: 42,
  pitchDeg: 52,
  /** Gameplay follow distance behind the player ball (metres). */
  followDistance: 21.5,
  /** How far inside the rim the look target stays when following near an edge. */
  rimInset: 5,
  /** Smoothing rate of the look target toward the player. */
  moveDamp: 6.5,
  titleOrbitSpeed: 0.12,
} as const;

export const MOBILE = {
  joystickDeadzone: 0.14,
  dashButtonRadius: 46,
} as const;

export const CURSOR = {
  /** Seconds of pointer inactivity before the cursor hides during fullscreen play. */
  idleHideSeconds: 1.5,
} as const;

/** Deterministic fallback stage id for unknown `?stage=` values. */
export function resolveStageId(raw: string | null | undefined): StageId {
  if (!raw) return DEFAULT_STAGE_ID;
  return (STAGE_IDS as readonly string[]).includes(raw) ? (raw as StageId) : DEFAULT_STAGE_ID;
}

/** Stage rotation for a match, optionally starting at a chosen stage. */
export function rotationStartingAt(start: StageId): StageId[] {
  const idx = STAGE_IDS.indexOf(start);
  const out: StageId[] = [];
  for (let i = 0; i < ROUND.roundsPerMatch; i++) {
    out.push(STAGE_ROTATION[(idx + i) % STAGE_ROTATION.length]);
  }
  return out;
}
