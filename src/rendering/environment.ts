import * as THREE from 'three';
import { PALETTE } from './palette';
import type { VisualQuality } from '../core/visual-quality';

export interface EnvironmentRig {
  sky: THREE.Mesh;
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
  dispose(): void;
}

/**
 * The whole lighting rig: one two-stop gradient sky dome (vertex colours),
 * one hemisphere light and one shadow-casting directional sun.
 */
export function createEnvironment(scene: THREE.Scene, quality: VisualQuality): EnvironmentRig {
  const skyRadius = 120;
  const skyGeo = new THREE.SphereGeometry(skyRadius, 20, 12);
  const pos = skyGeo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const top = new THREE.Color(PALETTE.sky);
  const bottom = new THREE.Color(PALETTE.paper);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / skyRadius;
    const t = Math.min(1, Math.max(0, (y + 0.12) / 0.85));
    c.copy(bottom).lerp(top, Math.pow(t, 0.8));
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  skyGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const skyMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);

  const hemi = new THREE.HemisphereLight(0xd6eefb, 0xffdcb6, 1.85);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff2dc, 2.35);
  sun.position.set(15, 27, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
  const cam = sun.shadow.camera;
  cam.left = -22;
  cam.right = 22;
  cam.top = 22;
  cam.bottom = -22;
  cam.near = 2;
  cam.far = 75;
  cam.updateProjectionMatrix();
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.035;
  sun.target.position.set(0, 0, 0);
  scene.add(sun);
  scene.add(sun.target);

  return {
    sky,
    hemi,
    sun,
    dispose(): void {
      skyGeo.dispose();
      skyMat.dispose();
      scene.remove(sky);
      scene.remove(hemi);
      scene.remove(sun);
      scene.remove(sun.target);
      sun.dispose();
      hemi.dispose();
    },
  };
}
