import * as THREE from 'three';
import { HamsterBallModel } from '../actors/hamster/model';
import { TAU } from '../core/math';
import { ROSTER } from '../core/roster';
import type { VisualQuality } from '../core/visual-quality';
import { sunflowerTexture } from '../rendering/canvas-textures';
import { disposeObject3D } from '../rendering/dispose';
import { createEnvironment, type EnvironmentRig } from '../rendering/environment';
import { flatMat } from '../rendering/materials';
import { PALETTE, shadeHex } from '../rendering/palette';
import { mergeStaticByQuadrant } from '../rendering/static-batch';
import { makeBasil, makeCup, makeJar, makeSunflower } from '../rendering/props';

/** Title backdrop: four hamster balls idling on a slowly swaying turntable. */
export class TitleScene {
  readonly scene = new THREE.Scene();
  private readonly env: EnvironmentRig;
  private readonly root = new THREE.Group();
  private readonly turntable = new THREE.Group();
  private readonly models: HamsterBallModel[] = [];
  private readonly modelRadius = 3.05;
  private time = 0;

  constructor(quality: VisualQuality) {
    this.env = createEnvironment(this.scene, quality);
    this.scene.add(this.root);

    // grass ground
    const groundGeo = new THREE.CircleGeometry(70, 32);
    groundGeo.rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(groundGeo, flatMat(PALETTE.grass));
    ground.position.y = -1.6;
    ground.receiveShadow = true;
    this.root.add(ground);

    // turntable
    this.root.add(this.turntable);
    const topTex = sunflowerTexture(PALETTE.sunflower, shadeHex(PALETTE.sunflower, 0.26), '#7B4B2A');
    const topGeo = new THREE.CircleGeometry(5.5, 36);
    topGeo.rotateX(-Math.PI / 2);
    const topMat = new THREE.MeshLambertMaterial({ map: topTex, flatShading: true });
    const top = new THREE.Mesh(topGeo, topMat);
    top.receiveShadow = true;
    this.turntable.add(top);
    const sideGeo = new THREE.CylinderGeometry(5.5, 5.65, 1.6, 30, 1, true);
    const side = new THREE.Mesh(sideGeo, flatMat(shadeHex(PALETTE.leaf, -0.2)));
    side.position.y = -0.8;
    this.turntable.add(side);
    const rimGeo = new THREE.TorusGeometry(5.48, 0.13, 6, 40);
    const rim = new THREE.Mesh(rimGeo, flatMat(shadeHex(PALETTE.leaf, 0.18)));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = -0.04;
    this.turntable.add(rim);

    // four hamster balls
    for (const profile of ROSTER) {
      const model = new HamsterBallModel(profile, quality);
      this.turntable.add(model.root);
      this.models.push(model);
    }

    // kitchen/garden props around the turntable
    const staticProps: THREE.Object3D[] = [];
    const place = (obj: THREE.Object3D, angle: number, radius: number, rotY = 0): void => {
      obj.position.set(Math.cos(angle) * radius, -1.6, Math.sin(angle) * radius);
      obj.rotation.y = rotY;
      this.root.add(obj);
      staticProps.push(obj);
    };
    place(makeJar(PALETTE.terracotta, PALETTE.ink, 1.5), 0.55, 11.4, 0.4);
    place(makeJar(PALETTE.leaf, PALETTE.wood, 1.3), 2.5, 11.9, 1.2);
    place(makeBasil(1.7), 3.9, 11.4, 0.6);
    place(makeCup(PALETTE.terracotta, 1.45), 5.3, 11.6, 2.2);
    place(makeSunflower(4.0), 1.5, 12.0, -Math.PI / 2 - 1.5);
    place(makeSunflower(3.4), 4.6, 12.2, -Math.PI / 2 - 4.6);
    mergeStaticByQuadrant(this.root, staticProps, 4, 'title-static');
  }

  update(dt: number, reducedMotion: boolean): void {
    this.time += dt;
    this.turntable.rotation.y = reducedMotion ? 0.35 : 0.35 + Math.sin(this.time * 0.32) * 0.5;
    for (let i = 0; i < this.models.length; i++) {
      const a = Math.PI / 4 + (i * TAU) / 4;
      const bob = reducedMotion ? 0 : Math.abs(Math.sin(this.time * 2.1 + i * 1.4)) * 0.08;
      this.models[i].update(dt, {
        x: Math.cos(a) * this.modelRadius,
        y: 0.55 + bob,
        z: Math.sin(a) * this.modelRadius,
        vx: 0,
        vy: 0,
        vz: 0,
        alive: true,
        supported: true,
        invulnerable: false,
        nearEdge: false,
      });
    }
  }

  dispose(): void {
    for (const m of this.models) m.dispose();
    disposeObject3D(this.root);
    this.env.dispose();
  }
}
