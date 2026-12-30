import { describe, expect, it } from 'vitest';
import { BALL, HEAVY_STUN_TICKS } from '../src/core/config';
import { collidePair, createBallState } from '../src/actors/hamster/physics';

function pair(): [ReturnType<typeof createBallState>, ReturnType<typeof createBallState>] {
  const a = createBallState(0);
  const b = createBallState(1);
  a.x = 0;
  a.z = 0;
  b.x = 1.0; // inside contact distance 1.1
  b.z = 0;
  return [a, b];
}

describe('ball–ball collisions', () => {
  it('equal-mass impulse with restitution 0.70 conserves momentum', () => {
    const [a, b] = pair();
    a.vx = 5;
    b.vx = 0;
    const sumBefore = a.vx + b.vx;
    const relBefore = b.vx - a.vx; // -5 approaching
    const info = collidePair(a, b, 7);
    expect(info.hit).toBe(true);
    expect(info.closingSpeed).toBeCloseTo(5, 9);
    expect(a.vx + b.vx).toBeCloseTo(sumBefore, 9);
    // relative velocity along the normal reverses and scales by e
    expect(b.vx - a.vx).toBeCloseTo(-BALL.restitution * relBefore, 9);
    expect(a.vx).toBeCloseTo(((1 - BALL.restitution) / 2) * 5, 9);
    expect(b.vx).toBeCloseTo(((1 + BALL.restitution) / 2) * 5, 9);
  });

  it('applies the dash collision multiplier ×1.5', () => {
    const [a, b] = pair();
    a.vx = 5;
    a.dashTicks = 3;
    collidePair(a, b, 7);
    const j = ((1 + BALL.restitution) * 5 * 0.5) * BALL.dashCollisionMultiplier;
    expect(b.vx).toBeCloseTo(j, 9);
    expect(a.vx).toBeCloseTo(5 - j, 9);

    const [c, d] = pair();
    d.vx = -5;
    d.dashTicks = 1;
    collidePair(c, d, 7);
    expect(c.vx).toBeCloseTo(-j, 9);
    expect(d.vx).toBeCloseTo(-5 + j, 9);
  });

  it('de-overlaps positionally along the normal', () => {
    const [a, b] = pair();
    a.x = 0;
    b.x = 0.8;
    const beforeMid = (a.x + b.x) / 2;
    collidePair(a, b, 7);
    expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeCloseTo(BALL.radius * 2, 9);
    expect((a.x + b.x) / 2).toBeCloseTo(beforeMid, 9);
  });

  it('refreshes lastTouch for both balls on every contact', () => {
    const [a, b] = pair();
    a.lastTouch = { by: 3, tick: 1 };
    b.lastTouch = null;
    collidePair(a, b, 42);
    expect(a.lastTouch).toEqual({ by: 1, tick: 42 });
    expect(b.lastTouch).toEqual({ by: 0, tick: 42 });
  });

  it('stuns both balls on heavy hits above 9 m/s closing speed', () => {
    const [a, b] = pair();
    a.vx = 9.5;
    const info = collidePair(a, b, 7);
    expect(info.closingSpeed).toBeCloseTo(9.5, 9);
    expect(a.stunTicks).toBe(HEAVY_STUN_TICKS);
    expect(b.stunTicks).toBe(HEAVY_STUN_TICKS);

    const [c, d] = pair();
    c.vx = 8.9;
    collidePair(c, d, 7);
    expect(c.stunTicks).toBe(0);
    expect(d.stunTicks).toBe(0);
  });

  it('handles exact overlap deterministically', () => {
    const [a, b] = pair();
    b.x = 0;
    b.z = 0;
    const info = collidePair(a, b, 7);
    expect(info.hit).toBe(true);
    expect(info.nx).toBe(1);
    expect(info.nz).toBe(0);
    expect(Math.abs(b.x - a.x)).toBeCloseTo(BALL.radius * 2, 9);
  });

  it('separating balls still refresh lastTouch but get no impulse', () => {
    const [a, b] = pair();
    a.vx = -2;
    b.vx = 2;
    const info = collidePair(a, b, 9);
    expect(info.hit).toBe(true);
    expect(info.closingSpeed).toBeLessThan(0);
    expect(a.vx).toBe(-2);
    expect(b.vx).toBe(2);
    expect(b.lastTouch).toEqual({ by: 0, tick: 9 });
  });
});
