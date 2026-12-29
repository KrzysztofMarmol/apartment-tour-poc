/** Camera, input and rendering. Draws only when something changed, so an idle embed costs nothing. */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildFlat, type Flat } from './flat.ts';
import { createMaterials } from './materials.ts';
import { autoView, blocked, collide, dist, roomAt, route, walkable, type Plan, type View } from './plan.ts';
import type { Layer, Mode, Tour, V2, V3 } from './types.ts';

const EYE = 1.58;
const SPEED = 1.9, RUN = 3.6;

export interface Pose extends View { pitch: number }
export interface Frame { mode: Mode; moving: boolean; at: V2; yaw: number; room: number; project(p: V3): { x: number; y: number; visible: boolean }; eye: V3 }
export interface Viewer {
  setMode(mode: Mode): void;
  goToRoom(index: number): void;
  /** −1…1 joystick axes: x strafes, y walks forward */
  steer(x: number, y: number): void;
  pose(): Pose;
  mode(): Mode;
  /** resolves once optional GLB rooms are in */
  loadModels(base: string): Promise<void>;
  /** real-photo layer; reports download progress 0…1 */
  loadSplat(base: string, onProgress: (p: number) => void): Promise<void>;
  setLayer(layer: Layer): void;
  /** renders one frame from any camera and returns it as a JPEG data URL (tests, synthetic captures) */
  snapshot(at: V3, yaw: number, pitch: number, fov: number, width: number, height: number): string;
}
interface CameraPose { p: THREE.Vector3; q: THREE.Quaternion; fov: number }

function sky() {
  const el = document.createElement('canvas');
  el.width = 2048; el.height = 1024;
  const c = el.getContext('2d')!;
  const g = c.createLinearGradient(0, 0, 0, 1024);
  g.addColorStop(0, '#9cc4e2'); g.addColorStop(0.36, '#d3e5f0'); g.addColorStop(0.5, '#f3f7f7'); g.addColorStop(0.52, '#dbe2d8'); g.addColorStop(1, '#b4bfae');
  c.fillStyle = g; c.fillRect(0, 0, 2048, 1024);
  let seed = 9;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let row = 0; row < 5; row++) for (let i = 0; i < 90; i++) { // hazy treetops, nearer rows lower and darker
    const x = rnd() * 2048, y = 516 + row * 26 + rnd() * 16, r = 16 + row * 9 + rnd() * 18;
    c.fillStyle = `hsl(${104 + rnd() * 26} ${9 + row * 3}% ${84 - row * 6 + rnd() * 5}% / .5)`;
    for (const ox of [-2048, 0, 2048]) { c.beginPath(); c.ellipse(x + ox, y, r * 1.3, r, 0, 0, 7); c.fill(); }
  }
  const t = new THREE.CanvasTexture(el);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createViewer(opts: {
  canvas: HTMLCanvasElement; plan: Plan; tour: Tour; mode: Mode; room: number; pose?: Pose; reducedMotion: boolean;
  onFrame(f: Frame): void; onMode(m: Mode): void;
}): Viewer {
  const { canvas, plan, tour, reducedMotion } = opts;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  const outside = sky(), studio = new THREE.Color('#dfe6e3'), haze = new THREE.Color('#d9dcd8');
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.5;
  pmrem.dispose();

  const flat: Flat = buildFlat(plan, createMaterials());
  scene.add(flat.root);

  const centre = new THREE.Vector3((plan.min[0] + plan.max[0]) / 2, 0, (plan.min[1] + plan.max[1]) / 2);
  const reach = Math.hypot(plan.max[0] - plan.min[0], plan.max[1] - plan.min[1]) / 2 + 1;
  scene.add(new THREE.HemisphereLight('#f4f8fb', '#cdbfae', 1.25));
  const sun = new THREE.DirectionalLight('#ffeacb', 3.4);
  sun.position.copy(centre).add(new THREE.Vector3(-0.42, 0.72, 0.8).multiplyScalar(20));
  sun.target.position.copy(centre);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(2048);
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 5, far: 40 });
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 2.5;
  scene.add(sun, sun.target);

  const ring = new THREE.Mesh(new THREE.RingGeometry(0.15, 0.19, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false }));
  ring.visible = false;
  ring.renderOrder = 2;
  scene.add(ring);

  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 200);
  camera.rotation.order = 'YXZ';
  const orbit = new OrbitControls(camera, canvas);
  orbit.enabled = false;
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.12;
  orbit.maxPolarAngle = 1.32;
  orbit.zoomToCursor = true;

  let mode = opts.mode;
  let layer: Layer = 'model';
  let splat: THREE.Object3D | undefined;
  let walker: Pose = opts.pose && walkable(plan, [opts.pose.x, opts.pose.z]) ? opts.pose : { ...autoView(plan, opts.room), pitch: -0.1 };
  let zoom = 1;
  let tween: { from: CameraPose; to: CameraPose; t: number; time: number } | undefined;
  let path: { points: V2[]; speed: number; yaw?: number; collides: boolean; stuck: number } | undefined;
  const stick = { x: 0, y: 0 };
  const keys = new Set<string>();
  const spin = { yaw: 0, pitch: 0 };

  // --- rendering on demand ------------------------------------------------------------------
  let queued = 0, last = 0, ratio = Math.min(devicePixelRatio, 2), slow = 0;
  const invalidate = () => { if (!queued && !document.hidden) queued = requestAnimationFrame(frame); };
  document.addEventListener('visibilitychange', () => { last = 0; invalidate(); });

  const walkFov = () => (camera.aspect < 0.8 ? 76 : camera.aspect < 1.3 ? 66 : 58) / zoom;
  const eyeY = (p: V2) => (plan.rooms[roomAt(plan, p)]?.y ?? 0) + EYE;
  function walkCamera(): CameraPose {
    return {
      p: new THREE.Vector3(walker.x, eyeY([walker.x, walker.z]), walker.z),
      q: new THREE.Quaternion().setFromEuler(new THREE.Euler(walker.pitch, walker.yaw, 0, 'YXZ')), fov: walkFov(),
    };
  }
  /** Home position for the overview modes: far enough for every corner of the flat to fit. */
  function overview(m: Mode): CameraPose {
    const saved = { p: camera.position.clone(), q: camera.quaternion.clone(), fov: camera.fov };
    const top = m === 'top';
    const wide = plan.max[0] - plan.min[0] > plan.max[1] - plan.min[1];
    const turned = top && wide !== camera.aspect > 1; // turn the plan to fill a portrait screen
    const dir = top ? new THREE.Vector3(turned ? 0.001 : 0, 1, turned ? 0 : 0.001) : new THREE.Vector3(-0.34, camera.aspect < 0.8 ? 1.2 : 0.95, 0.9);
    dir.normalize();
    const target = centre.clone().setY(top ? 0 : plan.height * 0.3);
    camera.fov = top ? 16 : 32;
    camera.updateProjectionMatrix();
    let near = 2, far = 150;
    for (let i = 0; i < 24; i++) {
      const d = (near + far) / 2;
      camera.position.copy(target).addScaledVector(dir, d);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      let fits = true;
      for (const x of [plan.min[0], plan.max[0]]) for (const y of [0, plan.height]) for (const z of [plan.min[1], plan.max[1]]) {
        const v = new THREE.Vector3(x, y, z).project(camera);
        if (Math.abs(v.x) > 0.93 || Math.abs(v.y) > (camera.aspect < 0.8 ? 0.64 : 0.74)) fits = false;
      }
      if (fits) far = d; else near = d;
    }
    // Sit slightly high in the frame: the controls take more room at the bottom than at the top.
    const lift = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).multiplyScalar(-0.09 * far * Math.tan((camera.fov * Math.PI) / 360));
    target.add(lift);
    orbit.target.copy(target);
    const home = { p: target.clone().addScaledVector(dir, far), q: camera.quaternion.clone(), fov: camera.fov };
    orbit.minDistance = far * 0.25;
    orbit.maxDistance = far * 1.6;
    apply(saved);
    return home;
  }
  function apply(c: CameraPose) {
    camera.position.copy(c.p); camera.quaternion.copy(c.q);
    if (camera.fov !== c.fov) { camera.fov = c.fov; camera.updateProjectionMatrix(); }
  }
  function configureOrbit() {
    const top = mode === 'top';
    orbit.enableRotate = !top;
    orbit.mouseButtons = { LEFT: top ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    orbit.touches = { ONE: top ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    orbit.enabled = mode !== 'walk' && !tween;
  }

  /** Overview: drop the ceilings and every wall that stands between the camera and its room. */
  function cutaway() {
    const above = mode !== 'walk' || camera.position.y > plan.height + 0.02;
    // Photographs have a roof on, so the overviews always use the measured model.
    const photo = !!splat && layer === 'photo' && !above;
    if (splat) splat.visible = photo;
    flat.root.visible = !photo;
    for (const c of flat.ceilings) c.visible = !above;
    flat.caps.visible = mode === 'top' && !tween;
    scene.background = above ? studio : photo ? haze : outside;
    for (const v of flat.walls) {
      const { a, n } = v.wall;
      const show = !above || mode === 'top' || (camera.position.x - a[0]) * n[0] + (camera.position.z - a[1]) * n[1] > 0;
      v.group.visible = show;
      v.stub.visible = !show;
    }
  }

  /** The sun never moves, so shadows are rendered once, with the whole flat in place. */
  function bakeShadows() {
    for (const c of flat.ceilings) c.visible = true;
    flat.caps.visible = false;
    for (const v of flat.walls) { v.group.visible = true; v.stub.visible = false; }
    renderer.shadowMap.needsUpdate = true;
    const scrap = new THREE.WebGLRenderTarget(4, 4);
    renderer.setRenderTarget(scrap);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    scrap.dispose();
  }

  function step(dt: number) {
    let active = false;
    if (tween) {
      tween.t = Math.min(1, tween.t + dt / tween.time);
      const e = tween.t < 0.5 ? 4 * tween.t ** 3 : 1 - (-2 * tween.t + 2) ** 3 / 2;
      apply({ p: tween.from.p.clone().lerp(tween.to.p, e), q: tween.from.q.clone().slerp(tween.to.q, e), fov: tween.from.fov + (tween.to.fov - tween.from.fov) * e });
      if (tween.t < 1) return true;
      tween = undefined;
      configureOrbit();
      active = true;
    }
    if (mode !== 'walk') return orbit.update(dt) || active;

    const on = (...k: string[]) => k.some((q) => keys.has(q));
    const side = (on('KeyD') ? 1 : 0) - (on('KeyA') ? 1 : 0) + stick.x;
    const ahead = (on('KeyW', 'ArrowUp') ? 1 : 0) - (on('KeyS', 'ArrowDown') ? 1 : 0) + stick.y;
    const turn = (on('ArrowLeft', 'KeyQ') ? 1 : 0) - (on('ArrowRight', 'KeyE') ? 1 : 0);
    if (turn) { walker.yaw += turn * dt * 1.7; active = true; }
    if (Math.abs(spin.yaw) + Math.abs(spin.pitch) > 0.02) {
      look(spin.yaw * dt, spin.pitch * dt);
      const fade = Math.exp(-dt * 7);
      spin.yaw *= fade; spin.pitch *= fade;
      active = true;
    }
    const at: V2 = [walker.x, walker.z];
    if (side || ahead) {
      path = undefined;
      const len = Math.max(1, Math.hypot(side, ahead)), v = ((keys.has('ShiftLeft') ? RUN : SPEED) * dt) / len;
      const s = Math.sin(walker.yaw), c = Math.cos(walker.yaw);
      const dx = (side * c - ahead * s) * v, dz = (-side * s - ahead * c) * v;
      const n = Math.ceil(Math.hypot(dx, dz) / 0.08);
      let p = at;
      for (let i = 0; i < n; i++) p = collide(plan, p, [p[0] + dx / n, p[1] + dz / n]);
      [walker.x, walker.z] = p;
      active = true;
    } else if (path) {
      active = true;
      let left = path.speed * dt;
      let p = at;
      while (left > 0 && path.points.length) {
        const goal = path.points[0], d = dist(p, goal);
        if (d < 0.02) { path.points.shift(); continue; }
        const hop = Math.min(left, d, 0.08);
        const next: V2 = [p[0] + ((goal[0] - p[0]) / d) * hop, p[1] + ((goal[1] - p[1]) / d) * hop];
        const q = path.collides ? collide(plan, p, next) : next;
        path.stuck = dist(q, goal) > d - hop * 0.2 ? path.stuck + 1 : 0;
        p = q;
        left -= hop;
        if (path.stuck > 6) path.points = [];
      }
      if (path.yaw !== undefined) { // look where we are going, then settle on the room's view
        const goal = path.points[0], final = path.points.length <= 1;
        const want = goal && (!final || dist(p, goal) > 1.4) ? Math.atan2(p[0] - goal[0], p[1] - goal[1]) : path.yaw;
        const diff = Math.atan2(Math.sin(want - walker.yaw), Math.cos(want - walker.yaw));
        walker.yaw += diff * Math.min(1, dt * 4.5);
        walker.pitch += (-0.1 - walker.pitch) * Math.min(1, dt * 3);
        if (!path.points.length && Math.abs(diff) < 0.01) path = undefined;
      } else if (!path.points.length) path = undefined;
      [walker.x, walker.z] = p;
    }
    const target = walkCamera(), y = camera.position.y;
    apply(target);
    if (Math.abs(target.p.y - y) > 0.002) { camera.position.y = y + (target.p.y - y) * Math.min(1, dt * 8); active = true; } // steps between levels
    return active;
  }

  const projected = new THREE.Vector3();
  function frame(now: number) {
    queued = 0;
    const gap = last ? now - last : 16;
    const active = step(Math.min(gap, 60) / 1000);
    // Weak GPU: trade resolution for smoothness, once it is clearly needed.
    if (active && last) {
      slow = gap > 30 ? slow + 1 : Math.max(0, slow - 1);
      if (slow > 14 && ratio > 1) { ratio = Math.max(1, ratio * 0.8); renderer.setPixelRatio(ratio); slow = 0; }
    }
    last = active ? now : 0;
    cutaway();
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
    const { clientWidth: w, clientHeight: h } = canvas;
    opts.onFrame({
      mode, moving: active, at: [walker.x, walker.z], yaw: walker.yaw, room: roomAt(plan, [walker.x, walker.z]), eye: camera.position.toArray(),
      project(p) {
        projected.set(...p).project(camera);
        return { x: ((projected.x + 1) / 2) * w, y: ((1 - projected.y) / 2) * h, visible: projected.z < 1 && Math.abs(projected.x) < 1.05 && Math.abs(projected.y) < 1.05 };
      },
    });
    if (active) invalidate();
  }

  // --- input --------------------------------------------------------------------------------
  function look(yaw: number, pitch: number) {
    walker.yaw += yaw;
    walker.pitch = Math.max(-1.2, Math.min(1.1, walker.pitch + pitch));
  }
  /** Where a screen point meets the floor, if a person could walk straight there. */
  function floorAt(e: PointerEvent): V2 | undefined {
    const r = canvas.getBoundingClientRect();
    const ray = new THREE.Vector3(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
    if (ray.y > -0.04) return;
    const t = EYE / -ray.y, p: V2 = [camera.position.x + ray.x * t, camera.position.z + ray.z * t];
    if (t > 14 || !walkable(plan, p) || blocked(plan, [walker.x, walker.z], p)) return;
    const spot = collide(plan, p, p);
    return walkable(plan, spot) ? spot : undefined;
  }
  let drag: { id: number; x: number; y: number; t: number; moved: number } | undefined;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus({ preventScroll: true });
    if (mode !== 'walk' || drag || e.button > 0) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, moved: 0 };
    spin.yaw = spin.pitch = 0;
    canvas.setPointerCapture(e.pointerId);
    ring.visible = false;
    invalidate();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (mode !== 'walk') return;
    if (drag?.id === e.pointerId) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y, dt = Math.max(1, e.timeStamp - drag.t);
      drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.moved > 6) {
        if (path) path.yaw = undefined; // the visitor took over looking around
        const k = ((camera.fov * Math.PI) / 180 / canvas.clientHeight) * (e.pointerType === 'touch' ? 1.5 : 1.15);
        look(dx * k, dy * k);
        if (!reducedMotion) { spin.yaw = ((dx * k) / dt) * 700; spin.pitch = ((dy * k) / dt) * 700; }
      }
      Object.assign(drag, { x: e.clientX, y: e.clientY, t: e.timeStamp });
      invalidate();
    } else if (e.pointerType === 'mouse' && !drag) {
      const p = floorAt(e), was = ring.visible;
      ring.visible = !!p && !path;
      if (p) ring.position.set(p[0], camera.position.y - EYE + 0.02, p[1]);
      canvas.style.cursor = p ? 'pointer' : 'grab';
      if (ring.visible || was) invalidate();
    }
  });
  const release = (e: PointerEvent) => {
    if (drag?.id !== e.pointerId) return;
    const click = drag.moved <= 6 && e.type === 'pointerup', idle = e.timeStamp - drag.t > 60;
    drag = undefined;
    if (idle) spin.yaw = spin.pitch = 0;
    if (click && mode === 'walk' && !tween) {
      const p = floorAt(e);
      if (p) {
        if (reducedMotion) { walker.x = p[0]; walker.z = p[1]; }
        else path = { points: [p], speed: Math.max(2.4, dist([walker.x, walker.z], p) / 1.3), collides: true, stuck: 0 };
      }
    }
    invalidate();
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('pointerleave', () => { if (ring.visible) { ring.visible = false; invalidate(); } });
  canvas.addEventListener('wheel', (e) => {
    if (mode !== 'walk') return;
    e.preventDefault();
    zoom = Math.max(1, Math.min(2, zoom * Math.exp(-e.deltaY * 0.001)));
    invalidate();
  }, { passive: false });
  const WALK_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
  addEventListener('keydown', (e) => {
    const el = e.target as HTMLElement;
    if (mode !== 'walk' || e.ctrlKey || e.metaKey || e.altKey || el.closest?.('input, textarea, select, dialog')) return;
    if (WALK_KEYS.has(e.code)) { e.preventDefault(); ring.visible = false; keys.add(e.code); invalidate(); }
    if (e.key === 'Shift') keys.add('ShiftLeft');
  });
  addEventListener('keyup', (e) => { keys.delete(e.key === 'Shift' ? 'ShiftLeft' : e.code); });
  addEventListener('blur', () => keys.clear());
  orbit.addEventListener('change', invalidate);
  orbit.addEventListener('start', invalidate);

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    const before = camera.aspect;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (mode !== 'walk' && Math.abs(before - camera.aspect) > 0.05) { tween = undefined; apply(overview(mode)); configureOrbit(); }
    invalidate();
  }

  function moveTo(pose: CameraPose) {
    if (reducedMotion) { apply(pose); tween = undefined; configureOrbit(); }
    else { tween = { from: { p: camera.position.clone(), q: camera.quaternion.clone(), fov: camera.fov }, to: pose, t: 0, time: 1.25 }; configureOrbit(); }
    last = 0;
    invalidate();
  }
  function setMode(next: Mode) {
    if (next === mode) { if (mode !== 'walk') moveTo(overview(mode)); return; } // press again = reset view
    mode = next;
    path = undefined; ring.visible = false; spin.yaw = spin.pitch = 0;
    canvas.style.cursor = '';
    opts.onMode(mode);
    moveTo(mode === 'walk' ? walkCamera() : overview(mode));
  }
  function goToRoom(index: number) {
    const v = autoView(plan, index);
    const here = roomAt(plan, [walker.x, walker.z]);
    const doors = here < 0 ? null : route(plan, here, index);
    if (mode !== 'walk' || reducedMotion || !doors) {
      walker = { ...v, pitch: -0.1 };
      if (mode !== 'walk') return setMode('walk');
      return moveTo(walkCamera());
    }
    const points: V2[] = [...doors, [v.x, v.z]];
    let length = 0, from: V2 = [walker.x, walker.z];
    for (const p of points) { length += dist(from, p); from = p; }
    // Eye height clears most furniture, so the guided walk goes straight from door to door.
    path = { points, speed: Math.max(2.2, length / 3.2), yaw: v.yaw, collides: false, stuck: -Infinity };
    spin.yaw = spin.pitch = 0;
    invalidate();
  }

  async function loadModels(base: string) {
    const wanted = tour.rooms.map((r, i) => ({ r, i })).filter(({ r }) => r.model);
    if (!wanted.length) return;
    const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three/addons/libs/meshopt_decoder.module.js')]);
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    for (const { r, i } of wanted) { // one at a time: keeps peak memory low on phones
      try {
        const gltf = await loader.loadAsync(new URL(r.model!, base).href);
        const g = gltf.scene, p = r.placement;
        g.position.set(p.x, p.y ?? 0, p.z);
        g.rotation.y = p.rotY;
        g.traverse((o) => {
          if (o instanceof THREE.Mesh) { o.castShadow = !o.material.transparent; o.receiveShadow = true; }
          // Written by scripts/wes-bridge: which wall a node belongs to, so the cutaway still works.
          const w = flat.walls.find((q) => q.wall.room === i && q.wall.index === o.userData.scanWall);
          if (w) flat.walls.push({ group: o as THREE.Group, stub: new THREE.Group(), wall: w.wall });
          if (o.userData.scanCeiling) flat.ceilings.push(o);
        });
        flat.furniture[i].visible = false;
        if (r.modelReplaces === 'room') { flat.shells[i].removeFromParent(); flat.ceilings[i].removeFromParent(); }
        flat.root.add(g);
        bakeShadows();
        invalidate();
      } catch (error) {
        console.warn(`Model for "${r.id}" did not load; keeping the scan-based furniture.`, error);
      }
    }
  }

  async function loadSplat(base: string, onProgress: (p: number) => void) {
    if (!tour.splat) return;
    const { SparkRenderer, SplatMesh } = await import('@sparkjsdev/spark');
    const { file, placement: p } = tour.splat;
    const response = await fetch(new URL(file, base));
    if (!response.ok || !response.body) throw new Error(`${response.status} ${file}`);
    const total = Number(response.headers.get('content-length')) || 0, chunks: Uint8Array<ArrayBuffer>[] = [];
    let got = 0;
    for (const reader = response.body.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      if (total) onProgress(Math.min(1, got / total));
    }
    const spark = new SparkRenderer({ renderer, onDirty: invalidate }); // re-sorts in a worker, then asks for a frame
    const mesh = new SplatMesh({ fileBytes: await new Blob(chunks).arrayBuffer(), fileName: file });
    await mesh.initialized;
    if (p) { mesh.position.set(p.x, p.y ?? 0, p.z); mesh.rotation.y = p.rotY; mesh.scale.setScalar(p.scale ?? 1); }
    scene.add(spark, mesh);
    splat = mesh;
    invalidate();
  }

  function snapshot(at: V3, yaw: number, pitch: number, fov: number, width: number, height: number) {
    const keep = { p: camera.position.clone(), q: camera.quaternion.clone(), fov: camera.fov }, aspect = camera.aspect;
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.fov = 0; // force a projection update in apply()
    apply({ p: new THREE.Vector3(...at), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')), fov });
    cutaway();
    renderer.render(scene, camera);
    const url = canvas.toDataURL('image/jpeg', 0.93);
    camera.aspect = aspect;
    camera.fov = 0;
    apply(keep);
    resize();
    return url;
  }

  canvas.addEventListener('webglcontextrestored', () => { bakeShadows(); invalidate(); });
  camera.aspect = canvas.clientWidth / canvas.clientHeight || 1;
  apply(walkCamera());
  if (mode !== 'walk') apply(overview(mode));
  configureOrbit();
  bakeShadows();
  new ResizeObserver(resize).observe(canvas);
  resize();

  return {
    setMode, goToRoom, loadModels, loadSplat, snapshot,
    setLayer(next) { layer = next; invalidate(); },
    steer(x, y) { stick.x = x; stick.y = y; if (x || y) invalidate(); },
    pose: () => ({ ...walker }),
    mode: () => mode,
  };
}
