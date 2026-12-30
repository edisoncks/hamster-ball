import * as THREE from 'three';
import { BALL } from '../../core/config';
import { angleDelta, clamp, damp } from '../../core/math';
import type { BallProfile } from '../../core/roster';
import type { VisualQuality } from '../../core/visual-quality';
import { blobShadowTexture } from '../../rendering/canvas-textures';
import { basicMat, flatMat } from '../../rendering/materials';
import { PALETTE, shadeHex } from '../../rendering/palette';

export type FaceState = 'normal' | 'wide' | 'x';

/** Per-frame state the model needs from the sim/render interpolation. */
export interface BallVisualState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  alive: boolean;
  supported: boolean;
  invulnerable: boolean;
  nearEdge: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);

/**
 * Procedural hamster + rolling ball built only from flat-shaded primitives.
 * The ball sphere and bands roll; the hamster inside counter-rotates to stay
 * upright, yaws toward its heading, leans into speed, runs its legs and swaps
 * faces (bead eyes / wide eyes / X eyes).
 */
export class HamsterBallModel {
  readonly root = new THREE.Group();
  private readonly roller = new THREE.Group();
  private readonly hamster = new THREE.Group();
  private readonly bob = new THREE.Group();
  private readonly bodyMesh: THREE.Mesh;
  private readonly headMesh: THREE.Mesh;

  private readonly beadEyes = new THREE.Group();
  private readonly wideEyes = new THREE.Group();
  private readonly xEyes = new THREE.Group();
  private readonly armL: THREE.Mesh;
  private readonly armR: THREE.Mesh;
  private readonly footL: THREE.Mesh;
  private readonly footR: THREE.Mesh;

  private readonly ballMat: THREE.MeshLambertMaterial;
  private readonly blob: THREE.Mesh | null = null;
  private readonly blobMat: THREE.MeshBasicMaterial | null = null;
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];

  private squash = 0;
  private koFlash = 0;
  private facingYaw = 0;
  private runPhase = 0;
  private leanX = 0;
  private time = 0;

  private readonly tmpAxis = new THREE.Vector3();
  private readonly tmpQ1 = new THREE.Quaternion();
  private readonly tmpQ2 = new THREE.Quaternion();
  private readonly tmpQ3 = new THREE.Quaternion();
  private readonly tmpQ4 = new THREE.Quaternion();

  constructor(profile: BallProfile, quality: VisualQuality) {
    const R = BALL.radius;
    this.root.name = `ball-${profile.id}`;
    this.root.add(this.roller);
    this.roller.add(this.hamster);

    // --- outer ball -------------------------------------------------------
    const sphereGeo = this.own(new THREE.SphereGeometry(R, 16, 10));
    this.ballMat = new THREE.MeshLambertMaterial({
      color: profile.colorLight,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      flatShading: true,
    });
    this.ownedMaterials.push(this.ballMat);
    const sphere = new THREE.Mesh(sphereGeo, this.ballMat);
    sphere.renderOrder = 2;
    sphere.castShadow = !quality.blobShadows;
    this.roller.add(sphere);

    // equator band (horizontal) + meridian band for readable rolling
    const bandGeo = this.own(new THREE.TorusGeometry(R + 0.008, 0.05, 6, 24));
    const equator = new THREE.Mesh(bandGeo, flatMat(profile.color));
    equator.rotation.x = Math.PI / 2;
    equator.castShadow = !quality.blobShadows;
    this.roller.add(equator);

    const meridianGeo = this.own(new THREE.TorusGeometry(R + 0.004, 0.032, 5, 22));
    const meridian = new THREE.Mesh(meridianGeo, flatMat(profile.colorDark));
    meridian.castShadow = false;
    this.roller.add(meridian);
    const meridian2 = new THREE.Mesh(meridianGeo, flatMat(profile.colorDark));
    meridian2.rotation.y = Math.PI / 2;
    this.roller.add(meridian2);

    // cap stud on top of the band so rolling reads at a glance
    const studGeo = this.own(new THREE.SphereGeometry(0.07, 6, 5));
    const stud = new THREE.Mesh(studGeo, flatMat(profile.colorDark));
    stud.position.set(0, R - 0.005, 0);
    this.roller.add(stud);

    // --- hamster ----------------------------------------------------------
    this.hamster.add(this.bob);
    const bodyColor = profile.color;
    const darkColor = profile.colorDark;
    const lightColor = profile.colorLight;

    const bodyGeo = this.own(new THREE.SphereGeometry(0.33, 10, 8));
    this.bodyMesh = new THREE.Mesh(bodyGeo, flatMat(bodyColor));
    this.bodyMesh.scale.set(1.05, 0.86, 0.95);
    this.bodyMesh.position.y = -0.07;
    this.bodyMesh.castShadow = false;
    this.bob.add(this.bodyMesh);

    const bellyGeo = this.own(new THREE.SphereGeometry(0.25, 8, 6));
    const belly = new THREE.Mesh(bellyGeo, flatMat(lightColor));
    belly.scale.set(0.86, 0.9, 0.6);
    belly.position.set(0, -0.08, 0.17);
    this.bob.add(belly);

    const headGeo = this.own(new THREE.SphereGeometry(0.23, 10, 8));
    this.headMesh = new THREE.Mesh(headGeo, flatMat(bodyColor));
    this.headMesh.position.set(0, 0.18, 0.06);
    this.bob.add(this.headMesh);

    const earGeo = this.own(new THREE.ConeGeometry(0.085, 0.17, 6));
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(earGeo, flatMat(darkColor));
      ear.position.set(side * 0.145, 0.38, 0.02);
      ear.rotation.z = -side * 0.28;
      this.bob.add(ear);
    }

    const cheekGeo = this.own(new THREE.SphereGeometry(0.088, 7, 5));
    for (const side of [-1, 1]) {
      const cheek = new THREE.Mesh(cheekGeo, flatMat(PALETTE.paper));
      cheek.position.set(side * 0.16, 0.115, 0.17);
      cheek.scale.set(1, 0.9, 0.8);
      this.bob.add(cheek);
    }

    const noseGeo = this.own(new THREE.SphereGeometry(0.038, 6, 5));
    const nose = new THREE.Mesh(noseGeo, flatMat(shadeHex(PALETTE.terracotta, 0.2)));
    nose.position.set(0, 0.18, 0.285);
    this.bob.add(nose);

    // faces (shape swaps)
    const beadGeo = this.own(new THREE.SphereGeometry(0.032, 6, 5));
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(beadGeo, flatMat(PALETTE.ink));
      eye.position.set(side * 0.085, 0.245, 0.235);
      this.beadEyes.add(eye);
    }
    const whiteGeo = this.own(new THREE.SphereGeometry(0.062, 7, 5));
    const pupilGeo = this.own(new THREE.SphereGeometry(0.028, 6, 5));
    for (const side of [-1, 1]) {
      const white = new THREE.Mesh(whiteGeo, flatMat(PALETTE.white));
      white.position.set(side * 0.09, 0.25, 0.215);
      white.scale.set(1, 1.1, 0.6);
      this.wideEyes.add(white);
      const pupil = new THREE.Mesh(pupilGeo, flatMat(PALETTE.ink));
      pupil.position.set(side * 0.09, 0.245, 0.262);
      this.wideEyes.add(pupil);
    }
    const xGeo = this.own(new THREE.BoxGeometry(0.105, 0.024, 0.024));
    for (const side of [-1, 1]) {
      for (const tilt of [-1, 1]) {
        const bar = new THREE.Mesh(xGeo, flatMat(PALETTE.ink));
        bar.position.set(side * 0.088, 0.245, 0.25);
        bar.rotation.z = (Math.PI / 4) * tilt;
        this.xEyes.add(bar);
      }
    }
    this.bob.add(this.beadEyes, this.wideEyes, this.xEyes);
    this.wideEyes.visible = false;
    this.xEyes.visible = false;

    // stubby limbs
    const armGeo = this.own(new THREE.CapsuleGeometry(0.058, 0.13, 3, 6));
    this.armL = new THREE.Mesh(armGeo, flatMat(lightColor));
    this.armL.position.set(-0.27, -0.02, 0.16);
    this.armR = new THREE.Mesh(armGeo, flatMat(lightColor));
    this.armR.position.set(0.27, -0.02, 0.16);
    this.bob.add(this.armL, this.armR);

    const footGeo = this.own(new THREE.CapsuleGeometry(0.07, 0.12, 3, 6));
    this.footL = new THREE.Mesh(footGeo, flatMat(darkColor));
    this.footL.position.set(-0.14, -0.36, 0.04);
    this.footR = new THREE.Mesh(footGeo, flatMat(darkColor));
    this.footR.position.set(0.14, -0.36, 0.04);
    this.bob.add(this.footL, this.footR);

    const tailGeo = this.own(new THREE.SphereGeometry(0.07, 6, 5));
    const tail = new THREE.Mesh(tailGeo, flatMat(darkColor));
    tail.position.set(0, -0.14, -0.3);
    this.bob.add(tail);

    // --- low quality blob shadow -------------------------------------------
    if (quality.blobShadows) {
      const blobGeo = this.own(new THREE.PlaneGeometry(1.55, 1.55));
      const blobTex = blobShadowTexture();
      this.ownedMaterials.push(blobTex as unknown as THREE.Material);
      this.blobMat = basicMat(PALETTE.white, {
        map: blobTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.9,
      });
      this.ownedMaterials.push(this.blobMat);
      this.blob = new THREE.Mesh(blobGeo, this.blobMat);
      this.blob.rotation.x = -Math.PI / 2;
      this.blob.renderOrder = 1;
      this.root.add(this.blob);
    }
  }

  private own<T extends THREE.BufferGeometry>(geo: T): T {
    this.ownedGeometries.push(geo);
    return geo;
  }

  /** Trigger a squash-and-stretch pulse from an impact (0..1). */
  pulseImpact(strength: number): void {
    this.squash = Math.max(this.squash, clamp(strength, 0.2, 1));
  }

  /** Keep the model visible for a beat with X eyes and a pop. */
  flashKO(): void {
    this.koFlash = 0.45;
  }

  /** Snap the visual roll orientation (used when the model is recycled). */
  resetFacing(yaw: number): void {
    this.facingYaw = yaw;
    this.leanX = 0;
    this.squash = 0;
    this.koFlash = 0;
  }

  update(dt: number, s: BallVisualState): void {
    this.time += dt;
    const speed = Math.hypot(s.vx, s.vz);
    this.root.position.set(s.x, s.y, s.z);

    if (this.koFlash > 0) this.koFlash = Math.max(0, this.koFlash - dt);
    const showX = this.koFlash > 0;
    const visible = s.alive || showX;
    this.root.visible = visible;
    if (!visible) return;

    // rolling: omega = |v| / R about the axis perpendicular to motion
    if (speed > 0.05 && (s.supported || !s.alive)) {
      this.tmpAxis.set(s.vz / speed, 0, -s.vx / speed);
      this.roller.rotateOnWorldAxis(this.tmpAxis, (speed / BALL.radius) * dt);
    }

    // facing yaw follows heading
    if (speed > 0.4) {
      const targetYaw = Math.atan2(s.vx, s.vz);
      this.facingYaw += angleDelta(this.facingYaw, targetYaw) * (1 - Math.exp(-10 * dt));
    }

    // lean into motion
    const leanTarget = clamp(speed / BALL.topSpeed, 0, 1.35) * 0.34;
    this.leanX = damp(this.leanX, leanTarget, 8, dt);

    // hamster stays upright: world orientation = yaw * lean; local = roller⁻¹ * world
    this.tmpQ1.setFromAxisAngle(UP, this.facingYaw);
    this.tmpQ2.setFromAxisAngle(RIGHT, this.leanX);
    this.tmpQ3.copy(this.tmpQ1).multiply(this.tmpQ2);
    this.tmpQ4.copy(this.roller.quaternion).invert();
    this.hamster.quaternion.copy(this.tmpQ4).multiply(this.tmpQ3);

    // run cycle
    const moving = speed > 0.3 && s.supported;
    this.runPhase += dt * (4 + speed * 2.6);
    const swing = moving ? Math.sin(this.runPhase) : 0;
    this.footL.rotation.x = swing * 0.95;
    this.footR.rotation.x = -swing * 0.95;
    this.armL.rotation.x = -swing * 0.75;
    this.armR.rotation.x = swing * 0.75;
    this.bob.position.y = moving ? Math.abs(Math.sin(this.runPhase)) * 0.028 : Math.sin(this.time * 2.2) * 0.008;

    // faces
    const face: FaceState = showX ? 'x' : s.nearEdge ? 'wide' : 'normal';
    this.beadEyes.visible = face === 'normal';
    this.wideEyes.visible = face === 'wide';
    this.xEyes.visible = face === 'x';

    // squash & stretch: impact pulse + KO pop
    this.squash = damp(this.squash, 0, 9, dt);
    const koProgress = showX ? 1 - this.koFlash / 0.45 : 0;
    const pop = showX ? Math.sin(clamp(koProgress, 0, 1) * Math.PI) * 0.26 : 0;
    const sy = Math.max(0.4, 1 - this.squash * 0.2 + pop);
    const sxz = 1 + this.squash * 0.14 - pop * 0.45;
    this.root.scale.set(sxz, sy, sxz);

    // invulnerability blink
    const blink = s.invulnerable && Math.floor(this.time * 12) % 2 === 0;
    this.hamster.visible = !blink;
    this.ballMat.opacity = s.invulnerable ? (blink ? 0.1 : 0.36) : 0.28;

    if (this.blob) {
      this.blob.visible = s.supported && s.alive;
      this.blob.position.y = -s.y + 0.035;
    }
  }

  dispose(): void {
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    this.root.removeFromParent();
  }
}
