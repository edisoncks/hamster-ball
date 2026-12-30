import { describe, expect, it } from 'vitest';
import { GAMEPAD, mapGamepad, type GamepadLike } from '../src/core/gamepad';

function pad(over: Partial<GamepadLike> = {}): GamepadLike {
  return {
    id: 'Test Pad (STANDARD GAMEPAD)',
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
    ...over,
  };
}

function withButtons(indices: number[], value = 1): GamepadLike {
  const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  for (const i of indices) buttons[i] = { pressed: true, value };
  return pad({ buttons });
}

describe('gamepad mapping (pure)', () => {
  it('returns null when there is no connected pad', () => {
    expect(mapGamepad(null, []).mapping).toBeNull();
    expect(mapGamepad(undefined, []).mapping).toBeNull();
    expect(mapGamepad(pad({ connected: false }), []).mapping).toBeNull();
  });

  it('applies the dead zone and radial scaling', () => {
    const idle = mapGamepad(pad({ axes: [0.1, 0.05, 0, 0] }), []);
    expect(idle.mapping).toMatchObject({ x: 0, y: 0 });
    // stick half way outside the dead zone
    const half = mapGamepad(pad({ axes: [0.58, 0, 0, 0] }), []).mapping!;
    expect(half.x).toBeCloseTo((0.58 - GAMEPAD.deadzone) / (1 - GAMEPAD.deadzone), 9);
    expect(half.y).toBeCloseTo(0, 9);
    // full diagonal is clamped to magnitude 1
    const diag = mapGamepad(pad({ axes: [1, -1, 0, 0] }), []).mapping!;
    expect(Math.hypot(diag.x, diag.y)).toBeCloseTo(1, 9);
    expect(diag.x).toBeCloseTo(Math.SQRT1_2, 6);
    expect(diag.y).toBeCloseTo(Math.SQRT1_2, 6);
  });

  it('maps stick up to screen-up (+y) and flips to world -Z via the input mapping', () => {
    const up = mapGamepad(pad({ axes: [0, -1, 0, 0] }), []).mapping!;
    expect(up.x).toBeCloseTo(0, 9);
    expect(up.y).toBeCloseTo(1, 9);
    expect(mapGamepad(pad({ axes: [0, 1, 0, 0] }), []).mapping!.y).toBeCloseTo(-1, 9);
  });

  it('d-pad works as a digital alternative to the stick', () => {
    expect(mapGamepad(withButtons([GAMEPAD.dpadLeft]), []).mapping).toMatchObject({ x: -1, y: 0 });
    expect(mapGamepad(withButtons([GAMEPAD.dpadUp]), []).mapping).toMatchObject({ x: 0, y: 1 });
    const both = mapGamepad(withButtons([GAMEPAD.dpadRight, GAMEPAD.dpadDown]), []).mapping!;
    expect(Math.hypot(both.x, both.y)).toBeCloseTo(1, 9);
    expect(both.x).toBeGreaterThan(0);
    expect(both.y).toBeLessThan(0);
  });

  it('reports dash / confirm / pause as one-shot edges', () => {
    const first = mapGamepad(withButtons([GAMEPAD.buttonA]), []);
    expect(first.mapping).toMatchObject({ dashPressed: true, confirmPressed: true, pausePressed: false, anyPressed: true });
    // holding the button is not a new press
    const held = mapGamepad(withButtons([GAMEPAD.buttonA]), first.buttons);
    expect(held.mapping).toMatchObject({ dashPressed: false, confirmPressed: false, anyPressed: false });
    // releasing and pressing again fires a new edge
    const released = mapGamepad(pad(), held.buttons);
    expect(released.mapping!.anyPressed).toBe(false);
    const again = mapGamepad(withButtons([GAMEPAD.buttonA]), released.buttons);
    expect(again.mapping!.dashPressed).toBe(true);
  });

  it('treats RT (digital or analog value) as dash but not confirm', () => {
    const rtd = mapGamepad(withButtons([GAMEPAD.buttonRT]), []).mapping!;
    expect(rtd.dashPressed).toBe(true);
    expect(rtd.confirmPressed).toBe(false);
    const analog = mapGamepad(pad({ axes: [0, 0, 0, 0], buttons: pad().buttons.map((b, i) => (i === GAMEPAD.buttonRT ? { pressed: false, value: 0.8 } : b)) }), []).mapping!;
    expect(analog.dashPressed).toBe(true);
    const noAnalog = mapGamepad(pad({ axes: [0, 0, 0, 0], buttons: pad().buttons.map((b, i) => (i === GAMEPAD.buttonRT ? { pressed: false, value: 0.3 } : b)) }), []).mapping!;
    expect(noAnalog.dashPressed).toBe(false);
  });

  it('B fires backPressed once per press', () => {
    const a = mapGamepad(withButtons([GAMEPAD.buttonB]), []);
    expect(a.mapping).toMatchObject({ backPressed: true, dashPressed: false, confirmPressed: false, pausePressed: false });
    const b = mapGamepad(withButtons([GAMEPAD.buttonB]), a.buttons);
    expect(b.mapping!.backPressed).toBe(false);
  });

  it('start fires pausePressed once per press', () => {
    const a = mapGamepad(withButtons([GAMEPAD.buttonStart]), []);
    expect(a.mapping).toMatchObject({ pausePressed: true, dashPressed: false, confirmPressed: false });
    const b = mapGamepad(withButtons([GAMEPAD.buttonStart]), a.buttons);
    expect(b.mapping!.pausePressed).toBe(false);
  });
});
