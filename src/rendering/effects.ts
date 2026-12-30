import * as THREE from 'three';
import { clamp01, easeOutCubic, lerp, TAU } from '../core/math';
import { RNG } from '../core/rng';
import type { VisualQuality } from '../core/visual-quality';
import { basicMat } from './materials';
import { PALETTE } from './palette';

interface Particle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  vx: number;
  vy: number;
  vz: number;
  x: number;
  y: number;
  z: number;
  life: number;
  maxLife: number;
  size0: number;
  size1: number;
  gravity: number;
  opacity: number;
  billboard: boolean;
  spin: number;
  rot: number;
  drag: number;
  settleY: number;
}

interface PoolOptions {
  geometry: THREE.BufferGeometry;
  count: number;
  billboard: boolean;
  flat?: boolean;
  doubleSide?: boolean;
}

class ParticlePool {
  readonly particles: Particle[] = [];
  private cursor = 0;

  constructor(parent: THREE.Object3D, opts: PoolOptions) {
    for (let i = 0; i < opts.count; i++) {
      const mat = basicMat(PALETTE.paper, {
        transparent: true,
        opacity: 1,
        depthWrite: false,
        side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      });
      const mesh = new THREE.Mesh(opts.geometry, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      if (opts.flat) mesh.rotation.x = -Math.PI / 2;
      parent.add(mesh);
      this.particles.push({
        mesh,
        mat,
        active: false,
        vx: 0,
        vy: 0,
        vz: 0,
        x: 0,
        y: 0,
        z: 0,
        life: 0,
        maxLife: 1,
        size0: 1,
        size1: 1,
        gravity: 0,
        opacity: 1,
        billboard: opts.billboard,
        spin: 0,
        rot: 0,
        drag: 0,
        settleY: -999,
      });
    }
  }

  spawn(): Particle {
    const n = this.particles.length;
    for (let i = 0; i < n; i++) {
      const idx = (this.cursor + i) % n;
      const p = this.particles[idx];
      if (!p.active) {
        this.cursor = (idx + 1) % n;
        return p;
      }
    }
    // pool exhausted: recycle the oldest cursor slot
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % n;
    return p;
  }
}

export interface BurstOptions {
  count: number;
  color: string;
  speed: number;
  size: number;
  life: number;
  up?: number;
  gravity?: number;
  spread?: number;
  grow?: number;
}

/**
 * Flat-graphic particle effects: discs, rings, stars, confetti and flour
 * puffs. All shapes are generated geometry on unlit basic materials; particle
 * counts scale with quality and reduced-motion trims bursts.
 */
export class Effects {
  private readonly root = new THREE.Group();
  private readonly rng = new RNG(4242);
  private readonly discs: ParticlePool;
  private readonly rings: ParticlePool;
  private readonly starPool: ParticlePool;
  private readonly confettiPool: ParticlePool;
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.MeshBasicMaterial[] = [];
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpQ2 = new THREE.Quaternion();
  private readonly zv = new THREE.Vector3(0, 0, 1);

  readonly particleScale: number;
  reducedMotion = false;

  constructor(scene: THREE.Scene, quality: VisualQuality) {
    scene.add(this.root);
    this.particleScale = quality.particleScale;

    const discGeo = new THREE.CircleGeometry(1, 8);
    const ringGeo = new THREE.RingGeometry(0.84, 1, 24);
    const starGeo = makeStarGeometry();
    const confettiGeo = new THREE.PlaneGeometry(1, 1.7);
    this.geos.push(discGeo, ringGeo, starGeo, confettiGeo);

    const s = quality.particleScale;
    this.discs = new ParticlePool(this.root, {
      geometry: discGeo,
      count: Math.round(96 * s),
      billboard: true,
    });
    this.rings = new ParticlePool(this.root, {
      geometry: ringGeo,
      count: Math.max(6, Math.round(14 * s)),
      billboard: false,
      flat: true,
      doubleSide: true,
    });
    this.starPool = new ParticlePool(this.root, {
      geometry: starGeo,
      count: Math.max(8, Math.round(28 * s)),
      billboard: true,
      doubleSide: true,
    });
    this.confettiPool = new ParticlePool(this.root, {
      geometry: confettiGeo,
      count: Math.max(24, Math.round(140 * s)),
      billboard: false,
      doubleSide: true,
    });
    for (const pool of [this.discs, this.rings, this.starPool, this.confettiPool]) {
      for (const p of pool.particles) this.mats.push(p.mat);
    }
    this.root.renderOrder = 3;
  }

  private scaled(count: number): number {
    const c = Math.round(count * this.particleScale * (this.reducedMotion ? 0.35 : 1));
    return Math.max(1, c);
  }

  burstDiscs(x: number, y: number, z: number, opts: BurstOptions): void {
    const n = this.scaled(opts.count);
    const spread = opts.spread ?? 0;
    for (let i = 0; i < n; i++) {
      const p = this.discs.spawn();
      const a = this.rng.range(0, TAU);
      const sp = opts.speed * this.rng.range(0.35, 1);
      p.active = true;
      p.mesh.visible = true;
      p.x = x + Math.cos(a) * spread * this.rng.next();
      p.y = y + this.rng.range(-spread, spread) * 0.3;
      p.z = z + Math.sin(a) * spread * this.rng.next();
      p.vx = Math.cos(a) * sp;
      p.vy = (opts.up ?? 0.6) * this.rng.range(0.4, 1.2);
      p.vz = Math.sin(a) * sp;
      p.life = p.maxLife = opts.life * this.rng.range(0.7, 1.15);
      p.size0 = opts.size * this.rng.range(0.7, 1.2);
      p.size1 = p.size0 * (opts.grow ?? 0.25);
      p.gravity = opts.gravity ?? 0;
      p.opacity = 1;
      p.spin = this.rng.range(-4, 4);
      p.rot = this.rng.range(0, TAU);
      p.drag = 1.8;
      p.settleY = -999;
      p.mat.color.set(opts.color);
      p.mesh.quaternion.identity();
      p.mesh.scale.setScalar(p.size0);
    }
  }

  /** Horizontal expanding shock ring lying on the floor. */
  ring(x: number, z: number, opts: { color: string; radius: number; life: number; y?: number; opacity?: number }): void {
    if (this.reducedMotion) return;
    const p = this.rings.spawn();
    p.active = true;
    p.mesh.visible = true;
    p.x = x;
    p.y = opts.y ?? 0.05;
    p.z = z;
    p.vx = p.vy = p.vz = 0;
    p.life = p.maxLife = opts.life;
    p.size0 = opts.radius * 0.25;
    p.size1 = opts.radius;
    p.gravity = 0;
    p.opacity = opts.opacity ?? 0.9;
    p.spin = 0;
    p.rot = 0;
    p.drag = 0;
    p.billboard = false;
    p.settleY = -999;
    p.mat.color.set(opts.color);
    p.mesh.position.set(p.x, p.y, p.z);
    p.mesh.scale.setScalar(p.size0);
    p.mesh.rotation.set(-Math.PI / 2, 0, 0);
  }

  stars(x: number, y: number, z: number, opts: BurstOptions): void {
    const n = this.scaled(opts.count);
    for (let i = 0; i < n; i++) {
      const p = this.starPool.spawn();
      const a = (i / n) * TAU + this.rng.range(-0.25, 0.25);
      const sp = opts.speed * this.rng.range(0.5, 1);
      p.active = true;
      p.mesh.visible = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = Math.cos(a) * sp;
      p.vy = (opts.up ?? 2) * this.rng.range(0.5, 1.2);
      p.vz = Math.sin(a) * sp;
      p.life = p.maxLife = opts.life * this.rng.range(0.8, 1.1);
      p.size0 = opts.size * this.rng.range(0.7, 1.1);
      p.size1 = p.size0 * 0.1;
      p.gravity = opts.gravity ?? -9;
      p.opacity = 1;
      p.spin = this.rng.range(-6, 6);
      p.rot = this.rng.range(0, TAU);
      p.drag = 1.2;
      p.settleY = -999;
      p.mat.color.set(opts.color);
      p.mesh.scale.setScalar(p.size0);
    }
  }

  confettiBurst(x: number, y: number, z: number, colors: readonly string[], count: number): void {
    if (this.reducedMotion) return;
    const n = this.scaled(count);
    for (let i = 0; i < n; i++) {
      const p = this.confettiPool.spawn();
      const a = this.rng.range(0, TAU);
      const sp = this.rng.range(0.5, 4.5);
      p.active = true;
      p.mesh.visible = true;
      p.x = x + this.rng.range(-0.4, 0.4);
      p.y = y;
      p.z = z + this.rng.range(-0.4, 0.4);
      p.vx = Math.cos(a) * sp;
      p.vy = this.rng.range(4, 9);
      p.vz = Math.sin(a) * sp;
      p.life = p.maxLife = this.rng.range(1.6, 2.8);
      p.size0 = this.rng.range(0.13, 0.22);
      p.size1 = p.size0;
      p.gravity = -9.5;
      p.opacity = 1;
      p.spin = this.rng.range(-8, 8);
      p.rot = this.rng.range(0, TAU);
      p.drag = 0.7;
      p.settleY = 0.06;
      p.mat.color.set(colors[i % colors.length]);
      p.mesh.rotation.set(this.rng.range(0, TAU), this.rng.range(0, TAU), this.rng.range(0, TAU));
      p.mesh.scale.set(p.size0, p.size0, p.size0);
    }
  }

  /** Confetti raining over the arena for a match winner. */
  confettiRain(colors: readonly string[], count: number, radius: number): void {
    if (this.reducedMotion) return;
    const n = this.scaled(count);
    for (let i = 0; i < n; i++) {
      const p = this.confettiPool.spawn();
      const a = this.rng.range(0, TAU);
      const r = Math.sqrt(this.rng.next()) * radius;
      p.active = true;
      p.mesh.visible = true;
      p.x = Math.cos(a) * r;
      p.y = this.rng.range(7, 14);
      p.z = Math.sin(a) * r;
      p.vx = this.rng.range(-0.6, 0.6);
      p.vy = this.rng.range(-2.2, -0.8);
      p.vz = this.rng.range(-0.6, 0.6);
      p.life = p.maxLife = 5.5;
      p.size0 = this.rng.range(0.14, 0.26);
      p.size1 = p.size0;
      p.gravity = -1.2;
      p.opacity = 1;
      p.spin = this.rng.range(-7, 7);
      p.rot = this.rng.range(0, TAU);
      p.drag = 0.4;
      p.settleY = 0.05;
      p.mat.color.set(colors[i % colors.length]);
      p.mesh.rotation.set(this.rng.range(0, TAU), this.rng.range(0, TAU), this.rng.range(0, TAU));
      p.mesh.scale.setScalar(p.size0);
    }
  }

  /** Flour cloud: overlapping cream puffs plus a shock ring. */
  flourPuff(x: number, z: number): void {
    const n = this.scaled(18);
    for (let i = 0; i < n; i++) {
      const p = this.discs.spawn();
      const a = this.rng.range(0, TAU);
      const sp = this.rng.range(0.8, 3.4);
      p.active = true;
      p.mesh.visible = true;
      p.x = x + Math.cos(a) * this.rng.range(0, 1.2);
      p.y = 0.25 + this.rng.range(0, 0.5);
      p.z = z + Math.sin(a) * this.rng.range(0, 1.2);
      p.vx = Math.cos(a) * sp;
      p.vy = this.rng.range(0.6, 1.8);
      p.vz = Math.sin(a) * sp;
      p.life = p.maxLife = this.rng.range(0.5, 0.95);
      p.size0 = this.rng.range(0.35, 0.7);
      p.size1 = p.size0 * 2.1;
      p.gravity = -1.0;
      p.opacity = 0.85;
      p.spin = this.rng.range(-2, 2);
      p.rot = this.rng.range(0, TAU);
      p.drag = 2.6;
      p.settleY = -999;
      p.mat.color.set(i % 3 === 0 ? PALETTE.white : PALETTE.paper);
      p.mesh.scale.setScalar(p.size0);
    }
    this.ring(x, z, { color: PALETTE.paper, radius: 3.2, life: 0.4, opacity: 0.85 });
  }

  dashPuff(x: number, z: number, color: string): void {
    this.burstDiscs(x, 0.35, z, {
      count: 6,
      color,
      speed: 2.2,
      size: 0.22,
      life: 0.35,
      up: 0.5,
      grow: 0.4,
      spread: 0.3,
    });
  }

  dust(x: number, z: number, color: string = PALETTE.paper): void {
    this.burstDiscs(x, 0.3, z, {
      count: 10,
      color,
      speed: 3.2,
      size: 0.26,
      life: 0.45,
      up: 1.1,
      grow: 1.9,
      spread: 0.4,
    });
  }

  sparkle(x: number, z: number, color: string): void {
    this.burstDiscs(x, 0.8, z, {
      count: 8,
      color,
      speed: 1.6,
      size: 0.13,
      life: 0.55,
      up: 2.6,
      gravity: -4,
      grow: 0.2,
      spread: 0.35,
    });
    this.ring(x, z, { color, radius: 1.6, life: 0.35, opacity: 0.85 });
  }

  update(dt: number, camera: THREE.Camera): void {
    for (const pool of [this.discs, this.rings, this.starPool, this.confettiPool]) {
      for (const p of pool.particles) {
        if (!p.active) continue;
        p.life -= dt;
        if (p.life <= 0) {
          p.active = false;
          p.mesh.visible = false;
          continue;
        }
        const k = 1 - p.life / p.maxLife; // 0 → 1
        p.vy += p.gravity * dt;
        if (p.drag > 0) {
          const f = Math.exp(-p.drag * dt);
          p.vx *= f;
          p.vz *= f;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.settleY > -900 && p.y < p.settleY) {
          p.y = p.settleY;
          p.vy = 0;
          p.vx *= 0.6;
          p.vz *= 0.6;
          p.spin *= 0.5;
        }
        p.mesh.position.set(p.x, p.y, p.z);
        p.rot += p.spin * dt;
        const size = pool === this.rings ? lerp(p.size0, p.size1, easeOutCubic(clamp01(k))) : lerp(p.size0, p.size1, k);
        if (pool === this.confettiPool) {
          p.mesh.scale.set(size, size, size);
          p.mesh.rotation.x += p.spin * dt;
          p.mesh.rotation.y += p.spin * 0.7 * dt;
          p.mesh.rotation.z = p.rot;
        } else {
          p.mesh.scale.setScalar(size);
          if (p.billboard) {
            this.tmpQ.copy(camera.quaternion);
            this.tmpQ2.setFromAxisAngle(this.zv, p.rot);
            p.mesh.quaternion.copy(this.tmpQ).multiply(this.tmpQ2);
          }
        }
        // fade: full until 55% of life, then linear out
        const fade = k < 0.55 ? 1 : 1 - (k - 0.55) / 0.45;
        p.mat.opacity = p.opacity * fade;
      }
    }
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.root.removeFromParent();
  }
}

function makeStarGeometry(points = 5, outer = 1, inner = 0.45): THREE.ShapeGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}
