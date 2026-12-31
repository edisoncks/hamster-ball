import { deriveSeed, RNG } from '../../core/rng';
import { t } from '../../i18n';
import { PALETTE } from '../../rendering/palette';
import type { StageLike } from '../stage';
import { PP, SPAWN_POINTS } from './config';
import { PantryPressHazards } from './hazards';
import { createPantryPressVisual } from './visuals';

export function createPantryPress(seed: number): StageLike {
  const rng = new RNG(deriveSeed(seed, 'pantry-press'));
  const hazards = new PantryPressHazards(rng);
  return {
    id: 'pantry-press',
    get name() {
      return t('stage.pantryPress.name');
    },
    get blurb() {
      return t('stage.pantryPress.blurb');
    },
    get mechanism() {
      return t('stage.pantryPress.mechanism');
    },
    accent: PALETTE.terracotta,
    spawnPoints: SPAWN_POINTS,
    floorContains(x: number, z: number): boolean {
      return Math.hypot(x, z) <= PP.radius;
    },
    edgeDistance(x: number, z: number): number {
      return PP.radius - Math.hypot(x, z);
    },
    isDangerous(x: number, z: number, t: number): boolean {
      return hazards.isDangerous(x, z, t);
    },
    fixedUpdate(dt: number, t: number, ctx): void {
      hazards.fixedUpdate(dt, t, ctx);
    },
    createVisual(scene, quality) {
      return createPantryPressVisual(scene, quality, hazards);
    },
    getDebugState(): Record<string, unknown> {
      return hazards.getDebugState();
    },
  };
}
