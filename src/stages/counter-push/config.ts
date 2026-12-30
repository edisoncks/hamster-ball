import { BALL } from '../../core/config';

/** Counter Push stage numbers (ticks are at 60 Hz). */
export const CP = {
  halfSize: 15,
  cornerRadius: 3,

  cycle: 5.0,
  warn: 0.8,
  punch: 0.3,
  retract: 0.6,

  ramWidth: 6,
  ramReach: 10,
  ramHeight: 0.9,
  ramDepth: 1.3,
  shoveSpeed: 37,

  /** Half-width of a ram lane for danger checks: half ram + ball radius. */
  laneHalf: BALL.radius + 3,

  cycleTicks: 300,
  warnTicks: 48,
  punchTicks: 18,
  retractTicks: 36,
  activeTicks: 66, // warn + punch
  settleTicks: 102, // active + retract

  spawnCoord: 8.5,
} as const;

export type RamSide = 'N' | 'E' | 'S' | 'W';

export interface SideDef {
  side: RamSide;
  /** Outward unit vector (ram sits on this edge and punches inward, opposite dir). */
  dirX: number;
  dirZ: number;
}

/** N is -Z (up-screen), S is +Z, E is +X, W is -X. */
export const SIDE_DEFS: Record<RamSide, SideDef> = {
  N: { side: 'N', dirX: 0, dirZ: -1 },
  E: { side: 'E', dirX: 1, dirZ: 0 },
  S: { side: 'S', dirX: 0, dirZ: 1 },
  W: { side: 'W', dirX: -1, dirZ: 0 },
};

export const SPAWN_POINTS: ReadonlyArray<{ x: number; z: number }> = [
  { x: CP.spawnCoord, z: CP.spawnCoord },
  { x: -CP.spawnCoord, z: CP.spawnCoord },
  { x: -CP.spawnCoord, z: -CP.spawnCoord },
  { x: CP.spawnCoord, z: -CP.spawnCoord },
];

/** Cycle A (even cycles) fires N + S; cycle B (odd cycles) fires E + W. */
export function sidesForCycle(cycle: number): readonly RamSide[] {
  return cycle % 2 === 0 ? ['N', 'S'] : ['E', 'W'];
}

/** Lateral coordinate and inward distance from the edge for a side. */
export function laneCoordinates(side: RamSide, x: number, z: number): { lateral: number; inward: number } {
  const def = SIDE_DEFS[side];
  // perpendicular axis (lateral along the ram width)
  const lateral = x * -def.dirZ + z * def.dirX;
  const inward = -(x * def.dirX + z * def.dirZ) + CP.halfSize;
  return { lateral, inward };
}
