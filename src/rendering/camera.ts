import * as THREE from 'three';
import { CAMERA } from '../core/config';
import { clamp, damp, TAU } from '../core/math';
import { RNG } from '../core/rng';

export interface CameraBall {
  x: number;
  y: number;
  z: number;
  alive: boolean;
  supported: boolean;
}

/**
 * Smoothed gameplay camera: looks down at 52°, frames all active balls with
 * padding and adapts its distance to the bounding spread. Also drives the
 * slow title orbit and short camera shakes.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  reducedMotion = false;

  private tx = 0;
  private ty = 0;
  private tz = 0;
  private dist = 24;
  private orbit = 0.55;
  private shakeAmp = 0;
  private time = 0;
  private rng = new RNG(77123);

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, aspect, 0.1, 300);
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  shake(strength: number): void {
    if (this.reducedMotion) return;
    this.shakeAmp = Math.min(1.1, Math.max(this.shakeAmp, strength));
  }

  private computeTarget(balls: readonly CameraBall[]): { cx: number; cy: number; cz: number; dist: number } {
    let n = 0;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const b of balls) {
      if (!b.alive) continue;
      cx += b.x;
      cy += b.y;
      cz += b.z;
      n++;
    }
    if (n === 0) return { cx: 0, cy: 0, cz: 0, dist: 26 };
    cx /= n;
    cy /= n;
    cz /= n;
    let spread = 0;
    for (const b of balls) {
      if (!b.alive) continue;
      const d = Math.hypot(b.x - cx, b.z - cz);
      if (d > spread) spread = d;
    }
    const dist = clamp(23.5 + spread * 1.35, CAMERA.minDistance, CAMERA.maxDistance);
    // keep the look target near the arena centre so the diorama stays framed
    cx = clamp(cx, -4.5, 4.5);
    cz = clamp(cz, -4.5, 4.5);
    return { cx, cy, cz, dist };
  }

  /** Place the camera immediately at its gameplay framing (round start). */
  snapGame(balls: readonly CameraBall[]): void {
    const t = this.computeTarget(balls);
    this.tx = t.cx;
    this.ty = 0;
    this.tz = t.cz;
    this.dist = t.dist;
    this.applyGamePosition(0);
  }

  updateGame(dt: number, balls: readonly CameraBall[]): void {
    this.time += dt;
    const t = this.computeTarget(balls);
    this.tx = damp(this.tx, t.cx, CAMERA.moveDamp, dt);
    this.ty = damp(this.ty, 0, CAMERA.moveDamp, dt);
    this.tz = damp(this.tz, t.cz, CAMERA.moveDamp, dt);
    this.dist = damp(this.dist, t.dist, CAMERA.distDamp, dt);
    this.applyGamePosition(dt);
  }

  private applyGamePosition(dt: number): void {
    const pitch = (CAMERA.pitchDeg * Math.PI) / 180;
    const sinP = Math.sin(pitch);
    const cosP = Math.cos(pitch);
    let sx = 0;
    let sy = 0;
    let sz = 0;
    if (this.shakeAmp > 0.001) {
      const a = this.shakeAmp * 0.55;
      // deterministic wobble from summed sines, no Math.random
      sx = (Math.sin(this.time * 61.3) + Math.sin(this.time * 97.1 + 1.3)) * 0.5 * a;
      sy = (Math.sin(this.time * 73.7 + 0.7) + Math.sin(this.time * 113.9)) * 0.5 * a;
      sz = Math.sin(this.time * 53.3 + 2.1) * 0.5 * a;
      this.shakeAmp *= Math.exp(-7.5 * dt);
      if (this.shakeAmp < 0.002) this.shakeAmp = 0;
      // consume rng to keep this.state-sensitive? (no sim impact, visual only)
      void this.rng;
    }
    const px = this.tx + sx;
    const py = this.ty + sinP * this.dist + sy;
    const pz = this.tz + cosP * this.dist + sz;
    this.camera.position.set(px, py, pz);
    this.camera.lookAt(this.tx, this.ty + 0.6, this.tz);
  }

  updateTitle(dt: number): void {
    if (!this.reducedMotion) this.orbit += dt * CAMERA.titleOrbitSpeed;
    if (this.orbit > TAU) this.orbit -= TAU;
    const r = 14.2;
    const h = 6.3;
    this.camera.position.set(Math.sin(this.orbit) * r, h, Math.cos(this.orbit) * r);
    this.camera.lookAt(0, 0.8, 0);
  }
}
