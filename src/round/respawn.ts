import type { BallSnapshot } from '../core/types';

/**
 * Pick the spawn point farthest from the nearest active rival. Ties resolve
 * to the earliest spawn point index. When no rivals are active, the first
 * spawn point is used.
 */
export function chooseRespawnPoint(
  spawnPoints: ReadonlyArray<{ x: number; z: number }>,
  balls: ReadonlyArray<BallSnapshot>,
  selfId: number,
): { x: number; z: number; index: number } {
  let bestIdx = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < spawnPoints.length; i++) {
    const p = spawnPoints[i];
    let minDist = Infinity;
    let hasRival = false;
    for (const b of balls) {
      if (b.id === selfId || !b.alive) continue;
      hasRival = true;
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      if (d < minDist) minDist = d;
    }
    const score = hasRival ? minDist : 1e9 - i;
    if (score > bestScore + 1e-9) {
      bestScore = score;
      bestIdx = i;
    }
  }
  const p = spawnPoints[bestIdx];
  return { x: p.x, z: p.z, index: bestIdx };
}
