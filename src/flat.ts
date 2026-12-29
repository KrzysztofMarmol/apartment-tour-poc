/** Builds the three.js scene for a plan: shell, furniture, soft shadows, dollhouse cutaway. */
import * as THREE from 'three';
import { Batch } from './batch.ts';
import * as F from './furniture.ts';
import type { Materials } from './materials.ts';
import { inside, type Plan, type PlanOpening, type PlanRoom, type PlanWall } from './plan.ts';
import type { V2, V3 } from './types.ts';

export interface WallView { group: THREE.Group; stub: THREE.Group; wall: PlanWall }
type Batches = Map<PlanWall, Batch>;
export interface Flat {
  root: THREE.Group;
  walls: WallView[];
  /** one per room first; a GLB may add its own */
  ceilings: THREE.Object3D[];
  /** dark wall tops, shown only in the plan view */
  caps: THREE.Group;
  /** per room: what a GLB may replace */
  furniture: THREE.Group[];
  shells: THREE.Group[];
}

const leadsNowhere = (o: PlanOpening) => o.kind !== 'window' && o.to === undefined;
const reachesFloor = (o: PlanOpening) => o.v0 < 0.08;

function wallFrame(w: PlanWall, y: number) {
  return new THREE.Matrix4().makeBasis(new THREE.Vector3(w.u[0], 0, w.u[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(w.n[0], 0, w.n[1]))
    .setPosition(w.a[0], y, w.a[1]);
}

/** Wall outline in (u, v) with openings cut out, clipped to `top`. */
function outline(w: PlanWall, top: number, e0 = 0, e1 = 0, margin = 0) {
  const s = new THREE.Shape().moveTo(-e0, 0);
  const cuts = w.openings.map((o) => ({ u0: Math.max(o.u0 - margin, 0.01), u1: Math.min(o.u1 + margin, w.length - 0.01), v0: reachesFloor(o) ? 0 : o.v0 - margin, v1: Math.min(o.v1 + margin, w.height - 0.02) }))
    .filter((o) => o.v0 < top - 0.01 && o.u1 > o.u0).sort((a, b) => a.u0 - b.u0);
  for (const o of cuts.filter((q) => q.v0 <= 0)) {
    s.lineTo(o.u0, 0).lineTo(o.u0, Math.min(o.v1, top - 0.001)).lineTo(o.u1, Math.min(o.v1, top - 0.001)).lineTo(o.u1, 0);
  }
  s.lineTo(w.length + e1, 0).lineTo(w.length + e1, top).lineTo(-e0, top).closePath();
  for (const o of cuts.filter((q) => q.v0 > 0)) {
    const v1 = Math.min(o.v1, top - 0.001);
    s.holes.push(new THREE.Path().moveTo(o.u0, o.v0).lineTo(o.u0, v1).lineTo(o.u1, v1).lineTo(o.u1, o.v0).closePath() as THREE.Path);
  }
  return s;
}

/** [from, to] stretches of the wall not interrupted by the given openings. */
function runs(w: PlanWall, cut: (o: PlanOpening) => boolean, pad = 0): V2[] {
  const out: V2[] = [];
  let from = 0;
  for (const o of w.openings.filter(cut).sort((a, b) => a.u0 - b.u0)) {
    if (o.u0 - pad - from > 0.02) out.push([from, o.u0 - pad]);
    from = Math.max(from, o.u1 + pad);
  }
  if (w.length - from > 0.02) out.push([from, w.length]);
  return out;
}

function buildWall(room: PlanRoom, w: PlanWall, m: Materials) {
  const { info } = room, t = w.thickness, h = w.height;
  const paint = m.colour(info.accentWalls?.includes(w.index) && info.accent ? info.accent : info.wall ?? '#f0eee8');
  // Run the slab on past outside corners so no gap shows; stop at corners that point into the room.
  const past = (u: number) => inside([w.a[0] + w.u[0] * u - w.n[0] * 0.03, w.a[1] + w.u[1] * u - w.n[1] * 0.03], room.polygon) ? 0 : t;
  const e0 = past(-0.03), e1 = past(w.length + 0.03);
  const frame = wallFrame(w, room.y);
  const b = new Batch(frame), stub = new Batch(frame), cap = new Batch(frame);

  const slab = new THREE.ExtrudeGeometry(outline(w, h, e0, e1), { depth: t, bevelEnabled: false });
  const [face, sides] = split(slab);
  b.add(paint, face, [0, 0, -t]).add(m.trim, sides, [0, 0, -t]);
  if (info.tiledTo) b.add(m.wallTile, new THREE.ExtrudeGeometry(outline(w, Math.min(info.tiledTo, h), 0, 0, 0.07), { depth: 0.009, bevelEnabled: false }));

  for (const [u0, u1] of runs(w, reachesFloor, 0.07)) {
    const long = u1 - u0;
    if (!info.tiledTo) b.box(m.trim, [long, 0.08, 0.013], [(u0 + u1) / 2, 0.04, 0.0065]);
    b.shade(m.shade, [[u0, 0, 0.014], [u1, 0, 0.014], [u1, 0.5, 0.014], [u0, 0.5, 0.014]], [0.2, 0.2, 0, 0]);
  }
  b.shade(m.shade, [[0, h - 0.55, 0.012], [w.length, h - 0.55, 0.012], [w.length, h, 0.012], [0, h, 0.012]], [0, 0, 0.13, 0.13]);
  for (const [near, far] of [[0, 0.45], [w.length, w.length - 0.45]]) {
    if (w.openings.some((o) => o.u0 < Math.max(near, far) && o.u1 > Math.min(near, far))) continue;
    b.shade(m.shade, near < far ? [[near, 0, 0.012], [far, 0, 0.012], [far, h, 0.012], [near, h, 0.012]] : [[far, 0, 0.012], [near, 0, 0.012], [near, h, 0.012], [far, h, 0.012]],
      near < far ? [0.15, 0, 0, 0.15] : [0, 0.15, 0.15, 0]);
  }

  for (const o of w.openings) {
    const width = o.u1 - o.u0, mid = (o.u0 + o.u1) / 2, tall = o.v1 - o.v0;
    if (o.kind === 'window') window_(b, m, o.u0, o.u1, reachesFloor(o) ? 0.02 : o.v0, o.v1, t);
    if (o.kind === 'door') {
      for (const s of [o.u0 - 0.035, o.u1 + 0.035]) b.box(m.trim, [0.07, o.v1 + 0.07, 0.022], [s, (o.v1 + 0.07) / 2, 0.011]);
      b.box(m.trim, [width, 0.07, 0.022], [mid, o.v1 + 0.035, 0.011]);
    }
    if (leadsNowhere(o)) { // the space behind was not scanned: close it
      if (o.kind === 'door') {
        b.box(m.frontDark, [width, tall, 0.045], [mid, o.v0 + tall / 2, -0.05]);
        b.box(m.brass, [0.12, 0.016, 0.016], [o.u1 - 0.12, 1.02, 0.015]).cyl(m.brass, 0.009, 0.009, 0.045, [o.u1 - 0.07, 1.02, -0.008], [Math.PI / 2, 0, 0], 10);
      } else b.box(paint, [width, tall, 0.02], [mid, o.v0 + tall / 2, -t + 0.02]);
    }
  }

  for (const [u0, u1] of runs(w, reachesFloor)) {
    const s0 = u0 === 0 ? e0 : 0, s1 = u1 === w.length ? e1 : 0;
    stub.box(m.trim, [u1 - u0 + s0 + s1, 0.1, t], [(u0 + u1 + s1 - s0) / 2, 0.05, -t / 2]);
  }
  for (const [u0, u1] of runs(w, () => true)) {
    const s0 = u0 === 0 ? e0 : 0, s1 = u1 === w.length ? e1 : 0;
    cap.box(m.ink, [u1 - u0 + s0 + s1, 0.01, t], [(u0 + u1 + s1 - s0) / 2, h + 0.012, -t / 2]);
  }
  for (const o of w.openings) if (o.kind === 'window') cap.box(m.pane, [o.u1 - o.u0, 0.01, t * 0.35], [(o.u0 + o.u1) / 2, h + 0.012, -t / 2]);

  return { body: b, stub, cap };
}

/** Extruded slabs: painted faces vs. reveals and ends. */
function split(g: THREE.ExtrudeGeometry) {
  const flat = g.index ? g.toNonIndexed() : g;
  return [0, 1].map((k) => {
    const out = new THREE.BufferGeometry();
    for (const name of ['position', 'normal']) {
      const src = flat.getAttribute(name).array as Float32Array;
      const parts = g.groups.filter((q) => q.materialIndex === k).map((q) => src.slice(q.start * 3, (q.start + q.count) * 3));
      const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) { all.set(p, at); at += p.length; }
      out.setAttribute(name, new THREE.BufferAttribute(all, 3));
    }
    return out;
  });
}

function window_(b: Batch, m: Materials, u0: number, u1: number, v0: number, v1: number, t: number) {
  const w = u1 - u0, h = v1 - v0, mid = (u0 + u1) / 2, f = 0.055, z = -t * 0.65;
  const bar = (x: number, y: number, bw: number, bh: number) => b.box(m.trim, [bw, bh, 0.06], [x, y, z]);
  bar(mid, v0 + f / 2, w, f); bar(mid, v1 - f / 2, w, f);
  bar(u0 + f / 2, v0 + h / 2, f, h); bar(u1 - f / 2, v0 + h / 2, f, h);
  if (w > 1.05) bar(mid, v0 + h / 2, f * 1.5, h);
  b.box(m.steel, [0.02, 0.12, 0.02], [mid + (w > 1.05 ? 0 : w / 2 - 0.03), v0 + h * 0.45, z + 0.04]);
  b.add(m.daylight, new THREE.PlaneGeometry(w, h), [mid, v0 + h / 2, z]);
  if (v0 > 0.3) b.soft(m.trim, [w + 0.1, 0.03, t * 0.65 + 0.1], [mid, v0 - 0.012, z + (t * 0.65 + 0.1) / 2], 0.008);
}

function polygonGeometry(poly: V2[], y: number, up: boolean) {
  const g = new THREE.ShapeGeometry(new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, -z))));
  g.rotateX(-Math.PI / 2);
  if (!up) { g.scale(1, -1, 1); const i = g.index!; for (let k = 0; k < i.count; k += 3) { const a = i.getX(k); i.setX(k, i.getX(k + 1)); i.setX(k + 1, a); } g.computeVertexNormals(); }
  return g.translate(0, y, 0);
}

function nearestWall(room: PlanRoom, x: number, z: number) {
  let best: { wall: PlanWall; u: number; gap: number } | undefined;
  for (const wall of room.walls) {
    const dx = x - wall.a[0], dz = z - wall.a[1];
    const u = dx * wall.u[0] + dz * wall.u[1], gap = Math.abs(dx * wall.n[0] + dz * wall.n[1]);
    if (u > -0.1 && u < wall.length + 0.1 && (!best || gap < best.gap)) best = { wall, u, gap };
  }
  return best;
}

function decorate(room: PlanRoom, floor: Batch, ceiling: Batch, onWall: Batches, m: Materials) {
  const { placement: p, decor = [] } = room.info, c = Math.cos(p.rotY), s = Math.sin(p.rotY);
  for (const d of decor) {
    const x = d.x * c + d.z * s + p.x, z = -d.x * s + d.z * c + p.z, turn = (d.rotY ?? 0) + p.rotY;
    const [w, h] = d.size ?? [0.6, 0.8];
    if (d.type === 'rug') F.rug(floor.at([x, room.y, z], turn), m, w, h, d.color);
    else if (d.type === 'plant') { F.plant(floor.at([x, room.y, z], turn), m, h); blob(floor.at([x, room.y, z]), m, 0.3, 0.3, 0.35); }
    else if (d.type === 'pendant') F.pendant(ceiling.at([x, room.y, z]), m, room.walls[0]?.height ?? 2.6, d.y ?? 0.8);
    else {
      const hit = nearestWall(room, x, z);
      if (!hit) continue;
      const on = onWall.get(hit.wall)!.at([hit.u, 0, 0]);
      if (d.type === 'picture') F.picture(on, m, w, h, d.y ?? 1.55, d.color);
      if (d.type === 'mirror') F.mirror(on, m, w, h, d.y ?? 1.45);
      if (d.type === 'curtains') F.curtains(on, m, w, h);
    }
  }
}

/** Soft contact shadow around a footprint. */
function blob(b: Batch, m: Materials, w: number, d: number, alpha: number, spread = 0.16) {
  const y = 0.02, x0 = w / 2 - 0.02, z0 = d / 2 - 0.02, x1 = w / 2 + spread, z1 = d / 2 + spread;
  b.shade(m.shade, [[-x0, y, z0], [x0, y, z0], [x0, y, -z0], [-x0, y, -z0]], [alpha, alpha, alpha, alpha]);
  const ring: [V3, V3, V3, V3][] = [
    [[-x1, y, z1], [x1, y, z1], [x0, y, z0], [-x0, y, z0]], [[x1, y, z1], [x1, y, -z1], [x0, y, -z0], [x0, y, z0]],
    [[x1, y, -z1], [-x1, y, -z1], [-x0, y, -z0], [x0, y, -z0]], [[-x1, y, -z1], [-x1, y, z1], [-x0, y, z0], [-x0, y, -z0]],
  ];
  for (const q of ring) b.shade(m.shade, q, [0, 0, alpha, alpha]);
}

export function buildFlat(plan: Plan, m: Materials): Flat {
  const onWall: Batches = new Map(); // wall-mounted objects join their wall's batch, so walls are built last
  const root = new THREE.Group(), ceilings: THREE.Object3D[] = [], caps = new THREE.Group();
  const walls: WallView[] = [], furniture: THREE.Group[] = [], shells: THREE.Group[] = [];

  plan.rooms.forEach((room, index) => {
    const shell = new THREE.Group(), stuff = new THREE.Group();
    const ground = new Batch(), items = new Batch(), ceilingBatch = new Batch();
    const floor = { oak: m.oakFloor, tile: m.tileFloor, carpet: m.carpet }[room.info.floor ?? 'oak'];
    // World-aligned UVs keep the pattern running through every doorway.
    const slab = polygonGeometry(room.polygon, room.y, true), p = slab.getAttribute('position'), uv = slab.getAttribute('uv');
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i), p.getZ(i));
    ground.add(floor, slab, [0, 0, 0], [0, 0, 0], false);

    const height = Math.max(...room.walls.map((w) => w.height), 2.2);
    ceilingBatch.add(m.ceiling, polygonGeometry(room.polygon, room.y + height, false));
    for (const w of room.walls) {
      const { body, stub, cap } = buildWall(room, w, m);
      const view: WallView = { group: new THREE.Group(), stub: new THREE.Group(), wall: w };
      stub.build(view.stub, { shadows: false });
      view.stub.visible = false;
      cap.build(caps, { shadows: false });
      onWall.set(w, body);
      walls.push(view);
      shell.add(view.group, view.stub);
      const edge = new Batch(wallFrame(w, room.y));
      for (const [u0, u1] of runs(w, (o) => o.to !== undefined)) edge.shade(m.shade, [[u0, 0.005, 0.55], [u1, 0.005, 0.55], [u1, 0.005, 0], [u0, 0.005, 0]], [0, 0, 0.24, 0.24]);
      edge.build(shell);
    }

    const storages = room.objects.filter((o) => o.category === 'storage');
    const kitchen = room.objects.some((o) => ['stove', 'oven', 'refrigerator'].includes(o.category));
    for (const o of room.objects) {
      const [w, h, d] = o.size, bottom = o.center[1] - h / 2 - room.y;
      const builtIn = storages.some((s) => s !== o && Math.hypot(s.center[0] - o.center[0], s.center[2] - o.center[2]) < Math.max(s.size[0], s.size[2]) / 2 && s.center[1] - s.size[1] / 2 - room.y < 0.3);
      const ctx: F.Context = { m, bottom, kitchen, builtIn };
      // High objects hang on a wall: attach them, so they vanish with it in the dollhouse view.
      const hit = bottom > 0.9 ? nearestWall(room, o.center[0], o.center[2]) : undefined;
      if (hit && hit.gap < d / 2 + 0.35) {
        const turn = o.rotY - Math.atan2(hit.wall.n[0], hit.wall.n[1]);
        F.furnish(o.category)(onWall.get(hit.wall)!.at([hit.u, bottom, hit.gap], turn), w, h, d, ctx);
      } else {
        F.furnish(o.category)(items.at([o.center[0], room.y + (builtIn || bottom > 0.3 ? bottom : 0), o.center[2]], o.rotY), w, h, d, ctx);
        if (!builtIn && bottom < 0.3) blob(ground.at([o.center[0], room.y, o.center[2]], o.rotY), m, w, d, 0.38);
      }
    }
    decorate(room, items, ceilingBatch, onWall, m);
    ground.build(shell, { shadows: false });
    items.build(stuff);
    ceilings[index] = ceilingBatch.build(new THREE.Group());
    furniture[index] = stuff;
    shells[index] = shell;
    root.add(shell, stuff, ceilings[index]);
  });

  const sills = new Batch();
  for (const p of plan.passages) sills.add(m.oak, polygonGeometry(p.corners, plan.rooms[p.rooms[0]].y + 0.001, true));
  sills.build(root, { shadows: false });
  for (const view of walls) onWall.get(view.wall)!.build(view.group);
  root.add(caps);
  return { root, walls, ceilings, caps, furniture, shells };
}
