import { describe, expect, it } from 'vitest';
import { COUNTDOWN_TICKS, FIXED_HZ, ROUND_LENGTH_TICKS, STAGE_ROTATION, rotationStartingAt } from '../src/core/config';
import { MatchSim } from '../src/round/sim';
import { chooseRespawnPoint } from '../src/round/respawn';
import { matchWinner, sortStandings } from '../src/round/scoring';
import { makeSim, playTicks, startPlaying } from './helpers';

describe('match flow', () => {
  it('countdown lasts 3 s then enters playing with a GO event', () => {
    const sim = makeSim();
    sim.setupRound(0);
    expect(sim.phase).toBe('countdown');
    expect(sim.countdownTicksLeft).toBe(COUNTDOWN_TICKS);
    for (let i = 0; i < COUNTDOWN_TICKS - 1; i++) sim.step();
    expect(sim.phase).toBe('countdown');
    sim.step();
    expect(sim.phase).toBe('playing');
    expect(sim.takeEvents().some((e) => e.type === 'go')).toBe(true);
    expect(sim.roundTicksLeft).toBe(ROUND_LENGTH_TICKS);
  });

  it('a round lasts exactly 60 s of play and then freezes scoring', () => {
    const sim = makeSim();
    startPlaying(sim);
    expect(sim.roundTicksLeft).toBe(ROUND_LENGTH_TICKS);
    let steps = 0;
    while (sim.phase === 'playing' && steps < 5000) {
      sim.step();
      steps++;
    }
    expect(steps).toBe(ROUND_LENGTH_TICKS);
    expect(sim.phase).toBe('roundOver');
    expect(sim.roundTicksLeft).toBe(0);
    expect(sim.playTick).toBe(ROUND_LENGTH_TICKS);
    expect(sim.takeEvents().some((e) => e.type === 'roundOver')).toBe(true);

    // scoring is frozen after time-up: no score changes and no more ticks
    sim.teleport(0, 0, 0);
    sim.teleport(1, 0.9, 0);
    const scoresBefore = sim.balls.map((b) => b.score);
    sim.forceKO(1, 'debug');
    expect(sim.balls.map((b) => b.score)).toEqual(scoresBefore);
    const tickBefore = sim.tick;
    sim.step();
    expect(sim.tick).toBe(tickBefore);
  });

  it('orders round standings by round score, then total, then id', () => {
    const rows = sortStandings(
      [
        { ballId: 0, score: 3, roundScore: 2 },
        { ballId: 1, score: 4, roundScore: 4 },
        { ballId: 2, score: 10, roundScore: 1 },
        { ballId: 3, score: 4, roundScore: 4 },
      ],
      'round',
    );
    expect(rows.map((r) => r.ballId)).toEqual([1, 3, 0, 2]);
    const totals = sortStandings(
      [
        { ballId: 0, score: 3, roundScore: 2 },
        { ballId: 1, score: 4, roundScore: 4 },
        { ballId: 2, score: 10, roundScore: 1 },
        { ballId: 3, score: 4, roundScore: 4 },
      ],
      'total',
    );
    expect(totals.map((r) => r.ballId)).toEqual([2, 1, 3, 0]);
  });

  it('rotates six rounds through the three stages twice', () => {
    expect(STAGE_ROTATION).toEqual([
      'pantry-press',
      'counter-push',
      'sunflower-spin',
      'pantry-press',
      'counter-push',
      'sunflower-spin',
    ]);
    const sim = new MatchSim({ seed: 5 });
    for (let i = 0; i < 6; i++) {
      sim.setupRound(i);
      expect(sim.roundIndex).toBe(i);
      expect(sim.stage.id).toBe(STAGE_ROTATION[i]);
    }
    expect(rotationStartingAt('counter-push')).toEqual([
      'counter-push',
      'sunflower-spin',
      'pantry-press',
      'counter-push',
      'sunflower-spin',
      'pantry-press',
    ]);
    expect(rotationStartingAt('sunflower-spin')[0]).toBe('sunflower-spin');
  });

  it('declares a unique top score as winner and a shared top score as a draw', () => {
    expect(matchWinner([{ ballId: 0, score: 3 }, { ballId: 1, score: 5 }, { ballId: 2, score: 5 }, { ballId: 3, score: 2 }])).toBeNull();
    expect(matchWinner([{ ballId: 0, score: 3 }, { ballId: 1, score: 5 }, { ballId: 2, score: 4 }, { ballId: 3, score: 2 }])).toBe(1);
    expect(matchWinner([{ ballId: 0, score: 0 }, { ballId: 1, score: 0 }, { ballId: 2, score: 0 }, { ballId: 3, score: 0 }])).toBeNull();
    const sim = makeSim();
    sim.balls[0].score = 2;
    sim.balls[1].score = 4;
    sim.balls[2].score = 4;
    sim.balls[3].score = 1;
    expect(sim.winnerId()).toBeNull();
    sim.balls[2].score = 5;
    expect(sim.winnerId()).toBe(2);
  });

  it('respawning: 1.6 s delay, 1.0 s invulnerability, farthest spawn from rivals', () => {
    const sim = makeSim();
    startPlaying(sim);
    sim.teleport(0, 14.8, 0);
    sim.debugSetVelocity(0, 8, 0);
    let guard = 0;
    while (sim.balls[0].alive && guard++ < 200) sim.step();
    expect(sim.balls[0].alive).toBe(false);
    expect(sim.balls[0].respawnTicks).toBe(Math.round(1.6 * FIXED_HZ));

    // expected spawn: farthest from the active rivals
    const expected = chooseRespawnPoint(
      sim.stage.spawnPoints,
      sim.balls.map((b) => ({ ...b, id: b.id })),
      0,
    );
    expect(expected.index).toBe(0); // rivals occupy spawns 1..3, so spawn 0 wins the tie-break

    // the countdown ticks the respawn timer; 95 ticks later still eliminated
    for (let i = 0; i < 95; i++) sim.step();
    expect(sim.balls[0].alive).toBe(false);
    sim.step();
    expect(sim.balls[0].respawnTicks).toBe(0);
    expect(sim.balls[0].alive).toBe(true);
    expect(sim.balls[0].invulnTicks).toBe(FIXED_HZ);
    const p = sim.stage.spawnPoints[expected.index];
    expect(sim.balls[0].x).toBeCloseTo(p.x, 6);
    expect(sim.balls[0].z).toBeCloseTo(p.z, 6);
    expect(sim.takeEvents().some((e) => e.type === 'respawn' && e.ballId === 0)).toBe(true);

    for (let i = 0; i < FIXED_HZ; i++) sim.step();
    expect(sim.balls[0].invulnTicks).toBe(0);
  });

  it('respawn chooses the spawn point with the largest minimum distance to rivals', () => {
    const spawns = [
      { x: 1, z: 0 },
      { x: 0, z: 1 },
      { x: -1, z: 0 },
      { x: 0, z: -1 },
    ];
    const rivals = [
      { id: 0, x: 2, z: 0, alive: false } as never,
      { id: 1, x: -0.5, z: 0.9, alive: true } as never,
      { id: 2, x: 0.1, z: -0.9, alive: true } as never,
    ];
    const pt = chooseRespawnPoint(spawns, rivals, 0);
    expect(pt.index).toBe(0); // (1,0) is farthest from both rivals
  });

  it('updates HUD-facing debug state with scores and round info', () => {
    const sim = makeSim();
    startPlaying(sim);
    sim.balls[0].score = 2;
    sim.balls[0].roundScore = 1;
    const dbg = sim.getDebugState();
    expect(dbg.phase).toBe('playing');
    expect(dbg.roundIndex).toBe(0);
    expect(dbg.stageId).toBe('pantry-press');
    expect(dbg.scores[0]).toBe(2);
    expect(dbg.roundScores[0]).toBe(1);
    expect(dbg.roundTime).toBeCloseTo(60, 6);
    expect(dbg.balls).toHaveLength(4);
    playTicks(sim, 60, () => [{ x: 0, y: 0, dash: false }]);
    expect(sim.getDebugState().roundTime).toBeCloseTo(59, 6);
  });
});
