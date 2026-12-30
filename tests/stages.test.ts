import { describe, expect, it } from 'vitest';
import { BALL, FIXED_DT, FIXED_HZ, STAGE_IDS, resolveStageId } from '../src/core/config';
import { RNG } from '../src/core/rng';
import { MatchSim } from '../src/round/sim';
import { createStage, listStages } from '../src/stages/registry';
import { PantryPressHazards } from '../src/stages/pantry-press/hazards';
import { PP, SPAWN_POINTS as PP_SPAWNS, ZONE_CENTERS } from '../src/stages/pantry-press/config';
import { CounterPushHazards } from '../src/stages/counter-push/hazards';
import { CP, SPAWN_POINTS as CP_SPAWNS, laneCoordinates } from '../src/stages/counter-push/config';
import { SunflowerSpinHazards } from '../src/stages/sunflower-spin/hazards';
import { SS, SPAWN_POINTS as SS_SPAWNS, armAxis } from '../src/stages/sunflower-spin/config';
import { fakeCtx, makeBalls, placeBall } from './helpers';

const DT = FIXED_DT;

describe('stage contract and registry', () => {
  it('every registered stage satisfies the StageLike shape', () => {
    for (const id of STAGE_IDS) {
      const stage = createStage(id, 42);
      expect(stage.id).toBe(id);
      for (const text of [stage.name, stage.blurb, stage.mechanism]) {
        expect(typeof text).toBe('string');
        expect(text.length).toBeGreaterThan(3);
      }
      expect(stage.accent).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(Array.isArray(stage.spawnPoints)).toBe(true);
      expect(stage.spawnPoints.length).toBeGreaterThanOrEqual(4);
      expect(typeof stage.floorContains).toBe('function');
      expect(typeof stage.edgeDistance).toBe('function');
      expect(typeof stage.isDangerous).toBe('function');
      expect(typeof stage.fixedUpdate).toBe('function');
      expect(typeof stage.createVisual).toBe('function');
      expect(typeof stage.getDebugState).toBe('function');
      for (const p of stage.spawnPoints) {
        expect(stage.floorContains(p.x, p.z)).toBe(true);
        expect(stage.edgeDistance(p.x, p.z)).toBeGreaterThan(0);
        expect(stage.isDangerous(p.x, p.z, 0)).toBe(false);
      }
      expect(stage.isDangerous(0, 0, 0)).toBe(stage.isDangerous(0, 0, 0));
    }
  });

  it('registry lists the three stages and falls back to pantry-press for unknown ids', () => {
    const listed = listStages();
    expect(listed.map((s) => s.id)).toEqual([...STAGE_IDS]);
    expect(listed.every((s) => s.name.length > 0)).toBe(true);
    expect(resolveStageId('counter-push')).toBe('counter-push');
    expect(resolveStageId('sunflower-spin')).toBe('sunflower-spin');
    expect(resolveStageId('mystery-arena')).toBe('pantry-press');
    expect(resolveStageId(null)).toBe('pantry-press');
    expect(resolveStageId('')).toBe('pantry-press');
    expect(createStage('mystery-arena', 3).id).toBe('pantry-press');
    // `?stage=` semantics through URLSearchParams
    const params = new URLSearchParams('?stage=does-not-exist');
    expect(resolveStageId(params.get('stage'))).toBe('pantry-press');
    const ok = new URLSearchParams('?stage=sunflower-spin');
    expect(resolveStageId(ok.get('stage'))).toBe('sunflower-spin');
    // a sim booted on an unknown stage id runs pantry-press
    const sim = new MatchSim({ seed: 1, stageOrder: ['bogus' as never] });
    sim.setupRound(0);
    expect(sim.stage.id).toBe('pantry-press');
  });

  it('floorContains and edgeDistance agree over a sample grid', () => {
    for (const id of STAGE_IDS) {
      const stage = createStage(id, 9);
      for (let x = -17; x <= 17; x += 0.5) {
        for (let z = -17; z <= 17; z += 0.5) {
          const inside = stage.floorContains(x, z);
          const edge = stage.edgeDistance(x, z);
          expect(edge >= -1e-9).toBe(inside);
          if (!inside) expect(edge).toBeLessThan(0);
        }
      }
      expect(stage.floorContains(0, 0)).toBe(true);
      expect(stage.floorContains(40, 0)).toBe(false);
    }
  });

  it('spawn points are balanced, 90° apart, ~9.5 m out, and ≥ 3 m from hazards at t = 0', () => {
    for (const id of STAGE_IDS) {
      const stage = createStage(id, 3);
      expect(stage.spawnPoints.length).toBe(4);
    }
    // round stages: radius 9.5, 90° apart
    for (const spawns of [PP_SPAWNS, SS_SPAWNS]) {
      const angles = spawns.map((p) => {
        expect(Math.hypot(p.x, p.z)).toBeCloseTo(9.5, 6);
        return Math.atan2(p.z, p.x);
      });
      angles.sort((a, b) => a - b);
      for (let i = 1; i < angles.length; i++) expect(angles[i] - angles[i - 1]).toBeCloseTo(Math.PI / 2, 6);
    }
    // square stage spawns at (±8.5, ±8.5)
    const set = new Set(CP_SPAWNS.map((p) => `${p.x},${p.z}`));
    expect(set).toEqual(new Set(['8.5,8.5', '-8.5,8.5', '-8.5,-8.5', '8.5,-8.5']));

    // pantry: ≥ 3 m from every zone centre
    for (const p of PP_SPAWNS) {
      for (const c of ZONE_CENTERS) {
        expect(Math.hypot(p.x - c.x, p.z - c.z)).toBeGreaterThanOrEqual(3);
      }
    }
    // counter: ≥ 3 m from every ram lane
    for (const p of CP_SPAWNS) {
      for (const side of ['N', 'E', 'S', 'W'] as const) {
        const { lateral, inward } = laneCoordinates(side, p.x, p.z);
        const dl = Math.max(Math.abs(lateral) - CP.laneHalf, 0);
        const di = Math.max(0, -inward, inward - CP.ramReach);
        expect(Math.hypot(dl, di)).toBeGreaterThanOrEqual(3);
      }
    }
    // sunflower: ≥ 3 m from the sweeper arms at t = 0
    for (const p of SS_SPAWNS) {
      expect(Math.abs(p.z)).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('pantry-press hazards', () => {
  it('builds a seeded schedule that never repeats a zone twice in a row', () => {
    const h = new PantryPressHazards(new RNG(123));
    expect(h.schedule).toHaveLength(PP.scheduleLength);
    for (let i = 0; i < h.schedule.length; i++) {
      expect(h.schedule[i]).toBeGreaterThanOrEqual(0);
      expect(h.schedule[i]).toBeLessThan(3);
      if (i > 0) expect(h.schedule[i]).not.toBe(h.schedule[i - 1]);
    }
    const same = new PantryPressHazards(new RNG(123));
    expect(same.schedule).toEqual(h.schedule);
    const diff = new PantryPressHazards(new RNG(124));
    expect(diff.schedule).not.toEqual(h.schedule);
    // cycle lookup wraps around the schedule
    expect(h.zoneForCycle(PP.scheduleLength)).toBe(h.zoneForCycle(0));
    expect(h.zoneForCycle(-1)).toBe(h.schedule[h.schedule.length - 1]);
  });

  it('zones sit at 6.5 m on a 120° ring', () => {
    expect(ZONE_CENTERS).toHaveLength(3);
    for (const c of ZONE_CENTERS) expect(Math.hypot(c.x, c.z)).toBeCloseTo(PP.ringRadius, 6);
    for (let i = 0; i < 3; i++) {
      const a = ZONE_CENTERS[i];
      const b = ZONE_CENTERS[(i + 1) % 3];
      const ang = Math.acos((a.x * b.x + a.z * b.z) / (PP.ringRadius * PP.ringRadius));
      expect(ang).toBeCloseTo((Math.PI * 2) / 3, 6);
    }
  });

  it('cycle phases and isDangerous window', () => {
    const h = new PantryPressHazards(new RNG(7));
    const zone0 = h.zoneForCycle(0);
    const c0 = ZONE_CENTERS[zone0];
    expect(h.cycleInfo(0).phase).toBe('warn');
    expect(h.cycleInfo((PP.warnTicks - 1) / FIXED_HZ).phase).toBe('warn');
    expect(h.cycleInfo(PP.warnTicks / FIXED_HZ).phase).toBe('slam');
    expect(h.cycleInfo((PP.hitTick - 1) / FIXED_HZ).phase).toBe('slam');
    expect(h.cycleInfo(PP.hitTick / FIXED_HZ).phase).toBe('lift');
    expect(h.cycleInfo(PP.settleTick / FIXED_HZ).phase).toBe('idle');

    expect(h.isDangerous(c0.x, c0.z, 0)).toBe(true);
    expect(h.isDangerous(c0.x, c0.z, (PP.hitTick - 1) / FIXED_HZ)).toBe(true);
    expect(h.isDangerous(c0.x, c0.z, PP.hitTick / FIXED_HZ)).toBe(false);
    expect(h.isDangerous(c0.x, c0.z, 1.0)).toBe(true); // still in the slam window
    // a different zone is not dangerous during cycle 0
    const other = ZONE_CENTERS[(zone0 + 1) % 3];
    expect(h.isDangerous(other.x, other.z, 0.5)).toBe(false);
    // circle boundary
    expect(h.isDangerous(c0.x + PP.zoneRadius - 0.01, c0.z, 0.5)).toBe(true);
    expect(h.isDangerous(c0.x + PP.zoneRadius + 0.01, c0.z, 0.5)).toBe(false);
    // cycle 1 uses the next zone, starting at t = 4.5 s
    const zone1 = h.zoneForCycle(1);
    const c1 = ZONE_CENTERS[zone1];
    expect(zone1).not.toBe(zone0);
    expect(h.isDangerous(c1.x, c1.z, PP.cycle + 0.5)).toBe(true);
    expect(h.isDangerous(c0.x, c0.z, PP.cycle + 0.5)).toBe(false);
  });

  it('crushes balls inside the zone at the slam tick only', () => {
    const h = new PantryPressHazards(new RNG(55));
    const zone0 = h.zoneForCycle(0);
    const c0 = ZONE_CENTERS[zone0];
    const balls = makeBalls();
    const { ctx, holder, eliminated, events } = fakeCtx(balls);
    placeBall(balls[0], c0.x + 1.5, c0.z); // inside during warning, leaves before the slam
    placeBall(balls[1], c0.x, c0.z); // stays inside -> crushed
    placeBall(balls[2], c0.x + PP.zoneRadius + 0.2, c0.z); // just outside
    balls[3].alive = false;
    // step ticks 0..86: no crush yet
    for (let tick = 0; tick < PP.hitTick; tick++) {
      holder.time = tick * DT;
      h.fixedUpdate(DT, holder.time, ctx);
      if (tick === PP.hitTick - 20) placeBall(balls[0], 0, 0);
    }
    expect(eliminated).toHaveLength(0);
    expect(events.some((e) => e.kind === 'slamWarn')).toBe(true);
    holder.time = (PP.hitTick / FIXED_HZ) - 1e-9;
    holder.time = PP.hitTick * DT;
    h.fixedUpdate(DT, holder.time, ctx);
    expect(eliminated).toEqual([{ ballId: 1, cause: 'crush' }]);
    expect(events.some((e) => e.kind === 'slam')).toBe(true);
    expect(balls[0].alive).toBe(true);
    expect(balls[2].alive).toBe(true);
  });

  it('invulnerable balls survive the crusher', () => {
    const h = new PantryPressHazards(new RNG(55));
    const c0 = ZONE_CENTERS[h.zoneForCycle(0)];
    const balls = makeBalls();
    balls[1].alive = false;
    balls[2].alive = false;
    balls[3].alive = false;
    placeBall(balls[0], c0.x, c0.z);
    balls[0].invulnTicks = 50;
    const { ctx, holder, eliminated } = fakeCtx(balls);
    for (let tick = 0; tick <= PP.hitTick + 2; tick++) {
      holder.time = tick * DT;
      h.fixedUpdate(DT, holder.time, ctx);
    }
    expect(eliminated).toHaveLength(0);
    expect(balls[0].alive).toBe(true);
  });
});

describe('counter-push hazards', () => {
  it('alternates axes every 5 s with warn / punch / retract phases', () => {
    const h = new CounterPushHazards();
    expect(h.cycleInfo(0)).toMatchObject({ cycle: 0, side: 'A', phase: 'warn' });
    expect(h.cycleInfo(0.79).phase).toBe('warn');
    expect(h.cycleInfo(0.8)).toMatchObject({ phase: 'punch' });
    expect(h.cycleInfo(1.09).phase).toBe('punch');
    expect(h.cycleInfo(1.1).phase).toBe('retract');
    expect(h.cycleInfo(1.69).phase).toBe('retract');
    expect(h.cycleInfo(1.7).phase).toBe('idle');
    expect(h.cycleInfo(5.0)).toMatchObject({ cycle: 1, side: 'B', phase: 'warn' });
    expect(h.cycleInfo(10.0)).toMatchObject({ cycle: 2, side: 'A', phase: 'warn' });
    expect(CP.warnTicks / FIXED_HZ).toBeCloseTo(CP.warn, 9);
    expect(CP.punchTicks / FIXED_HZ).toBeCloseTo(CP.punch, 9);
    expect(CP.retractTicks / FIXED_HZ).toBeCloseTo(CP.retract, 9);
  });

  it('isDangerous marks the active lanes only during warn + punch', () => {
    const h = new CounterPushHazards();
    // cycle A: N + S
    expect(h.isDangerous(0, -12, 0.4)).toBe(true);
    expect(h.isDangerous(1, -8, 0.4)).toBe(true);
    expect(h.isDangerous(0, 12, 0.4)).toBe(true);
    expect(h.isDangerous(0, 0, 0.4)).toBe(false);
    expect(h.isDangerous(12, 0, 0.4)).toBe(false); // E lane waits for cycle B
    expect(h.isDangerous(3.6, -12, 0.4)).toBe(false); // outside the 3.55 m half lane
    expect(h.isDangerous(0, -12, 1.2)).toBe(false); // retract is safe
    expect(h.isDangerous(0, -12, 3.0)).toBe(false); // idle is safe
    // cycle B: E + W
    expect(h.isDangerous(12, 0, 5.4)).toBe(true);
    expect(h.isDangerous(-12, 0.5, 5.4)).toBe(true);
    expect(h.isDangerous(0, -12, 5.4)).toBe(false);
  });

  it('launches a ball in the lane once per cycle at exactly 37 m/s inward across the counter', () => {
    const h = new CounterPushHazards();
    const balls = makeBalls();
    placeBall(balls[1], 0, -12); // N lane, 3 m in from the edge
    placeBall(balls[2], 0, 13); // S lane, 2 m in
    balls[0].alive = false;
    balls[3].alive = false;
    balls[1].dashTicks = 5;
    const { ctx, holder, velocityCalls, events } = fakeCtx(balls);
    let shoveTick = -1;
    for (let tick = 0; tick < 120; tick++) {
      holder.time = tick * DT;
      h.fixedUpdate(DT, holder.time, ctx);
      if (shoveTick < 0 && balls[1].vz !== 0) shoveTick = tick;
    }
    expect(shoveTick).toBeGreaterThanOrEqual(CP.warnTicks);
    expect(shoveTick).toBeLessThan(CP.activeTicks);
    expect(balls[1].vx).toBe(0);
    expect(balls[1].vz).toBe(CP.shoveSpeed); // N ram punches inward (+Z)
    expect(balls[1].dashTicks).toBe(0); // launch cancels an active dash
    expect(balls[2].vz).toBe(-CP.shoveSpeed); // S ram punches inward (-Z)
    const forBall1 = velocityCalls.filter((c) => c.ballId === 1);
    expect(forBall1).toHaveLength(1);
    expect(forBall1[0]).toMatchObject({ vx: 0, vz: 37, cancelDash: true });
    const ramEvents = events.filter((e) => e.kind === 'ram');
    expect(ramEvents.map((e) => e.side).sort()).toEqual(['N', 'S']);
    expect(events.some((e) => e.kind === 'ramWarn')).toBe(true);
  });

  it('cycle B punches E and W, not N and S', () => {
    const h = new CounterPushHazards();
    const balls = makeBalls();
    placeBall(balls[1], 12, 0); // E lane
    placeBall(balls[2], 0, -12); // N lane (not active in cycle B)
    balls[0].alive = false;
    balls[3].alive = false;
    const { ctx, holder, events } = fakeCtx(balls);
    for (let tick = 300; tick < 380; tick++) {
      holder.time = tick * DT;
      h.fixedUpdate(DT, holder.time, ctx);
    }
    expect(balls[1].vx).toBe(-CP.shoveSpeed); // E ram punches inward (-X)
    expect(balls[1].vz).toBe(0);
    expect(balls[2].vx).toBe(0);
    expect(balls[2].vz).toBe(0);
    expect(events.filter((e) => e.kind === 'ram').map((e) => e.side)).toEqual(['E']);
  });

  it('a ram knockout credits the last ball toucher through the sim', () => {
    const sim = new MatchSim({ seed: 3, stageOrder: ['counter-push'] });
    sim.setupRound(0);
    for (let i = 0; i < 180; i++) sim.step();
    sim.takeEvents();
    // touch ball 1 with ball 0
    sim.teleport(0, 0, 0);
    sim.teleport(1, 0.95, 0);
    sim.step();
    // put ball 1 in the north lane; the punch launches it off the south edge
    sim.teleport(0, -7, 7);
    sim.teleport(1, 0, -10);
    let ko: { ballId: number; by: number | null; cause: string } | null = null;
    for (let i = 0; i < 200 && !ko; i++) {
      sim.step();
      for (const ev of sim.takeEvents()) {
        if (ev.type === 'ko' && ev.ballId === 1) ko = ev;
      }
    }
    expect(ko).not.toBeNull();
    expect(ko?.cause).toBe('fall');
    expect(ko?.by).toBe(0);
    expect(sim.balls[0].score).toBe(1);
  });
});

describe('sunflower-spin hazards', () => {
  it('isDangerous follows the rotating arm corridor', () => {
    const h = new SunflowerSpinHazards();
    expect(h.isDangerous(8, 0, 0)).toBe(true);
    expect(h.isDangerous(-8, 0, 0)).toBe(true);
    expect(h.isDangerous(0, 8, 0)).toBe(false);
    const quarter = Math.PI / 2 / SS.armOmega;
    const axis = armAxis(quarter);
    expect(axis.ux).toBeCloseTo(0, 6);
    expect(axis.uz).toBeCloseTo(-1, 6);
    expect(h.isDangerous(0, -8, quarter)).toBe(true);
    expect(h.isDangerous(0, 8, quarter)).toBe(true); // opposite arm
    expect(h.isDangerous(8, 0, quarter)).toBe(false);
    expect(h.isDangerous(0, SS.radius + 1, quarter)).toBe(false);
    // thickness boundary: half thickness + ball radius = 0.85 m
    expect(h.isDangerous(8, 0.84, 0)).toBe(true);
    expect(h.isDangerous(8, 0.86, 0)).toBe(false);
  });

  it('floor friction drags a ball toward the rotating surface velocity', () => {
    const h = new SunflowerSpinHazards();
    const balls = makeBalls();
    balls[0].alive = false;
    balls[2].alive = false;
    balls[3].alive = false;
    placeBall(balls[1], 0, 10); // off the arm at t = 0
    const { ctx, holder, velocityCalls } = fakeCtx(balls);
    for (let tick = 0; tick < 60; tick++) {
      holder.time = tick * DT;
      h.fixedUpdate(DT, holder.time, ctx);
    }
    // v_floor at (0, 10) = (omega * z, -omega * x) = (+2.2, 0)
    const expected = SS.floorOmega * 10 * (1 - Math.exp(-SS.coupling * 1.0));
    expect(balls[1].vx).toBeCloseTo(expected, 2);
    expect(Math.abs(balls[1].vz)).toBeLessThan(0.05);
    expect(velocityCalls.length).toBe(60);
    expect(velocityCalls.every((c) => !c.cancelDash)).toBe(true);
  });

  it('sweeper contact applies arm surface velocity + 3 m/s outward along the arm', () => {
    const h = new SunflowerSpinHazards();
    const balls = makeBalls();
    placeBall(balls[0], 8, 0); // on the +X arm at t = 0
    balls[0].dashTicks = 4;
    balls[1].alive = false;
    balls[2].alive = false;
    balls[3].alive = false;
    const { ctx, holder, velocityCalls, events } = fakeCtx(balls);
    holder.time = 0;
    h.fixedUpdate(DT, 0, ctx);
    // arm surface velocity at (8, 0): omega * (z, -x) = (0, -8.4); outward +3 on x
    expect(balls[0].vx).toBeCloseTo(SS.armPushOut, 6);
    expect(balls[0].vz).toBeCloseTo(-SS.armOmega * 8, 6);
    expect(balls[0].dashTicks).toBe(0);
    expect(events.filter((e) => e.kind === 'sweep')).toHaveLength(1);
    const armCall = velocityCalls.find((c) => c.cancelDash);
    expect(armCall).toBeTruthy();
    // The arm is solid for as long as the ball overlaps it: the rule is forced
    // again on the next tick, but the sweep event stays throttled.
    balls[0].vx = 0;
    balls[0].vz = 0;
    holder.time = DT;
    h.fixedUpdate(DT, DT, ctx);
    const ax = armAxis(DT);
    const s2 = 8 * ax.ux;
    const sign2 = s2 >= 0 ? 1 : -1;
    const px2 = ax.ux * s2;
    const pz2 = ax.uz * s2;
    expect(balls[0].vx).toBeCloseTo(SS.armOmega * pz2 + ax.ux * sign2 * SS.armPushOut, 6);
    expect(balls[0].vz).toBeCloseTo(-SS.armOmega * px2 + ax.uz * sign2 * SS.armPushOut, 6);
    expect(velocityCalls.filter((c) => c.cancelDash)).toHaveLength(2);
    expect(events.filter((e) => e.kind === 'sweep')).toHaveLength(1);
  });

  it('a ball cannot cross the arm line: every contact tick overrides its velocity', () => {
    const h = new SunflowerSpinHazards();
    const balls = makeBalls();
    placeBall(balls[0], 8, 0.5); // inside the corridor, on the +Z side of the +X arm
    balls[0].vz = 12; // trying to cut straight across the arm
    balls[1].alive = false;
    balls[2].alive = false;
    balls[3].alive = false;
    const { ctx, holder } = fakeCtx(balls);
    holder.time = 0;
    for (let tick = 0; tick < 6; tick++) {
      h.fixedUpdate(DT, holder.time, ctx);
      // advance one tick: the arm rotates and the ball moves with its forced velocity
      holder.time = (tick + 1) * DT;
      // perpendicular offset from the arm line, in the arm's rotating frame
      const axis = armAxis(holder.time);
      const perpAfter = balls[0].x * axis.uz - balls[0].z * axis.ux;
      expect(Math.abs(perpAfter)).toBeGreaterThan(0.35); // never reaches the arm line
      // integrate the ball position with its current velocity for the next tick
      balls[0].x += balls[0].vx * DT;
      balls[0].z += balls[0].vz * DT;
      // keep it in the corridor for this test (the arm carries it around)
      const a2 = armAxis(holder.time);
      const sAlong = balls[0].x * a2.ux + balls[0].z * a2.uz;
      const perp = balls[0].x * a2.uz - balls[0].z * a2.ux;
      const sign = Math.abs(perp) / Math.max(1e-9, Math.abs(perp));
      balls[0].x = a2.ux * sAlong + a2.uz * perp * sign;
      balls[0].z = a2.uz * sAlong - a2.ux * perp * sign;
    }
  });

  it('the opposite arm pushes the mirrored way', () => {
    const h = new SunflowerSpinHazards();
    const balls = makeBalls();
    placeBall(balls[2], -8, 0);
    balls[0].alive = false;
    balls[1].alive = false;
    balls[3].alive = false;
    const { ctx } = fakeCtx(balls);
    h.fixedUpdate(DT, 0, ctx);
    expect(balls[2].vx).toBeCloseTo(-SS.armPushOut, 6);
    expect(balls[2].vz).toBeCloseTo(SS.armOmega * 8, 6);
  });

  it('isDangerous agrees with the arm hit test through the sim', () => {
    const sim = new MatchSim({ seed: 8, stageOrder: ['sunflower-spin'] });
    sim.setupRound(0);
    for (let i = 0; i < 180; i++) sim.step();
    sim.takeEvents();
    expect(sim.stage.isDangerous(8, 0, 0)).toBe(true);
    sim.teleport(1, 8, 0);
    sim.step();
    expect(Math.hypot(sim.balls[1].vx, sim.balls[1].vz)).toBeGreaterThan(6);
    const dbg = sim.stage.getDebugState() as { armHits: number };
    expect(dbg.armHits).toBeGreaterThanOrEqual(1);
  });

  it('spawn points are ≥ 3 m from the arms and floor math matches the radius', () => {
    for (const p of SS_SPAWNS) expect(Math.hypot(p.x, p.z)).toBeCloseTo(SS.spawnRadius, 6);
    const stage = createStage('sunflower-spin', 1);
    expect(stage.floorContains(SS.radius - 0.01, 0)).toBe(true);
    expect(stage.floorContains(SS.radius + 0.01, 0)).toBe(false);
    expect(BALL.radius).toBeCloseTo(0.55, 9);
  });
});
