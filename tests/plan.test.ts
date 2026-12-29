import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { area, autoView, blocked, buildPlan, collide, dist, labelPoint, inside, roomAt, route, walkable } from '../src/plan.ts';
import type { ScanRoom, Tour, V2 } from '../src/types.ts';

const root = new URL('../public/tours/demo/', import.meta.url);
const read = (p: string) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const tour: Tour = read('tour.json');
const plan = buildPlan(tour, tour.rooms.map((r) => read(r.scan)));
const id = (name: string) => tour.rooms.findIndex((r) => r.id === name);

/** Two 4×3 rooms sharing a wall at x=4; only the left one saw the door. */
function twoRooms(gap: number): { tour: Tour; scans: ScanRoom[] } {
  const room = (door: boolean): ScanRoom => {
    const c: V2[] = [[-2, -1.5], [2, -1.5], [2, 1.5], [-2, 1.5]];
    return {
      polygon: c, objects: [],
      walls: c.map((a, i) => {
        const b = c[(i + 1) % 4], l = dist(a, b), u: V2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        return { index: i, height: 2.6, origin: [a[0], 0, a[1]], u: [u[0], 0, u[1]], n: [-u[1], 0, u[0]], length: l,
          openings: door && i === 1 ? [{ kind: 'door' as const, u0: 1, u1: 1.9, v0: 0, v1: 2 }] : [] };
      }),
    };
  };
  const info = (n: string, x: number) => ({ id: n, label: n, scan: '', placement: { x, z: 0, rotY: 0 } });
  return { tour: { format: 'apartment-tour/1', id: 't', title: 't', rooms: [info('a', 0), info('b', 4 + gap)] }, scans: [room(true), room(false)] };
}

test('demo flat: areas match the source plan', () => {
  assert.equal(plan.rooms.length, 5);
  assert.ok(Math.abs(area(plan.rooms[id('salon')].polygon) - 6.2 * 3.9) < 0.01);
  assert.ok(Math.abs(area(plan.rooms[id('lazienka')].polygon) - 2.28 * 2.18) < 0.01);
});

test('demo flat: every room is reachable through a doorway', () => {
  assert.equal(plan.passages.length, 4);
  for (let i = 0; i < 5; i++) assert.ok(route(plan, id('kuchnia'), i), tour.rooms[i].id);
  assert.equal(route(plan, id('kuchnia'), id('lazienka'))!.length, 3); // salon, hall, bathroom
});

test('a door seen from one side opens both walls; a far wall is not a partition', () => {
  const near = twoRooms(0.12), far = twoRooms(1.5);
  const joined = buildPlan(near.tour, near.scans);
  assert.equal(joined.passages.length, 1);
  assert.equal(joined.rooms[1].walls.flatMap((w) => w.openings).length, 1);
  assert.ok(joined.rooms[0].walls[1].thickness < 0.07);
  const apart = buildPlan(far.tour, far.scans);
  assert.equal(apart.passages.length, 0);
  assert.equal(route(apart, 0, 1), null);
});

test('rotated placement keeps rooms joined', () => {
  const { tour: t, scans } = twoRooms(0.12);
  const r = 0.4;
  for (const room of t.rooms) { const x = room.placement.x; room.placement = { x: x * Math.cos(r), z: -x * Math.sin(r), rotY: r }; }
  assert.equal(buildPlan(t, scans).passages.length, 1);
});

test('walking: through the doorway yes, through the wall no', () => {
  const { tour: t, scans } = twoRooms(0.12);
  const p = buildPlan(t, scans);
  const go = (from: V2, dx: number, dz: number, steps: number) => { let at = from; for (let i = 0; i < steps; i++) at = collide(p, at, [at[0] + dx, at[1] + dz]); return at; };
  assert.equal(roomAt(p, go([1, -0.05], 0.08, 0, 40)), 1);
  assert.equal(roomAt(p, go([1, 1.2], 0.08, 0, 40)), 0);
});

test('walking 20 000 random steps never leaves the flat or enters furniture', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const start = autoView(plan, id('salon'));
  let at: V2 = [start.x, start.z], heading = 0;
  const visited = new Set<number>();
  for (let i = 0; i < 20000; i++) {
    if (i % 40 === 0) heading = rnd() * Math.PI * 2;
    at = collide(plan, at, [at[0] + Math.cos(heading) * 0.1, at[1] + Math.sin(heading) * 0.1]);
    assert.ok(walkable(plan, at), `escaped at ${at}`);
    visited.add(roomAt(plan, at));
  }
  assert.ok(visited.size >= 4);
});

test('auto view stands in the open, inside its own room', () => {
  plan.rooms.forEach((r, i) => {
    const v = autoView(plan, i);
    assert.equal(roomAt(plan, [v.x, v.z]), i);
    assert.deepEqual(collide(plan, [v.x, v.z], [v.x, v.z]), [v.x, v.z]);
  });
});

test('label point of an L-shaped room is inside it', () => {
  const l: V2[] = [[0, 0], [6, 0], [6, 1.2], [1.2, 1.2], [1.2, 6], [0, 6]];
  assert.ok(inside(labelPoint(l), l));
});

test('walls hide what is behind them, doorways do not', () => {
  const { tour: t, scans } = twoRooms(0.12);
  const p = buildPlan(t, scans);
  assert.equal(blocked(p, [1, -0.05], [3.5, -0.05]), false);
  assert.equal(blocked(p, [1, 1.2], [3.5, 1.2]), true);
});
