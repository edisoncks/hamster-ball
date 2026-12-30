import { BALL, FIXED_HZ } from '../../core/config';
import type { SimContext } from '../stage';
import { armAxis, SS } from './config';

/**
 * Rotating turntable + sweeper-arm machine.
 *
 * Floor friction pulls every grounded ball's velocity toward the local
 * surface velocity of the rotating floor (coupling 1.2 s⁻¹), so balls drift
 * tangentially. Two opposite arms through the hub sweep at 1.05 rad/s; contact
 * sets the ball's velocity to the arm surface velocity plus 3 m/s outward
 * along the arm. Arm hits never write lastTouch.
 */
export class SunflowerSpinHazards {
  private lastArmEvent: number[] = [-1000, -1000, -1000, -1000];
  private armHits = 0;

  isDangerous(x: number, z: number, t: number): boolean {
    if (Math.hypot(x, z) > SS.radius) return false;
    const { ux, uz } = armAxis(t);
    const s = x * ux + z * uz;
    const perp = Math.abs(x * uz - z * ux);
    return perp <= SS.armThick / 2 + BALL.radius && Math.abs(s) <= SS.armLength + BALL.radius;
  }

  fixedUpdate(dt: number, t: number, ctx: SimContext): void {
    const alpha = 1 - Math.exp(-SS.coupling * dt);
    const balls = ctx.getBalls();

    // 1. rotating-floor drag: blend rolling velocity toward the floor's surface
    // velocity. Launched balls (speed above top speed, e.g. a dash hit) keep
    // their momentum until they settle back into rolling speeds.
    for (const b of balls) {
      if (!b.alive || !b.supported) continue;
      if (Math.hypot(b.vx, b.vz) > BALL.topSpeed) continue;
      const vfx = SS.floorOmega * b.z;
      const vfz = -SS.floorOmega * b.x;
      ctx.setVelocity(b.id, b.vx + (vfx - b.vx) * alpha, b.vz + (vfz - b.vz) * alpha);
    }

    // 2. sweeper arm contact: the arm is solid while the ball overlaps it, so
    // the velocity rule is forced on EVERY tick of contact. A ball therefore
    // cannot cross the arm line; it is carried around with the arm and slides
    // outward to the tip. Only the sound/effect event is throttled.
    const tick = Math.round(t * FIXED_HZ);
    const { ux, uz } = armAxis(t);
    for (const b of balls) {
      if (!b.alive || !b.supported) continue;
      const s = b.x * ux + b.z * uz;
      const perp = Math.abs(b.x * uz - b.z * ux);
      if (perp > SS.armThick / 2 + BALL.radius) continue;
      const absS = Math.abs(s);
      if (absS > SS.armLength + BALL.radius) continue;

      const sign = s >= 0 ? 1 : -1;
      // outward along the arm (away from the hub)
      const armDirX = ux * sign;
      const armDirZ = uz * sign;
      // arm surface point nearest the ball, and its rigid-body velocity
      const px = ux * s;
      const pz = uz * s;
      const vsx = SS.armOmega * pz;
      const vsz = -SS.armOmega * px;
      ctx.setVelocity(b.id, vsx + armDirX * SS.armPushOut, vsz + armDirZ * SS.armPushOut, {
        cancelDash: true,
      });
      if (tick - this.lastArmEvent[b.id] >= SS.armEventTicks) {
        this.lastArmEvent[b.id] = tick;
        this.armHits++;
        ctx.emit({ type: 'hazard', kind: 'sweep', x: b.x, z: b.z, arm: sign });
      }
    }
  }

  getDebugState(): Record<string, unknown> {
    return { lastArmEvent: this.lastArmEvent.slice(), armHits: this.armHits };
  }
}
