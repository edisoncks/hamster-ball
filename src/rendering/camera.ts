import * as THREE from 'three';
import { CAMERA } from '../core/config';
import { damp, TAU } from '../core/math';
import { RNG } from '../core/rng';
import type { StageLike } from '../stages/stage';

export interface CameraBall {
  x: number;
  y: number;
  z: number;
  alive: boolean;
  supported: boolean;
}

/**
 * Smoothed gameplay camera: looks down at 52° and follows the player-controlled
 * ball at a fixed close distance. Near the rim the look target is pulled inward
 * along the stage's edge-distance gradient so the player sits slightly off-centre
 * and the arena stays framed. Also drives the slow title orbit and camera shakes.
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

  private computeTarget(balls: readonly CameraBall[], stage?: StageLike): { cx: number; cy: number; cz: number; dist: number } {
    const focus = balls[0];
    if (!focus) return { cx: 0, cy: 0, cz: 0, dist: CAMERA.followDistance };
    let cx = focus.x;
    let cz = focus.z;
    if (stage) {
      const edge = stage.edgeDistance(cx, cz);
      if (edge < CAMERA.rimInset) {
        // Pull the look target inward along the edge-distance gradient so the
        // player sits off-centre near the rim and more of the arena stays visible.
        const eps = 0.25;
        const gx = stage.edgeDistance(cx + eps, cz) - stage.edgeDistance(cx - eps, cz);
        const gz = stage.edgeDistance(cx, cz + eps) - stage.edgeDistance(cx, cz - eps);
        const len = Math.hypot(gx, gz) || 1;
        const need = CAMERA.rimInset - edge;
        cx += (gx / len) * need;
        cz += (gz / len) * need;
      }
    }
    return { cx, cy: 0, cz, dist: CAMERA.followDistance };
  }

  /** Place the camera immediately at its gameplay framing (round start). */
  snapGame(balls: readonly CameraBall[], stage?: StageLike): void {
    const t = this.computeTarget(balls, stage);
    this.tx = t.cx;
    this.ty = 0;
    this.tz = t.cz;
    this.dist = t.dist;
    this.applyGamePosition(0);
  }

  updateGame(dt: number, balls: readonly CameraBall[], stage?: StageLike): void {
    this.time += dt;
    const t = this.computeTarget(balls, stage);
    this.tx = damp(this.tx, t.cx, CAMERA.moveDamp, dt);
    this.ty = damp(this.ty, 0, CAMERA.moveDamp, dt);
    this.tz = damp(this.tz, t.cz, CAMERA.moveDamp, dt);
    this.dist = damp(this.dist, t.dist, 8, dt);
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
