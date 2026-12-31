import {
  BALL,
  COUNTDOWN_TICKS,
  DEFAULT_STAGE_ID,
  FIXED_DT,
  FIXED_HZ,
  INVULNERABLE_TICKS,
  KO_CREDIT_TICKS,
  ROUND_DELAY_TICKS,
  ROUND_LENGTH_TICKS,
  STAGE_ROTATION,
  type StageId,
} from '../core/config';
import { RNG, deriveSeed } from '../core/rng';
import { ROSTER } from '../core/roster';
import type { InputState, KOCause } from '../core/types';
import {
  applyControl,
  collidePair,
  createBallState,
  tickBallTimers,
  type BallState,
} from '../actors/hamster/physics';
import { createStage } from '../stages/registry';
import type { HazardEvent, SimContext, StageLike } from '../stages/stage';
import { chooseRespawnPoint } from './respawn';
import { creditForKO, matchWinner, sortStandings, type StandingRow } from './scoring';

export type SimPhase = 'idle' | 'countdown' | 'playing' | 'roundOver';

export type SimEvent =
  | { type: 'go' }
  | { type: 'roundOver' }
  | { type: 'ko'; ballId: number; cause: KOCause; by: number | null; x: number; y: number; z: number }
  | { type: 'respawn'; ballId: number; x: number; z: number }
  | { type: 'dash'; ballId: number; x: number; z: number; dirX: number; dirZ: number }
  | { type: 'hit'; a: number; b: number; speed: number; x: number; z: number }
  | HazardEvent;

export interface MatchSimOptions {
  seed: number;
  /** Stage order for the match; its length is the number of rounds. */
  stageOrder?: readonly StageId[];
  /** Round length in fixed ticks; defaults to ROUND_LENGTH_TICKS (60 s). */
  roundTicksTotal?: number;
}

export interface SimBallDebug {
  id: number;
  name: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  alive: boolean;
  supported: boolean;
  invulnerable: boolean;
  dashCooldown: number;
  respawnTimer: number;
  invulnerableTimer: number;
  score: number;
  roundScore: number;
  lastTouchBy: number | null;
}

export interface SimDebugState {
  phase: SimPhase;
  stageId: string;
  stageName: string;
  roundIndex: number;
  roundTime: number;
  countdown: number;
  tick: number;
  playTick: number;
  rngState: number;
  scores: number[];
  roundScores: number[];
  balls: SimBallDebug[];
  stage: Record<string, unknown>;
}


/**
 * Renderer-independent, deterministic match simulation. Runs in fixed 60 Hz
 * steps; every timer is counted in ticks so boundary behaviour is exact.
 */
export class MatchSim {
  readonly seed: number;
  readonly rng: RNG;
  stageOrder: StageId[];
  readonly balls: BallState[];
  stage: StageLike;
  phase: SimPhase = 'idle';
  roundIndex = 0;
  /** Global fixed-step counter (advances during countdown and play). */
  tick = 0;
  /** Play ticks elapsed in the current round (0 at GO). */
  playTick = 0;
  /** Round length in fixed ticks for this match (set before setupRound). */
  roundTicksTotal = ROUND_LENGTH_TICKS;
  roundTicksLeft = ROUND_LENGTH_TICKS;
  countdownTicksLeft = COUNTDOWN_TICKS;
  events: SimEvent[] = [];

  private pendingKOs = new Map<number, KOCause>();
  private readonly ctx: SimContext;

  constructor(options: MatchSimOptions) {
    this.seed = options.seed >>> 0;
    this.rng = new RNG(deriveSeed(this.seed, 'match'));
    this.stageOrder = (options.stageOrder ?? STAGE_ROTATION).slice();
    if (options.roundTicksTotal !== undefined) {
      this.roundTicksTotal = Math.max(1, Math.round(options.roundTicksTotal));
    }
    this.roundTicksLeft = this.roundTicksTotal;
    this.balls = ROSTER.map((p) => createBallState(p.id));
    this.stage = createStage(this.stageOrder[0] ?? DEFAULT_STAGE_ID, this.seed);

    const self = this;
    this.ctx = {
      get time(): number {
        return self.playTick * FIXED_DT;
      },
      get tick(): number {
        return self.playTick;
      },
      getBalls(): readonly BallState[] {
        return self.balls;
      },
      eliminate(ballId: number, cause: KOCause): void {
        self.queueElimination(ballId, cause);
      },
      setVelocity(ballId: number, vx: number, vz: number, opts?: { cancelDash?: boolean }): void {
        self.overrideVelocity(ballId, vx, vz, opts?.cancelDash === true);
      },
      emit(event: HazardEvent): void {
        self.events.push(event);
      },
    };
  }

  /** Reset totals for a fresh match (scores, round index, stats). */
  resetMatch(): void {
    for (const b of this.balls) {
      b.score = 0;
      b.roundScore = 0;
      b.kos = 0;
      b.falls = 0;
    }
    this.roundIndex = 0;
    this.tick = 0;
  }

  /** Set up a round: fresh stage instance, balls at spawn points, countdown. */
  setupRound(roundIndex: number): void {
    this.roundIndex = roundIndex;
    const stageId = this.stageOrder[roundIndex] ?? DEFAULT_STAGE_ID;
    this.stage = createStage(stageId, deriveSeed(this.seed, 'stage', roundIndex, stageId));
    this.phase = 'countdown';
    this.countdownTicksLeft = COUNTDOWN_TICKS;
    this.roundTicksLeft = this.roundTicksTotal;
    this.playTick = 0;
    this.pendingKOs.clear();

    const spawns = this.stage.spawnPoints;
    for (const b of this.balls) {
      const p = spawns[b.id % spawns.length];
      b.x = p.x;
      b.y = BALL.radius;
      b.z = p.z;
      b.vx = b.vy = b.vz = 0;
      b.supported = true;
      b.alive = true;
      b.respawnTicks = 0;
      b.invulnTicks = 0;
      b.dashTicks = 0;
      b.dashCooldownTicks = 0;
      b.stunTicks = 0;
      b.lastTouch = null;
      b.roundScore = 0;
      b.lastValidX = p.x;
      b.lastValidZ = p.z;
      b.input = { x: 0, y: 0, dash: false };
      b.lastHitTick = -1000;
      b.lastHitStrength = 0;
      b.lastHazardTick = -1000;
      const m = Math.hypot(p.x, p.z);
      b.facingX = m > 1e-6 ? -p.x / m : 0;
      b.facingZ = m > 1e-6 ? -p.z / m : -1;
    }
  }

  setInput(ballId: number, input: InputState): void {
    const b = this.balls[ballId];
    if (!b) return;
    b.input.x = input.x;
    b.input.y = input.y;
    b.input.dash = input.dash;
  }

  clearInputs(): void {
    for (const b of this.balls) {
      b.input.x = 0;
      b.input.y = 0;
      b.input.dash = false;
    }
  }

  /** Take all events emitted since the last call. */
  takeEvents(): SimEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  private queueElimination(ballId: number, cause: KOCause): void {
    const b = this.balls[ballId];
    if (!b || !b.alive || !b.supported || b.invulnTicks > 0) return;
    if (this.pendingKOs.has(ballId)) return;
    this.pendingKOs.set(ballId, cause);
  }

  private overrideVelocity(ballId: number, vx: number, vz: number, cancelDash: boolean): void {
    const b = this.balls[ballId];
    if (!b || !b.alive || !b.supported) return;
    if (this.pendingKOs.has(ballId)) return;
    b.vx = vx;
    b.vz = vz;
    if (cancelDash) b.dashTicks = 0;
    b.lastHazardTick = this.tick;
  }

  private respawnBall(b: BallState): void {
    const pt = chooseRespawnPoint(this.stage.spawnPoints, this.balls, b.id);
    b.x = pt.x;
    b.z = pt.z;
    b.y = BALL.radius;
    b.vx = b.vy = b.vz = 0;
    b.supported = true;
    b.alive = true;
    b.respawnTicks = 0;
    b.invulnTicks = INVULNERABLE_TICKS;
    b.dashTicks = 0;
    b.dashCooldownTicks = 0;
    b.stunTicks = 0;
    b.lastTouch = null;
    b.lastValidX = pt.x;
    b.lastValidZ = pt.z;
    b.input = { x: 0, y: 0, dash: false };
    this.events.push({ type: 'respawn', ballId: b.id, x: pt.x, z: pt.z });
  }

  /** Resolve one elimination: credit, score, state, event. */
  private applyKO(ballId: number, cause: KOCause, allowScore: boolean): boolean {
    const b = this.balls[ballId];
    if (!b || !b.alive) return false;
    let by: number | null = null;
    if (allowScore && this.phase === 'playing') {
      by = creditForKO(b.lastTouch, ballId, this.tick, KO_CREDIT_TICKS);
    }
    b.alive = false;
    b.supported = false;
    b.respawnTicks = ROUND_DELAY_TICKS;
    b.vx = 0;
    b.vy = 0;
    b.vz = 0;
    b.dashTicks = 0;
    b.stunTicks = 0;
    b.invulnTicks = 0;
    b.dashCooldownTicks = 0;
    b.lastTouch = null;
    b.input = { x: 0, y: 0, dash: false };
    if (cause === 'fall') b.falls++;
    if (by !== null) {
      const scorer = this.balls[by];
      scorer.score += 1;
      scorer.roundScore += 1;
      scorer.kos += 1;
    }
    this.events.push({ type: 'ko', ballId, cause, by, x: b.x, y: b.y, z: b.z });
    return true;
  }

  /** One fixed simulation step. */
  step(dt: number = FIXED_DT): void {
    if (this.phase === 'idle' || this.phase === 'roundOver') return;
    this.tick++;

    if (this.phase === 'countdown') {
      if (this.countdownTicksLeft > 0) this.countdownTicksLeft--;
      if (this.countdownTicksLeft <= 0) {
        this.phase = 'playing';
        this.events.push({ type: 'go' });
      }
      return;
    }

    const t = this.playTick * FIXED_DT;

    // 1. timers and respawns
    for (const b of this.balls) {
      if (!b.alive) {
        if (b.respawnTicks > 0) b.respawnTicks--;
        if (b.respawnTicks <= 0) this.respawnBall(b);
        continue;
      }
      tickBallTimers(b);
    }

    // 2. ball–ball collisions (deterministic id order)
    for (let i = 0; i < this.balls.length; i++) {
      const a = this.balls[i];
      if (!a.alive || !a.supported) continue;
      for (let j = i + 1; j < this.balls.length; j++) {
        const b = this.balls[j];
        if (!b.alive || !b.supported) continue;
        const info = collidePair(a, b, this.tick);
        if (info.hit && info.closingSpeed > 0.6) {
          this.events.push({ type: 'hit', a: a.id, b: b.id, speed: info.closingSpeed, x: info.x, z: info.z });
        }
      }
    }

    // 3. control (input, dash, acceleration, slip, rolling resistance)
    for (const b of this.balls) {
      if (!b.alive || !b.supported) continue;
      const res = applyControl(b, b.input, 0, dt);
      if (res.dashStarted) {
        this.events.push({
          type: 'dash',
          ballId: b.id,
          x: b.x,
          z: b.z,
          dirX: b.dashDirX,
          dirZ: b.dashDirZ,
        });
      }
    }

    // 4. integrate positions, support checks, falls
    this.pendingKOs.clear();
    for (const b of this.balls) {
      if (!b.alive) continue;
      const wasSupported = b.supported;
      if (wasSupported) {
        b.x += b.vx * dt;
        b.z += b.vz * dt;
        if (this.stage.floorContains(b.x, b.z)) {
          b.lastValidX = b.x;
          b.lastValidZ = b.z;
          b.y = BALL.radius;
          b.vy = 0;
        } else if (b.invulnTicks > 0) {
          // invulnerable balls cannot leave the floor
          b.x = b.lastValidX;
          b.z = b.lastValidZ;
          b.vx = 0;
          b.vz = 0;
        } else {
          b.supported = false;
          b.vy = 0;
        }
      }
      if (!b.supported) {
        if (!wasSupported) {
          b.x += b.vx * dt;
          b.z += b.vz * dt;
        }
        b.vy += BALL.gravity * dt;
        b.y += b.vy * dt;
        if (b.y < BALL.killY) this.pendingKOs.set(b.id, 'fall');
      }
    }

    // 5. stage hazard state machine
    this.stage.fixedUpdate(dt, t, this.ctx);

    // 6. resolve all eliminations for this tick in ball-id order
    if (this.pendingKOs.size > 0) {
      const ids = Array.from(this.pendingKOs.keys()).sort((a, b) => a - b);
      for (const id of ids) {
        const cause = this.pendingKOs.get(id) ?? 'fall';
        this.applyKO(id, cause, true);
      }
      this.pendingKOs.clear();
    }

    // 7. round clock
    this.playTick++;
    this.roundTicksLeft--;
    if (this.roundTicksLeft <= 0) {
      this.roundTicksLeft = 0;
      this.phase = 'roundOver';
      this.events.push({ type: 'roundOver' });
    }
  }

  // --- standings -------------------------------------------------------------

  standings(by: 'round' | 'total' = 'total'): StandingRow[] {
    const rows: StandingRow[] = this.balls.map((b) => {
      const profile = ROSTER[b.id];
      return {
        ballId: b.id,
        name: profile.name,
        score: b.score,
        roundScore: b.roundScore,
        color: profile.color,
        shape: profile.shape,
      };
    });
    return sortStandings(rows, by);
  }

  winnerId(): number | null {
    return matchWinner(this.balls.map((b) => ({ ballId: b.id, score: b.score })));
  }

  // --- debug hooks -------------------------------------------------------------

  teleport(ballId: number, x: number, z: number): void {
    const b = this.balls[ballId];
    if (!b) return;
    b.x = x;
    b.z = z;
    b.lastValidX = x;
    b.lastValidZ = z;
    if (b.supported) {
      b.y = BALL.radius;
      b.vy = 0;
    }
  }

  debugSetVelocity(ballId: number, vx: number, vz: number): void {
    const b = this.balls[ballId];
    if (!b) return;
    b.vx = vx;
    b.vz = vz;
    b.dashTicks = 0;
  }

  forceKO(ballId: number, cause: KOCause = 'debug'): boolean {
    const b = this.balls[ballId];
    if (!b || !b.alive || b.invulnTicks > 0) return false;
    return this.applyKO(ballId, cause, true);
  }

  /** Set the remaining round time in seconds (clamped to the round length). */
  setTime(seconds: number): void {
    this.roundTicksLeft = Math.max(0, Math.min(this.roundTicksTotal, Math.round(seconds * FIXED_HZ)));
  }

  debugDash(ballId: number): boolean {
    const b = this.balls[ballId];
    if (!b || !b.alive || !b.supported) return false;
    const res = applyControl(b, { x: 0, y: 0, dash: true }, 0, FIXED_DT);
    if (res.dashStarted) {
      this.events.push({ type: 'dash', ballId, x: b.x, z: b.z, dirX: b.dashDirX, dirZ: b.dashDirZ });
    }
    return res.dashStarted;
  }

  getDebugState(): SimDebugState {
    return {
      phase: this.phase,
      stageId: this.stage.id,
      stageName: this.stage.name,
      roundIndex: this.roundIndex,
      roundTime: this.roundTicksLeft / FIXED_HZ,
      countdown: this.countdownTicksLeft / FIXED_HZ,
      tick: this.tick,
      playTick: this.playTick,
      rngState: this.rng.state,
      scores: this.balls.map((b) => b.score),
      roundScores: this.balls.map((b) => b.roundScore),
      balls: this.balls.map((b) => ({
        id: b.id,
        name: ROSTER[b.id].name,
        x: b.x,
        y: b.y,
        z: b.z,
        vx: b.vx,
        vy: b.vy,
        vz: b.vz,
        alive: b.alive,
        supported: b.supported,
        invulnerable: b.invulnTicks > 0,
        dashCooldown: b.dashCooldownTicks / FIXED_HZ,
        respawnTimer: b.respawnTicks / FIXED_HZ,
        invulnerableTimer: b.invulnTicks / FIXED_HZ,
        score: b.score,
        roundScore: b.roundScore,
        lastTouchBy: b.lastTouch ? b.lastTouch.by : null,
      })),
      stage: this.stage.getDebugState(),
    };
  }

  /** Deterministic snapshot for regression tests (no inputs included). */
  getSnapshot(): Record<string, unknown> {
    return {
      tick: this.tick,
      phase: this.phase,
      roundIndex: this.roundIndex,
      playTick: this.playTick,
      roundTicksTotal: this.roundTicksTotal,
      stageOrder: this.stageOrder.slice(),
      roundTicksLeft: this.roundTicksLeft,
      countdownTicksLeft: this.countdownTicksLeft,
      rngState: this.rng.state,
      stageId: this.stage.id,
      stage: this.stage.getDebugState(),
      balls: this.balls.map((b) => ({
        id: b.id,
        x: b.x,
        y: b.y,
        z: b.z,
        vx: b.vx,
        vy: b.vy,
        vz: b.vz,
        supported: b.supported,
        alive: b.alive,
        respawnTicks: b.respawnTicks,
        invulnTicks: b.invulnTicks,
        dashTicks: b.dashTicks,
        dashCooldownTicks: b.dashCooldownTicks,
        dashDirX: b.dashDirX,
        dashDirZ: b.dashDirZ,
        facingX: b.facingX,
        facingZ: b.facingZ,
        stunTicks: b.stunTicks,
        lastTouch: b.lastTouch ? { by: b.lastTouch.by, tick: b.lastTouch.tick } : null,
        score: b.score,
        roundScore: b.roundScore,
        kos: b.kos,
        falls: b.falls,
        lastValidX: b.lastValidX,
        lastValidZ: b.lastValidZ,
      })),
    };
  }
}
