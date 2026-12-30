/**
 * Adaptive 3D buffer resolution.
 *
 * Keeps the picture crisp: the drawing-buffer scale is lowered only when the
 * exponential-moving-average frame time stays slower than ~33 fps for a
 * sustained period, and it steps back up toward 1.0 whenever the average is
 * healthy (faster than ~51 fps — a normal 60 Hz display qualifies). Jitter
 * spikes and long stalls (tab switches, breakpoint pauses) are ignored, so
 * they can never ratchet the resolution down permanently.
 */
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
  private avg = 1 / 60;
  private measured = false;
  private slowTime = 0;
  private fastTime = 0;

  constructor(opts: AdaptiveResolutionOptions = {}) {
    this.minScale = opts.minScale ?? 0.6;
    this.maxScale = opts.maxScale ?? 1;
    this.slowFrameTime = opts.slowFrameTime ?? 0.03;
    this.fastFrameTime = opts.fastFrameTime ?? 0.0195;
    this.slowHold = opts.slowHold ?? 2.5;
    this.fastHold = opts.fastHold ?? 3.0;
    this.downStep = opts.downStep ?? 0.15;
    this.upStep = opts.upStep ?? 0.1;
  }

  /** Exponential moving average of the frame time in seconds. */
  get averageFrameTime(): number {
    return this.avg;
  }

  /** Feed one rendered frame's dt in seconds. Returns true when `scale` changed. */
  update(dt: number): boolean {
    if (!Number.isFinite(dt) || dt <= 0) return false;
    // Long stalls (tab switch, breakpoint, GC pause) do not reflect GPU load.
    if (dt > 0.08) return false;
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
