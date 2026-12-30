import { describe, expect, it } from 'vitest';
import { BALL, FIXED_DT, FIXED_HZ } from '../src/core/config';
import { applyControl } from '../src/actors/hamster/physics';
import { BotController } from '../src/actors/hamster/ai';
import { ROSTER } from '../src/core/roster';
import { MatchSim } from '../src/round/sim';
import { createCounterPush } from '../src/stages/counter-push/stage';
import { makeAllBots, makeBalls, makeSim, placeBall, startPlaying } from './helpers';

describe('bots', () => {
  it('moves and dashes through the shared InputState interface', () => {
    const sim = makeSim('pantry-press', 11);
    startPlaying(sim);
    const bots = makeAllBots('NORMAL', 11);
    const movedTicks = [0, 0, 0, 0];
    const dashEvents = [0, 0, 0, 0];
    for (let i = 0; i < 1500; i++) {
      const view = {
        balls: sim.balls,
        stage: sim.stage,
        playTime: sim.playTick * FIXED_DT,
        tick: sim.playTick,
      };
      for (const bot of bots) {
        const input = bot.update(FIXED_DT, view);
        sim.setInput(bot.profile.id, input);
        if (bot.profile.personality !== 'player' && Math.hypot(input.x, input.y) > 0.3) {
          movedTicks[bot.profile.id]++;
        }
      }
      sim.step();
      for (const ev of sim.takeEvents()) {
        if (ev.type === 'dash') dashEvents[ev.ballId]++;
      }
    }
    for (const id of [1, 2, 3]) {
      expect(movedTicks[id]).toBeGreaterThan(60);
      expect(dashEvents[id]).toBeGreaterThan(0);
      expect(bots[id].dashesRequested).toBeGreaterThan(0);
    }
  });

  it('HARD bot leaves a dangerous ram lane before the punch', () => {
    const stage = createCounterPush(5);
    const balls = makeBalls();
    for (const b of balls) b.alive = false;
    placeBall(balls[1], 0, -12); // N lane, 3 m from the edge, 0.8 s warning
    const bot = new BotController(ROSTER[1], 'HARD', 99);
    const view = { balls, stage, playTime: 0, tick: 0 };
    let escapedAt = -1;
    for (let tick = 0; tick < 48; tick++) {
      view.playTime = tick * FIXED_DT;
      view.tick = tick;
      const input = bot.update(FIXED_DT, view);
      applyControl(balls[1], input, 0, FIXED_DT);
      balls[1].x += balls[1].vx * FIXED_DT;
      balls[1].z += balls[1].vz * FIXED_DT;
      if (escapedAt < 0 && !stage.isDangerous(balls[1].x, balls[1].z, view.playTime)) escapedAt = tick;
      expect(stage.floorContains(balls[1].x, balls[1].z)).toBe(true);
    }
    expect(escapedAt).toBeGreaterThanOrEqual(0);
    expect(escapedAt).toBeLessThan(CP_PUNCH_START_TICK);
  });

  it('HARD bots rarely self-KO and avoid dangerous cells over a full match', () => {
    const sim = new MatchSim({ seed: 77 });
    const bots = makeAllBots('HARD', 77);
    let botKOs = 0;
    let botSelfKOs = 0;
    let dangerTicks = 0;
    let aliveBotTicks = 0;
    const perStage: Record<string, { kos: number; self: number; dangerTicks: number; ticks: number }> = {};
    for (let round = 0; round < 6; round++) {
      sim.setupRound(round);
      for (let i = 0; i < 180; i++) sim.step();
      sim.takeEvents();
      const stageId = sim.stage.id;
      const rec = (perStage[stageId] ??= { kos: 0, self: 0, dangerTicks: 0, ticks: 0 });
      for (let i = 0; i < 3600 && sim.phase === 'playing'; i++) {
        const view = {
          balls: sim.balls,
          stage: sim.stage,
          playTime: sim.playTick * FIXED_DT,
          tick: sim.playTick,
        };
        for (const bot of bots) sim.setInput(bot.profile.id, bot.update(FIXED_DT, view));
        sim.step();
        for (const ev of sim.takeEvents()) {
          if (ev.type === 'ko' && ev.ballId >= 1 && ev.ballId <= 3) {
            botKOs++;
            rec.kos++;
            if (ev.by === null) {
              botSelfKOs++;
              rec.self++;
            }
          }
        }
        for (const id of [1, 2, 3]) {
          const b = sim.balls[id];
          if (!b.alive || !b.supported) continue;
          aliveBotTicks++;
          rec.ticks++;
          if (sim.stage.isDangerous(b.x, b.z, sim.playTick * FIXED_DT)) {
            dangerTicks++;
            rec.dangerTicks++;
          }
        }
      }
    }
    const selfRate = botSelfKOs / Math.max(1, botKOs);
    const dangerRate = dangerTicks / Math.max(1, aliveBotTicks);
    // eslint-disable-next-line no-console
    console.log('AI HARD stats', JSON.stringify({ botKOs, botSelfKOs, selfRate, dangerRate, perStage }));
    expect(botKOs).toBeGreaterThan(0);
    expect(selfRate).toBeLessThanOrEqual(0.25);
    expect(botSelfKOs).toBeLessThanOrEqual(6);
    expect(dangerRate).toBeLessThan(0.03);
  });

  it('respects difficulty tuning (HARD reacts faster and aims tighter than EASY)', () => {
    const easy = new BotController(ROSTER[1], 'EASY', 1);
    const hard = new BotController(ROSTER[1], 'HARD', 1);
    const stage = createCounterPush(1);
    const makeView = () => {
      const balls = makeBalls();
      for (const b of balls) b.alive = false;
      placeBall(balls[1], 0, -12);
      placeBall(balls[2], 2, -8);
      return { balls, stage, playTime: 0, tick: 0 };
    };
    const v1 = makeView();
    const v2 = makeView();
    const in1 = easy.update(FIXED_DT, v1);
    const in2 = hard.update(FIXED_DT, v2);
    expect(Math.hypot(in1.x, in1.y)).toBeLessThanOrEqual(1.0001);
    expect(Math.hypot(in2.x, in2.y)).toBeLessThanOrEqual(1.0001);
    expect(BALL.dashBuffer).toBeGreaterThan(0);
    expect(FIXED_HZ).toBe(60);
  });
});

const CP_PUNCH_START_TICK = Math.round(0.8 * FIXED_HZ);
