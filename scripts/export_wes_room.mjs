// Turns a room rebuilt with the scan-to-threejs skill (a RoomModule in Wes Bos's repo) into a GLB for this viewer.
// usage: node scripts/export_wes_room.mjs <path to 3d-model-anything> <room id> <tour id> <tour room id>
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch } from './browser.mjs';

const [repo, roomId, tourId, target] = process.argv.slice(2);
if (!target) { console.error('usage: export_wes_room.mjs <3d-model-anything> <room id> <tour id> <tour room id>'); process.exit(1); }
const config = `public/tours/${tourId}/tour.json`;
const tour = JSON.parse(readFileSync(config, 'utf8'));
const entry = tour.rooms.find((r) => r.id === target);
if (!entry) { console.error(`${config} has no room "${target}": ${tour.rooms.map((r) => r.id).join(', ')}`); process.exit(1); }

// A temporary page inside his viewer app, so his imports, textures and Vite config apply unchanged.
const app = resolve(repo, 'apps/room-viewer'), page = join(app, 'tools/export-glb.html');
writeFileSync(page, `<!doctype html><script type="module">
import { roomById } from '../../../demos/index.ts';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
const id = ${JSON.stringify(roomId)}, def = roomById(id);
if (def.id !== id) throw new Error('No room "' + id + '" in demos/index.ts');
const loaded = new Promise((done) => { THREE.DefaultLoadingManager.onLoad = done; setTimeout(done, 20000); });
const room = await def.build();
await loaded;
// Names of the walls and ceilings survive as glTF extras; the viewer needs them for the dollhouse cutaway.
room.walls.forEach((w, i) => { w.group.userData = { scanWall: Number(/(\\d+)\\D*$/.exec(w.def.name)?.[1] ?? i) }; w.group.visible = true; });
room.ceiling.forEach((c) => { c.userData = { scanCeiling: true }; c.visible = true; });
const drop = [];
room.group.traverse((o) => { if (o.isLight || o.isSprite || (o.isMesh && [o.material].flat().some((m) => m.isShaderMaterial))) drop.push(o); });
drop.forEach((o) => o.removeFromParent());
// The exporter draws textures onto a canvas, which raw data textures do not allow.
const seen = new Map();
const drawable = (t) => {
  if (seen.has(t)) return seen.get(t);
  const { data, width, height } = t.image ?? {};
  let out = t.image && !t.image.data ? t : null;
  if (data && data.length === width * height * 4 && data.BYTES_PER_ELEMENT === 1) {
    const c = document.createElement('canvas'); c.width = width; c.height = height;
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
    out = new THREE.CanvasTexture(c);
    for (const k of ['wrapS', 'wrapT', 'colorSpace', 'channel', 'flipY', 'rotation']) out[k] = t[k];
    out.repeat.copy(t.repeat); out.offset.copy(t.offset); out.center.copy(t.center);
  }
  seen.set(t, out);
  return out;
};
room.group.traverse((o) => { for (const m of [o.material ?? []].flat()) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap']) if (m[k]) m[k] = drawable(m[k]); });
const glb = await new GLTFExporter().parseAsync(room.group, { binary: true, maxTextureSize: 1024 });
window.dropped = drop.length;
window.url = URL.createObjectURL(new Blob([glb]));
const a = document.createElement('a'); a.href = window.url; a.download = id + '.glb'; a.id = 'save'; a.textContent = 'save'; document.body.append(a);
</script>`);
let failure;
mkdirSync('.cache', { recursive: true });
const raw = `.cache/${roomId}.glb`;
try {
  const { createServer } = await import(pathToFileURL(createRequire(join(resolve(repo), 'package.json')).resolve('vite')).href);
  const server = await createServer({ configFile: join(app, 'vite.config.ts'), server: { port: 5194, strictPort: true }, logLevel: 'error' });
  await server.listen();
  const browser = await launch();
  const tab = await browser.newPage();
  tab.on('pageerror', (e) => { failure = e; });
  await tab.goto('http://127.0.0.1:5194/tools/export-glb.html');
  const link = tab.locator('#save');
  for (let i = 0; i < 90 && !failure && !(await link.count()); i++) await tab.waitForTimeout(1000);
  if (failure) throw failure;
  const [download] = await Promise.all([tab.waitForEvent('download'), link.click()]);
  await download.saveAs(raw);
  console.log(`${raw}: ${(statSync(raw).size / 2 ** 20).toFixed(1)} MiB, ${await tab.evaluate(() => window.dropped)} lights/shader effects left out`);
  await browser.close();
  await server.close();
} finally { rmSync(page, { force: true }); }

const out = `public/tours/${tourId}/models/${target}.glb`;
mkdirSync(`public/tours/${tourId}/models`, { recursive: true });
execFileSync('npx', ['gltf-transform', 'optimize', raw, out, '--compress', 'meshopt', '--texture-compress', 'webp', '--texture-size', '1024', '--join-named', 'false', '--flatten', 'false', '--simplify', 'false'], { stdio: ['ignore', 'ignore', 'inherit'] });
Object.assign(entry, { model: `models/${target}.glb`, modelReplaces: 'room' });
writeFileSync(config, `${JSON.stringify(tour, null, 2)}\n`);
console.log(`${out}: ${(statSync(out).size / 2 ** 20).toFixed(1)} MiB → linked in ${config}`);
process.exit();
