/**
 * Gamepad support (W3C "standard" mapping).
 *
 * `mapGamepad` is a pure function over a gamepad snapshot and the previous
 * button mask, so the mapping (dead zone, radial scaling, edges) is unit
 * tested without a DOM. `GamepadSource` is the browser-only poller that feeds
 * the first connected pad into the same InputState pipeline as keyboard/touch.
 */
export const GAMEPAD = {
  deadzone: 0.16,
  buttonA: 0,
  buttonB: 1,
  buttonRT: 7,
  buttonStart: 9,
  dpadUp: 12,
  dpadDown: 13,
  dpadLeft: 14,
  dpadRight: 15,
} as const;

export interface GamepadLike {
  id: string;
  connected: boolean;
  axes: readonly number[];
  buttons: ReadonlyArray<{ pressed: boolean; value: number }>;
}

export interface GamepadMapping {
  /** Left stick / d-pad in screen space: x right, y up. Magnitude 0..1. */
  x: number;
  y: number;
  /** Edge: A (Xbox B on some pads) or RT went down this poll — dash. */
  dashPressed: boolean;
  /** Edge: A went down this poll — confirm on menus. */
  confirmPressed: boolean;
  /** Edge: B went down this poll — back out of / close a menu. */
  backPressed: boolean;
  /** Edge: Start went down this poll — pause / start match. */
  pausePressed: boolean;
  /** Edge: any button went down this poll. */
  anyPressed: boolean;
}

export function mapGamepad(
  pad: GamepadLike | null | undefined,
  prevButtons: readonly boolean[],
): { mapping: GamepadMapping | null; buttons: boolean[] } {
  if (!pad || !pad.connected) return { mapping: null, buttons: [] };

  const buttons = pad.buttons.map((b) => b.pressed || b.value > 0.5);
  const edge = (i: number): boolean => (buttons[i] ?? false) && !(prevButtons[i] ?? false);
  const down = (i: number): boolean => buttons[i] === true;

  let x = pad.axes[0] ?? 0;
  let y = -(pad.axes[1] ?? 0); // stick up is negative on the pad, positive on screen
  if (down(GAMEPAD.dpadLeft)) x -= 1;
  if (down(GAMEPAD.dpadRight)) x += 1;
  if (down(GAMEPAD.dpadUp)) y += 1;
  if (down(GAMEPAD.dpadDown)) y -= 1;

  const m = Math.hypot(x, y);
  if (m < GAMEPAD.deadzone) {
    x = 0;
    y = 0;
  } else {
    const k = Math.min(1, (m - GAMEPAD.deadzone) / (1 - GAMEPAD.deadzone));
    x = (x / m) * k;
    y = (y / m) * k;
  }
  // normalise -0 to 0 so the mapping compares and serialises cleanly
  x = x || 0;
  y = y || 0;

  const anyPressed = buttons.some((b, i) => b && !(prevButtons[i] ?? false));

  return {
    mapping: {
      x,
      y,
      dashPressed: edge(GAMEPAD.buttonA) || edge(GAMEPAD.buttonRT),
      confirmPressed: edge(GAMEPAD.buttonA),
      backPressed: edge(GAMEPAD.buttonB),
      pausePressed: edge(GAMEPAD.buttonStart),
      anyPressed,
    },
    buttons,
  };
}

/** Polls the first connected gamepad once per frame; browser-only wrapper. */
export class GamepadSource {
  private prevButtons: readonly boolean[] = [];
  private connectedId: string | null = null;
  onConnectionChange: ((connected: boolean, id: string) => void) | null = null;

  poll(): GamepadMapping | null {
    let pad: Gamepad | null = null;
    if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
      const pads = navigator.getGamepads();
      for (const p of pads) {
        if (p && p.connected) {
          pad = p;
          break;
        }
      }
    }
    if (!pad) {
      if (this.connectedId !== null) {
        this.connectedId = null;
        this.prevButtons = [];
        this.onConnectionChange?.(false, '');
      }
      return null;
    }
    if (this.connectedId !== pad.id) {
      this.connectedId = pad.id;
      this.prevButtons = [];
      this.onConnectionChange?.(true, pad.id);
    }
    const res = mapGamepad(pad, this.prevButtons);
    this.prevButtons = res.buttons;
    return res.mapping;
  }

  dispose(): void {
    this.prevButtons = [];
    this.connectedId = null;
    this.onConnectionChange = null;
  }
}
