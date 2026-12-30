import * as THREE from 'three';
import { PALETTE, shadeHex } from './palette';
import { flatMat } from './materials';

function part(geo: THREE.BufferGeometry, color: string, cast = true): THREE.Mesh {
  const m = new THREE.Mesh(geo, flatMat(color));
  m.castShadow = cast;
  m.receiveShadow = true;
  return m;
}

/** Spice jar: cylinder body + label band + cone lid. */
export function makeJar(bodyColor: string, lidColor: string, scale = 1): THREE.Group {
  const g = new THREE.Group();
  const body = part(new THREE.CylinderGeometry(0.85, 0.95, 2.2, 10), bodyColor);
  body.position.y = 1.1;
  g.add(body);
  const band = part(new THREE.CylinderGeometry(0.9, 0.9, 0.6, 10), PALETTE.paper);
  band.position.y = 1.25;
  g.add(band);
  const neck = part(new THREE.CylinderGeometry(0.62, 0.72, 0.28, 10), bodyColor);
  neck.position.y = 2.36;
  g.add(neck);
  const lid = part(new THREE.ConeGeometry(0.74, 0.62, 8), lidColor);
  lid.position.y = 2.82;
  g.add(lid);
  g.scale.setScalar(scale);
  return g;
}

/** Giant coffee cup on a saucer. */
export function makeCup(color: string, scale = 1): THREE.Group {
  const g = new THREE.Group();
  const saucer = part(new THREE.CylinderGeometry(1.5, 1.35, 0.14, 14), PALETTE.paper);
  saucer.position.y = 0.07;
  g.add(saucer);
  const body = part(new THREE.CylinderGeometry(0.95, 0.72, 1.7, 12), color);
  body.position.y = 1.0;
  g.add(body);
  const rim = part(new THREE.TorusGeometry(0.95, 0.08, 6, 16), shadeHex(color, 0.3));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 1.85;
  g.add(rim);
  const coffee = part(new THREE.CircleGeometry(0.86, 12), '#5B3A29', false);
  coffee.rotation.x = -Math.PI / 2;
  coffee.position.y = 1.7;
  g.add(coffee);
  const handle = part(new THREE.TorusGeometry(0.52, 0.14, 6, 12, Math.PI * 1.25), color);
  handle.position.set(1.05, 1.0, 0);
  handle.rotation.z = -Math.PI * 0.625;
  g.add(handle);
  g.scale.setScalar(scale);
  return g;
}

/** Giant spoon lying flat along +X. */
export function makeSpoon(color: string, length = 7, scale = 1): THREE.Group {
  const g = new THREE.Group();
  const handle = part(new THREE.CylinderGeometry(0.17, 0.24, length, 8), color);
  handle.rotation.z = Math.PI / 2;
  handle.position.set(-length * 0.25, 0.22, 0);
  g.add(handle);
  const knob = part(new THREE.SphereGeometry(0.3, 8, 6), shadeHex(color, -0.2));
  knob.position.set(-length * 0.75, 0.22, 0);
  g.add(knob);
  const bowl = part(new THREE.SphereGeometry(0.95, 10, 6), color);
  bowl.scale.set(1.25, 0.3, 1.0);
  bowl.position.set(length * 0.4, 0.32, 0);
  g.add(bowl);
  g.scale.setScalar(scale);
  return g;
}

/** Potted basil: terracotta pot, soil disc, leafy cones. */
export function makeBasil(scale = 1, leaves = 6): THREE.Group {
  const g = new THREE.Group();
  const pot = part(new THREE.CylinderGeometry(0.8, 0.58, 0.95, 10), PALETTE.terracotta);
  pot.position.y = 0.475;
  g.add(pot);
  const lip = part(new THREE.CylinderGeometry(0.9, 0.9, 0.18, 10), shadeHex(PALETTE.terracotta, 0.12));
  lip.position.y = 0.92;
  g.add(lip);
  const soil = part(new THREE.CircleGeometry(0.78, 10), '#6B4F3A', false);
  soil.rotation.x = -Math.PI / 2;
  soil.position.y = 0.94;
  g.add(soil);
  for (let i = 0; i < leaves; i++) {
    const a = (i / leaves) * Math.PI * 2;
    const r = i % 2 === 0 ? 0.4 : 0.22;
    const h = i % 2 === 0 ? 1.15 : 0.95;
    const leaf = part(new THREE.ConeGeometry(0.32, 0.9, 6), i % 2 === 0 ? PALETTE.leaf : shadeHex(PALETTE.leaf, 0.18));
    leaf.position.set(Math.cos(a) * r, 1.0 + h * 0.5, Math.sin(a) * r);
    leaf.rotation.set(Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45);
    g.add(leaf);
  }
  g.scale.setScalar(scale);
  return g;
}

/** Sunflower: stem, leaves, brown centre + ring of petal planes. */
export function makeSunflower(height: number, faceAngle = 0): THREE.Group {
  const g = new THREE.Group();
  const stem = part(new THREE.CylinderGeometry(0.13, 0.18, height, 6), PALETTE.leaf);
  stem.position.y = height / 2;
  g.add(stem);
  const leaf1 = part(new THREE.ConeGeometry(0.38, 1.1, 5), shadeHex(PALETTE.leaf, 0.1));
  leaf1.position.set(0.45, height * 0.42, 0);
  leaf1.rotation.z = -1.05;
  g.add(leaf1);
  const leaf2 = part(new THREE.ConeGeometry(0.34, 0.95, 5), PALETTE.leaf);
  leaf2.position.set(-0.4, height * 0.58, 0.1);
  leaf2.rotation.z = 1.05;
  g.add(leaf2);

  const head = new THREE.Group();
  head.position.y = height + 0.15;
  const centre = part(new THREE.CylinderGeometry(0.62, 0.52, 0.35, 10), '#7B4B2A');
  centre.rotation.x = Math.PI / 2;
  head.add(centre);
  const petals = 10;
  for (let i = 0; i < petals; i++) {
    const a = (i / petals) * Math.PI * 2;
    const petal = part(new THREE.SphereGeometry(0.36, 6, 4), i % 2 === 0 ? PALETTE.sunflower : shadeHex(PALETTE.sunflower, 0.15));
    petal.scale.set(1.25, 0.32, 0.72);
    petal.position.set(Math.cos(a) * 0.95, Math.sin(a) * 0.95, 0);
    petal.rotation.z = a;
    head.add(petal);
  }
  head.rotation.y = faceAngle;
  g.add(head);
  return g;
}

/** Watering can: cylinder body, angled spout, handle torus. */
export function makeWateringCan(color: string, scale = 1): THREE.Group {
  const g = new THREE.Group();
  const body = part(new THREE.CylinderGeometry(1.0, 1.05, 1.6, 12), color);
  body.position.y = 0.8;
  g.add(body);
  const top = part(new THREE.TorusGeometry(1.0, 0.09, 6, 14), shadeHex(color, -0.18));
  top.rotation.x = Math.PI / 2;
  top.position.y = 1.6;
  g.add(top);
  const spout = part(new THREE.CylinderGeometry(0.14, 0.22, 2.2, 8), color);
  spout.position.set(1.35, 1.25, 0);
  spout.rotation.z = -0.95;
  g.add(spout);
  const rose = part(new THREE.ConeGeometry(0.42, 0.5, 8), shadeHex(color, 0.2));
  rose.position.set(2.2, 1.72, 0);
  rose.rotation.z = -0.95;
  g.add(rose);
  const handle = part(new THREE.TorusGeometry(0.8, 0.13, 6, 14, Math.PI * 1.1), color);
  handle.position.set(-1.0, 1.05, 0);
  handle.rotation.z = Math.PI * 0.95;
  g.add(handle);
  g.scale.setScalar(scale);
  return g;
}

/** Stack of plates. */
export function makePlates(count: number, color: string, scale = 1): THREE.Group {
  const g = new THREE.Group();
  for (let i = 0; i < count; i++) {
    const p = part(new THREE.CylinderGeometry(1.3, 1.05, 0.16, 14), i % 2 === 0 ? color : shadeHex(color, 0.14));
    p.position.y = 0.08 + i * 0.18;
    g.add(p);
  }
  const ring = part(new THREE.TorusGeometry(0.8, 0.06, 5, 16), shadeHex(color, -0.25));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = count * 0.18 + 0.02;
  g.add(ring);
  g.scale.setScalar(scale);
  return g;
}

/** Mixing bowl. */
export function makeBowl(color: string, scale = 1): THREE.Group {
  const g = new THREE.Group();
  const bowl = part(new THREE.CylinderGeometry(1.25, 0.65, 0.95, 12), color);
  bowl.position.y = 0.475;
  g.add(bowl);
  const rim = part(new THREE.TorusGeometry(1.25, 0.1, 6, 16), shadeHex(color, 0.22));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.95;
  g.add(rim);
  const inside = part(new THREE.CircleGeometry(1.15, 12), shadeHex(color, -0.25), false);
  inside.rotation.x = -Math.PI / 2;
  inside.position.y = 0.9;
  g.add(inside);
  g.scale.setScalar(scale);
  return g;
}

/** Egg (squashed sphere). */
export function makeEgg(color = PALETTE.paper, scale = 0.6): THREE.Group {
  const g = new THREE.Group();
  const egg = part(new THREE.SphereGeometry(1, 10, 8), color);
  egg.scale.set(0.42, 0.55, 0.42);
  egg.position.y = 0.5;
  g.add(egg);
  g.scale.setScalar(scale);
  return g;
}

/** Balloon whisk standing in a bowl or lying down; here upright-ish. */
export function makeWhisk(color: string, scale = 1): THREE.Group {
  const g = new THREE.Group();
  const handle = part(new THREE.CylinderGeometry(0.16, 0.19, 1.8, 8), color);
  handle.position.y = 2.6;
  g.add(handle);
  for (let i = 0; i < 4; i++) {
    const loop = part(new THREE.TorusGeometry(0.5, 0.045, 5, 12, Math.PI), shadeHex(color, 0.25));
    loop.rotation.y = (i / 4) * Math.PI;
    loop.position.y = 1.15;
    loop.scale.set(0.7, 1.35, 1);
    g.add(loop);
  }
  g.scale.setScalar(scale);
  return g;
}

/** Simple bush clump. */
export function makeBush(color: string, scale = 1): THREE.Group {
  const g = new THREE.Group();
  const g1 = part(new THREE.SphereGeometry(0.9, 7, 5), color);
  g1.position.set(0, 0.65, 0);
  g.add(g1);
  const g2 = part(new THREE.SphereGeometry(0.65, 7, 5), shadeHex(color, 0.15));
  g2.position.set(0.75, 0.45, 0.2);
  g.add(g2);
  const g3 = part(new THREE.SphereGeometry(0.55, 7, 5), shadeHex(color, -0.12));
  g3.position.set(-0.65, 0.4, -0.2);
  g.add(g3);
  g.scale.setScalar(scale);
  return g;
}
