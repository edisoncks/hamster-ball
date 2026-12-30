import { AI_TUNING, BALL, type AiTuning, type Difficulty } from '../../core/config';
import { worldToInput } from '../../core/input';
import { TAU, clamp, normalize2, rotate2 } from '../../core/math';
import { RNG } from '../../core/rng';
import { ROSTER, type BallProfile } from '../../core/roster';
import type { InputState } from '../../core/types';
import type { StageLike } from '../../stages/stage';
import type { BallState } from './physics';

/** Read-only view of the simulation the bot is allowed to see. */
export interface AiWorldView {
  readonly balls: readonly BallState[];
  readonly stage: StageLike;
  /** Seconds of play elapsed in the current round. */
  readonly playTime: number;
  readonly tick: number;
}

const CANDIDATE_COUNT = 16;
const HORIZON = 0.55;

/**
 * Bot controller: produces InputState (move vector + dash flag) through the
 * same interface as the human player. Never touches physics directly.
 *
 * Behaviours: seek/push steering from the inside of the target, edge
 * avoidance with predicted position, hazard avoidance using
 * `stage.isDangerous`, dash decisions, recovery and reaction delay.
 */
export class BotController {
  readonly profile: BallProfile;
  private tuning: AiTuning;
  private readonly rng: RNG;
  private decisionTicks = 0;
  private moveX = 0;
  private moveY = 0;
  private dashPending = false;
  private lastDirX = 0;
  private lastDirZ = 0;
  /** Total dash requests issued (test/debug statistic). */
  dashesRequested = 0;

  constructor(profile: BallProfile, difficulty: Difficulty, seed: number) {
    this.profile = profile;
    this.tuning = AI_TUNING[difficulty];
    this.rng = new RNG(seed);
  }

  setDifficulty(difficulty: Difficulty): void {
    this.tuning = AI_TUNING[difficulty];
  }

  reset(): void {
    this.decisionTicks = 0;
    this.moveX = 0;
    this.moveY = 0;
    this.dashPending = false;
  }

  /** Called once per fixed tick; returns the input for this tick. */
  update(dt: number, view: AiWorldView): InputState {
    const reactionTicks = Math.max(1, Math.round(this.tuning.reaction / dt));
    if (this.decisionTicks <= 0) {
      this.decisionTicks = reactionTicks;
      this.decide(view);
    }
    this.decisionTicks--;
    const dash = this.dashPending;
    this.dashPending = false;
    if (dash) this.dashesRequested++;
    return { x: this.moveX, y: this.moveY, dash };
  }

  /**
   * Simulate pushing in 24 directions for ~1.2 s with the real acceleration
   * and slip model and pick the direction that leaves the hazard soonest
   * while staying on the floor.
   */
  private escapeDirection(me: BallState, stage: StageLike, t: number, tuning: AiTuning): [number, number] | null {
    const N = 24;
    const dt = 0.1;
    let bestScore = -Infinity;
    let bx = 0;
    let bz = 0;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * TAU;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      let x = me.x;
      let z = me.z;
      let vx = me.vx;
      let vz = me.vz;
      let escapedAt = 2.0;
      let minEdge = Infinity;
      let ok = true;
      let reentered = 0;
      for (let s = 0; s < 12; s++) {
        const vPar = vx * dx + vz * dz;
        const nPar =
          vPar > BALL.topSpeed
            ? Math.max(BALL.topSpeed, vPar - BALL.excessSpeedDecay * dt)
            : Math.min(BALL.topSpeed, vPar + BALL.accel * dt);
        let latX = vx - dx * vPar;
        let latZ = vz - dz * vPar;
        const f = Math.exp(-BALL.slipDecay * dt);
        latX *= f;
        latZ *= f;
        vx = dx * nPar + latX;
        vz = dz * nPar + latZ;
        x += vx * dt;
        z += vz * dt;
        const edge = stage.edgeDistance(x, z);
        if (edge < minEdge) minEdge = edge;
        if (edge < 0.15) {
          ok = false;
          break;
        }
        const tt = t + (s + 1) * dt;
        const danger = stage.isDangerous(x, z, tt);
        if (escapedAt === 2.0) {
          if (!danger) escapedAt = (s + 1) * dt;
        } else if (danger) {
          reentered++;
        }
      }
      if (!ok) continue;
      // prefer leaving soon, then staying clear, then edge clearance
      const score =
        -escapedAt * 10 -
        reentered * 0.9 +
        Math.min(minEdge, tuning.edgeMargin) * 0.4 +
        (dx * me.facingX + dz * me.facingZ) * 0.05 -
        (escapedAt >= 2.0 ? 5 : 0);
      if (score > bestScore) {
        bestScore = score;
        bx = dx;
        bz = dz;
      }
    }
    if (bestScore === -Infinity) return null;
    return [bx, bz];
  }

  private decide(view: AiWorldView): void {
    const me = view.balls[this.profile.id];
    const stage = view.stage;
    const tuning = this.tuning;
    const look = tuning.lookahead;
    const t = view.playTime;

    if (!me.alive || !me.supported) {
      this.moveX = 0;
      this.moveY = 0;
      this.dashPending = false;
      return;
    }

    const rivals = view.balls.filter((b) => b.id !== me.id && b.alive && b.supported);

    // --- 1. pick a target according to personality -----------------------------
    let target: BallState | null = null;
    if (rivals.length > 0) {
      if (this.profile.personality === 'aggressive') {
        let bestD = Infinity;
        for (const r of rivals) {
          const d = Math.hypot(r.x - me.x, r.z - me.z);
          if (d < bestD - 1e-9) {
            bestD = d;
            target = r;
          }
        }
      } else if (this.profile.personality === 'opportunist') {
        let bestE = Infinity;
        for (const r of rivals) {
          const e = stage.edgeDistance(r.x + r.vx * look, r.z + r.vz * look);
          if (e < bestE - 1e-9) {
            bestE = e;
            target = r;
          }
        }
      } else {
        // cautious: only strikes when a rival is near an edge and within reach
        let bestE = Infinity;
        for (const r of rivals) {
          const e = stage.edgeDistance(r.x + r.vx * look, r.z + r.vz * look);
          if (e < bestE - 1e-9) {
            bestE = e;
            target = r;
          }
        }
        if (target) {
          const d = Math.hypot(target.x - me.x, target.z - me.z);
          if (!(bestE < 4.6 && d < 13)) target = null;
        }
      }
    }

    // --- 2. desired steering direction (world space) ------------------------------
    let desiredX = 0;
    let desiredZ = 0;
    let wantDash = false;

    if (target) {
      const tx = target.x + target.vx * look;
      const tz = target.z + target.vz * look;
      let [ox, oz] = normalize2(tx, tz);
      if (ox === 0 && oz === 0) {
        ox = 1;
        oz = 0;
      }
      // "inside" is the side of the target away from the nearest edge
      const inside = -((me.x - tx) * ox + (me.z - tz) * oz);
      let aimX: number;
      let aimZ: number;
      if (inside > -0.15) {
        // already on the centre side: drive through the target, slightly outward
        aimX = tx + ox * 1.3 - me.x;
        aimZ = tz + oz * 1.3 - me.z;
      } else {
        // swing around to the inside
        const px = -oz;
        const pz = ox;
        const side = (me.x - tx) * px + (me.z - tz) * pz >= 0 ? 1 : -1;
        aimX = tx - ox * 2.7 + px * side * 1.7 - me.x;
        aimZ = tz - oz * 2.7 + pz * side * 1.7 - me.z;
      }
      const n = normalize2(aimX, aimZ);
      desiredX = n[0];
      desiredZ = n[1];
      // aim error
      const err = this.rng.range(-tuning.aimError, tuning.aimError);
      const rotated = rotate2(desiredX, desiredZ, err);
      desiredX = rotated[0];
      desiredZ = rotated[1];

      // --- dash decision ---------------------------------------------------------
      const distToTarget = Math.hypot(target.x - me.x, target.z - me.z);
      const leadDist = Math.hypot(tx - me.x, tz - me.z);
      // A clean radial dash knocks a target roughly 9 m; dash when that
      // would carry it off the stage with some margin.
      const targetNearEdge = stage.edgeDistance(tx, tz) < 8.5;
      const targetExitOutside = !stage.floorContains(tx + ox * 7.0, tz + oz * 7.0);
      const aligned = desiredX * ox + desiredZ * oz > 0.45;
      // Dash only when actually on the centre side right now, so the contact
      // normal points outward. Using the predicted target position alone lets
      // a moving target flip the sign and turns the hit tangential.
      let [oxNow, ozNow] = normalize2(target.x, target.z);
      if (oxNow === 0 && ozNow === 0) {
        oxNow = ox;
        ozNow = oz;
      }
      const insideNow = -((me.x - target.x) * oxNow + (me.z - target.z) * ozNow);
      const onInside = insideNow > 0.25;
      let dashPathClear = true;
      for (const s of [2.5, 4.5, 6.2]) {
        const ex = me.x + desiredX * s;
        const ez = me.z + desiredZ * s;
        if (!stage.floorContains(ex, ez) || stage.edgeDistance(ex, ez) < 0.7) {
          dashPathClear = false;
          break;
        }
        if (stage.isDangerous(ex, ez, t + s / BALL.dashSpeed)) {
          dashPathClear = false;
          break;
        }
      }
      if (
        me.dashCooldownTicks <= 0 &&
        dashPathClear &&
        onInside &&
        aligned &&
        distToTarget > 0.9 &&
        leadDist < 3.9 &&
        (targetNearEdge || targetExitOutside)
      ) {
        wantDash = true;
      }
      // opportunist: unpredictable extra dashes
      if (
        this.profile.personality === 'opportunist' &&
        me.dashCooldownTicks <= 0 &&
        dashPathClear &&
        distToTarget > 1.2 &&
        leadDist < 4.2 &&
        !wantDash &&
        this.rng.chance(Math.max(0.04, tuning.reaction * 0.5))
      ) {
        wantDash = true;
      }
    } else {
      // no target: cautious holds the centre; others drift back toward it
      const d = Math.hypot(me.x, me.z);
      if (this.profile.personality === 'cautious') {
        // hold a ring around the hub (never the hub itself: sweeper arms cross
        // it); stand still when safe and dodge only when a hazard comes.
        if (d > 4.6) {
          const n = normalize2(-me.x, -me.z);
          desiredX = n[0];
          desiredZ = n[1];
        } else if (d < 2.4 && d > 0.05) {
          const n = normalize2(me.x, me.z);
          desiredX = n[0] * 0.6;
          desiredZ = n[1] * 0.6;
        }
      } else if (d > 1.5) {
        const n = normalize2(-me.x, -me.z);
        desiredX = n[0];
        desiredZ = n[1];
      }
    }

    // --- 2b. if standing in a hazard right now, simulate an escape -------------------
    let escaping = false;
    if (stage.isDangerous(me.x, me.z, t)) {
      const esc = this.escapeDirection(me, stage, t, tuning);
      if (esc) {
        desiredX = esc[0];
        desiredZ = esc[1];
        escaping = true;
        wantDash = false;
      }
    }

    // --- 3. candidate-direction scoring: goal, edges, hazards ---------------------
    const gain = Math.hypot(desiredX, desiredZ);
    const brakeAtCentre =
      gain < 0.5 &&
      Math.hypot(me.vx, me.vz) < 1.2 &&
      !stage.isDangerous(me.x, me.z, t) &&
      stage.edgeDistance(me.x, me.z) > tuning.edgeMargin + 2.5;

    let outX = 0;
    let outZ = 0;
    if (escaping) {
      outX = desiredX;
      outZ = desiredZ;
    } else if (!brakeAtCentre) {
      let bestScore = -Infinity;
      for (let i = 0; i < CANDIDATE_COUNT; i++) {
        const a = (i / CANDIDATE_COUNT) * TAU;
        const dx = Math.cos(a);
        const dz = Math.sin(a);
        // approximate velocity after HORIZON seconds of pushing in (dx, dz)
        const vPar = me.vx * dx + me.vz * dz;
        const accelTime = clamp((BALL.topSpeed - vPar) / BALL.accel, 0, HORIZON);
        let vx2 = me.vx + dx * BALL.accel * accelTime;
        let vz2 = me.vz + dz * BALL.accel * accelTime;
        const sp2 = Math.hypot(vx2, vz2);
        if (sp2 > BALL.topSpeed) {
          // bleed excess speed toward top speed at rolling resistance
          const over = sp2 - BALL.topSpeed;
          const ns = Math.max(BALL.topSpeed, sp2 - BALL.rollingResistance * HORIZON);
          const f = ns / sp2;
          vx2 *= f;
          vz2 *= f;
          void over;
        }
        const fx = me.x + ((me.vx + vx2) * 0.5) * HORIZON;
        const fz = me.z + ((me.vz + vz2) * 0.5) * HORIZON;
        const mx = me.x + me.vx * 0.22;
        const mz = me.z + me.vz * 0.22;

        let score = dx * desiredX + dz * desiredZ;
        if (gain < 0.2) score *= 0.35; // holding: mostly safety

        const eNow = stage.edgeDistance(me.x, me.z);
        const eMid = stage.edgeDistance(mx + dx * 0.6, mz + dz * 0.6);
        const eFar = stage.edgeDistance(fx, fz);
        const margin = tuning.edgeMargin;
        if (eNow < margin) score -= (margin - eNow) * 2.2;
        if (eMid < margin) score -= (margin - eMid) * 2.6;
        if (eFar < margin) score -= (margin - eFar) * 3.2;
        if (eMid < 0.25) score -= 3;
        if (eFar < 0.25) score -= 5;

        // hazard checks: now, very near, mid, far
        const dangerNow = stage.isDangerous(me.x, me.z, t);
        if (stage.isDangerous(me.x + me.vx * 0.08 + dx * 0.2, me.z + me.vz * 0.08 + dz * 0.2, t + 0.08)) {
          score -= 1.6;
        }
        if (stage.isDangerous(me.x + me.vx * 0.15 + dx * 0.42, me.z + me.vz * 0.15 + dz * 0.42, t + 0.15)) {
          score -= 1.8;
        }
        const dangerMid = stage.isDangerous(mx + dx * 0.6, mz + dz * 0.6, t + 0.22);
        const dangerFar = stage.isDangerous(fx, fz, t + HORIZON);
        const dangerMid2 = stage.isDangerous((fx + me.x) * 0.5, (fz + me.z) * 0.5, t + 0.35);
        if (dangerNow) {
          // must move somewhere that is not dangerous soon
          const stillDanger = stage.isDangerous(me.x + dx * 1.4, me.z + dz * 1.4, t + 0.18);
          score -= stillDanger ? 3.0 : 0;
          score += 0.3; // any direction beats freezing
        }
        if (dangerMid) score -= 2.2;
        if (dangerMid2) score -= 2.4;
        if (dangerFar) score -= 2.6;
        // further horizons give a gradient for leaving long hazard lanes
        const mLateX = me.x + me.vx * 0.3 + dx * BALL.topSpeed * 0.62;
        const mLateZ = me.z + me.vz * 0.3 + dz * BALL.topSpeed * 0.62;
        if (stage.isDangerous(mLateX, mLateZ, t + 0.82)) score -= 2.2;
        if (stage.edgeDistance(mLateX, mLateZ) < margin) score -= 1.6;
        const lateX = me.x + me.vx * 0.35 + dx * BALL.topSpeed * 0.85;
        const lateZ = me.z + me.vz * 0.35 + dz * BALL.topSpeed * 0.85;
        if (stage.isDangerous(lateX, lateZ, t + 1.1)) score -= 1.8;
        if (stage.edgeDistance(lateX, lateZ) < margin) score -= 1.6;
        if (!stage.floorContains(lateX, lateZ)) score -= 3.0;

        // stickiness: prefer continuing in roughly the previous direction so the
        // bot does not zigzag between neighbouring candidates
        score += (dx * this.lastDirX + dz * this.lastDirZ) * 0.22;
        // tiny deterministic-ish jitter from the seeded rng keeps bots unstuck
        score += this.rng.range(-0.02, 0.02);

        if (score > bestScore) {
          bestScore = score;
          outX = dx;
          outZ = dz;
        }
      }
    }

    // --- 4. mistake chance -----------------------------------------------------------
    if (!escaping && this.rng.chance(tuning.mistake)) {
      const sign = this.rng.chance(0.5) ? 1 : -1;
      const ang = sign * this.rng.range(1.0, 2.1);
      const r = rotate2(outX, outZ, ang);
      outX = r[0];
      outZ = r[1];
      if (this.rng.chance(0.5)) wantDash = false;
    }

    // --- 5. commit input ---------------------------------------------------------------
    if (brakeAtCentre && outX === 0 && outZ === 0) {
      this.moveX = 0;
      this.moveY = 0;
      this.dashPending = false;
      return;
    }
    if (outX !== 0 || outZ !== 0) {
      this.lastDirX = outX;
      this.lastDirZ = outZ;
    }
    const [ix, iy] = worldToInput(outX, outZ, 0);
    this.moveX = ix;
    this.moveY = iy;
    // only dash if the chosen move still points roughly toward the goal
    this.dashPending = wantDash && outX * desiredX + outZ * desiredZ > 0.3;
  }
}

/** Create one bot controller per CPU roster entry (ids 1..3). */
export function createBotControllers(difficulty: Difficulty, seed: number): BotController[] {
  return ROSTER.filter((p) => p.personality !== 'player').map(
    (p) => new BotController(p, difficulty, (seed ^ (p.id * 0x9e3779b1)) >>> 0),
  );
}
