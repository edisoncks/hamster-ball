import { describe, expect, it } from 'vitest';
import { AdaptiveResolution, type AdaptiveFrameContext } from '../src/core/adaptive-resolution';

const F60 = 1 / 60;

/** Feed `seconds` of frames; returns true if the scale ever changed. */
function run(
  ar: AdaptiveResolution,
  seconds: number,
  dt: number,
  jitterEvery = 0,
  jitterDt = 0.045,
  context: AdaptiveFrameContext = {},
): boolean {
  let changed = false;
  const frames = Math.round(seconds / dt);
  for (let i = 0; i < frames; i++) {
    const d = jitterEvery > 0 && i % jitterEvery === jitterEvery - 1 ? jitterDt : dt;
    if (ar.update(d, context)) changed = true;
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

  it('ignores inactive frames and resets timing while hidden, paused or on menus', () => {
    const ar = new AdaptiveResolution();
    // sustained slow frames while inactive must not accumulate
    expect(run(ar, 20, 0.05, 0, 0.045, { active: false })).toBe(false);
    expect(ar.scale).toBe(1);
    // once active again the full hold is required
    expect(run(ar, 3.8, 0.05)).toBe(false);
    expect(run(ar, 1.0, 0.05)).toBe(true);
    expect(ar.scale).toBeCloseTo(0.85, 6);
  });

  it('ignores CPU-bound frames that resolution cannot fix', () => {
    const ar = new AdaptiveResolution();
    expect(run(ar, 30, 0.05, 0, 0.045, { workMs: 12 })).toBe(false);
    expect(ar.scale).toBe(1);
    // GPU-bound frames still count after a CPU stall
    expect(run(ar, 3.8, 0.05, 0, 0.045, { workMs: 2 })).toBe(false);
    expect(run(ar, 1.0, 0.05, 0, 0.045, { workMs: 2 })).toBe(true);
    expect(ar.scale).toBeCloseTo(0.85, 6);
  });

  it('reset clears accumulated timing and the moving average', () => {
    const ar = new AdaptiveResolution();
    expect(run(ar, 2.5, 0.05)).toBe(false);
    ar.reset();
    expect(run(ar, 2.5, 0.05)).toBe(false);
    expect(ar.scale).toBe(1);
    expect(run(ar, 2.0, 0.05)).toBe(true);
    expect(ar.scale).toBeCloseTo(0.85, 6);
  });

  it('downscales only after a long sustained slow period, clamped at the minimum', () => {
    const ar = new AdaptiveResolution();
    expect(run(ar, 3.8, 0.05)).toBe(false); // 20 fps for 3.8 s is not enough
    expect(run(ar, 1.0, 0.05)).toBe(true); // ~4.8 s total crosses the 4 s hold
    expect(ar.scale).toBeCloseTo(0.85, 6);
    run(ar, 40, 0.05);
    expect(ar.scale).toBe(0.6);
  });

  it('recovers to full resolution at a normal 60 Hz frame time', () => {
    const ar = new AdaptiveResolution();
    run(ar, 60, 0.05);
    expect(ar.scale).toBe(0.6);
    // 60 Hz frames are healthy: the buffer steps back up after a 2 s hold
    expect(run(ar, 3.0, F60)).toBe(true);
    expect(ar.scale).toBeCloseTo(0.7, 6);
    run(ar, 12, F60);
    expect(ar.scale).toBe(1);
  });

  it('stays put in the hysteresis band (~45 fps) in both directions', () => {
    const ar = new AdaptiveResolution();
    expect(run(ar, 30, 0.022)).toBe(false);
    expect(ar.scale).toBe(1);

    const ar2 = new AdaptiveResolution();
    run(ar2, 6, 0.05); // one downscale step plus a partial slow timer
    const scaled = ar2.scale;
    expect(scaled).toBeLessThan(1);
    expect(run(ar2, 20, 0.022)).toBe(false);
    expect(ar2.scale).toBe(scaled);

    // Hysteresis frames cool the slow timer so an earlier near-miss does not linger.
    const ar3 = new AdaptiveResolution();
    expect(run(ar3, 3.0, 0.05)).toBe(false);
    expect(run(ar3, 10, 0.022)).toBe(false);
    expect(run(ar3, 2.0, 0.05)).toBe(false);
    expect(ar3.scale).toBe(1);
  });

  it('keeps a locked (high quality) buffer at 1.0 even under sustained slowness', () => {
    const ar = new AdaptiveResolution({ minScale: 1, maxScale: 1 });
    expect(run(ar, 120, 0.05)).toBe(false);
    expect(ar.scale).toBe(1);
  });
});
