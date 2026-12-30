import { BALL } from '../../core/config';
import { roundedRectSdf } from '../../core/collision';
import { deriveSeed, RNG } from '../../core/rng';
import { PALETTE } from '../../rendering/palette';
import type { StageLike } from '../stage';
import { CP, SPAWN_POINTS } from './config';
import { CounterPushHazards } from './hazards';
import { createCounterPushVisual } from './visuals';

export function createCounterPush(seed: number): StageLike {
  // The rams are deterministic (time-based), the rng is kept for future variety.
  void new RNG(deriveSeed(seed, 'counter-push'));
  const hazards = new CounterPushHazards();
  return {
    id: 'counter-push',
    name: 'Counter Push',
    blurb: 'A stone kitchen counter with four hydraulic piston rams.',
    mechanism:
      'Every 5 seconds one pair of rams punches in from the edges: first north and south, then east and west. A punch launches balls across the counter at 37 m/s. Time your dash and body-block rivals into a lane.',
    accent: PALETTE.stone,
    spawnPoints: SPAWN_POINTS,
    floorContains(x: number, z: number): boolean {
      return roundedRectSdf(x, z, CP.halfSize, CP.cornerRadius) <= 0;
    },
    edgeDistance(x: number, z: number): number {
      return -roundedRectSdf(x, z, CP.halfSize, CP.cornerRadius);
    },
    isDangerous(x: number, z: number, t: number): boolean {
      return hazards.isDangerous(x, z, t);
    },
    fixedUpdate(dt: number, t: number, ctx): void {
      hazards.fixedUpdate(dt, t, ctx);
    },
    createVisual(scene, quality) {
      return createCounterPushVisual(scene, quality, hazards);
    },
    getDebugState(): Record<string, unknown> {
      return { ...hazards.getDebugState(), ballRadius: BALL.radius };
    },
  };
}
