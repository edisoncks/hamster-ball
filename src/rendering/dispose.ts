import * as THREE from 'three';
import { isSharedMaterial } from './materials';

/** Dispose geometries and non-shared materials in a subtree, then detach it. */
export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) {
      for (const m of mat) disposeMat(m);
    } else if (mat) {
      disposeMat(mat);
    }
  });
  root.removeFromParent();
}

function disposeMat(material: THREE.Material): void {
  if (isSharedMaterial(material)) return;
  const withMap = material as THREE.Material & { map?: THREE.Texture | null };
  if (withMap.map) withMap.map.dispose();
  material.dispose();
}
