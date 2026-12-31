/**
 * Adaptive 3D buffer resolution.
 *
 * Lowers the drawing-buffer scale only when the GPU is genuinely slow for a
 * sustained period: the frames must be taken while the game is visible,
 * focused and actively playing, must not be CPU-bound, and the exponential
 * moving average of frame time must stay slower than ~33 fps for 4 s. Healthy
 * frames (faster than ~51 fps — a normal 60 Hz display qualifies) step back up
 * after 2 s. Long stalls, CPU stalls and inactive screens reset the timing so
 * they cannot ratchet the resolution down permanently.
 */
export interface AdaptiveFrameContext {
  /** False while hidden, unfocused, paused or outside active play. */
  active?: boolean;
  /** Main-thread JavaScript work for this frame, in milliseconds. */
  workMs?: number;
}

export interface AdaptiveResolutionOptions {
  minScale?: number;
  maxScale?: number;
  /** Average frame time (seconds) above which the buffer is downscaled. */
  slowFrameTime?: number;
  /** Average frame time (seconds) below which the buffer is upscaled. */
  fastFrameTime?: number;
  /** Seconds of sustained slow frames before a downscale step. */
  slowHold?: number;
  /** Seconds of sustained fast frames before an upscale step. */
  fastHold?: number;
  downStep?: number;
  upStep?: number;
  /** Frames with more main-thread work than this (ms) are CPU-bound, not GPU-bound. */
  maxWorkMs?: number;
}

export class AdaptiveResolution {
  scale = 1;
  private readonly minScale: number;
  private readonly maxScale: number;
  private readonly slowFrameTime: number;
  private readonly fastFrameTime: number;
  private readonly slowHold: number;
  private readonly fastHold: number;
  private readonly downStep: number;
  private readonly upStep: number;
  private readonly maxWorkMs: number;
  private avg = 1 / 60;
  private measured = false;
  private slowTime = 0;
  private fastTime = 0;

  constructor(opts: AdaptiveResolutionOptions = {}) {
    this.minScale = opts.minScale ?? 0.6;
    this.maxScale = opts.maxScale ?? 1;
    this.slowFrameTime = opts.slowFrameTime ?? 0.03;
    this.fastFrameTime = opts.fastFrameTime ?? 0.0195;
    this.slowHold = opts.slowHold ?? 4.0;
    this.fastHold = opts.fastHold ?? 2.0;
    this.downStep = opts.downStep ?? 0.15;
    this.upStep = opts.upStep ?? 0.1;
    this.maxWorkMs = opts.maxWorkMs ?? 8;
  }

  /** Exponential moving average of the frame time in seconds. */
  get averageFrameTime(): number {
    return this.avg;
  }

  /** Clear timing accumulators (e.g. on resize, fullscreen or focus changes). */
  reset(): void {
    this.avg = 1 / 60;
    this.measured = false;
    this.slowTime = 0;
    this.fastTime = 0;
  }

  /** Feed one rendered frame's dt in seconds. Returns true when `scale` changed. */
  update(dt: number, context: AdaptiveFrameContext = {}): boolean {
    if (context.active === false) {
      this.reset();
      return false;
    }
    if (!Number.isFinite(dt) || dt <= 0) return false;
    // Long stalls (tab switch, breakpoint, GC pause) do not reflect GPU load.
    if (dt > 0.08) return false;
    // Main-thread stalls (shader compile, layout, GC) cannot be fixed by resolution.
    if ((context.workMs ?? 0) > this.maxWorkMs) return false;
    if (!this.measured) {
      this.avg = dt;
      this.measured = true;
    } else {
      this.avg += (dt - this.avg) * 0.05;
    }
    const before = this.scale;
    if (this.avg > this.slowFrameTime) {
      this.slowTime += dt;
      this.fastTime = Math.max(0, this.fastTime - dt * 0.5);
    } else if (this.avg < this.fastFrameTime) {
      this.fastTime += dt;
      this.slowTime = Math.max(0, this.slowTime - dt * 2);
    } else {
      // Hysteresis band (~33–51 fps): neither downscale nor upscale, and let both timers cool down.
      this.slowTime = Math.max(0, this.slowTime - dt);
      this.fastTime = Math.max(0, this.fastTime - dt * 0.5);
    }
    if (this.slowTime >= this.slowHold && this.scale > this.minScale + 1e-9) {
      this.scale = Math.max(this.minScale, this.scale - this.downStep);
      if (this.scale - this.minScale < 1e-9) this.scale = this.minScale;
      this.slowTime = 0;
      this.fastTime = 0;
    } else if (this.fastTime >= this.fastHold && this.scale < this.maxScale - 1e-9) {
      this.scale = Math.min(this.maxScale, this.scale + this.upStep);
      if (this.maxScale - this.scale < 1e-9) this.scale = this.maxScale;
      this.fastTime = 0;
      this.slowTime = 0;
    }
    return this.scale !== before;
  }
}
