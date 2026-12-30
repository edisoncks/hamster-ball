import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../src/core/config';
import { RNG } from '../src/core/rng';
import type { InputState } from '../src/core/types';
import { makeAllBots, makeSim, startPlaying, stepWithBots } from './helpers';

function makeScript(seed: number): (tick: number) => InputState[] {
  const rng = new RNG(seed);
  let current: InputState[] = [];
  let nextChange = 0;
  return (tick: number) => {
    if (tick >= nextChange) {
      nextChange = tick + 1 + rng.int(10);
      current = [0, 1, 2, 3].map(() => {
        const a = rng.range(0, Math.PI * 2);
        const m = rng.next();
        return { x: Math.cos(a) * m, y: Math.sin(a) * m, dash: rng.chance(0.1) };
      });
    }
    return current;
  };
}

describe('determinism', () => {
  it('same seed + same inputs → identical snapshot after N fixed steps', () => {
    const run = (): string => {
      const sim = makeSim('pantry-press', 1234);
      startPlaying(sim);
      const script = makeScript(999);
      for (let i = 0; i < 900; i++) {
        const ins = script(sim.playTick);
        ins.forEach((inp, id) => sim.setInput(id, inp));
        sim.step();
      }
      return JSON.stringify(sim.getSnapshot());
    };
    expect(run()).toBe(run());
  });

  it('bot-driven simulations are reproducible and diverge across seeds', () => {
    const run = (seed: number): string => {
      const sim = makeSim('pantry-press', seed);
      const bots = makeAllBots('NORMAL', seed);
      startPlaying(sim);
      stepWithBots(sim, bots, 1200);
      return JSON.stringify(sim.getSnapshot());
    };
    const a = run(1);
    const a2 = run(1);
    const b = run(2);
    expect(a).toBe(a2);
    expect(a).not.toBe(b);
  });

  it('a full six-round bot-driven match is deterministic', () => {
    const run = (): string => {
      const sim = makeSim('pantry-press', 4321);
      const bots = makeAllBots('HARD', 4321);
      let out = '';
      for (let r = 0; r < 6; r++) {
        sim.setupRound(r);
        for (let i = 0; i < 180; i++) sim.step();
        stepWithBots(sim, bots, 3600);
        const kos = sim
          .takeEvents()
          .filter((e) => e.type === 'ko')
          .map((e) => (e.type === 'ko' ? `${e.ballId}:${e.cause}:${e.by}` : ''));
        out += `${JSON.stringify(sim.getSnapshot())}|${kos.join(',')}\n`;
      }
      return out;
    };
    expect(run()).toBe(run());
    void FIXED_DT;
  });
});
