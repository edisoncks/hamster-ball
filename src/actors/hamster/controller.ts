import { BALL } from '../../core/config';
import type { KeyboardState } from '../../core/input';
import type { InputState } from '../../core/types';

/**
 * The human player's controller: merges keyboard movement, the virtual
 * joystick, a gamepad (left stick / d-pad) and dash requests (Space, the
 * DASH button, A / RT) into one InputState.
 */
export class PlayerController {
  private joyX = 0;
  private joyY = 0;
  private padX = 0;
  private padY = 0;
  private touchDashBuffer = 0;

  constructor(private readonly keyboard: KeyboardState) {}

  setJoystick(x: number, y: number): void {
    this.joyX = x;
    this.joyY = y;
  }

  /** Gamepad stick / d-pad vector, screen space (x right, y up). */
  setGamepad(x: number, y: number): void {
    this.padX = x;
    this.padY = y;
  }

  /** Buffer a dash press (DASH button or gamepad), edge-triggered by the sim. */
  requestDash(): void {
    this.touchDashBuffer = BALL.dashBuffer;
  }

  /** Advance input buffers once per fixed step. */
  tickBuffers(dt: number): void {
    this.keyboard.tick(dt);
    if (this.touchDashBuffer > 0) this.touchDashBuffer = Math.max(0, this.touchDashBuffer - dt);
  }

  /** Sample the merged input for the current fixed tick. */
  sample(): InputState {
    const k = this.keyboard.getMove();
    let x = k.x;
    let y = k.y;
    if (Math.hypot(this.joyX, this.joyY) > 0.01) {
      x = this.joyX;
      y = this.joyY;
    } else if (Math.hypot(this.padX, this.padY) > 0.01) {
      x = this.padX;
      y = this.padY;
    }
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    return { x, y, dash: this.keyboard.dashRequested() || this.touchDashBuffer > 0 };
  }

  /** Drop held movement and pending dashes (pause, screen change, round start). */
  reset(): void {
    this.joyX = 0;
    this.joyY = 0;
    this.padX = 0;
    this.padY = 0;
    this.touchDashBuffer = 0;
    this.keyboard.clearMovement();
  }
}
