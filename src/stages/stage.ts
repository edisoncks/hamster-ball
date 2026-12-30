import type * as THREE from 'three';
import type { StageId } from '../core/config';
import type { BallSnapshot, KOCause } from '../core/types';
import type { VisualQuality } from '../core/visual-quality';

export type { KOCause, BallSnapshot };

export type HazardEventKind = 'slam' | 'ram' | 'sweep' | 'slamWarn' | 'ramWarn';
export type RamSide = 'N' | 'E' | 'S' | 'W';

export interface HazardEvent {
  type: 'hazard';
  kind: HazardEventKind;
  x: number;
  z: number;
  side?: RamSide;
  arm?: number;
}

export interface StageVisual {
  /** Called every rendered frame with frame dt and play time t (seconds). */
  update(dt: number, t: number): void;
  dispose(): void;
}

/**
 * The view of the world a stage hazard machine gets each fixed tick.
 * Stages never mutate ball state directly; they act through this interface.
 */
export interface SimContext {
  /** Seconds of play elapsed in this round at the start of the tick. */
  readonly time: number;
  /** Whole play ticks elapsed since GO at the start of the tick. */
  readonly tick: number;
  getBalls(): readonly BallSnapshot[];
  /** Queue a stage-hazard elimination. Ignored for invulnerable/unsupported balls. */
  eliminate(ballId: number, cause: KOCause): void;
  /** Overwrite a ball's horizontal velocity (ram shove, sweeper push, floor drag). */
  setVelocity(ballId: number, vx: number, vz: number, opts?: { cancelDash?: boolean }): void;
  emit(event: HazardEvent): void;
}

export interface StageLike {
  readonly id: StageId;
  readonly name: string;
  readonly blurb: string;
  /** One-sentence explanation of the hazard mechanism for the intro card. */
  readonly mechanism: string;
  /** Palette hex used as this stage's accent colour in the UI. */
  readonly accent: string;
  /** At least 4 balanced spawn points. */
  readonly spawnPoints: ReadonlyArray<{ x: number; z: number }>;
  /** True while a ball centre at (x, z) is supported by the floor. */
  floorContains(x: number, z: number): boolean;
  /** Metres to the nearest stage edge; positive inside the stage. */
  edgeDistance(x: number, z: number): number;
  /** Whether a ball at (x, z) at play time t is in a hazard zone. */
  isDangerous(x: number, z: number, t: number): boolean;
  /** Hazard state machine, called once per fixed tick during play. */
  fixedUpdate(dt: number, t: number, ctx: SimContext): void;
  /** Build the visual diorama for this stage and add it to the scene. */
  createVisual(scene: THREE.Scene, quality: VisualQuality): StageVisual;
  /** Internal hazard state for debug snapshots (must be JSON-serializable). */
  getDebugState(): Record<string, unknown>;
}
