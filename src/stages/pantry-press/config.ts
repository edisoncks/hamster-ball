import { TAU } from '../../core/math';

/** Pantry Press stage numbers (ticks are at 60 Hz). */
export const PP = {
  radius: 15,
  zoneCount: 3,
  zoneRadius: 2.2,
  ringRadius: 6.5,

  cycle: 4.5,
  warn: 1.1,
  slam: 0.35,
  lift: 0.6,
  hitTime: 1.45, // warn + slam: the instant the pin reaches the block
  settleTime: 2.05, // hitTime + lift

  pinTopY: 8,
  pinBottomY: 0.6,
  pinRadius: 1.1,
  pinLength: 4.6,

  spawnRadius: 9.5,

  cycleTicks: 270,
  warnTicks: 66,
  slamTicks: 21,
  liftTicks: 36,
  hitTick: 87, // warnTicks + slamTicks
  settleTick: 123, // hitTick + liftTicks

  scheduleLength: 64,
} as const;

export interface Point2 {
  x: number;
  z: number;
}

/** Three crush zones at 120° apart on a 6.5 m ring. */
export const ZONE_CENTERS: readonly Point2[] = [0, 1, 2].map((i) => {
  const a = (i * TAU) / 3;
  return { x: Math.cos(a) * PP.ringRadius, z: Math.sin(a) * PP.ringRadius };
});

/** Four spawn points 90° apart at 9.5 m, offset 45° from the zone ring. */
export const SPAWN_POINTS: readonly Point2[] = [0, 1, 2, 3].map((i) => {
  const a = Math.PI / 4 + (i * TAU) / 4;
  return { x: Math.cos(a) * PP.spawnRadius, z: Math.sin(a) * PP.spawnRadius };
});
