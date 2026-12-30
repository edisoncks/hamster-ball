import { describe, expect, it } from 'vitest';
import { FIXED_DT, FIXED_HZ } from '../src/core/config';
import { creditForKO } from '../src/round/scoring';
import { ZONE_CENTERS } from '../src/stages/pantry-press/config';
import type { SimEvent } from '../src/round/sim';
import { makeSim, playTicks, startPlaying } from './helpers';

function firstZoneCenter(sim: ReturnType<typeof makeSim>): { x: number; z: number } {
  const dbg = sim.stage.getDebugState() as { schedule: number[] };
  return ZONE_CENTERS[dbg.schedule[0]];
}

describe('KO credit rules', () => {
  it('creditForKO honours the 3.0 s window inclusively', () => {
    const lastTouch = { by: 2, tick: 100 };
    expect(creditForKO(lastTouch, 1, 100 + 180)).toBe(2);
    expect(creditForKO(lastTouch, 1, 100 + 181)).toBeNull();
    expect(creditForKO(null, 1, 200)).toBeNull();
    expect(creditForKO({ by: 1, tick: 100 }, 1, 110)).toBeNull();
  });

  it('awards +1 to the last toucher within 3 s of a ring-out', () => {
    const sim = makeSim();
    startPlaying(sim);
    // touch: ball 0 bumps ball 1
    sim.teleport(0, 0, 0);
    sim.teleport(1, 0.95, 0);
    sim.step();
    expect(sim.balls[1].lastTouch?.by).toBe(0);
    // separate, then push ball 1 off the edge
    sim.teleport(0, -8, 0);
    sim.teleport(1, 14.6, 0);
    playTicks(sim, 1, () => [{ x: 0, y: 0, dash: false }]);
    sim.debugSetVelocity(1, 6, 0);
    const events: SimEvent[] = [];
    for (let i = 0; i < 90 && sim.balls[1].alive; i++) {
      sim.step();
      events.push(...sim.takeEvents());
    }
    expect(sim.balls[1].alive).toBe(false);
    expect(sim.balls[0].score).toBe(1);
    const ko = events.find((e) => e.type === 'ko');
    expect(ko).toMatchObject({ type: 'ko', ballId: 1, cause: 'fall', by: 0 });
  });

  it('gives no point when the last contact is older than 3.0 s', () => {
    const sim = makeSim();
    startPlaying(sim);
    sim.teleport(0, 0, 0);
    sim.teleport(1, 0.95, 0);
    sim.step();
    sim.teleport(0, -8, 0);
    sim.teleport(1, 8, 0);
    // 181 ticks later the contact is too old
    playTicks(sim, 181, () => [{ x: 0, y: 0, dash: false }]);
    const before = sim.balls.map((b) => b.score);
    sim.forceKO(1, 'fall');
    expect(sim.balls.map((b) => b.score)).toEqual(before);
    expect(sim.takeEvents().find((e) => e.type === 'ko')).toMatchObject({ by: null });
  });

  it('still credits a contact that is exactly 3.0 s old', () => {
    const sim = makeSim();
    startPlaying(sim);
    sim.teleport(0, 0, 0);
    sim.teleport(1, 0.95, 0);
    sim.step();
    sim.teleport(0, -8, 0);
    sim.teleport(1, 8, 0);
    playTicks(sim, 180, () => [{ x: 0, y: 0, dash: false }]);
    sim.forceKO(1, 'fall');
    expect(sim.balls[0].score).toBe(1);
  });

  it('gives no point on a self-fall without contact', () => {
    const sim = makeSim();
    startPlaying(sim);
    sim.teleport(0, 14.8, 0);
    sim.debugSetVelocity(0, 8, 0);
    const events: SimEvent[] = [];
    for (let i = 0; i < 120 && sim.balls[0].alive; i++) {
      sim.step();
      events.push(...sim.takeEvents());
    }
    expect(sim.balls[0].alive).toBe(false);
    expect(sim.balls[0].falls).toBe(1);
    expect(sim.balls.every((b) => b.score === 0)).toBe(true);
    const ko = events.find((e) => e.type === 'ko');
    expect(ko).toMatchObject({ ballId: 0, cause: 'fall', by: null });
  });

  it('credits a hazard KO to the last ball toucher', () => {
    const sim = makeSim();
    startPlaying(sim);
    const centre = firstZoneCenter(sim);
    sim.teleport(0, 0, 0);
    sim.teleport(1, 0.95, 0);
    sim.step(); // ball 0 touches ball 1
    sim.teleport(0, 0, 0);
    sim.teleport(1, centre.x, centre.z);
    // advance to just after the slam tick (play tick 87 -> t = 1.45 s)
    while (sim.playTick < 88) sim.step();
    const events = sim.takeEvents();
    expect(sim.balls[1].alive).toBe(false);
    expect(sim.balls[0].score).toBe(1);
    const ko = events.find((e) => e.type === 'ko');
    expect(ko).toMatchObject({ ballId: 1, cause: 'crush', by: 0 });
    // ball outside the zone on the slam tick survives
    expect(sim.balls[2].alive).toBe(true);
  });

  it('gives no point for a hazard KO without a recent touch', () => {
    const sim = makeSim();
    startPlaying(sim);
    const centre = firstZoneCenter(sim);
    sim.teleport(2, centre.x, centre.z);
    while (sim.playTick < 88) sim.step();
    expect(sim.balls[2].alive).toBe(false);
    expect(sim.balls.every((b) => b.score === 0)).toBe(true);
  });

  it('invulnerable balls cannot be eliminated by hazards or falls', () => {
    const sim = makeSim();
    startPlaying(sim);
    const centre = firstZoneCenter(sim);
    sim.teleport(1, centre.x, centre.z);
    sim.balls[1].invulnTicks = 200;
    while (sim.playTick < 88) sim.step();
    expect(sim.balls[1].alive).toBe(true);
    expect(sim.forceKO(1, 'crush')).toBe(false);

    // invulnerable ball pushed at the rim stays on the floor
    sim.teleport(1, 14.5, 0);
    sim.balls[1].invulnTicks = 200;
    sim.debugSetVelocity(1, 30, 0);
    for (let i = 0; i < 40; i++) sim.step();
    expect(sim.balls[1].alive).toBe(true);
    expect(sim.balls[1].supported).toBe(true);
    expect(Math.hypot(sim.balls[1].x, sim.balls[1].z)).toBeLessThanOrEqual(15.001);
  });

  it('resolves simultaneous eliminations deterministically in ball-id order', () => {
    const run = (): { snapshot: string; kos: SimEvent[] } => {
      const sim = makeSim('pantry-press', 7);
      startPlaying(sim);
      const centre = firstZoneCenter(sim);
      // balls 1 and 2 touch, then both land in the crush zone together
      sim.teleport(1, 0, 0);
      sim.teleport(2, 0.95, 0);
      sim.step();
      sim.teleport(0, -8, 0);
      sim.teleport(1, centre.x, centre.z);
      sim.teleport(2, centre.x, centre.z);
      const kos: SimEvent[] = [];
      while (sim.playTick < 88) {
        sim.step();
        kos.push(...sim.takeEvents().filter((e) => e.type === 'ko'));
      }
      return { snapshot: JSON.stringify(sim.getSnapshot()), kos };
    };
    const a = run();
    const b = run();
    expect(a.snapshot).toBe(b.snapshot);
    expect(a.kos.map((e) => (e.type === 'ko' ? e.ballId : -1))).toEqual([1, 2]);
    expect(a.kos.every((e) => e.type === 'ko' && e.by !== null)).toBe(true);
    // both balls were eliminated on the same tick
    const simSnap = JSON.parse(a.snapshot) as { balls: Array<{ alive: boolean }> };
    expect(simSnap.balls[1].alive).toBe(false);
    expect(simSnap.balls[2].alive).toBe(false);
  });

  it('fall resolution uses fixed ticks, not wall clock', () => {
    const sim = makeSim();
    startPlaying(sim);
    sim.teleport(0, 14.9, 0);
    sim.debugSetVelocity(0, 5, 0);
    let steps = 0;
    while (sim.balls[0].alive && steps < 200) {
      sim.step();
      steps++;
    }
    // fall height 3.55 m at gravity 22 m/s^2 takes 0.568 s = 35 ticks
    expect(steps).toBe(Math.ceil(Math.sqrt((2 * (3.0 + 0.55)) / 22) * FIXED_HZ));
    expect(sim.playTick).toBeGreaterThanOrEqual(steps);
    void FIXED_DT;
  });
});
