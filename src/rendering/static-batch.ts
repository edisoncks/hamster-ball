import * as THREE from 'three';
import { isSharedMaterial, vertexFlatMat } from './materials';

/**
 * Merge static props made of shared flat-coloured materials into a few
 * vertex-coloured meshes. Triangles, normals, shadow flags and linear material
 * colours are preserved exactly; moving groups and transparent overlays stay
 * untouched. Batching spatially keeps frustum culling useful.
 */

interface Bucket {
  positions: number[];
  normals: number[];
  colors: number[];
  indices: number[];
  vertices: number;
}

function isBatchable(mesh: THREE.Mesh): boolean {
  if (!mesh.visible || mesh.children.length > 0) return false;
  if (Array.isArray(mesh.material)) return false;
  const mat = mesh.material;
  if (!(mat instanceof THREE.MeshLambertMaterial)) return false;
  if (!isSharedMaterial(mat)) return false;
  if (mat.transparent || mat.vertexColors || mat.map || mat.opacity !== 1) return false;
  if (mat.side !== THREE.FrontSide || !mat.depthWrite) return false;
  if (mat.emissive.getHex() !== 0) return false;
  if (mesh.renderOrder !== 0) return false;
  const geo = mesh.geometry as THREE.BufferGeometry;
  return !!geo.getAttribute('position') && !!geo.getAttribute('normal');
}

function emptyBucket(): Bucket {
  return { positions: [], normals: [], colors: [], indices: [], vertices: 0 };
}

const scratchPos = new THREE.Vector3();
const scratchNormal = new THREE.Vector3();

function appendMesh(bucket: Bucket, mesh: THREE.Mesh, local: THREE.Matrix4): void {
  const geo = mesh.geometry as THREE.BufferGeometry;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const mat = mesh.material as THREE.MeshLambertMaterial;
  const { r, g, b } = mat.color;
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(local);
  const base = bucket.vertices;
  const flip = local.determinant() < 0;

  for (let i = 0; i < pos.count; i++) {
    scratchPos.fromBufferAttribute(pos, i).applyMatrix4(local);
    bucket.positions.push(scratchPos.x, scratchPos.y, scratchPos.z);
    scratchNormal.fromBufferAttribute(norm, i).applyMatrix3(normalMatrix);
    if (scratchNormal.lengthSq() > 1e-12) scratchNormal.normalize();
    else scratchNormal.set(0, 1, 0);
    bucket.normals.push(scratchNormal.x, scratchNormal.y, scratchNormal.z);
    bucket.colors.push(r, g, b);
  }
  bucket.vertices += pos.count;

  const pushTriangle = (a: number, c: number, d: number): void => {
    if (flip) bucket.indices.push(base + a, base + d, base + c);
    else bucket.indices.push(base + a, base + c, base + d);
  };
  const index = geo.getIndex();
  if (index) {
    for (let i = 0; i < index.count; i += 3) {
      pushTriangle(Number(index.getX(i)), Number(index.getX(i + 1)), Number(index.getX(i + 2)));
    }
  } else {
    for (let i = 0; i < pos.count; i += 3) pushTriangle(i, i + 1, i + 2);
  }
}

function makeMesh(bucket: Bucket, cast: boolean, receive: boolean, name: string): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(bucket.positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(bucket.normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(bucket.colors, 3));
  geometry.setIndex(new THREE.Uint32BufferAttribute(bucket.indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, vertexFlatMat());
  mesh.name = name;
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

function pruneEmptyGroups(group: THREE.Object3D): void {
  if (group instanceof THREE.Mesh) return;
  for (const child of [...group.children]) {
    if (child instanceof THREE.Group) pruneEmptyGroups(child);
  }
  if (group instanceof THREE.Group && group.children.length === 0) group.removeFromParent();
}

/**
 * Merge every eligible mesh under `sources` into meshes added to `container`.
 * Returns the newly created merged meshes.
 */
export function mergeStaticObjects(
  container: THREE.Object3D,
  sources: THREE.Object3D[],
  name = 'static-batch',
): THREE.Mesh[] {
  if (sources.length === 0) return [];
  container.updateMatrixWorld(true);
  const inverseContainer = new THREE.Matrix4().copy(container.matrixWorld).invert();
  const buckets = new Map<string, { bucket: Bucket; cast: boolean; receive: boolean }>();
  const collected: THREE.Mesh[] = [];
  const local = new THREE.Matrix4();

  for (const source of sources) {
    source.updateMatrixWorld(true);
    source.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !isBatchable(obj)) return;
      const cast = obj.castShadow;
      const receive = obj.receiveShadow;
      const key = `${cast ? 1 : 0}:${receive ? 1 : 0}`;
      let entry = buckets.get(key);
      if (!entry) {
        entry = { bucket: emptyBucket(), cast, receive };
        buckets.set(key, entry);
      }
      local.multiplyMatrices(inverseContainer, obj.matrixWorld);
      appendMesh(entry.bucket, obj, local);
      collected.push(obj);
    });
  }

  if (collected.length === 0) return [];
  for (const mesh of collected) mesh.removeFromParent();
  for (const source of sources) pruneEmptyGroups(source);

  const merged: THREE.Mesh[] = [];
  let index = 0;
  for (const { bucket, cast, receive } of buckets.values()) {
    const mesh = makeMesh(bucket, cast, receive, `${name}-${index++}`);
    container.add(mesh);
    merged.push(mesh);
  }
  return merged;
}

/**
 * Group sources by their angular position around the container origin before
 * merging, so merged batches stay spatially compact for frustum culling.
 */
export function mergeStaticByQuadrant(
  container: THREE.Object3D,
  sources: THREE.Object3D[],
  chunks = 4,
  name = 'static-batch',
): THREE.Mesh[] {
  if (sources.length === 0) return [];
  container.updateMatrixWorld(true);
  const inverseContainer = new THREE.Matrix4().copy(container.matrixWorld).invert();
  const bins = new Map<number, THREE.Object3D[]>();
  const worldPos = new THREE.Vector3();

  for (const source of sources) {
    source.getWorldPosition(worldPos).applyMatrix4(inverseContainer);
    const angle = Math.atan2(worldPos.z, worldPos.x);
    const bin = Math.min(chunks - 1, Math.floor(((angle + Math.PI) / (Math.PI * 2)) * chunks));
    const list = bins.get(bin);
    if (list) list.push(source);
    else bins.set(bin, [source]);
  }

  const merged: THREE.Mesh[] = [];
  for (const [bin, group] of bins) {
    merged.push(...mergeStaticObjects(container, group, `${name}-q${bin}`));
  }
  return merged;
}
