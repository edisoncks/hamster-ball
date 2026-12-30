import { describe, expect, it } from 'vitest';
import { AdaptiveResolution } from '../src/core/adaptive-resolution';

const F60 = 1 / 60;

/** Feed `seconds` of frames; returns true if the scale ever changed. */
function run(ar: AdaptiveResolution, seconds: number, dt: number, jitterEvery = 0, jitterDt = 0.045): boolean {
  let changed = false;
  const frames = Math.round(seconds / dt);
  for (let i = 0; i < frames; i++) {
    const d = jitterEvery > 0 && i % jitterEvery === jitterEvery - 1 ? jitterDt : dt;
    if (ar.update(d)) changed = true;
  }
  return changed;
}

describe('adaptive resolution', () => {
  it('holds full resolution on a steady 60 Hz display', () => {
    const ar = new AdaptiveResolution();
    expect(run(ar, 20, F60)).toBe(false);
    expect(ar.scale).toBe(1);
  });

  it('ignores occasional jitter spikes on a 60 Hz display', () => {
    const ar = new AdaptiveResolution();
    // one 45 ms spike every 1.5 s must never ratchet the resolution down
    expect(run(ar, 30, F60, 90, 0.045)).toBe(false);
    expect(ar.scale).toBe(1);
  });

  it('ignores long stalls such as a tab switch', () => {
    const ar = new AdaptiveResolution();
    run(ar, 2, F60);
    expect(ar.update(0.25)).toBe(false);
    expect(ar.update(0.1)).toBe(false);
    run(ar, 5, F60);
    expect(ar.scale).toBe(1);
  });

  it('downscales when frames stay slow, clamped at the minimum', () => {
    const ar = new AdaptiveResolution();
    expect(run(ar, 3.2, 0.05)).toBe(true); // 20 fps for 3.2 s -> one step down
    expect(ar.scale).toBeCloseTo(0.85, 6);
    run(ar, 40, 0.05);
    expect(ar.scale).toBe(0.6);
  });

  it('recovers to full resolution at a normal 60 Hz frame time', () => {
    const ar = new AdaptiveResolution();
    run(ar, 60, 0.05);
    expect(ar.scale).toBe(0.6);
    // 60 Hz frames (16.7 ms) are healthy: the buffer steps back up
    expect(run(ar, 5, F60)).toBe(true);
    expect(ar.scale).toBeCloseTo(0.7, 6);
    run(ar, 30, F60);
    expect(ar.scale).toBe(1);
  });

  it('stays put in the hysteresis band (~45 fps) in both directions', () => {
    const ar = new AdaptiveResolution();
    expect(run(ar, 30, 0.022)).toBe(false);
    expect(ar.scale).toBe(1);

    const ar2 = new AdaptiveResolution();
    run(ar2, 12, 0.05);
    const scaled = ar2.scale;
    expect(scaled).toBeLessThan(1);
    expect(run(ar2, 20, 0.022)).toBe(false);
    expect(ar2.scale).toBe(scaled);
  });
});
