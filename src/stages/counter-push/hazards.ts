import { BALL, FIXED_HZ } from '../../core/config';
import { clamp01 } from '../../core/math';
import type { SimContext } from '../stage';
import { CP, laneCoordinates, sidesForCycle } from './config';

export interface RamCycleInfo {
  cycle: number;
  localTick: number;
  side: 'A' | 'B';
  phase: 'warn' | 'punch' | 'retract' | 'idle';
}

/**
 * Piston-ram hazard machine: every 5 s one axis fires (N+S, then E+W, …).
 * The hit test sweeps the ram front inward across the lane during the punch
 * window; each ball is launched once per cycle per ram toward the opposite
 * edge at 37 m/s (dash cancelled), matching the inward ram stroke.
 */
export class CounterPushHazards {
  private lastWarnCycle = -1;
  private hitCycle = -1;
  private hitSet = new Set<string>();
  private ramHits = 0;

  cycleInfo(t: number): RamCycleInfo {
    const tick = Math.max(0, Math.floor(t * FIXED_HZ + 1e-6));
    const cycle = Math.floor(tick / CP.cycleTicks);
    const localTick = tick - cycle * CP.cycleTicks;
    let phase: RamCycleInfo['phase'];
    if (localTick < CP.warnTicks) phase = 'warn';
    else if (localTick < CP.activeTicks) phase = 'punch';
    else if (localTick < CP.settleTicks) phase = 'retract';
    else phase = 'idle';
    return { cycle, localTick, side: cycle % 2 === 0 ? 'A' : 'B', phase };
  }

  isDangerous(x: number, z: number, t: number): boolean {
    const tick = Math.floor(Math.max(0, t) * FIXED_HZ + 1e-6);
    const cycle = Math.floor(tick / CP.cycleTicks);
    const local = tick - cycle * CP.cycleTicks;
    if (local >= CP.activeTicks) return false;
    for (const side of sidesForCycle(cycle)) {
      const { lateral, inward } = laneCoordinates(side, x, z);
      if (Math.abs(lateral) <= CP.laneHalf && inward >= -BALL.radius && inward <= CP.ramReach + BALL.radius) {
        return true;
      }
    }
    return false;
  }

  fixedUpdate(_dt: number, t: number, ctx: SimContext): void {
    const tick = Math.round(t * FIXED_HZ);
    const cycle = Math.floor(tick / CP.cycleTicks);
    const local = tick - cycle * CP.cycleTicks;

    if (local === 0 && cycle !== this.lastWarnCycle) {
      this.lastWarnCycle = cycle;
      ctx.emit({ type: 'hazard', kind: 'ramWarn', x: 0, z: 0 });
    }

    if (local >= CP.warnTicks && local < CP.activeTicks) {
      if (cycle !== this.hitCycle) {
        this.hitCycle = cycle;
        this.hitSet.clear();
      }
      // Extent grows linearly across the 18 punch ticks (same formula as visuals).
      const extent = clamp01((local - CP.warnTicks + 1) / CP.punchTicks) * CP.ramReach;
      for (const side of sidesForCycle(cycle)) {
        for (const b of ctx.getBalls()) {
          if (!b.alive || !b.supported) continue;
          const key = `${side}:${b.id}`;
          if (this.hitSet.has(key)) continue;
          const { lateral, inward } = laneCoordinates(side, b.x, b.z);
          if (Math.abs(lateral) > CP.laneHalf) continue;
          if (inward < -BALL.radius || inward > extent + BALL.radius) continue;
          this.hitSet.add(key);
          this.ramHits++;
          const dirX = side === 'E' || side === 'W' ? (side === 'E' ? 1 : -1) : 0;
          const dirZ = side === 'N' || side === 'S' ? (side === 'S' ? 1 : -1) : 0;
          // Launch inward across the counter: the ball travels ahead of the ram face.
          const inX = dirX === 0 ? 0 : -dirX;
          const inZ = dirZ === 0 ? 0 : -dirZ;
          ctx.setVelocity(b.id, inX * CP.shoveSpeed, inZ * CP.shoveSpeed, { cancelDash: true });
          ctx.emit({ type: 'hazard', kind: 'ram', side, x: b.x, z: b.z });
        }
      }
    }
  }

  getDebugState(): Record<string, unknown> {
    return {
      lastWarnCycle: this.lastWarnCycle,
      hitCycle: this.hitCycle,
      ramHits: this.ramHits,
    };
  }
}
