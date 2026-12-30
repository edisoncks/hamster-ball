import * as THREE from 'three';
import { BALL } from '../../core/config';
import { angleDelta, clamp, damp } from '../../core/math';
import type { BallProfile } from '../../core/roster';
import type { VisualQuality } from '../../core/visual-quality';
import { blobShadowTexture } from '../../rendering/canvas-textures';
import { basicMat, flatMat } from '../../rendering/materials';
import { PALETTE, mixHex, shadeHex } from '../../rendering/palette';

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

type Vec3 = [number, number, number];

const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const CAPSULE_OPACITY = 0.28;

interface HamsterColors {
  body: string;
  light: string;
  dark: string;
  cream: string;
  cheek: string;
  pink: string;
  nose: string;
  whisker: string;
  shellTint: string;
  seam: string;
}

function hamsterColors(profile: BallProfile): HamsterColors {
  return {
    body: profile.color,
    light: profile.colorLight,
    dark: profile.colorDark,
    cream: mixHex(profile.colorLight, PALETTE.paper, 0.5),
    cheek: mixHex(profile.colorLight, PALETTE.paper, 0.32),
    pink: mixHex(PALETTE.terracotta, PALETTE.paper, 0.45),
    nose: mixHex(PALETTE.terracotta, PALETTE.paper, 0.1),
    whisker: shadeHex(PALETTE.ink, 0.1),
    shellTint: mixHex(PALETTE.white, profile.color, 0.42),
    seam: mixHex(PALETTE.white, PALETTE.sky, 0.28),
  };
}

/**
 * Procedural hamster riding inside a transparent gacha capsule, built only from
 * flat-shaded primitives. The capsule (roster-tinted clear halves, clear snap seam
 * with lip rims and tabs, pole caps and a gloss highlight) rolls with the ball while the hamster counter-rotates
 * to stay upright, yaws toward its heading, leans into speed, runs its legs, blinks,
 * wiggles its ears and swaps faces (glossy bead eyes / wide eyes / X eyes).
 */
export class HamsterBallModel {
  readonly root = new THREE.Group();
  private readonly roller = new THREE.Group();
  private readonly hamster = new THREE.Group();
  private readonly bob = new THREE.Group();
  private readonly beadEyes = new THREE.Group();
  private readonly wideEyes = new THREE.Group();
  private readonly xEyes = new THREE.Group();
  private readonly mouthNormal = new THREE.Group();
  private readonly wideExtra = new THREE.Group();
  private readonly blinkEyes: { mesh: THREE.Mesh; baseScaleY: number }[] = [];

  private readonly earL: THREE.Group;
  private readonly earR: THREE.Group;
  private readonly earLBaseZ: number;
  private readonly earRBaseZ: number;
  private readonly armL: THREE.Group;
  private readonly armR: THREE.Group;
  private readonly footL: THREE.Group;
  private readonly footR: THREE.Group;
  private readonly tail: THREE.Mesh;

  private readonly ballMat: THREE.MeshLambertMaterial;
  private readonly seamMat: THREE.MeshLambertMaterial;
  private readonly glowMat: THREE.MeshBasicMaterial;
  private readonly shineMat: THREE.MeshBasicMaterial;
  private readonly blob: THREE.Mesh | null = null;
  private readonly blobMat: THREE.MeshBasicMaterial | null = null;
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly profileId: number;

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
    const c = hamsterColors(profile);
    this.profileId = profile.id;
    this.root.name = `ball-${profile.id}`;
    this.root.add(this.roller);
    this.roller.add(this.hamster);
    this.hamster.add(this.bob);
    this.bob.add(this.beadEyes, this.wideEyes, this.xEyes, this.mouthNormal, this.wideExtra);
    this.wideEyes.visible = false;
    this.xEyes.visible = false;
    this.wideExtra.visible = false;

    this.glowMat = basicMat(PALETTE.white, {});
    this.shineMat = basicMat(PALETTE.white, { transparent: true, opacity: 0.78, depthWrite: false });
    this.ownedMaterials.push(this.glowMat, this.shineMat);

    // --- gacha capsule shell ---------------------------------------------------
    // clear plastic halves tinted with the roster colour
    this.ballMat = new THREE.MeshLambertMaterial({
      color: c.shellTint,
      transparent: true,
      opacity: CAPSULE_OPACITY,
      depthWrite: false,
      flatShading: true,
    });
    this.seamMat = new THREE.MeshLambertMaterial({
      color: c.seam,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      flatShading: true,
    });
    this.ownedMaterials.push(this.ballMat, this.seamMat);
    const shellGeo = this.own(new THREE.SphereGeometry(R, 20, 12));
    const shell = new THREE.Mesh(shellGeo, this.ballMat);
    shell.renderOrder = 2;
    shell.castShadow = !quality.blobShadows;
    this.roller.add(shell);

    // clear snap seam where the two halves meet: centre band + two lip rims
    const band = new THREE.Mesh(this.own(new THREE.TorusGeometry(R + 0.002, 0.015, 6, 32)), this.seamMat);
    band.rotation.x = Math.PI / 2;
    band.renderOrder = 2.5;
    this.roller.add(band);
    const lipY = 0.032;
    const lipGeo = this.own(new THREE.TorusGeometry(Math.sqrt(R * R - lipY * lipY) + 0.003, 0.01, 5, 28));
    for (const side of [-1, 1]) {
      const lip = new THREE.Mesh(lipGeo, this.seamMat);
      lip.position.y = side * lipY;
      lip.rotation.x = Math.PI / 2;
      lip.renderOrder = 2.5;
      this.roller.add(lip);
    }

    // snap tabs on the seam, angled toward the back so the face stays clear
    const tabGeo = this.own(new THREE.SphereGeometry(0.045, 8, 6));
    for (const deg of [115, 245]) {
      const a = (deg * Math.PI) / 180;
      const tab = new THREE.Mesh(tabGeo, this.seamMat);
      tab.position.set(Math.sin(a) * (R + 0.02), 0, Math.cos(a) * (R + 0.02));
      tab.rotation.y = a;
      tab.scale.set(1.1, 0.8, 0.55);
      tab.renderOrder = 2.6;
      this.roller.add(tab);
    }

    // clear moulded pole caps
    const topCap = new THREE.Mesh(this.own(new THREE.SphereGeometry(0.052, 8, 6)), this.seamMat);
    topCap.position.set(0, R - 0.004, 0);
    topCap.scale.set(1, 0.48, 1);
    topCap.renderOrder = 2.6;
    this.roller.add(topCap);
    const bottomCap = new THREE.Mesh(this.own(new THREE.SphereGeometry(0.038, 8, 6)), this.seamMat);
    bottomCap.position.set(0, -(R - 0.004), 0);
    bottomCap.scale.set(1, 0.48, 1);
    bottomCap.renderOrder = 2.6;
    this.roller.add(bottomCap);

    // glossy plastic highlight (unlit oval laid tangent to the shell)
    const addShine = (dir: THREE.Vector3, geo: THREE.BufferGeometry, scale: Vec3): void => {
      const n = dir.clone().normalize();
      const tx = new THREE.Vector3().crossVectors(UP, n).normalize();
      const ty = new THREE.Vector3().crossVectors(n, tx).normalize();
      const m = new THREE.Mesh(geo, this.shineMat);
      m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(tx, ty, n));
      m.position.copy(n).multiplyScalar(R + 0.006);
      m.scale.set(...scale);
      m.renderOrder = 3;
      this.roller.add(m);
    };
    addShine(new THREE.Vector3(-0.44, 0.62, 0.65), this.own(new THREE.SphereGeometry(0.1, 12, 8)), [0.55, 1.25, 0.07]);

    // --- hamster (design A: round & polished) -------------------------------------
    // body + soft cream belly
    this.add(this.bob, this.own(new THREE.SphereGeometry(0.3, 14, 10)), c.body, [0, -0.09, -0.02], {
      scale: [1.06, 0.92, 0.98],
    });
    this.add(this.bob, this.own(new THREE.SphereGeometry(0.23, 12, 8)), c.cream, [0, -0.115, 0.16], {
      scale: [0.82, 0.92, 0.58],
    });
    // head + cheek pouches
    this.add(this.bob, this.own(new THREE.SphereGeometry(0.25, 14, 10)), c.body, [0, 0.155, 0.03], {
      scale: [1.08, 0.98, 0.96],
    });
    const cheekGeo = this.own(new THREE.SphereGeometry(0.12, 10, 7));
    for (const side of [-1, 1]) {
      this.add(this.bob, cheekGeo, c.cheek, [side * 0.165, 0.085, 0.145], { scale: [1.0, 0.95, 0.85] });
    }
    // cream muzzle + pink nose
    this.add(this.bob, this.own(new THREE.SphereGeometry(0.1, 10, 7)), c.cream, [0, 0.135, 0.245], {
      scale: [1.25, 0.8, 0.62],
    });
    this.add(this.bob, this.own(new THREE.SphereGeometry(0.037, 7, 5)), c.nose, [0, 0.185, 0.31], {
      scale: [1.25, 0.9, 0.85],
    });

    // round ears with pink inners, on pivots so they can wiggle
    const earGeo = this.own(new THREE.SphereGeometry(0.085, 10, 8));
    const earInnerGeo = this.own(new THREE.SphereGeometry(0.055, 8, 6));
    this.earL = new THREE.Group();
    this.earL.position.set(-0.175, 0.335, 0);
    this.earL.rotation.z = 0.32;
    this.add(this.earL, earGeo, c.dark, [0, 0.035, 0], { scale: [1, 1.08, 0.55] });
    this.add(this.earL, earInnerGeo, c.pink, [0, 0.03, 0.03], { scale: [1, 1.05, 0.4] });
    this.bob.add(this.earL);
    this.earR = new THREE.Group();
    this.earR.position.set(0.175, 0.335, 0);
    this.earR.rotation.z = -0.32;
    this.add(this.earR, earGeo, c.dark, [0, 0.035, 0], { scale: [1, 1.08, 0.55] });
    this.add(this.earR, earInnerGeo, c.pink, [0, 0.03, 0.03], { scale: [1, 1.05, 0.4] });
    this.bob.add(this.earR);
    this.earLBaseZ = this.earL.rotation.z;
    this.earRBaseZ = this.earR.rotation.z;

    // head tuft
    const tuftGeo = this.own(new THREE.ConeGeometry(0.035, 0.09, 5));
    this.add(this.bob, tuftGeo, c.body, [0, 0.415, 0.03], { rot: [-0.1, 0, 0] });
    this.add(this.bob, tuftGeo, c.body, [-0.05, 0.4, 0.0], { rot: [0, 0, 0.35] });
    this.add(this.bob, tuftGeo, c.body, [0.05, 0.4, 0.01], { rot: [0, 0, -0.35] });

    // whiskers (two per side)
    const whiskerGeo = this.own(new THREE.BoxGeometry(0.16, 0.012, 0.012));
    for (const side of [-1, 1]) {
      this.add(this.bob, whiskerGeo, c.whisker, [side * 0.255, 0.155, 0.21], {
        rot: [0, side * 0.42, side * 0.1],
      });
      this.add(this.bob, whiskerGeo, c.whisker, [side * 0.25, 0.105, 0.215], {
        rot: [0, side * 0.42, -side * 0.12],
      });
    }

    // glossy bead eyes with white catchlights (they flatten briefly to blink)
    const eyeGeo = this.own(new THREE.SphereGeometry(0.052, 10, 8));
    const glintGeo = this.own(new THREE.SphereGeometry(0.052 * 0.3, 6, 4));
    for (const side of [-1, 1]) {
      const eye = this.add(this.beadEyes, eyeGeo, PALETTE.ink, [side * 0.112, 0.225, 0.228], {
        scale: [0.95, 1.1, 0.7],
      });
      const glint = new THREE.Mesh(glintGeo, this.glowMat);
      glint.position.set(side * 0.112 - 0.0146, 0.225 + 0.0198, 0.254);
      this.beadEyes.add(glint);
      this.blinkEyes.push({ mesh: eye, baseScaleY: 1.1 });
    }

    // wide eyes for the near-edge panicked face
    const whiteGeo = this.own(new THREE.SphereGeometry(0.075, 8, 6));
    const pupilGeo = this.own(new THREE.SphereGeometry(0.036, 7, 5));
    for (const side of [-1, 1]) {
      this.add(this.wideEyes, whiteGeo, PALETTE.white, [side * 0.112, 0.23, 0.245], { scale: [1, 1.12, 0.55] });
      this.add(this.wideEyes, pupilGeo, PALETTE.ink, [side * 0.112, 0.224, 0.273], { scale: [1, 1, 0.7] });
    }

    // X eyes for the KO beat
    const xGeo = this.own(new THREE.BoxGeometry(0.12, 0.026, 0.026));
    for (const side of [-1, 1]) {
      for (const tilt of [-1, 1]) {
        this.add(this.xEyes, xGeo, PALETTE.ink, [side * 0.112, 0.228, 0.25], { rot: [0, 0, (Math.PI / 4) * tilt] });
      }
    }

    // buck teeth (normal) + open "o" mouth (wide)
    const toothGeo = this.own(new THREE.BoxGeometry(0.036, 0.052, 0.02));
    for (const side of [-1, 1]) {
      this.add(this.mouthNormal, toothGeo, PALETTE.paper, [side * 0.019, 0.123, 0.3]);
    }
    this.add(this.wideExtra, this.own(new THREE.SphereGeometry(0.03, 7, 5)), PALETTE.ink, [0, 0.088, 0.299], {
      scale: [1, 1.2, 0.5],
    });

    // stubby arms on shoulder pivots
    const armGeo = this.own(new THREE.CapsuleGeometry(0.05, 0.07, 3, 6));
    this.armL = new THREE.Group();
    this.armL.position.set(-0.235, -0.03, 0.11);
    this.add(this.armL, armGeo, c.light, [0, -0.06, 0.02], { rot: [-0.5, 0, 0.12] });
    this.bob.add(this.armL);
    this.armR = new THREE.Group();
    this.armR.position.set(0.235, -0.03, 0.11);
    this.add(this.armR, armGeo, c.light, [0, -0.06, 0.02], { rot: [-0.5, 0, -0.12] });
    this.bob.add(this.armR);

    // cream feet on hip pivots
    const footGeo = this.own(new THREE.SphereGeometry(0.068, 9, 6));
    this.footL = new THREE.Group();
    this.footL.position.set(-0.12, -0.325, 0.01);
    this.add(this.footL, footGeo, c.cream, [0, -0.06, 0.075], { scale: [0.8, 0.55, 1.18] });
    this.bob.add(this.footL);
    this.footR = new THREE.Group();
    this.footR.position.set(0.12, -0.325, 0.01);
    this.add(this.footR, footGeo, c.cream, [0, -0.06, 0.075], { scale: [0.8, 0.55, 1.18] });
    this.bob.add(this.footR);

    // round tail puff
    this.tail = this.add(this.bob, this.own(new THREE.SphereGeometry(0.07, 8, 6)), c.cream, [0, -0.22, -0.3], {
      scale: [0.9, 0.9, 1],
    });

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

  private add(
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    color: string,
    pos: Vec3,
    opts: { rot?: Vec3; scale?: Vec3 } = {},
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geo, flatMat(color));
    mesh.position.set(...pos);
    if (opts.rot) mesh.rotation.set(...opts.rot);
    if (opts.scale) mesh.scale.set(...opts.scale);
    parent.add(mesh);
    return mesh;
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

    // run cycle + idle motion
    const moving = speed > 0.3 && s.supported;
    this.runPhase += dt * (4 + speed * 2.6);
    const swing = moving ? Math.sin(this.runPhase) : 0;
    this.footL.rotation.x = swing * 0.95;
    this.footR.rotation.x = -swing * 0.95;
    this.armL.rotation.x = -swing * 0.75;
    this.armR.rotation.x = swing * 0.75;
    const earWiggle = moving ? Math.sin(this.runPhase * 2 + 0.6) * 0.07 : Math.sin(this.time * 1.9) * 0.03;
    this.earL.rotation.z = this.earLBaseZ + earWiggle;
    this.earR.rotation.z = this.earRBaseZ - (moving ? earWiggle : Math.sin(this.time * 1.9 + 0.4) * 0.03);
    this.tail.rotation.z = Math.sin(this.time * (moving ? 9 : 2.4)) * 0.18;
    this.bob.position.y = moving ? Math.abs(Math.sin(this.runPhase)) * 0.028 : Math.sin(this.time * 2.2) * 0.008;

    // faces
    const face: FaceState = showX ? 'x' : s.nearEdge ? 'wide' : 'normal';
    this.beadEyes.visible = face === 'normal';
    this.wideEyes.visible = face === 'wide';
    this.xEyes.visible = face === 'x';
    this.mouthNormal.visible = face !== 'wide';
    this.wideExtra.visible = face === 'wide';

    // occasional blink on the bead eyes
    const blinkT = (this.time + this.profileId * 0.9) % 3.8;
    const blink = face === 'normal' && blinkT < 0.13 ? 0.12 : 1;
    for (const eye of this.blinkEyes) eye.mesh.scale.y = eye.baseScaleY * blink;

    // squash & stretch: impact pulse + KO pop
    this.squash = damp(this.squash, 0, 9, dt);
    const koProgress = showX ? 1 - this.koFlash / 0.45 : 0;
    const pop = showX ? Math.sin(clamp(koProgress, 0, 1) * Math.PI) * 0.26 : 0;
    const sy = Math.max(0.4, 1 - this.squash * 0.2 + pop);
    const sxz = 1 + this.squash * 0.14 - pop * 0.45;
    this.root.scale.set(sxz, sy, sxz);

    // invulnerability blink
    const blinking = s.invulnerable && Math.floor(this.time * 12) % 2 === 0;
    this.hamster.visible = !blinking;
    this.ballMat.opacity = s.invulnerable ? (blinking ? 0.08 : 0.34) : CAPSULE_OPACITY;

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
