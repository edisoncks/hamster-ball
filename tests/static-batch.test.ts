import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { flatMat, isSharedMaterial, vertexFlatMat } from '../src/rendering/materials';
import { mergeStaticByQuadrant, mergeStaticObjects } from '../src/rendering/static-batch';

function taggedBox(color: string): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), flatMat(color));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

describe('static batching', () => {
  it('merges prop meshes into one vertex-coloured mesh with baked transforms', () => {
    const root = new THREE.Group();
    const prop = new THREE.Group();
    prop.position.set(3, 0, -2);
    prop.rotation.y = Math.PI / 2;
    prop.scale.setScalar(2);
    const a = taggedBox('#F4A259');
    a.position.set(1, 0, 0);
    const b = taggedBox('#3BCEAC');
    b.position.set(-1, 0, 0);
    prop.add(a, b);
    root.add(prop);
    root.updateMatrixWorld(true);

    const merged = mergeStaticObjects(root, [prop], 'test');
    expect(merged).toHaveLength(1);
    const mesh = merged[0];
    expect(mesh.material).toBe(vertexFlatMat());
    expect(isSharedMaterial(mesh.material as THREE.Material)).toBe(true);
    expect(mesh.castShadow).toBe(true);
    expect(mesh.receiveShadow).toBe(true);
    expect(prop.parent).toBeNull();
    const geo = mesh.geometry as THREE.BufferGeometry;
    // two boxes, 24 vertices each
    expect(geo.getAttribute('position').count).toBe(48);
    expect(geo.getIndex()?.count).toBe(72);
    // colours are the linear colours of the original materials, repeated per vertex
    const colors = geo.getAttribute('color') as THREE.BufferAttribute;
    const ca = flatMat('#F4A259').color;
    const cb = flatMat('#3BCEAC').color;
    expect(colors.getX(0)).toBeCloseTo(ca.r, 6);
    expect(colors.getY(0)).toBeCloseTo(ca.g, 6);
    expect(colors.getZ(0)).toBeCloseTo(ca.b, 6);
    expect(colors.getX(24)).toBeCloseTo(cb.r, 6);
    expect(colors.getY(24)).toBeCloseTo(cb.g, 6);
    expect(colors.getZ(24)).toBeCloseTo(cb.b, 6);
    // positions are baked into root space: prop at (3,0,-2) rotated 90° and scaled 2,
    // local (1,0,0) lands at (3,0,0), local (-1,0,0) lands at (3,0,-4)
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      minX = Math.min(minX, pos.getX(i)); maxX = Math.max(maxX, pos.getX(i));
      minZ = Math.min(minZ, pos.getZ(i)); maxZ = Math.max(maxZ, pos.getZ(i));
    }
    expect(minX).toBeCloseTo(3 - 1, 5);
    expect(maxX).toBeCloseTo(3 + 1, 5);
    expect(minZ).toBeCloseTo(-2 - 3, 5);
    expect(maxZ).toBeCloseTo(1, 5);
  });

  it('keeps castShadow and receiveShadow flags in separate batches', () => {
    const root = new THREE.Group();
    const cast = taggedBox('#FFFFFF');
    const noCast = taggedBox('#FFFFFF');
    noCast.castShadow = false;
    noCast.receiveShadow = false;
    root.add(cast, noCast);
    root.updateMatrixWorld(true);

    const merged = mergeStaticObjects(root, [cast, noCast]);
    expect(merged).toHaveLength(2);
    const flags = merged.map((m) => [m.castShadow, m.receiveShadow]).sort();
    expect(flags).toEqual([[false, false], [true, true]]);
  });

  it('leaves transparent, textured and unshared materials untouched', () => {
    const root = new THREE.Group();
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      flatMat('#FFFFFF', { transparent: true, opacity: 0.3 }),
    );
    const custom = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ flatShading: true }));
    root.add(glass, custom);
    root.updateMatrixWorld(true);

    const merged = mergeStaticObjects(root, [glass, custom]);
    expect(merged).toHaveLength(0);
    expect(glass.parent).toBe(root);
    expect(custom.parent).toBe(root);
  });

  it('does not merge already-batched meshes twice', () => {
    const root = new THREE.Group();
    const prop = taggedBox('#E07A5F');
    root.add(prop);
    root.updateMatrixWorld(true);
    const first = mergeStaticObjects(root, [prop]);
    expect(first).toHaveLength(1);
    const second = mergeStaticObjects(root, first);
    expect(second).toHaveLength(0);
    expect(first[0].parent).toBe(root);
  });

  it('splits sources into spatial quadrant batches', () => {
    const root = new THREE.Group();
    const sources: THREE.Mesh[] = [];
    for (const [x, z] of [[10, 10], [-10, 10], [-10, -10], [10, -10]]) {
      const mesh = taggedBox('#7FB069');
      mesh.position.set(x, 0, z);
      root.add(mesh);
      sources.push(mesh);
    }
    root.updateMatrixWorld(true);
    const merged = mergeStaticByQuadrant(root, sources, 4, 'q');
    expect(merged).toHaveLength(4);
    expect(merged.every((m) => m.parent === root)).toBe(true);
    const totalVerts = merged.reduce((n, m) => n + m.geometry.getAttribute('position').count, 0);
    expect(totalVerts).toBe(4 * 24);
  });
});
