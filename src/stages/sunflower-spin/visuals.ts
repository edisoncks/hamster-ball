import * as THREE from 'three';
import { TAU } from '../../core/math';
import type { VisualQuality } from '../../core/visual-quality';
import { sunflowerTexture } from '../../rendering/canvas-textures';
import { disposeObject3D } from '../../rendering/dispose';
import { basicMat, flatMat } from '../../rendering/materials';
import { PALETTE, shadeHex } from '../../rendering/palette';
import { mergeStaticByQuadrant } from '../../rendering/static-batch';
import { makeBush, makeSunflower, makeWateringCan } from '../../rendering/props';
import type { StageVisual } from '../stage';
import { SPAWN_POINTS, SS } from './config';

export function createSunflowerSpinVisual(scene: THREE.Scene, quality: VisualQuality): StageVisual {
  const root = new THREE.Group();
  root.name = 'stage-sunflower-spin';
  scene.add(root);

  // --- garden ground ----------------------------------------------------------
  const groundGeo = new THREE.CircleGeometry(95, 36);
  groundGeo.rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(groundGeo, flatMat(PALETTE.grass));
  ground.position.y = -2.0;
  ground.receiveShadow = true;
  root.add(ground);

  // little spawn pads so the starting spots read on the floor
  const padGeo = new THREE.RingGeometry(0.62, 0.78, 18);
  padGeo.rotateX(-Math.PI / 2);
  const padMat = basicMat(PALETTE.paper, { transparent: true, opacity: 0.75 });
  for (const p of SPAWN_POINTS) {
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.set(p.x, 0.02, p.z);
    root.add(pad);
  }

  // --- rotating turntable -------------------------------------------------------
  const floorGroup = new THREE.Group();
  root.add(floorGroup);

  const topTex = sunflowerTexture(PALETTE.sunflower, shadeHex(PALETTE.sunflower, 0.28), '#7B4B2A');
  const topGeo = new THREE.CircleGeometry(SS.radius, 44);
  topGeo.rotateX(-Math.PI / 2);
  const topMat = new THREE.MeshLambertMaterial({ map: topTex, flatShading: true });
  const top = new THREE.Mesh(topGeo, topMat);
  top.receiveShadow = true;
  floorGroup.add(top);

  const sideGeo = new THREE.CylinderGeometry(SS.radius, SS.radius * 1.02, 1.9, 34, 1, true);
  const side = new THREE.Mesh(sideGeo, flatMat(shadeHex(PALETTE.leaf, -0.22)));
  side.position.y = -0.95;
  side.receiveShadow = true;
  floorGroup.add(side);

  const rimGeo = new THREE.TorusGeometry(SS.radius - 0.03, 0.14, 6, 46);
  const rim = new THREE.Mesh(rimGeo, flatMat(shadeHex(PALETTE.leaf, 0.15)));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = -0.04;
  floorGroup.add(rim);

  const footGeo = new THREE.CylinderGeometry(SS.radius * 1.02, SS.radius * 1.02, 0.4, 34);
  const foot = new THREE.Mesh(footGeo, flatMat(shadeHex(PALETTE.leaf, -0.35)));
  foot.position.y = -2.05;
  floorGroup.add(foot);

  // --- hub with pulsing lights -----------------------------------------------------
  const hubGeo = new THREE.CylinderGeometry(SS.hubRadius * 0.8, SS.hubRadius, 0.9, 12);
  const hub = new THREE.Mesh(hubGeo, flatMat(shadeHex('#7B4B2A', 0.1)));
  hub.position.y = 0.45;
  hub.castShadow = true;
  root.add(hub);
  const hubCapGeo = new THREE.CylinderGeometry(0.7, 0.86, 0.28, 10);
  const hubCap = new THREE.Mesh(hubCapGeo, flatMat(PALETTE.sunflower));
  hubCap.position.y = 1.0;
  root.add(hubCap);

  const hubLightGeo = new THREE.SphereGeometry(0.15, 7, 5);
  const hubLights: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const mat = basicMat(PALETTE.sunflower, {});
    const light = new THREE.Mesh(hubLightGeo, mat);
    const a = (i / 4) * TAU + Math.PI / 4;
    light.position.set(Math.cos(a) * (SS.hubRadius + 0.12), 0.55, Math.sin(a) * (SS.hubRadius + 0.12));
    root.add(light);
    hubLights.push(light);
  }

  // --- sweeper arms (always visible, striped) -----------------------------------------
  const armGroup = new THREE.Group();
  root.add(armGroup);
  const segCount = 6;
  const segLen = SS.armLength / segCount;
  const segGeo = new THREE.BoxGeometry(segLen - 0.06, SS.armHeight, SS.armThick);
  const armMatA = flatMat(PALETTE.hazard);
  const armMatB = flatMat(PALETTE.paper);
  const capGeo = new THREE.BoxGeometry(0.55, SS.armHeight + 0.25, SS.armThick + 0.35);

  for (const sign of [1, -1]) {
    for (let i = 0; i < segCount; i++) {
      const seg = new THREE.Mesh(segGeo, i % 2 === 0 ? armMatA : armMatB);
      seg.position.set(sign * (i + 0.5) * segLen, SS.armHeight / 2 + 0.02, 0);
      seg.castShadow = true;
      armGroup.add(seg);
    }
    const cap = new THREE.Mesh(capGeo, armMatA);
    cap.position.set(sign * (SS.armLength + 0.22), (SS.armHeight + 0.25) / 2, 0);
    cap.castShadow = true;
    armGroup.add(cap);
  }

  // --- garden backdrop ---------------------------------------------------------------
  const dens = quality.propDensity;
  const baseY = -2.0;
  const staticSources: THREE.Object3D[] = [];
  const place = (obj: THREE.Object3D, angle: number, radius: number, rotY = 0, y = baseY): void => {
    obj.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    obj.rotation.y = rotY;
    root.add(obj);
    staticSources.push(obj);
  };

  const flowerCount = Math.max(4, Math.round(7 * dens));
  for (let i = 0; i < flowerCount; i++) {
    const a = (i / flowerCount) * TAU + 0.35;
    const r = 18.5 + (i % 2) * 2.4;
    const f = makeSunflower(4.4 + (i % 3) * 0.8);
    place(f, a, r, -Math.PI / 2 - a);
  }
  const can = makeWateringCan(PALETTE.terracotta, 2.1);
  place(can, 1.05, 18.4, 0.6);

  const bushCount = Math.max(2, Math.round(5 * dens));
  for (let i = 0; i < bushCount; i++) {
    const a = (i / bushCount) * TAU + 1.2;
    const b = makeBush(i % 2 === 0 ? PALETTE.leaf : shadeHex(PALETTE.leaf, 0.16), 1.9 + (i % 2) * 0.5);
    place(b, a, 20.2 + (i % 2) * 1.2);
  }

  // picket fence ring (decorative, quality-scaled)
  if (dens >= 0.9) {
    const picketGeo = new THREE.BoxGeometry(0.55, 1.9, 0.24);
    const picketMat = flatMat(PALETTE.paper);
    const fenceR = 22.6;
    const count = 34;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU;
      const p = new THREE.Mesh(picketGeo, picketMat);
      p.position.set(Math.cos(a) * fenceR, baseY + 1.1, Math.sin(a) * fenceR);
      p.rotation.y = -a;
      p.castShadow = true;
      root.add(p);
      staticSources.push(p);
    }
    const railGeo = new THREE.TorusGeometry(fenceR, 0.09, 5, 48);
    for (const h of [0.75, 1.65]) {
      const rail = new THREE.Mesh(railGeo, flatMat(shadeHex(PALETTE.wood, 0.2)));
      rail.rotation.x = Math.PI / 2;
      rail.position.y = baseY + h;
      root.add(rail);
      staticSources.push(rail);
    }
  }
  mergeStaticByQuadrant(root, staticSources, 4, 'sunflower-static');

  // --- animation ------------------------------------------------------------------------
  const update = (_dt: number, t: number): void => {
    floorGroup.rotation.y = SS.floorOmega * t;
    armGroup.rotation.y = SS.armStartAngle + SS.armOmega * t;
    for (let i = 0; i < hubLights.length; i++) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 5 + (i * Math.PI) / 2);
      const mat = hubLights[i].material as THREE.MeshBasicMaterial;
      mat.color.set(pulse > 0.5 ? PALETTE.sunflower : PALETTE.paper);
      hubLights[i].scale.setScalar(0.85 + pulse * 0.5);
    }
  };

  return {
    update,
    dispose(): void {
      disposeObject3D(root);
      padMat.dispose();
      hubLights.forEach((l) => (l.material as THREE.MeshBasicMaterial).dispose());
    },
  };
}
