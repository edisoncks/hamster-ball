/** Shared primitive types used across sim, AI, UI and rendering. */

/** One controller's contribution for a single fixed tick. */
export interface InputState {
  /** Screen-space x, right positive. Magnitude clamped to 1 by consumers. */
  x: number;
  /** Screen-space y, up positive. */
  y: number;
  /** Dash request for this tick (edge-triggered by the sim). */
  dash: boolean;
}

export const ZERO_INPUT: InputState = Object.freeze({ x: 0, y: 0, dash: false });

export interface Vec2 {
  x: number;
  z: number;
}

export type KOCause = 'fall' | 'crush' | 'ram' | 'sweep' | 'debug';

export interface BallSnapshot {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly alive: boolean;
  readonly supported: boolean;
  readonly invulnTicks: number;
  readonly dashTicks: number;
  readonly dashCooldownTicks: number;
  readonly respawnTicks: number;
  readonly roundScore: number;
}
