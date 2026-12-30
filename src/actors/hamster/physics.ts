import { BALL, DASH_COOLDOWN_TICKS, DASH_DURATION_TICKS, HEAVY_STUN_TICKS } from '../../core/config';
import { inputToWorld } from '../../core/input';
import type { InputState } from '../../core/types';

export interface LastTouch {
  by: number;
  tick: number;
}

export interface BallState {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** True while resting on the stage floor. */
  supported: boolean;
  /** False while eliminated and waiting to respawn. */
  alive: boolean;
  respawnTicks: number;
  invulnTicks: number;
  dashTicks: number;
  dashCooldownTicks: number;
  dashDirX: number;
  dashDirZ: number;
  facingX: number;
  facingZ: number;
  stunTicks: number;
  lastTouch: LastTouch | null;
  /** Match total score. */
  score: number;
  /** Score earned in the current round. */
  roundScore: number;
  kos: number;
  falls: number;
  lastValidX: number;
  lastValidZ: number;
  input: InputState;
  /** Tick and closing speed of the most recent impact (visual squash). */
  lastHitTick: number;
  lastHitStrength: number;
  /** Last time the ball was pushed by a stage hazard (visual reaction). */
  lastHazardTick: number;
}

export function createBallState(id: number): BallState {
  return {
    id,
    x: 0,
    y: BALL.radius,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    supported: true,
    alive: true,
    respawnTicks: 0,
    invulnTicks: 0,
    dashTicks: 0,
    dashCooldownTicks: 0,
    dashDirX: 1,
    dashDirZ: 0,
    facingX: 0,
    facingZ: -1,
    stunTicks: 0,
    lastTouch: null,
    score: 0,
    roundScore: 0,
    kos: 0,
    falls: 0,
    lastValidX: 0,
    lastValidZ: 0,
    input: { x: 0, y: 0, dash: false },
    lastHitTick: -1000,
    lastHitStrength: 0,
    lastHazardTick: -1000,
  };
}

/** Decrement per-tick timers. Called once per fixed step for every ball. */
export function tickBallTimers(ball: BallState): void {
  if (ball.dashCooldownTicks > 0) ball.dashCooldownTicks--;
  if (ball.stunTicks > 0) ball.stunTicks--;
  if (ball.invulnTicks > 0) ball.invulnTicks--;
}

export interface ControlResult {
  dashStarted: boolean;
}

/**
 * Apply one tick of player/AI input to a supported ball:
 * dash trigger and dash motion, acceleration, lateral slip decay and rolling
 * resistance. Returns whether a new dash started on this tick.
 */
export function applyControl(ball: BallState, input: InputState, yaw: number, dt: number): ControlResult {
  if (ball.dashTicks > 0) {
    ball.dashTicks--;
    ball.vx = ball.dashDirX * BALL.dashSpeed;
    ball.vz = ball.dashDirZ * BALL.dashSpeed;
    return { dashStarted: false };
  }

  const [ix, iz] = inputToWorld(input.x, input.y, yaw);
  const mag = Math.hypot(ix, iz);
  const stunned = ball.stunTicks > 0;
  const hasInput = !stunned && mag > 0.01;

  if (!stunned && input.dash && ball.dashCooldownTicks <= 0) {
    let dx: number;
    let dz: number;
    if (hasInput) {
      dx = ix / mag;
      dz = iz / mag;
    } else {
      dx = ball.facingX;
      dz = ball.facingZ;
    }
    ball.dashDirX = dx;
    ball.dashDirZ = dz;
    ball.facingX = dx;
    ball.facingZ = dz;
    ball.dashTicks = DASH_DURATION_TICKS - 1;
    ball.dashCooldownTicks = DASH_COOLDOWN_TICKS;
    ball.vx = dx * BALL.dashSpeed;
    ball.vz = dz * BALL.dashSpeed;
    return { dashStarted: true };
  }

  if (hasInput) {
    const ux = ix / mag;
    const uz = iz / mag;
    const k = Math.min(mag, 1);
    ball.facingX = ux;
    ball.facingZ = uz;

    const vPar = ball.vx * ux + ball.vz * uz;
    let newPar: number;
    if (vPar > BALL.topSpeed) {
      // Above top speed (dash momentum, shoves): bleed the excess back to top speed.
      newPar = Math.max(BALL.topSpeed, vPar - BALL.excessSpeedDecay * dt);
    } else {
      newPar = Math.min(BALL.topSpeed, vPar + BALL.accel * k * dt);
    }
    let latX = ball.vx - ux * vPar;
    let latZ = ball.vz - uz * vPar;
    const latFactor = Math.exp(-BALL.slipDecay * dt);
    latX *= latFactor;
    latZ *= latFactor;
    ball.vx = ux * newPar + latX;
    ball.vz = uz * newPar + latZ;
  } else {
    const speed = Math.hypot(ball.vx, ball.vz);
    if (speed > 1e-9) {
      if (speed > BALL.topSpeed) {
        // bleed excess impact/dash speed quickly, then roll to a stop normally
        const ns = Math.max(BALL.topSpeed, speed - BALL.excessSpeedDecay * dt);
        const s = ns / speed;
        ball.vx *= s;
        ball.vz *= s;
      } else {
        const ns = Math.max(0, speed - BALL.rollingResistance * dt);
        const s = ns / speed;
        ball.vx *= s;
        ball.vz *= s;
      }
    }
  }
  return { dashStarted: false };
}

export interface CollisionInfo {
  hit: boolean;
  nx: number;
  nz: number;
  /** Closing speed along the normal before the impulse (m/s). */
  closingSpeed: number;
  x: number;
  z: number;
}

/**
 * Resolve one tick of ball–ball contact in the XZ plane: positional
 * de-overlap, equal-mass restitution impulse, dash multiplier, heavy-hit stun
 * and lastTouch refresh for both balls.
 */
export function collidePair(a: BallState, b: BallState, tick: number): CollisionInfo {
  const sum = BALL.radius * 2;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  let dist = Math.hypot(dx, dz);
  let nx: number;
  let nz: number;
  if (dist < 1e-6) {
    nx = 1;
    nz = 0;
    dist = 0;
  } else {
    nx = dx / dist;
    nz = dz / dist;
  }
  if (dist >= sum) {
    return { hit: false, nx, nz, closingSpeed: 0, x: 0, z: 0 };
  }

  const overlap = sum - dist;
  a.x -= nx * overlap * 0.5;
  a.z -= nz * overlap * 0.5;
  b.x += nx * overlap * 0.5;
  b.z += nz * overlap * 0.5;

  const vn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
  const closing = -vn;

  // Every contact refreshes lastTouch for both receiving balls.
  a.lastTouch = { by: b.id, tick };
  b.lastTouch = { by: a.id, tick };

  if (vn < 0) {
    const multA = a.dashTicks > 0 ? BALL.dashCollisionMultiplier : 1;
    const multB = b.dashTicks > 0 ? BALL.dashCollisionMultiplier : 1;
    const mult = Math.max(multA, multB);
    // Equal unit masses: impulse magnitude j = (1 + e) * closing / 2.
    const j = (1 + BALL.restitution) * closing * 0.5 * mult;
    a.vx -= nx * j;
    a.vz -= nz * j;
    b.vx += nx * j;
    b.vz += nz * j;

    if (closing > BALL.heavyHitSpeed) {
      a.stunTicks = Math.max(a.stunTicks, HEAVY_STUN_TICKS);
      b.stunTicks = Math.max(b.stunTicks, HEAVY_STUN_TICKS);
    }
    if (closing > 0.4) {
      a.lastHitTick = tick;
      b.lastHitTick = tick;
      a.lastHitStrength = closing;
      b.lastHitStrength = closing;
    }
  }

  return { hit: true, nx, nz, closingSpeed: closing, x: (a.x + b.x) * 0.5, z: (a.z + b.z) * 0.5 };
}
