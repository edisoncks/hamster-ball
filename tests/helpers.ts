import { FIXED_DT, FIXED_HZ, rotationStartingAt, type Difficulty, type StageId } from '../src/core/config';
import { deriveSeed } from '../src/core/rng';
import { ROSTER } from '../src/core/roster';
import type { InputState, KOCause } from '../src/core/types';
import { BotController } from '../src/actors/hamster/ai';
import { createBallState, type BallState } from '../src/actors/hamster/physics';
import { MatchSim, type SimEvent } from '../src/round/sim';
import type { HazardEvent, SimContext } from '../src/stages/stage';

export function makeSim(stageId: StageId = 'pantry-press', seed = 42): MatchSim {
  return new MatchSim({ seed, stageOrder: rotationStartingAt(stageId) });
}

/** Put the sim into the `playing` phase for round 0 (skips countdown ticks). */
export function startPlaying(sim: MatchSim, roundIndex = 0): void {
  sim.setupRound(roundIndex);
  for (let i = 0; i < 180; i++) sim.step();
  if (sim.phase !== 'playing') throw new Error('sim did not reach playing phase');
  sim.takeEvents();
}

export function playTicks(
  sim: MatchSim,
  n: number,
  inputs?: (playTick: number, sim: MatchSim) => InputState[] | void,
): void {
  for (let i = 0; i < n; i++) {
    if (inputs) {
      const ins = inputs(sim.playTick, sim);
      if (ins) ins.forEach((inp, id) => sim.setInput(id, inp));
    }
    sim.step();
  }
}

/** Bot controllers for all four roster slots (used for full-sim AI tests). */
export function makeAllBots(difficulty: Difficulty, seed: number): BotController[] {
  return ROSTER.map((p) => new BotController(p, difficulty, deriveSeed(seed, 'test-bots', p.id)));
}

export function stepWithBots(
  sim: MatchSim,
  bots: readonly BotController[],
  ticks: number,
  onEvents?: (events: SimEvent[]) => void,
): void {
  for (let i = 0; i < ticks; i++) {
    if (sim.phase !== 'countdown' && sim.phase !== 'playing') return;
    const view = {
      balls: sim.balls,
      stage: sim.stage,
      playTime: sim.playTick * FIXED_DT,
      tick: sim.playTick,
    };
    for (const bot of bots) {
      sim.setInput(bot.profile.id, bot.update(FIXED_DT, view));
    }
    sim.step();
    if (onEvents) onEvents(sim.takeEvents());
  }
}

export interface FakeCtx {
  ctx: SimContext;
  holder: { time: number };
  eliminated: Array<{ ballId: number; cause: KOCause }>;
  events: HazardEvent[];
  velocityCalls: Array<{ ballId: number; vx: number; vz: number; cancelDash: boolean }>;
}

/** Minimal SimContext for exercising a stage's fixedUpdate without MatchSim. */
export function fakeCtx(balls: BallState[]): FakeCtx {
  const holder = { time: 0 };
  const eliminated: Array<{ ballId: number; cause: KOCause }> = [];
  const events: HazardEvent[] = [];
  const velocityCalls: Array<{ ballId: number; vx: number; vz: number; cancelDash: boolean }> = [];
  const ctx: SimContext = {
    get time(): number {
      return holder.time;
    },
    get tick(): number {
      return Math.round(holder.time * FIXED_HZ);
    },
    getBalls(): readonly BallState[] {
      return balls;
    },
    eliminate(ballId: number, cause: KOCause): void {
      const b = balls[ballId];
      if (!b || !b.alive || !b.supported || b.invulnTicks > 0) return;
      eliminated.push({ ballId, cause });
      b.alive = false;
    },
    setVelocity(ballId: number, vx: number, vz: number, opts?: { cancelDash?: boolean }): void {
      const b = balls[ballId];
      velocityCalls.push({ ballId, vx, vz, cancelDash: opts?.cancelDash === true });
      if (!b || !b.alive || !b.supported) return;
      b.vx = vx;
      b.vz = vz;
      if (opts?.cancelDash) b.dashTicks = 0;
    },
    emit(event: HazardEvent): void {
      events.push(event);
    },
  };
  return { ctx, holder, eliminated, events, velocityCalls };
}

export function makeBalls(): BallState[] {
  return [0, 1, 2, 3].map((id) => createBallState(id));
}

/** Place a ball at (x, z) on the floor in a clean state. */
export function placeBall(ball: BallState, x: number, z: number): void {
  ball.x = x;
  ball.z = z;
  ball.y = 0.55;
  ball.vx = 0;
  ball.vy = 0;
  ball.vz = 0;
  ball.supported = true;
  ball.alive = true;
  ball.invulnTicks = 0;
  ball.dashTicks = 0;
  ball.lastValidX = x;
  ball.lastValidZ = z;
}
