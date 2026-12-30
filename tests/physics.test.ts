import { describe, expect, it } from 'vitest';
import { BALL, FIXED_DT, FIXED_HZ } from '../src/core/config';
import { ZERO_INPUT } from '../src/core/input';
import { applyControl, collidePair, createBallState, tickBallTimers } from '../src/actors/hamster/physics';

describe('ball physics', () => {
  it('accelerates to top speed in the expected time and caps there', () => {
    const b = createBallState(0);
    const input = { x: 1, y: 0, dash: false };
    let ticks = 0;
    while (Math.hypot(b.vx, b.vz) < BALL.topSpeed - 1e-9 && ticks < 300) {
      applyControl(b, input, 0, FIXED_DT);
      ticks++;
    }
    expect(Math.hypot(b.vx, b.vz)).toBeCloseTo(BALL.topSpeed, 6);
    // 8.5 / 24 = 0.354 s = 21.25 ticks -> the 22nd tick reaches the cap
    expect(ticks).toBe(Math.ceil((BALL.topSpeed / BALL.accel) * FIXED_HZ));
    applyControl(b, input, 0, FIXED_DT);
    expect(b.vx).toBeCloseTo(BALL.topSpeed, 5);
    expect(b.vz).toBeCloseTo(0, 9);
  });

  it('rolling resistance stops a ball in |v| / 7 seconds', () => {
    const b = createBallState(0);
    b.vx = BALL.topSpeed;
    let ticks = 0;
    while (Math.hypot(b.vx, b.vz) > 1e-9 && ticks < 400) {
      applyControl(b, ZERO_INPUT, 0, FIXED_DT);
      ticks++;
    }
    expect(Math.hypot(b.vx, b.vz)).toBe(0);
    expect(ticks).toBe(Math.ceil((BALL.topSpeed / BALL.rollingResistance) * FIXED_HZ));
  });

  it('lateral slip decays at 8 s^-1 while steering', () => {
    const b = createBallState(0);
    b.vz = BALL.topSpeed; // moving sideways relative to the +x input
    b.vx = 0;
    applyControl(b, { x: 1, y: 0, dash: false }, 0, FIXED_DT);
    expect(b.vz).toBeCloseTo(BALL.topSpeed * Math.exp(-BALL.slipDecay * FIXED_DT), 9);
    expect(b.vx).toBeCloseTo(BALL.accel * FIXED_DT, 9);
    // lateral keeps decaying exponentially
    const b2 = createBallState(1);
    b2.vz = 4;
    let vzAfter = 4;
    for (let i = 0; i < 60; i++) {
      applyControl(b2, { x: 1, y: 0, dash: false }, 0, FIXED_DT);
      vzAfter *= Math.exp(-BALL.slipDecay * FIXED_DT);
    }
    expect(b2.vz).toBeCloseTo(vzAfter, 6);
  });

  it('dash: 17 m/s for 0.18 s, 1.5 s cooldown from the press, then back under normal control', () => {
    const b = createBallState(0);
    const dashInput = { x: 1, y: 0, dash: true };
    const res = applyControl(b, dashInput, 0, FIXED_DT);
    expect(res.dashStarted).toBe(true);
    expect(Math.hypot(b.vx, b.vz)).toBeCloseTo(BALL.dashSpeed, 6);
    expect(b.dashCooldownTicks).toBe(Math.round(BALL.dashCooldown * FIXED_HZ));

    // Count ticks at dash speed (the press tick already moved at 17 m/s)
    let dashTicks = 1;
    while (b.dashTicks > 0) {
      tickBallTimers(b);
      const r = applyControl(b, dashInput, 0, FIXED_DT);
      expect(r.dashStarted).toBe(false);
      expect(Math.hypot(b.vx, b.vz)).toBeCloseTo(BALL.dashSpeed, 6);
      dashTicks++;
    }
    expect(dashTicks).toBe(Math.ceil(BALL.dashDuration * FIXED_HZ)); // 11 ticks = 0.183 s

    // After the dash the ball is still fast, but must bleed back to top speed.
    tickBallTimers(b);
    applyControl(b, dashInput, 0, FIXED_DT);
    expect(Math.hypot(b.vx, b.vz)).toBeLessThan(BALL.dashSpeed);
    expect(Math.hypot(b.vx, b.vz)).toBeGreaterThan(BALL.topSpeed);

    // Cooldown: pressing during the cooldown does nothing until 1.5 s have passed.
    let ticksAfterStart = dashTicks; // ticks already elapsed since the press tick
    let blocked = 0;
    while (b.dashCooldownTicks > 1) {
      tickBallTimers(b);
      const r = applyControl(b, { x: 1, y: 0, dash: true }, 0, FIXED_DT);
      expect(r.dashStarted).toBe(false);
      ticksAfterStart++;
      blocked++;
      if (blocked > 300) break;
    }
    // One more tick brings the cooldown to 0 and the dash is allowed again.
    tickBallTimers(b);
    expect(b.dashCooldownTicks).toBe(0);
    const again = applyControl(b, { x: 1, y: 0, dash: true }, 0, FIXED_DT);
    expect(again.dashStarted).toBe(true);
    expect(ticksAfterStart + 1).toBe(Math.round(BALL.dashCooldown * FIXED_HZ));
  });

  it('dashes along the last facing direction when there is no input', () => {
    const b = createBallState(0);
    b.facingX = 0;
    b.facingZ = 1;
    const res = applyControl(b, { x: 0, y: 0, dash: true }, 0, FIXED_DT);
    expect(res.dashStarted).toBe(true);
    expect(b.vx).toBeCloseTo(0, 9);
    expect(b.vz).toBeCloseTo(BALL.dashSpeed, 6);
  });

  it('maps input camera-relative (up-screen is world -Z)', () => {
    const b = createBallState(0);
    for (let i = 0; i < 10; i++) applyControl(b, { x: 0, y: 1, dash: false }, 0, FIXED_DT);
    expect(b.vz).toBeLessThan(0);
    expect(b.vx).toBeCloseTo(0, 9);
  });

  it('stun suppresses input and dash triggers', () => {
    const b = createBallState(0);
    b.stunTicks = 6;
    const res = applyControl(b, { x: 1, y: 0, dash: true }, 0, FIXED_DT);
    expect(res.dashStarted).toBe(false);
    expect(b.vx).toBe(0);
    expect(b.vz).toBe(0);
    for (let i = 0; i < 6; i++) tickBallTimers(b);
    expect(b.stunTicks).toBe(0);
    applyControl(b, { x: 1, y: 0, dash: false }, 0, FIXED_DT);
    expect(b.vx).toBeGreaterThan(0);
  });

  it('collisions leave non-colliding balls alone', () => {
    const a = createBallState(0);
    const b = createBallState(1);
    a.x = 0;
    b.x = 1.2;
    const before = JSON.stringify([a.x, a.z, a.vx, a.vz, b.x, b.z, b.vx, b.vz]);
    const info = collidePair(a, b, 10);
    expect(info.hit).toBe(false);
    expect(JSON.stringify([a.x, a.z, a.vx, a.vz, b.x, b.z, b.vx, b.vz])).toBe(before);
    expect(a.lastTouch).toBeNull();
  });
});
