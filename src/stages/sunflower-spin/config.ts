import { TAU } from '../../core/math';

/** Sunflower Spin stage numbers (ticks are at 60 Hz). */
export const SS = {
  radius: 14.5,
  floorOmega: 0.22,
  coupling: 1.2,

  armOmega: 1.05,
  armLength: 13,
  armThick: 0.6,
  armHeight: 0.8,
  armPushOut: 3,
  armStartAngle: 0,
  /** Minimum ticks between two sweep sound/effect events for the same ball. */
  armEventTicks: 12,

  hubRadius: 1.1,
  spawnRadius: 9.5,
} as const;

export interface Point2 {
  x: number;
  z: number;
}

/** Four spawn points 90° apart at 9.5 m, offset 45° from the arms at t = 0. */
export const SPAWN_POINTS: readonly Point2[] = [0, 1, 2, 3].map((i) => {
  const a = Math.PI / 4 + (i * TAU) / 4;
  return { x: Math.cos(a) * SS.spawnRadius, z: Math.sin(a) * SS.spawnRadius };
});

/** Unit direction of the sweeper arm axis at play time t (rotation about +Y). */
export function armAxis(t: number): { ux: number; uz: number } {
  const phi = SS.armStartAngle + SS.armOmega * t;
  return { ux: Math.cos(phi), uz: -Math.sin(phi) };
}
