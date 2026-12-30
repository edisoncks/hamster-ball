import { DEFAULT_STAGE_ID, resolveStageId, STAGE_IDS, type StageId } from '../core/config';
import type { StageLike } from './stage';
import { createPantryPress } from './pantry-press/stage';
import { createCounterPush } from './counter-push/stage';
import { createSunflowerSpin } from './sunflower-spin/stage';

export { DEFAULT_STAGE_ID, resolveStageId, STAGE_IDS };

/**
 * The only module that imports stage folders. Any id outside the registry
 * falls back to `pantry-press`. A fresh stage instance is created per round so
 * its seeded hazard schedule resets deterministically.
 */
export function createStage(id: string, seed: number): StageLike {
  const resolved: StageId = resolveStageId(id);
  switch (resolved) {
    case 'pantry-press':
      return createPantryPress(seed);
    case 'counter-push':
      return createCounterPush(seed);
    case 'sunflower-spin':
      return createSunflowerSpin(seed);
  }
}

export interface StageInfo {
  id: StageId;
  name: string;
  blurb: string;
  mechanism: string;
}

/** Stage metadata for UI and debug hooks, built through the registry. */
export function listStages(): StageInfo[] {
  return STAGE_IDS.map((id) => {
    const stage = createStage(id, 1);
    return { id: stage.id, name: stage.name, blurb: stage.blurb, mechanism: stage.mechanism };
  });
}
