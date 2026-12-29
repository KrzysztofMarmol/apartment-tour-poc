import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { V2, V3 } from './types.ts';

const UP = new THREE.Vector3(0, 1, 0);

/** Collects primitives and emits one mesh per material, which keeps phones at ~100 draw calls. */
export class Batch {
  private parts: Map<THREE.Material, THREE.BufferGeometry[]>;
  private frame: THREE.Matrix4;
  constructor(frame = new THREE.Matrix4(), parts = new Map<THREE.Material, THREE.BufferGeometry[]>()) {
    this.frame = frame;
    this.parts = parts;
  }

  /** Same batch, local coordinates at a point turned about +Y. */
  at(p: V3, rotY = 0) {
    const m = new THREE.Matrix4().makeRotationAxis(UP, rotY).setPosition(...p);
    return new Batch(this.frame.clone().multiply(m), this.parts);
  }

  add(material: THREE.Material, geometry: THREE.BufferGeometry, p: V3 = [0, 0, 0], r: V3 = [0, 0, 0], metricUV = true) {
    let g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (metricUV) boxUV(g);
    g = g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...r)).setPosition(...p)).applyMatrix4(this.frame);
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
    g.clearGroups();
    if (!this.parts.has(material)) this.parts.set(material, []);
    this.parts.get(material)!.push(g);
    return this;
  }
  box(m: THREE.Material, size: V3, p: V3, r?: V3) { return this.add(m, new THREE.BoxGeometry(...size), p, r); }
  soft(m: THREE.Material, size: V3, p: V3, radius = 0.05, r?: V3) {
    return this.add(m, new RoundedBoxGeometry(...size, 3, Math.min(radius, ...size.map((v) => v / 2 - 0.001))), p, r);
  }
  cyl(m: THREE.Material, top: number, bottom: number, h: number, p: V3, r?: V3, seg = 20) { return this.add(m, new THREE.CylinderGeometry(top, bottom, h, seg), p, r); }

  /** Flat quad whose corners carry their own darkness: a cheap, texture-free soft shadow. */
  shade(m: THREE.Material, corners: V3[], alpha: number[]) {
    const g = new THREE.BufferGeometry();
    const order = [0, 1, 2, 0, 2, 3];
    g.setAttribute('position', new THREE.Float32BufferAttribute(order.flatMap((i) => corners[i]), 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(order.flatMap((i) => [1, 1, 1, alpha[i]]), 4));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(12), 2));
    g.computeVertexNormals();
    return this.add(m, g, [0, 0, 0], [0, 0, 0], false);
  }

  build(group: THREE.Object3D, { shadows = true } = {}) {
    for (const [material, parts] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(parts), material);
      parts.forEach((p) => p.dispose());
      const solid = material instanceof THREE.MeshStandardMaterial;
      mesh.castShadow = shadows && solid && !material.transparent;
      mesh.receiveShadow = solid;
      if (material.vertexColors) mesh.renderOrder = 1;
      group.add(mesh);
    }
    this.parts.clear();
    return group;
  }
}

/** Project UVs along the dominant axis, in metres, so grain keeps its real size on every part. */
function boxUV(g: THREE.BufferGeometry) {
  const p = g.getAttribute('position'), n = g.getAttribute('normal');
  g.computeBoundingBox();
  const size = g.boundingBox!.getSize(new THREE.Vector3());
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const [nx, ny, nz] = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
    let pair: V2 = nx >= ny && nx >= nz ? [z, y] : ny >= nz ? [x, z] : [x, y];
    const [du, dv] = nx >= ny && nx >= nz ? [size.z, size.y] : ny >= nz ? [size.x, size.z] : [size.x, size.y];
    if (dv > du) pair = [pair[1], pair[0]]; // grain (texture u) runs along the longer side
    uv.set(pair, i * 2);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
