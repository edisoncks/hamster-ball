import * as THREE from 'three';
import { FIXED_HZ } from '../../core/config';
import { clamp01, easeInOutCubic, lerp, TAU } from '../../core/math';
import type { VisualQuality } from '../../core/visual-quality';
import { woodPlankTexture } from '../../rendering/canvas-textures';
import { disposeObject3D } from '../../rendering/dispose';
import { basicMat, flatMat } from '../../rendering/materials';
import { PALETTE, shadeHex } from '../../rendering/palette';
import { mergeStaticByQuadrant } from '../../rendering/static-batch';
import { makeBasil, makeCup, makeEgg, makeJar, makePlates, makeSpoon } from '../../rendering/props';
import type { StageVisual } from '../stage';
import { PP, ZONE_CENTERS } from './config';
import type { PantryPressHazards } from './hazards';

interface ZoneVis {
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  shadow: THREE.Mesh;
  shadowMat: THREE.MeshBasicMaterial;
  pin: THREE.Group;
}

export function createPantryPressVisual(
  scene: THREE.Scene,
  quality: VisualQuality,
  hazards: PantryPressHazards,
): StageVisual {
  const root = new THREE.Group();
  root.name = 'stage-pantry-press';
  scene.add(root);

  // --- ground under the table ---------------------------------------------
  const groundGeo = new THREE.CircleGeometry(90, 32);
  groundGeo.rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(groundGeo, flatMat(shadeHex(PALETTE.paper, -0.06)));
  ground.position.y = -2.4;
  ground.receiveShadow = true;
  root.add(ground);

  // --- chopping-block table -------------------------------------------------
  const topTex = woodPlankTexture(PALETTE.wood, shadeHex(PALETTE.wood, 0.16));
  const topGeo = new THREE.CircleGeometry(PP.radius, 40);
  topGeo.rotateX(-Math.PI / 2);
  const topMat = new THREE.MeshLambertMaterial({ map: topTex, flatShading: true });
  const top = new THREE.Mesh(topGeo, topMat);
  top.receiveShadow = true;
  root.add(top);

  const sideGeo = new THREE.CylinderGeometry(PP.radius, PP.radius * 1.025, 2.2, 32, 1, true);
  const side = new THREE.Mesh(sideGeo, flatMat(shadeHex(PALETTE.wood, -0.24)));
  side.position.y = -1.1;
  side.receiveShadow = true;
  root.add(side);

  const rimGeo = new THREE.TorusGeometry(PP.radius - 0.04, 0.13, 6, 44);
  const rim = new THREE.Mesh(rimGeo, flatMat(shadeHex(PALETTE.wood, -0.34)));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = -0.05;
  root.add(rim);

  const footGeo = new THREE.CylinderGeometry(PP.radius * 1.035, PP.radius * 1.035, 0.35, 32);
  const foot = new THREE.Mesh(footGeo, flatMat(shadeHex(PALETTE.wood, -0.36)));
  foot.position.y = -2.25;
  root.add(foot);

  // --- crush zone furniture --------------------------------------------------
  const baseGeo = new THREE.RingGeometry(PP.zoneRadius - 0.14, PP.zoneRadius, 40);
  baseGeo.rotateX(-Math.PI / 2);
  const baseMat = basicMat(PALETTE.hazard, { transparent: true, opacity: 0.42, depthWrite: false });
  const ringGeo = new THREE.RingGeometry(PP.zoneRadius - 0.34, PP.zoneRadius + 0.08, 44);
  ringGeo.rotateX(-Math.PI / 2);
  const shadowGeo = new THREE.CircleGeometry(PP.zoneRadius * 0.9, 26);
  shadowGeo.rotateX(-Math.PI / 2);

  const pinBodyGeo = new THREE.CylinderGeometry(PP.pinRadius, PP.pinRadius, PP.pinLength, 12);
  pinBodyGeo.rotateZ(Math.PI / 2);
  const pinBandGeo = new THREE.CylinderGeometry(PP.pinRadius + 0.04, PP.pinRadius + 0.04, 0.35, 12);
  pinBandGeo.rotateZ(Math.PI / 2);
  const pinNeckGeo = new THREE.CylinderGeometry(0.34, 0.42, 0.5, 8);
  pinNeckGeo.rotateZ(Math.PI / 2);
  const pinHandlegeo = new THREE.CylinderGeometry(0.27, 0.27, 1.5, 8);
  pinHandlegeo.rotateZ(Math.PI / 2);
  const pinKnobGeo = new THREE.SphereGeometry(0.33, 8, 6);
  const pinBodyMat = flatMat(shadeHex(PALETTE.wood, 0.28));
  const pinBandMat = flatMat(PALETTE.terracotta);
  const pinHandleMat = flatMat(shadeHex(PALETTE.terracotta, -0.15));

  const zones: ZoneVis[] = ZONE_CENTERS.map((c, i) => {
    const base = new THREE.Mesh(baseGeo, baseMat);
    base.position.set(c.x, 0.03, c.z);
    root.add(base);

    const ringMat = basicMat(PALETTE.hazard, { transparent: true, opacity: 0, depthWrite: false });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(c.x, 0.05, c.z);
    root.add(ring);

    const shadowMat = basicMat(PALETTE.ink, { transparent: true, opacity: 0, depthWrite: false });
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.set(c.x, 0.04, c.z);
    root.add(shadow);

    const pin = new THREE.Group();
    const body = new THREE.Mesh(pinBodyGeo, pinBodyMat);
    body.castShadow = true;
    pin.add(body);
    for (const sx of [-1, 1]) {
      const band = new THREE.Mesh(pinBandGeo, pinBandMat);
      band.position.x = sx * (PP.pinLength * 0.5 - 0.45);
      pin.add(band);
      const neck = new THREE.Mesh(pinNeckGeo, pinHandleMat);
      neck.position.x = sx * (PP.pinLength * 0.5 + 0.22);
      pin.add(neck);
      const handle = new THREE.Mesh(pinHandlegeo, pinHandleMat);
      handle.position.x = sx * (PP.pinLength * 0.5 + 1.1);
      pin.add(handle);
      const knob = new THREE.Mesh(pinKnobGeo, pinHandleMat);
      knob.position.x = sx * (PP.pinLength * 0.5 + 1.9);
      pin.add(knob);
      handle.castShadow = true;
      knob.castShadow = true;
    }
    pin.position.set(c.x, 12, c.z);
    pin.rotation.y = i * 1.1 + 0.35;
    pin.visible = false;
    root.add(pin);

    return { ring, ringMat, shadow, shadowMat, pin };
  });

  // --- oversized kitchen props beyond the rim --------------------------------
  const dens = quality.propDensity;
  const staticSources: THREE.Object3D[] = [];
  const place = (obj: THREE.Object3D, angle: number, radius: number, rotY = 0, y = -2.4, s = 1): void => {
    obj.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    obj.rotation.y = rotY;
    if (s !== 1) obj.scale.multiplyScalar(s);
    root.add(obj);
    staticSources.push(obj);
  };
  root.updateMatrixWorld(true);

  const jarA = makeJar(PALETTE.terracotta, PALETTE.ink, 2.3);
  place(jarA, 0.35, 19.2, 0.4);
  const jarB = makeJar(PALETTE.sunflower, PALETTE.terracotta, 2.0);
  place(jarB, 2.55, 19.6, 1.2);
  const cup = makeCup(PALETTE.terracotta, 2.1);
  place(cup, 3.85, 18.6, 2.4);
  const basil = makeBasil(2.4);
  place(basil, 5.35, 18.9, 0.9);
  const spoon = makeSpoon(shadeHex(PALETTE.wood, 0.22), 8, 1.55);
  place(spoon, 1.35, 19.6, 0.8, -2.15);
  if (dens >= 0.9) {
    const plates = makePlates(4, PALETTE.paper, 1.9);
    place(plates, 4.6, 20.6, 0);
    const egg1 = makeEgg(PALETTE.paper, 0.95);
    place(egg1, 4.15, 18.2, 0, -2.4);
    const egg2 = makeEgg(PALETTE.paper, 0.85);
    place(egg2, 4.42, 17.9, 0, -2.4);
  }
  if (dens >= 0.5) {
    const jarC = makeJar(PALETTE.leaf, PALETTE.wood, 1.6);
    place(jarC, 5.9, 20.8, 2.2);
  }
  mergeStaticByQuadrant(root, staticSources, 4, 'pantry-static');

  // --- animation ----------------------------------------------------------------
  const update = (_dt: number, t: number): void => {
    const tickF = t * FIXED_HZ;
    const cycle = Math.floor(tickF / PP.cycleTicks);
    const local = tickF - cycle * PP.cycleTicks;
    const activeZone = hazards.zoneForCycle(cycle);

    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      if (i !== activeZone) {
        z.pin.visible = false;
        z.ringMat.opacity = 0;
        z.shadowMat.opacity = 0;
        continue;
      }
      z.pin.visible = true;
      if (local < PP.warnTicks) {
        const p = clamp01(local / PP.warnTicks);
        const pulse = 0.5 + 0.5 * Math.sin(t * 24);
        z.ringMat.opacity = 0.45 + 0.4 * pulse;
        const s = 1 + 0.045 * pulse;
        z.ring.scale.set(s, 1, s);
        z.shadowMat.opacity = 0.12 + 0.3 * p;
        const ss = 0.3 + 0.7 * p;
        z.shadow.scale.set(ss, 1, ss);
        z.pin.position.y = 8.4 + Math.sin(t * 36) * 0.05 + (1 - p) * 0.7;
      } else if (local < PP.hitTick) {
        const p = clamp01((local - PP.warnTicks) / PP.slamTicks);
        z.pin.position.y = lerp(PP.pinTopY, PP.pinBottomY, p * p);
        z.ringMat.opacity = 0.95;
        z.ring.scale.set(1, 1, 1);
        z.shadowMat.opacity = 0.45;
        z.shadow.scale.set(1, 1, 1);
      } else if (local < PP.settleTick) {
        const p = clamp01((local - PP.hitTick) / PP.liftTicks);
        z.pin.position.y = lerp(PP.pinBottomY, 8.6, easeInOutCubic(p));
        z.ringMat.opacity = 0.95 * (1 - p);
        z.shadowMat.opacity = 0.45 * (1 - p);
        const ss = 1 - 0.6 * p;
        z.shadow.scale.set(ss, 1, ss);
      } else {
        z.pin.visible = false;
        z.ringMat.opacity = 0;
        z.shadowMat.opacity = 0;
      }
    }
  };

  return {
    update,
    dispose(): void {
      disposeObject3D(root);
      baseMat.dispose();
      void TAU;
    },
  };
}
