import { BALL } from './config';
import type { InputState } from './types';

export type { InputState };

export const ZERO_INPUT: InputState = Object.freeze({ x: 0, y: 0, dash: false });

/**
 * Convert screen-space input (x right, y up) into world XZ for a camera with
 * the given yaw. At yaw 0 screen-up maps to world -Z.
 */
export function inputToWorld(x: number, y: number, yaw = 0): [number, number] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [x * c - y * s, -x * s - y * c];
}

/** Inverse of inputToWorld. */
export function worldToInput(wx: number, wz: number, yaw = 0): [number, number] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [wx * c - wz * s, -wx * s - wz * c];
}

export type ActionKey = 'pause' | 'restart' | 'mute' | 'help' | 'telemetry' | 'fullscreen';

const MOVE_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
]);

/**
 * Keyboard listener: tracks movement keys, buffers dash presses for 0.12 s and
 * forwards one-shot action keys to the game.
 */
export class KeyboardState {
  private down = new Set<string>();
  private dashBuffer = 0;
  onAction: ((action: ActionKey) => void) | null = null;
  onAnyKey: (() => void) | null = null;
  private target: Window;

  constructor(target: Window) {
    this.target = target;
    target.addEventListener('keydown', this.handleKeyDown);
    target.addEventListener('keyup', this.handleKeyUp);
    target.addEventListener('blur', this.handleBlur);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (MOVE_KEYS.has(code)) e.preventDefault();
    if (e.repeat) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    this.down.add(code);
    if (code === 'Space') this.dashBuffer = BALL.dashBuffer;
    switch (code) {
      case 'KeyP':
      case 'Escape':
        this.onAction?.('pause');
        break;
      case 'KeyR':
        this.onAction?.('restart');
        break;
      case 'KeyM':
        this.onAction?.('mute');
        break;
      case 'KeyH':
        this.onAction?.('help');
        break;
      case 'KeyT':
        this.onAction?.('telemetry');
        break;
      case 'KeyF':
        this.onAction?.('fullscreen');
        break;
      default:
        break;
    }
    this.onAnyKey?.();
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.down.delete(e.code);
  };

  private handleBlur = (): void => {
    this.down.clear();
  };

  /** Advance the dash buffer timer; call once per fixed step. */
  tick(dt: number): void {
    if (this.dashBuffer > 0) this.dashBuffer = Math.max(0, this.dashBuffer - dt);
  }

  getMove(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    if (this.down.has('KeyA') || this.down.has('ArrowLeft')) x -= 1;
    if (this.down.has('KeyD') || this.down.has('ArrowRight')) x += 1;
    if (this.down.has('KeyW') || this.down.has('ArrowUp')) y += 1;
    if (this.down.has('KeyS') || this.down.has('ArrowDown')) y -= 1;
    return { x, y };
  }

  dashRequested(): boolean {
    return this.dashBuffer > 0;
  }

  clearDashBuffer(): void {
    this.dashBuffer = 0;
  }

  clearMovement(): void {
    this.down.clear();
    this.dashBuffer = 0;
  }

  isDown(code: string): boolean {
    return this.down.has(code);
  }

  dispose(): void {
    this.target.removeEventListener('keydown', this.handleKeyDown);
    this.target.removeEventListener('keyup', this.handleKeyUp);
    this.target.removeEventListener('blur', this.handleBlur);
    this.down.clear();
  }
}
