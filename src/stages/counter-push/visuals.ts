import * as THREE from 'three';
import { BALL, FIXED_HZ } from '../../core/config';
import { clamp01, easeInOutCubic, TAU } from '../../core/math';
import type { VisualQuality } from '../../core/visual-quality';
import { tileTexture } from '../../rendering/canvas-textures';
import { disposeObject3D } from '../../rendering/dispose';
import { basicMat, flatMat } from '../../rendering/materials';
import { PALETTE, shadeHex } from '../../rendering/palette';
import { mergeStaticByQuadrant } from '../../rendering/static-batch';
import { makeBowl, makeCup, makeEgg, makeJar, makePlates, makeWhisk } from '../../rendering/props';
import type { StageVisual } from '../stage';
import { CP, SIDE_DEFS, sidesForCycle, type RamSide } from './config';
import type { CounterPushHazards } from './hazards';

const RAM_ROTATION: Record<RamSide, number> = {
  N: 0,
  S: Math.PI,
  E: -Math.PI / 2,
  W: Math.PI / 2,
};

interface RamVis {
  side: RamSide;
  group: THREE.Group;
  lights: THREE.Mesh[];
  lightMat: THREE.MeshBasicMaterial;
  dirX: number;
  dirZ: number;
}

function roundedRectShape(half: number, corner: number): THREE.Shape {
  const s = new THREE.Shape();
  const h = half;
  const r = corner;
  s.moveTo(-h + r, -h);
  s.lineTo(h - r, -h);
  s.absarc(h - r, -h + r, r, -Math.PI / 2, 0, false);
  s.lineTo(h, h - r);
  s.absarc(h - r, h - r, r, 0, Math.PI / 2, false);
  s.lineTo(-h + r, h);
  s.absarc(-h + r, h - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-h, -h + r);
  s.absarc(-h + r, -h + r, r, Math.PI, Math.PI * 1.5, false);
  s.closePath();
  return s;
}

export function createCounterPushVisual(
  scene: THREE.Scene,
  quality: VisualQuality,
  hazards: CounterPushHazards,
): StageVisual {
  const root = new THREE.Group();
  root.name = 'stage-counter-push';
  scene.add(root);

  // --- ground -----------------------------------------------------------------
  const groundGeo = new THREE.CircleGeometry(90, 32);
  groundGeo.rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(groundGeo, flatMat(shadeHex(PALETTE.stone, 0.35)));
  ground.position.y = -2.2;
  ground.receiveShadow = true;
  root.add(ground);

  // --- counter slab (rounded square, extruded) --------------------------------
  const tileTex = tileTexture(shadeHex(PALETTE.stone, 0.55), PALETTE.paper, shadeHex(PALETTE.stone, -0.06));
  tileTex.wrapS = THREE.RepeatWrapping;
  tileTex.wrapT = THREE.RepeatWrapping;
  tileTex.repeat.set(1 / 6, 1 / 6);
  const topMat = new THREE.MeshLambertMaterial({ map: tileTex, flatShading: true });
  const sideMat = flatMat(shadeHex(PALETTE.stone, -0.18));

  const slabGeo = new THREE.ExtrudeGeometry(roundedRectShape(CP.halfSize, CP.cornerRadius), {
    depth: 2.2,
    bevelEnabled: false,
    curveSegments: 10,
  });
  slabGeo.rotateX(-Math.PI / 2);
  const slab = new THREE.Mesh(slabGeo, [topMat, sideMat]);
  slab.position.y = -2.2;
  slab.receiveShadow = true;
  root.add(slab);

  // stone trim ring under the lip
  const trimGeo = new THREE.ExtrudeGeometry(roundedRectShape(CP.halfSize + 0.25, CP.cornerRadius + 0.25), {
    depth: 0.45,
    bevelEnabled: false,
    curveSegments: 10,
  });
  trimGeo.rotateX(-Math.PI / 2);
  const trim = new THREE.Mesh(trimGeo, flatMat(shadeHex(PALETTE.terracotta, -0.1)));
  trim.position.y = -0.72;
  root.add(trim);

  // faint lane markers on the floor (danger red, unlit)
  const laneMat = basicMat(PALETTE.hazard, { transparent: true, opacity: 0.16, depthWrite: false });
  const laneW = CP.ramWidth;
  for (const side of ['N', 'S', 'E', 'W'] as const) {
    const def = SIDE_DEFS[side];
    const isZ = def.dirZ !== 0;
    const g = new THREE.PlaneGeometry(isZ ? laneW : CP.ramReach, isZ ? CP.ramReach : laneW);
    g.rotateX(-Math.PI / 2);
    const marker = new THREE.Mesh(g, laneMat);
    // centre of the lane: half-way between the edge and the ram's full reach
    const along = CP.halfSize - CP.ramReach / 2;
    marker.position.set(def.dirX * along, 0.022, def.dirZ * along);
    root.add(marker);
  }

  // --- rams -----------------------------------------------------------------------
  const bodyGeo = new THREE.BoxGeometry(CP.ramWidth, CP.ramHeight, CP.ramDepth);
  const plateGeo = new THREE.BoxGeometry(CP.ramWidth + 0.25, CP.ramHeight + 0.25, 0.35);
  const stripeGeo = new THREE.BoxGeometry(0.55, CP.ramHeight + 0.26, 0.38);
  const housingGeo = new THREE.BoxGeometry(CP.ramWidth + 1.8, 1.5, 2.2);
  const lightGeo = new THREE.SphereGeometry(0.22, 8, 6);

  const ramBodyMat = flatMat(PALETTE.hazard);
  const ramPlateMat = flatMat(shadeHex(PALETTE.hazard, -0.2));
  const stripeMat = flatMat(PALETTE.paper);
  const housingMat = flatMat(shadeHex(PALETTE.stone, -0.32));

  const staticSources: THREE.Object3D[] = [];
  const rams: RamVis[] = [];
  for (const side of ['N', 'E', 'S', 'W'] as const) {
    const def = SIDE_DEFS[side];
    // static housing just outside the edge
    const housing = new THREE.Mesh(housingGeo, housingMat);
    const outDist = CP.halfSize + 1.3;
    housing.position.set(def.dirX * outDist, 0.45, def.dirZ * outDist);
    housing.rotation.y = RAM_ROTATION[side];
    housing.castShadow = true;
    housing.receiveShadow = true;
    root.add(housing);
    staticSources.push(housing);

    const group = new THREE.Group();
    const body = new THREE.Mesh(bodyGeo, ramBodyMat);
    body.position.y = CP.ramHeight / 2;
    body.castShadow = true;
    group.add(body);
    const plate = new THREE.Mesh(plateGeo, ramPlateMat);
    plate.position.set(0, CP.ramHeight / 2, 0.55);
    group.add(plate);
    for (const sx of [-1.6, 0, 1.6]) {
      const stripe = new THREE.Mesh(stripeGeo, stripeMat);
      stripe.position.set(sx, CP.ramHeight / 2, 0.66);
      group.add(stripe);
    }
    const lightMat = basicMat(PALETTE.sunflower, {});
    const lights: THREE.Mesh[] = [];
    for (const sx of [-2, 2]) {
      const light = new THREE.Mesh(lightGeo, lightMat);
      light.position.set(sx, CP.ramHeight + 0.12, -0.2);
      group.add(light);
      lights.push(light);
    }
    group.rotation.y = RAM_ROTATION[side];
    group.position.set(def.dirX * CP.halfSize, 0, def.dirZ * CP.halfSize);
    root.add(group);

    rams.push({ side, group, lights, lightMat, dirX: def.dirX, dirZ: def.dirZ });
  }

  // --- giant counter props beyond the rim --------------------------------------
  const dens = quality.propDensity;
  const baseY = -2.2;
  const place = (obj: THREE.Object3D, angle: number, radius: number, rotY = 0, y = baseY): void => {
    obj.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    obj.rotation.y = rotY;
    root.add(obj);
    staticSources.push(obj);
  };
  place(makePlates(5, PALETTE.paper, 2.2), 0.55, 20.6, 0.3);
  place(makeBowl(PALETTE.terracotta, 2.3), 2.2, 20.8, 0.9);
  place(makeWhisk(PALETTE.stone, 2.3), 3.3, 20.4, 0.2);
  place(makeJar(PALETTE.leaf, PALETTE.terracotta, 2.0), 4.35, 21.0, 1.1);
  place(makeCup(PALETTE.sunflower, 1.9), 5.5, 20.6, 2.1);
  if (dens >= 0.9) {
    place(makeEgg(PALETTE.paper, 0.9), 1.45, 19.6, 0.4);
    place(makeEgg(PALETTE.paper, 0.8), 1.62, 19.95, 1.4);
    place(makeBowl(PALETTE.sunflower, 1.6), 0.95, 21.4, 0);
  }
  if (dens >= 0.5) {
    place(makeJar(PALETTE.sunflower, PALETTE.ink, 1.6), 2.85, 21.6, 0.3);
  }
  mergeStaticByQuadrant(root, staticSources, 4, 'counter-static');

  // --- animation --------------------------------------------------------------------
  const update = (_dt: number, t: number): void => {
    const tickF = t * FIXED_HZ;
    const cycle = Math.floor(tickF / CP.cycleTicks);
    const local = tickF - cycle * CP.cycleTicks;
    const activeSides = sidesForCycle(cycle);

    let extent = 0;
    let warnPulse = 0;
    if (local < CP.warnTicks) {
      warnPulse = 0.5 + 0.5 * Math.sin(t * 26);
      extent = -0.5 * Math.min(1, local / 6);
    } else if (local < CP.activeTicks) {
      extent = clamp01((local - CP.warnTicks + 1) / CP.punchTicks) * CP.ramReach;
    } else if (local < CP.settleTicks) {
      const p = clamp01((local - CP.activeTicks) / CP.retractTicks);
      extent = CP.ramReach * (1 - easeInOutCubic(p));
    }

    for (const ram of rams) {
      const active = activeSides.includes(ram.side);
      const e = active ? extent : 0;
      // centre = dir * (halfSize - extent + depth/2) so the front face sits
      // `extent` metres inward from the edge
      const c = CP.halfSize - e + CP.ramDepth / 2;
      ram.group.position.set(ram.dirX * c, 0, ram.dirZ * c);
      if (active && local < CP.warnTicks) {
        ram.lightMat.color.set(warnPulse > 0.5 ? PALETTE.hazard : PALETTE.sunflower);
        ram.lights[0].scale.setScalar(1 + warnPulse * 0.35);
        ram.lights[1].scale.setScalar(1 + warnPulse * 0.35);
      } else if (active && local < CP.activeTicks) {
        ram.lightMat.color.set(PALETTE.hazard);
        ram.lights[0].scale.setScalar(1.2);
        ram.lights[1].scale.setScalar(1.2);
      } else {
        ram.lightMat.color.set(shadeHex(PALETTE.sunflower, -0.25));
        ram.lights[0].scale.setScalar(0.75);
        ram.lights[1].scale.setScalar(0.75);
      }
    }
    void hazards;
  };

  return {
    update,
    dispose(): void {
      disposeObject3D(root);
      laneMat.dispose();
      void TAU;
      void BALL;
    },
  };
}
