import { describe, expect, it } from 'vitest';
import {
  COUNTDOWN_TICKS,
  FIXED_HZ,
  ROUND_LENGTH_TICKS,
  STAGE_ROTATION,
  rotationStartingAt,
} from '../src/core/config';
import {
  DEFAULT_MATCH_SETTINGS,
  MATCH_LIMITS,
  buildStageOrder,
  normalizeMatchSettings,
  parseMatchSettings,
} from '../src/core/match-settings';
import { MatchSim } from '../src/round/sim';

describe('match settings', () => {
  it('defaults to the original 6 rounds, 60 s and all three stages', () => {
    expect(DEFAULT_MATCH_SETTINGS).toEqual({
      rounds: 6,
      roundLength: 60,
      stages: ['pantry-press', 'counter-push', 'sunflower-spin'],
    });
    expect(normalizeMatchSettings(null)).toEqual(DEFAULT_MATCH_SETTINGS);
  });

  it('clamps values to bounds and rounds lengths to the 15 s step', () => {
    const low = normalizeMatchSettings({ rounds: 0, roundLength: 5 });
    expect(low.rounds).toBe(MATCH_LIMITS.minRounds);
    expect(low.roundLength).toBe(MATCH_LIMITS.minRoundLength);
    const high = normalizeMatchSettings({ rounds: 99, roundLength: 999 });
    expect(high.rounds).toBe(MATCH_LIMITS.maxRounds);
    expect(high.roundLength).toBe(MATCH_LIMITS.maxRoundLength);
    expect(normalizeMatchSettings({ rounds: 4.6, roundLength: 47 }).rounds).toBe(5);
    expect(normalizeMatchSettings({ rounds: 4, roundLength: 47 }).roundLength).toBe(45);
  });

  it('keeps stages canonical, unique, valid and non-empty', () => {
    expect(normalizeMatchSettings({ stages: ['sunflower-spin', 'pantry-press', 'sunflower-spin'] }).stages).toEqual([
      'pantry-press',
      'sunflower-spin',
    ]);
    expect(normalizeMatchSettings({ stages: ['bogus'] }).stages).toEqual(DEFAULT_MATCH_SETTINGS.stages);
    expect(normalizeMatchSettings({ stages: [] }).stages).toEqual(DEFAULT_MATCH_SETTINGS.stages);
  });

  it('parses persisted JSON and falls back to defaults when corrupt', () => {
    expect(parseMatchSettings('{"rounds":3,"roundLength":45,"stages":["counter-push"]}')).toEqual({
      rounds: 3,
      roundLength: 45,
      stages: ['counter-push'],
    });
    expect(parseMatchSettings('not json')).toEqual(DEFAULT_MATCH_SETTINGS);
    expect(parseMatchSettings(null)).toEqual(DEFAULT_MATCH_SETTINGS);
    expect(parseMatchSettings('{"rounds":"x","roundLength":null,"stages":42}')).toEqual(DEFAULT_MATCH_SETTINGS);
  });

  it('builds the default rotation identically to rotationStartingAt', () => {
    expect(buildStageOrder(DEFAULT_MATCH_SETTINGS)).toEqual(STAGE_ROTATION);
    for (const start of ['pantry-press', 'counter-push', 'sunflower-spin'] as const) {
      expect(buildStageOrder(DEFAULT_MATCH_SETTINGS, start)).toEqual(rotationStartingAt(start));
    }
  });

  it('repeats selected stages in canonical order to fill the round count', () => {
    const order = buildStageOrder({ rounds: 5, roundLength: 60, stages: ['sunflower-spin', 'pantry-press'] });
    expect(order).toEqual(['pantry-press', 'sunflower-spin', 'pantry-press', 'sunflower-spin', 'pantry-press']);
    expect(buildStageOrder({ rounds: 3, roundLength: 60, stages: ['sunflower-spin'] })).toEqual([
      'sunflower-spin',
      'sunflower-spin',
      'sunflower-spin',
    ]);
  });

  it('rotates the selected pool to the start stage and prepends an unselected start stage', () => {
    expect(buildStageOrder({ rounds: 4, roundLength: 60, stages: ['pantry-press', 'sunflower-spin'] }, 'sunflower-spin')).toEqual([
      'sunflower-spin',
      'pantry-press',
      'sunflower-spin',
      'pantry-press',
    ]);
    expect(buildStageOrder({ rounds: 4, roundLength: 60, stages: ['pantry-press', 'sunflower-spin'] }, 'counter-push')).toEqual([
      'counter-push',
      'pantry-press',
      'sunflower-spin',
      'pantry-press',
    ]);
  });
});

describe('custom match simulation', () => {
  it('a 30 s round lasts exactly 1800 ticks and clamps setTime to the configured length', () => {
    const sim = new MatchSim({ seed: 9, stageOrder: ['sunflower-spin'], roundTicksTotal: 30 * FIXED_HZ });
    sim.setupRound(0);
    expect(sim.stage.id).toBe('sunflower-spin');
    expect(sim.roundTicksLeft).toBe(30 * FIXED_HZ);
    sim.setTime(999);
    expect(sim.roundTicksLeft).toBe(30 * FIXED_HZ);
    for (let i = 0; i < COUNTDOWN_TICKS; i++) sim.step();
    expect(sim.phase).toBe('playing');
    let steps = 0;
    while (sim.phase === 'playing' && steps < 3000) {
      sim.step();
      steps++;
    }
    expect(steps).toBe(30 * FIXED_HZ);
    expect(sim.phase).toBe('roundOver');
    expect(sim.roundTicksLeft).toBe(0);
  });

  it('keeps the 60 s default when roundTicksTotal is omitted and records setup in the snapshot', () => {
    const sim = new MatchSim({ seed: 10, stageOrder: ['counter-push', 'pantry-press'] });
    expect(sim.roundTicksTotal).toBe(ROUND_LENGTH_TICKS);
    sim.setupRound(1);
    expect(sim.stage.id).toBe('pantry-press');
    const snap = sim.getSnapshot() as { roundTicksTotal: number; stageOrder: string[] };
    expect(snap.roundTicksTotal).toBe(ROUND_LENGTH_TICKS);
    expect(snap.stageOrder).toEqual(['counter-push', 'pantry-press']);
  });
});
