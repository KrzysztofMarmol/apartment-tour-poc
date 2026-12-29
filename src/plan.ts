/** Pure 2D floor-plan maths: no three.js, no DOM, so it is unit-testable in Node. */
import type { ScanOpening, ScanRoom, Tour, TourRoom, V2, V3 } from './types.ts';

export interface PlanOpening extends ScanOpening { /** leads into another scanned room */ to?: number }
export interface PlanWall {
  room: number; index: number;
  a: V2; b: V2; u: V2; n: V2; // n points into the room
  length: number; height: number; thickness: number;
  openings: PlanOpening[];
}
export interface PlanObject { category: string; center: V3; size: V3; rotY: number }
export interface Passage { rooms: [number, number]; centre: V2; corners: V2[]; height: number }
export interface PlanRoom { info: TourRoom; polygon: V2[]; walls: PlanWall[]; objects: PlanObject[]; y: number }
export interface Segment { a: V2; b: V2 }
export interface Obstacle { c: V2; half: V2; rotY: number; top: number }
export interface Plan { rooms: PlanRoom[]; passages: Passage[]; segments: Segment[]; obstacles: Obstacle[]; min: V2; max: V2; height: number }
export interface View { x: number; z: number; yaw: number }

const MAX_PARTITION = 0.6; // two scanned faces closer than this are one physical wall
const EXTERIOR = 0.18;
export const BODY = 0.2;

const dot = (a: V2, b: V2) => a[0] * b[0] + a[1] * b[1];
const sub = (a: V2, b: V2): V2 => [a[0] - b[0], a[1] - b[1]];
const along = (a: V2, u: V2, t: number): V2 => [a[0] + u[0] * t, a[1] + u[1] * t];
export const dist = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function area(poly: V2[]) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    s += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(s) / 2;
}

export function inside(p: V2, poly: V2[]) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if (zi > p[1] !== zj > p[1] && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

function closest(p: V2, a: V2, b: V2): V2 {
  const d = sub(b, a), l = dot(d, d);
  const t = l ? Math.max(0, Math.min(1, dot(sub(p, a), d) / l)) : 0;
  return along(a, d, t);
}
const edgeDistance = (p: V2, poly: V2[]) =>
  Math.min(...poly.map((a, i) => dist(p, closest(p, a, poly[(i + 1) % poly.length]))));

export function bounds(points: V2[]): [V2, V2] {
  const xs = points.map((p) => p[0]), zs = points.map((p) => p[1]);
  return [[Math.min(...xs), Math.min(...zs)], [Math.max(...xs), Math.max(...zs)]];
}

/** The point farthest from every edge: a label there never sits on a wall, even in an L-shaped room. */
export function labelPoint(poly: V2[]): V2 {
  const [lo, hi] = bounds(poly);
  let best: V2 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2], score = -1;
  const mid = best;
  const N = 24;
  for (let i = 1; i < N; i++) for (let j = 1; j < N; j++) {
    const p: V2 = [lo[0] + ((hi[0] - lo[0]) * i) / N, lo[1] + ((hi[1] - lo[1]) * j) / N];
    if (!inside(p, poly)) continue;
    const s = edgeDistance(p, poly) - dist(p, mid) * 0.05; // prefer the middle of a long room
    if (s > score) { score = s; best = p; }
  }
  return best;
}

function place(room: ScanRoom, info: TourRoom, index: number): PlanRoom {
  const { x, z, y = 0, rotY } = info.placement;
  const c = Math.cos(rotY), s = Math.sin(rotY);
  const dir = (px: number, pz: number): V2 => [px * c + pz * s, -px * s + pz * c]; // three.js rotation.y
  const pt = (px: number, pz: number): V2 => { const d = dir(px, pz); return [d[0] + x, d[1] + z]; };
  const top = Math.max(...room.walls.map((w) => w.height)); // a wall scanned too low would leave a gap under the ceiling
  const walls = room.walls.map((w): PlanWall => {
    const a = pt(w.origin[0], w.origin[2]), u = dir(w.u[0], w.u[2]);
    return {
      room: index, index: w.index, a, u, b: along(a, u, w.length), n: dir(w.n[0], w.n[2]),
      length: w.length, height: top, thickness: EXTERIOR, openings: w.openings.map((o) => ({ ...o })),
    };
  });
  let polygon = room.polygon?.length ? room.polygon.map((p) => pt(p[0], p[1])) : null;
  if (!polygon) { // older RoomPlan exports carry no floor outline
    const [lo, hi] = bounds(walls.flatMap((w) => [w.a, w.b]));
    polygon = [lo, [hi[0], lo[1]], hi, [lo[0], hi[1]]];
  }
  const objects = room.objects.map((o) => {
    const p = pt(o.center[0], o.center[2]);
    return { category: o.category, center: [p[0], o.center[1] + y, p[1]] as V3, size: o.size, rotY: o.rotY + rotY };
  });
  return { info, polygon, walls, objects, y };
}

/**
 * Every room is scanned from the inside, so one physical partition shows up as two faces.
 * Pair them: split the thickness between both and make a doorway seen from one side a hole in both.
 */
function pairWalls(rooms: PlanRoom[]): Passage[] {
  const passages: Passage[] = [];
  const walls = rooms.flatMap((r) => r.walls);
  for (const w of walls) for (const o of walls) {
    if (o.room === w.room || Math.abs(rooms[o.room].y - rooms[w.room].y) > 0.3 || dot(w.n, o.n) > -0.95) continue;
    const gap = -dot(sub(o.a, w.a), w.n); // o sits behind w
    if (gap < -0.05 || gap > MAX_PARTITION) continue;
    const s = [dot(sub(o.a, w.a), w.u), dot(sub(o.b, w.a), w.u)].sort((p, q) => p - q);
    if (Math.min(s[1], w.length) - Math.max(s[0], 0) < 0.1) continue;
    w.thickness = Math.min(w.thickness, Math.max(gap / 2, 0.02));

    for (const door of w.openings) {
      if (door.kind === 'window' || door.to !== undefined) continue;
      const mid = (door.u0 + door.u1) / 2;
      if (mid < s[0] || mid > s[1]) continue;
      const toOther = (t: number) => dot(sub(along(w.a, w.u, t), o.a), o.u);
      const t = [toOther(door.u0), toOther(door.u1)].sort((p, q) => p - q);
      const twin = o.openings.find((q) => q.kind !== 'window' && q.u0 < t[1] - 0.2 && q.u1 > t[0] + 0.2);
      if (twin) twin.to = w.room;
      else o.openings.push({ kind: door.kind, u0: Math.max(t[0], 0), u1: Math.min(t[1], o.length), v0: 0, v1: Math.min(door.v1, o.height - 0.05), to: w.room });
      door.to = o.room;
      door.v0 = 0;
      const back = (p: V2): V2 => along(p, w.n, -Math.max(gap, 0));
      const p0 = along(w.a, w.u, door.u0), p1 = along(w.a, w.u, door.u1);
      passages.push({
        rooms: [w.room, o.room], corners: [p0, p1, back(p1), back(p0)],
        centre: along(along(w.a, w.u, mid), w.n, -Math.max(gap, 0) / 2), height: door.v1,
      });
    }
  }
  return passages;
}

const NOT_AN_OBSTACLE = new Set(['television', 'stairs']);

export function buildPlan(tour: Tour, scans: ScanRoom[]): Plan {
  const rooms = scans.map((s, i) => place(s, tour.rooms[i], i));
  const passages = pairWalls(rooms);
  const segments: Segment[] = [];
  for (const w of rooms.flatMap((r) => r.walls)) {
    let from = 0;
    for (const o of w.openings.filter((q) => q.to !== undefined).sort((p, q) => p.u0 - q.u0)) {
      if (o.u0 > from) segments.push({ a: along(w.a, w.u, from), b: along(w.a, w.u, o.u0) });
      from = Math.max(from, o.u1);
    }
    if (w.length > from) segments.push({ a: along(w.a, w.u, from), b: w.b });
  }
  const obstacles = rooms.flatMap((r) => r.objects
    .filter((o) => !NOT_AN_OBSTACLE.has(o.category) && o.center[1] - o.size[1] / 2 - r.y < 1.2 && o.size[1] > 0.12)
    .map((o): Obstacle => ({ c: [o.center[0], o.center[2]], half: [o.size[0] / 2, o.size[2] / 2], rotY: o.rotY, top: o.center[1] + o.size[1] / 2 - r.y })));
  const [min, max] = bounds(rooms.flatMap((r) => r.polygon));
  return { rooms, passages, segments, obstacles, min, max, height: Math.max(...rooms.flatMap((r) => r.walls.map((w) => w.height + r.y))) };
}

export function roomAt(plan: Plan, p: V2) { return plan.rooms.findIndex((r) => inside(p, r.polygon)); }
export function walkable(plan: Plan, p: V2) {
  return roomAt(plan, p) >= 0 || plan.passages.some((q) => inside(p, q.corners));
}

/** Push a body out of walls and furniture. Callers keep steps shorter than BODY, so it cannot tunnel. */
export function collide(plan: Plan, from: V2, to: V2, radius = BODY): V2 {
  let p: V2 = [...to];
  for (let pass = 0; pass < 4; pass++) {
    for (const o of plan.obstacles) {
      const c = Math.cos(o.rotY), s = Math.sin(o.rotY), d = sub(p, o.c);
      const l: V2 = [d[0] * c - d[1] * s, d[0] * s + d[1] * c]; // world → box
      const q: V2 = [Math.max(-o.half[0], Math.min(o.half[0], l[0])), Math.max(-o.half[1], Math.min(o.half[1], l[1]))];
      let e = sub(l, q), len = Math.hypot(...e);
      if (len >= radius) continue;
      let out: V2;
      if (len > 1e-6) out = along(q, [e[0] / len, e[1] / len], radius);
      else { // centre is inside the box: leave through the nearest side
        const dx = o.half[0] - Math.abs(l[0]), dz = o.half[1] - Math.abs(l[1]);
        out = dx < dz ? [Math.sign(l[0] || 1) * (o.half[0] + radius), l[1]] : [l[0], Math.sign(l[1] || 1) * (o.half[1] + radius)];
      }
      p = [out[0] * c + out[1] * s + o.c[0], -out[0] * s + out[1] * c + o.c[1]];
    }
    for (const w of plan.segments) {
      const q = closest(p, w.a, w.b), e = sub(p, q), len = Math.hypot(...e);
      if (len < radius && len > 1e-6) p = along(q, [e[0] / len, e[1] / len], radius);
    }
  }
  const clear = (q: V2) => walkable(plan, q) && plan.segments.every((w) => dist(q, closest(q, w.a, w.b)) > radius * 0.6);
  return clear(p) ? p : from; // wedged between two things: stay put
}

export function blocked(plan: Pick<Plan, 'segments'>, p: V2, q: V2) {
  const cross = (a: V2, b: V2, c: V2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  return plan.segments.some(({ a, b }) => cross(p, q, a) * cross(p, q, b) < 0 && cross(a, b, p) * cross(a, b, q) < 0);
}

/** Free space around a point: distance to the nearest wall or furniture box. */
function clearance(plan: Plan, p: V2) {
  let best = Math.min(...plan.segments.map((w) => dist(p, closest(p, w.a, w.b))));
  for (const o of plan.obstacles) {
    const c = Math.cos(o.rotY), s = Math.sin(o.rotY), d = sub(p, o.c);
    const dx = Math.abs(d[0] * c - d[1] * s) - o.half[0], dz = Math.abs(d[0] * s + d[1] * c) - o.half[1];
    best = Math.min(best, dx < 0 && dz < 0 ? 0 : Math.hypot(Math.max(dx, 0), Math.max(dz, 0)));
  }
  return best;
}

/** Tall furniture as line segments: a wardrobe spoils a view just like a wall does. */
const tallEdges = (plan: Plan): Segment[] => plan.obstacles.filter((o) => o.top > 1.35).flatMap((o) => {
  const c = Math.cos(o.rotY), s = Math.sin(o.rotY), [w, d] = o.half;
  const k = ([[-w, -d], [w, -d], [w, d], [-w, d]] as V2[]).map(([x, z]): V2 => [o.c[0] + x * c + z * s, o.c[1] - x * s + z * c]);
  return k.map((a, i) => ({ a, b: k[(i + 1) % 4] }));
});

/** A photographer's spot: stand where the widest view of the room's own floor area fits in frame. */
export function autoView(plan: Plan, index: number): View {
  const { polygon, info } = plan.rooms[index];
  if (info.view) {
    const { x, z, rotY } = info.placement, c = Math.cos(rotY), s = Math.sin(rotY), v = info.view;
    return { x: v.x * c + v.z * s + x, z: -v.x * s + v.z * c + z, yaw: (v.yaw * Math.PI) / 180 + rotY };
  }
  const [lo, hi] = bounds(polygon);
  const cells: V2[] = [];
  for (let x = lo[0] + 0.125; x < hi[0]; x += 0.25) for (let z = lo[1] + 0.125; z < hi[1]; z += 0.25) if (inside([x, z], polygon)) cells.push([x, z]);
  const label = labelPoint(polygon), tall = { segments: tallEdges(plan) };
  let best: View = { x: label[0], z: label[1], yaw: 0 }, score = -1;
  for (const p of cells) {
    if (clearance(plan, p) < 0.35) continue;
    const seen = cells.filter((q) => dist(p, q) > 0.5 && !blocked(plan, p, q)).map((q) => ({ yaw: Math.atan2(p[0] - q[0], p[1] - q[1]), d: blocked(tall, p, q) ? -1 : dist(p, q) }));
    for (let k = 0; k < 24; k++) {
      const yaw = (k * Math.PI) / 12;
      let s = 0;
      for (const q of seen) {
        const off = Math.abs(Math.atan2(Math.sin(q.yaw - yaw), Math.cos(q.yaw - yaw)));
        if (off < 0.62) s += Math.min(q.d, 3);
      }
      if (s > score) { score = s; best = { x: p[0], z: p[1], yaw }; }
    }
  }
  return best;
}

/** Doorway-by-doorway route between two rooms (breadth-first), as the points to walk through. */
export function route(plan: Plan, from: number, to: number): V2[] | null {
  const prev = new Map<number, { room: number; via: V2 }>();
  const queue = [from];
  while (queue.length) {
    const at = queue.shift()!;
    if (at === to) break;
    for (const p of plan.passages) {
      if (!p.rooms.includes(at)) continue;
      const next = p.rooms[0] === at ? p.rooms[1] : p.rooms[0];
      if (next === from || prev.has(next)) continue;
      prev.set(next, { room: at, via: p.centre });
      queue.push(next);
    }
  }
  const path: V2[] = [];
  for (let at = to; at !== from;) {
    const step = prev.get(at);
    if (!step) return null; // not connected (e.g. the hall was never scanned)
    path.unshift(step.via);
    at = step.room;
  }
  return path;
}

/** Room size along its own dominant wall direction. */
export function extents(room: PlanRoom): [number, number] {
  const long = [...room.walls].sort((a, b) => b.length - a.length)[0];
  if (!long) return [0, 0];
  const span = (d: V2) => { const t = room.polygon.map((p) => dot(p, d)); return Math.max(...t) - Math.min(...t); };
  return [span(long.u), span(long.n)];
}
