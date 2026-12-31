import { deriveSeed, RNG } from '../../core/rng';
import { t } from '../../i18n';
import { PALETTE } from '../../rendering/palette';
import type { StageLike } from '../stage';
import { SPAWN_POINTS, SS } from './config';
import { SunflowerSpinHazards } from './hazards';
import { createSunflowerSpinVisual } from './visuals';

export function createSunflowerSpin(seed: number): StageLike {
  void new RNG(deriveSeed(seed, 'sunflower-spin'));
  const hazards = new SunflowerSpinHazards();
  return {
    id: 'sunflower-spin',
    get name() {
      return t('stage.sunflowerSpin.name');
    },
    get blurb() {
      return t('stage.sunflowerSpin.blurb');
    },
    get mechanism() {
      return t('stage.sunflowerSpin.mechanism');
    },
    accent: PALETTE.sunflower,
    spawnPoints: SPAWN_POINTS,
    floorContains(x: number, z: number): boolean {
      return Math.hypot(x, z) <= SS.radius;
    },
    edgeDistance(x: number, z: number): number {
      return SS.radius - Math.hypot(x, z);
    },
    isDangerous(x: number, z: number, t: number): boolean {
      return hazards.isDangerous(x, z, t);
    },
    fixedUpdate(dt: number, t: number, ctx): void {
      hazards.fixedUpdate(dt, t, ctx);
    },
    createVisual(scene, quality) {
      return createSunflowerSpinVisual(scene, quality);
    },
    getDebugState(): Record<string, unknown> {
      return hazards.getDebugState();
    },
  };
}
