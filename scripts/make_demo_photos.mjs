// Adds synthetic "photos", poses and a LiDAR-like mesh to the export made by make_demo_export.py,
// so the photo → splat pipeline can be tested without a phone. usage: node … <export-dir>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { preview } from 'vite';
import { bounds, buildPlan, collide, inside } from '../src/plan.ts';
import { launch } from './browser.mjs';

const out = process.argv[2];
if (!out) throw new Error('usage: make_demo_photos.mjs <export-dir>');
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const dir = 'public/tours/demo/';
const tour = read(`${dir}tour.json`);
const plan = buildPlan(tour, tour.rooms.map((r) => read(dir + r.scan)));
const W = 1280, H = 960, FOV = 58;

// Tour space → the rotated, shifted ARKit world of make_demo_export.py (salon centre = 3.1, 4.25).
const a = (17 * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), FLOOR = -1.42;
const turn = ([x, y, z]) => [x * c + z * s, y, -x * s + z * c];
const session = ([x, y, z]) => { const p = turn([x + 3.1, y, z + 4.25]); return [p[0] + 1.3, y + FLOOR, p[2] - 2.1]; };

let seed = 3;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const shots = [];
plan.rooms.forEach((room, index) => {
  const [lo, hi] = bounds(room.polygon), n = index === 0 ? 96 : 56;
  for (let i = 0; shots.filter((q) => q.room === index).length < n && i < 5000; i++) {
    const p = [lo[0] + rnd() * (hi[0] - lo[0]), lo[1] + rnd() * (hi[1] - lo[1])];
    const free = collide(plan, p, p);
    if (!inside(p, room.polygon) || Math.hypot(free[0] - p[0], free[1] - p[1]) > 1e-6) continue;
    // Look across the room, like the capture guide says, not at the nearest wall.
    const q = [lo[0] + rnd() * (hi[0] - lo[0]), lo[1] + rnd() * (hi[1] - lo[1])];
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) < Math.min(1.5, (hi[1] - lo[1]) * 0.6)) continue;
    shots.push({ room: index, at: [p[0], 0.8 + rnd() * 1.1, p[1]], yaw: Math.atan2(p[0] - q[0], p[1] - q[1]), pitch: -0.4 + rnd() * 0.6 });
  }
});

const server = await preview({ preview: { port: 5197, strictPort: true } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
await page.goto('http://127.0.0.1:5197/?tour=demo&ui=0&layer=model');
await page.waitForSelector('body[data-ready]');
mkdirSync(join(out, 'photos'), { recursive: true });
mkdirSync(join(out, 'mesh'), { recursive: true });
const f = H / 2 / Math.tan((FOV * Math.PI) / 360);
const records = [];
for (const [i, q] of shots.entries()) {
  const url = await page.evaluate(([q, W, H, FOV]) => window.tour.snapshot(q.at, q.yaw, q.pitch, FOV, W, H), [q, W, H, FOV]);
  const file = `photos/${String(i).padStart(4, '0')}.jpg`;
  writeFileSync(join(out, file), Buffer.from(url.split(',')[1], 'base64'));
  const [cy, sy, cp, sp] = [Math.cos(q.yaw), Math.sin(q.yaw), Math.cos(q.pitch), Math.sin(q.pitch)];
  const [x, y, z] = [[cy, 0, -sy], [sy * sp, cp, cy * sp], [sy * cp, -sp, cy * cp]].map(turn); // camera axes
  records.push({ file, room: q.room, width: W, height: H, manual: false, blurPixels: 0.5, transform: [...x, 0, ...y, 0, ...z, 0, ...session(q.at), 1], intrinsics: [f, 0, 0, 0, f, 0, W / 2, H / 2, 1] });
}
writeFileSync(join(out, 'photos/photos.json'), JSON.stringify(records));
await browser.close();

plan.rooms.forEach((room, index) => { // points on floor, ceiling and walls, laid out like the app's PLY
  const [lo, hi] = bounds(room.polygon), v = [];
  for (let i = 0; i < 12000; i++) v.push([lo[0] + rnd() * (hi[0] - lo[0]), rnd() > 0.4 ? 0 : room.walls[0].height, lo[1] + rnd() * (hi[1] - lo[1])]);
  for (const w of room.walls) for (let i = 0; i < w.length * 3500; i++) { const t = rnd() * w.length; v.push([w.a[0] + w.u[0] * t, rnd() * w.height, w.a[1] + w.u[1] * t]); }
  const header = `ply\nformat binary_little_endian 1.0\nelement vertex ${v.length}\n${['x', 'y', 'z', 'nx', 'ny', 'nz', 'coverage'].map((n) => `property float ${n}\n`).join('')}${['red', 'green', 'blue', 'inroom'].map((n) => `property uchar ${n}\n`).join('')}end_header\n`;
  const body = Buffer.alloc(v.length * 32);
  v.forEach((p, i) => session(p).forEach((q, k) => body.writeFloatLE(q, i * 32 + k * 4)));
  writeFileSync(join(out, `mesh/room-${index}.ply`), Buffer.concat([Buffer.from(header), body]));
});
console.log(`${records.length} synthetic photos → ${out}`);
process.exit();
