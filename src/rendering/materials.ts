import * as THREE from 'three';

export interface FlatMatOptions {
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
  depthWrite?: boolean;
  map?: THREE.Texture | null;
  emissive?: string;
  emissiveIntensity?: number;
}

/** Simple opaque flat-shaded materials are shared by colour. */
const lambertCache = new Map<string, THREE.MeshLambertMaterial>();
const sharedMaterials = new WeakSet<THREE.Material>();
let vertexLambert: THREE.MeshLambertMaterial | null = null;

/** Shared vertex-coloured flat Lambert material for merged static geometry. */
export function vertexFlatMat(): THREE.MeshLambertMaterial {
  if (!vertexLambert) {
    vertexLambert = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, vertexColors: true });
    sharedMaterials.add(vertexLambert);
  }
  return vertexLambert;
}

export function flatMat(color: string, opts: FlatMatOptions = {}): THREE.MeshLambertMaterial {
  const simple =
    !opts.transparent &&
    opts.map === undefined &&
    opts.side === undefined &&
    opts.emissive === undefined &&
    opts.depthWrite === undefined;
  if (simple) {
    let m = lambertCache.get(color);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color, flatShading: true });
      lambertCache.set(color, m);
      sharedMaterials.add(m);
    }
    return m;
  }
  return new THREE.MeshLambertMaterial({ color, flatShading: true, ...opts });
}

export interface BasicMatOptions {
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
  depthWrite?: boolean;
  map?: THREE.Texture | null;
  blending?: THREE.Blending;
}

/** Unlit flat material for telegraphs, particles and HUD-in-world markers. */
export function basicMat(color: string, opts: BasicMatOptions = {}): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color, ...opts });
}

export function isSharedMaterial(material: THREE.Material): boolean {
  return sharedMaterials.has(material);
}

export function markSharedMaterial(material: THREE.Material): void {
  sharedMaterials.add(material);
}
