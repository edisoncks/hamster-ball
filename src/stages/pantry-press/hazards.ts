import { FIXED_HZ } from '../../core/config';
import type { RNG } from '../../core/rng';
import type { SimContext } from '../stage';
import { PP, ZONE_CENTERS } from './config';

export interface CycleInfo {
  cycle: number;
  /** Tick within the current cycle, whole number. */
  localTick: number;
  /** Whole play tick. */
  tick: number;
  zone: number;
  center: { x: number; z: number };
  phase: 'warn' | 'slam' | 'lift' | 'idle';
}

/**
 * Rolling-pin hazard state machine. The zone order is a seeded shuffle that
 * never repeats the same zone twice in a row; everything else is a pure
 * function of play time, so the sim, the AI and the visual always agree.
 */
export class PantryPressHazards {
  readonly schedule: readonly number[];
  private lastWarnCycle = -1;
  private nextHitCycle = 0;

  constructor(rng: RNG) {
    const out: number[] = [];
    let prev = -1;
    for (let i = 0; i < PP.scheduleLength; i++) {
      let z = rng.int(PP.zoneCount);
      if (z === prev) z = (z + 1 + rng.int(PP.zoneCount - 1)) % PP.zoneCount;
      out.push(z);
      prev = z;
    }
    this.schedule = out;
  }

  zoneForCycle(cycle: number): number {
    const n = this.schedule.length;
    return this.schedule[((cycle % n) + n) % n];
  }

  cycleInfo(t: number): CycleInfo {
    const tick = Math.max(0, Math.floor(t * FIXED_HZ + 1e-6));
    const cycle = Math.floor(tick / PP.cycleTicks);
    const localTick = tick - cycle * PP.cycleTicks;
    const zone = this.zoneForCycle(cycle);
    const center = ZONE_CENTERS[zone];
    let phase: CycleInfo['phase'];
    if (localTick < PP.warnTicks) phase = 'warn';
    else if (localTick < PP.hitTick) phase = 'slam';
    else if (localTick < PP.settleTick) phase = 'lift';
    else phase = 'idle';
    return { cycle, localTick, tick, zone, center, phase };
  }

  isDangerous(x: number, z: number, t: number): boolean {
    const tick = Math.floor(Math.max(0, t) * FIXED_HZ + 1e-6);
    const cycle = Math.floor(tick / PP.cycleTicks);
    const local = tick - cycle * PP.cycleTicks;
    if (local >= PP.hitTick) return false;
    const c = ZONE_CENTERS[this.zoneForCycle(cycle)];
    return Math.hypot(x - c.x, z - c.z) <= PP.zoneRadius;
  }

  fixedUpdate(_dt: number, t: number, ctx: SimContext): void {
    const tick = Math.round(t * FIXED_HZ);
    const cycle = Math.floor(tick / PP.cycleTicks);
    const local = tick - cycle * PP.cycleTicks;

    if (local === 0 && cycle !== this.lastWarnCycle) {
      this.lastWarnCycle = cycle;
      const c = ZONE_CENTERS[this.zoneForCycle(cycle)];
      ctx.emit({ type: 'hazard', kind: 'slamWarn', x: c.x, z: c.z });
    }

    while (this.nextHitCycle * PP.cycleTicks + PP.hitTick <= tick) {
      const hitCycle = this.nextHitCycle++;
      const c = ZONE_CENTERS[this.zoneForCycle(hitCycle)];
      for (const b of ctx.getBalls()) {
        if (!b.alive || !b.supported || b.invulnTicks > 0) continue;
        if (Math.hypot(b.x - c.x, b.z - c.z) <= PP.zoneRadius) {
          ctx.eliminate(b.id, 'crush');
        }
      }
      ctx.emit({ type: 'hazard', kind: 'slam', x: c.x, z: c.z });
    }
  }

  getDebugState(): Record<string, unknown> {
    return {
      lastWarnCycle: this.lastWarnCycle,
      nextHitCycle: this.nextHitCycle,
      schedule: this.schedule.slice(0, 8),
    };
  }
}
