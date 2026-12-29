/**
 * RoomPlan reports furniture as labelled boxes. Each builder fills such a box with a plausible,
 * neutral stand-in. Local frame: origin on the floor under the box centre, +z = front.
 */
import * as THREE from 'three';
import type { Batch } from './batch.ts';
import type { Materials } from './materials.ts';

export interface Context { m: Materials; /** box bottom above the floor */ bottom: number; kitchen: boolean; /** sits in/on a storage box */ builtIn: boolean }
type Builder = (b: Batch, w: number, h: number, d: number, c: Context) => void;

const legs = (b: Batch, m: THREE.Material, w: number, d: number, h: number, r = 0.018, inset = 0.05) => {
  for (const x of [-1, 1]) for (const z of [-1, 1]) b.cyl(m, r, r * 0.7, h, [x * (w / 2 - inset), h / 2, z * (d / 2 - inset)], undefined, 10);
};

/** Equal door/drawer fronts over a dark carcass, so the gaps read as shadow lines. */
function fronts(b: Batch, m: THREE.Material, dark: THREE.Material, w: number, h: number, z: number, y0: number, cols: number, rows: number, handle?: THREE.Material) {
  const g = 0.004;
  b.box(dark, [w - 0.01, h - 0.01, 0.01], [0, y0 + h / 2, z - 0.007]);
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const cw = w / cols, rh = h / rows, x = -w / 2 + cw * (i + 0.5), y = y0 + rh * (j + 0.5);
    b.box(m, [cw - g, rh - g, 0.018], [x, y, z + 0.007]);
    if (!handle) continue;
    if (rh > cw * 1.1) b.box(handle, [0.012, Math.min(0.28, rh * 0.3), 0.02], [x + (i % 2 ? -1 : 1) * (cw / 2 - 0.045), y, z + 0.026]);
    else b.box(handle, [Math.min(0.18, cw * 0.35), 0.012, 0.02], [x, y + rh / 2 - 0.05, z + 0.026]);
  }
}

const sofa: Builder = (b, w, h, d, { m }) => {
  const arm = w > 1.2 ? 0.17 : 0.12, seat = Math.min(0.43, h * 0.55), inner = w - arm * 2;
  const n = Math.max(1, Math.round(inner / 0.8));
  const cloth = w > 1.2 ? m.sofa : m.clay;
  legs(b, m.walnut, w, d, 0.13, 0.022, 0.1);
  b.soft(cloth, [w, seat - 0.24, d], [0, 0.12 + (seat - 0.24) / 2, 0], 0.03);
  for (const s of [-1, 1]) b.soft(cloth, [arm, seat + 0.05, d - 0.02], [s * (w - arm) / 2, 0.12 + (seat + 0.05) / 2, 0], 0.05);
  b.soft(cloth, [w - 0.02, h - 0.14, 0.2], [0, 0.12 + (h - 0.14) / 2, -d / 2 + 0.1], 0.06);
  for (let i = 0; i < n; i++) {
    const cw = inner / n, x = -inner / 2 + cw * (i + 0.5);
    b.soft(cloth, [cw - 0.008, 0.17, d - 0.24], [x, seat - 0.05, 0.1], 0.055);
    b.soft(cloth, [cw - 0.02, h - seat - 0.02, 0.18], [x, seat + (h - seat) / 2 + 0.01, -d / 2 + 0.26], 0.07, [-0.14, 0, 0]);
  }
  if (w > 1.2) {
    b.soft(m.wool, [0.44, 0.44, 0.13], [-inner / 2 + 0.26, seat + 0.24, -d / 2 + 0.42], 0.06, [-0.3, 0.25, 0.08]);
    b.soft(m.clay, [0.4, 0.4, 0.12], [inner / 2 - 0.24, seat + 0.22, -d / 2 + 0.42], 0.055, [-0.3, -0.2, -0.05]);
  }
};

const chair: Builder = (b, w, h, d, c) => {
  if (w > 0.62 && d > 0.62) return sofa(b, w, h, d, c);
  const { m } = c, seat = Math.min(0.46, h * 0.58);
  legs(b, m.oak, w, d, seat, 0.017, 0.045);
  b.soft(m.linen, [w - 0.02, 0.05, d - 0.03], [0, seat, 0.01], 0.022);
  for (const s of [-1, 1]) b.cyl(m.oak, 0.012, 0.016, h - seat, [s * (w / 2 - 0.045), seat + (h - seat) / 2, -d / 2 + 0.035], [-0.05, 0, 0], 10);
  b.add(m.oak, new THREE.CylinderGeometry(w * 0.75, w * 0.75, 0.17, 18, 1, true, Math.PI - 0.72, 1.44), [0, h - 0.1, -d / 2 + 0.035 + w * 0.69]);
  b.add(m.oak, new THREE.CylinderGeometry(w * 0.75 - 0.014, w * 0.75 - 0.014, 0.17, 18, 1, true, Math.PI - 0.72, 1.44).scale(-1, 1, 1), [0, h - 0.1, -d / 2 + 0.035 + w * 0.69]);
};

const table: Builder = (b, w, h, d, { m }) => {
  const low = h < 0.56, top = low ? m.walnut : m.oak;
  b.soft(top, [w, 0.034, d], [0, h - 0.017, 0], 0.012);
  if (low) {
    b.soft(top, [w - 0.16, 0.02, d - 0.14], [0, h * 0.38, 0], 0.008);
    b.soft(m.linen, [0.24, 0.025, 0.17], [-w * 0.2, h + 0.0125, 0.02], 0.006, [0, 0.3, 0]);
    b.soft(m.clay, [0.2, 0.02, 0.14], [-w * 0.2, h + 0.035, 0.02], 0.006, [0, 0.1, 0]);
    b.cyl(m.pot, 0.05, 0.035, 0.09, [w * 0.22, h + 0.045, -0.03]);
  } else {
    for (const s of [-1, 1]) b.box(top, [w - 0.2, 0.06, 0.02], [0, h - 0.064, s * (d / 2 - 0.09)]);
    if (d > 0.7) { b.cyl(m.pot, 0.15, 0.09, 0.07, [0, h + 0.035, 0], undefined, 28); b.cyl(m.clay, 0.045, 0.045, 0.05, [0.03, h + 0.075, 0.02]); }
    else { b.box(m.black, [0.34, 0.012, 0.23], [0, h + 0.006, 0.02]); b.box(m.glassDark, [0.34, 0.22, 0.01], [0, h + 0.115, -0.115], [-0.2, 0, 0]); }
  }
  legs(b, top, w, d, h - 0.034, 0.024, 0.06);
};

const storage: Builder = (b, w, h, d, { m, bottom, kitchen }) => {
  const col = (target: number) => Math.max(1, Math.round(w / target));
  if (bottom > 1.1) { // wall cabinets
    b.box(m.front, [w, h, d - 0.02], [0, h / 2, -0.01]);
    fronts(b, m.front, m.seam, w, h, d / 2 - 0.018, 0, col(0.5), 1);
  } else if (kitchen && h > 0.7 && h < 1.1) { // base units, worktop, splashback
    b.box(m.black, [w, 0.1, d - 0.07], [0, 0.05, -0.035]);
    b.box(m.frontDark, [w, h - 0.14, d - 0.03], [0, 0.1 + (h - 0.14) / 2, -0.015]);
    fronts(b, m.frontDark, m.seam, w - 0.01, h - 0.15, d / 2 - 0.03, 0.105, col(0.6), 1, m.brass);
    b.box(m.worktop, [w, 0.038, d + 0.01], [0, h - 0.019, 0.005]);
    b.box(m.worktop, [w, 0.6, 0.012], [0, h + 0.3, -d / 2 + 0.006]);
  } else if (h > 1.5 && d < 0.43) { // open bookcase
    const rows = Math.max(3, Math.round(h / 0.38)), cols = col(0.65), t = 0.024;
    b.box(m.oak, [w, h, 0.012], [0, h / 2, -d / 2 + 0.006]);
    for (let i = 0; i <= cols; i++) b.box(m.oak, [t, h, d], [-w / 2 + t / 2 + (i * (w - t)) / cols, h / 2, 0]);
    for (let j = 0; j <= rows; j++) b.box(m.oak, [w - t, t, d - 0.01], [0, t / 2 + (j * (h - t)) / rows, 0]);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const cw = (w - t) / cols, ch = (h - t) / rows, y = t + j * ch, x = -w / 2 + t / 2 + i * cw;
      const pick = (i * 3 + j * 5) % 4;
      if (pick === 3) { b.cyl(m.pot, 0.045, 0.07, 0.16, [x + cw * 0.35, y + 0.08, 0]); b.soft(m.clay, [0.12, 0.09, 0.1], [x + cw * 0.68, y + 0.045, 0.02], 0.02); continue; }
      const bw = cw * (0.5 + pick * 0.14), bh = ch * 0.72;
      const g = new THREE.BoxGeometry(bw, bh, d * 0.62), uv = g.getAttribute('uv'), shift = (i * 0.37 + j * 0.21) % 0.4;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, shift + uv.getX(k) * bw * 1.5, uv.getY(k));
      b.add(m.books, g, [x + t / 2 + bw / 2 + 0.01, y + bh / 2, -0.02], undefined, false);
    }
  } else if (h > 1.5) { // wardrobe
    b.box(m.front, [w, h, d - 0.02], [0, h / 2, -0.01]);
    fronts(b, m.front, m.seam, w - 0.01, h - 0.08, d / 2 - 0.018, 0.07, col(0.5), 1, m.brass);
  } else { // sideboards, chests, bedside tables
    const foot = h > 0.4 ? 0.13 : 0.06, wide = w > 0.8;
    legs(b, m.black, w, d, foot, 0.012, 0.06);
    b.box(m.walnut, [w, h - foot, d - 0.02], [0, foot + (h - foot) / 2, -0.01]);
    fronts(b, m.walnut, m.seam, w - 0.03, h - foot - 0.03, d / 2 - 0.018, foot + 0.015, wide ? col(0.6) : 1, h > 0.7 ? 3 : wide ? 1 : 2, wide ? undefined : m.brass);
    if (!wide && w < 0.6) { b.cyl(m.pot, 0.04, 0.07, 0.17, [0, h + 0.085, -0.03]); b.cyl(m.lamp, 0.075, 0.12, 0.15, [0, h + 0.24, -0.03]); }
  }
};

const television: Builder = (b, w, h, d, { m }) => {
  b.box(m.black, [w, h, Math.min(d, 0.05)], [0, h / 2, -d / 2 + 0.03]);
  b.box(m.glassDark, [w - 0.02, h - 0.02, 0.004], [0, h / 2, -d / 2 + 0.03 + Math.min(d, 0.05) / 2 + 0.002]);
};

const bed: Builder = (b, w, h, d, { m }) => {
  const head = Math.max(h, 0.85);
  b.soft(m.wool, [w + 0.06, head, 0.09], [0, head / 2, -d / 2 + 0.045], 0.035);
  b.soft(m.wool, [w, 0.24, d - 0.09], [0, 0.2, 0.045], 0.03);
  b.soft(m.linen, [w - 0.04, 0.22, d - 0.13], [0, 0.4, 0.045], 0.07);
  b.soft(m.linen, [w + 0.02, 0.13, d * 0.64], [0, 0.48, d * 0.17], 0.06);
  b.soft(m.sofa, [w + 0.05, 0.09, d * 0.27], [0, 0.525, d * 0.31], 0.04);
  for (const s of w > 1.2 ? [-1, 1] : [0]) {
    b.soft(m.linen, [0.66, 0.16, 0.44], [s * w * 0.245, 0.6, -d / 2 + 0.34], 0.075, [0.35, 0, 0]);
    b.soft(m.clay, [0.46, 0.13, 0.32], [s * w * 0.22, 0.64, -d / 2 + 0.52], 0.06, [0.6, s * 0.08, 0]);
  }
};

const refrigerator: Builder = (b, w, h, d, { m }) => {
  b.box(m.white, [w, h, d - 0.03], [0, h / 2, -0.015]);
  b.box(m.seam, [w - 0.02, h - 0.02, 0.01], [0, h / 2, d / 2 - 0.028]);
  const split = h * 0.36;
  for (const [y, s] of [[split / 2, split], [split + (h - split) / 2, h - split]]) b.soft(m.white, [w - 0.004, s - 0.006, 0.03], [0, y, d / 2 - 0.014], 0.008);
  for (const y of [split - 0.16, split + 0.24]) b.box(m.steel, [0.016, 0.24, 0.022], [-w / 2 + 0.05, y, d / 2 + 0.01]);
};

const stove: Builder = (b, w, h, d, { m }) => {
  if (h > 0.5) { b.box(m.steel, [w, h - 0.02, d], [0, h / 2 - 0.01, 0]); oven(b.at([0, 0.14, 0.005]), w, h * 0.62, d, { m } as Context); }
  const y = Math.max(h, 0.035);
  b.box(m.glassDark, [w, 0.012, d], [0, y + 0.004, 0]);
  for (const [x, z, r] of [[-0.24, -0.22, 0.075], [0.24, -0.22, 0.09], [-0.24, 0.2, 0.09], [0.24, 0.2, 0.075]]) b.add(m.steel, new THREE.RingGeometry(r - 0.003, r, 32), [x * w, y + 0.012, z * d], [-Math.PI / 2, 0, 0]);
};

const oven: Builder = (b, w, h, d, { m }) => {
  b.box(m.black, [w - 0.006, h, d], [0, h / 2, 0]);
  b.box(m.glassDark, [w - 0.01, h * 0.76, 0.012], [0, h * 0.39, d / 2 + 0.006]);
  b.box(m.steel, [w - 0.01, h * 0.19, 0.012], [0, h * 0.89, d / 2 + 0.006]);
  b.cyl(m.steel, 0.008, 0.008, w * 0.76, [0, h * 0.7, d / 2 + 0.035], [0, 0, Math.PI / 2], 10);
};

const appliance: Builder = (b, w, h, d, { m }) => {
  b.soft(m.white, [w, h, d - 0.01], [0, h / 2, -0.005], 0.012);
  b.box(m.front, [w - 0.02, h * 0.13, 0.008], [0, h * 0.91, d / 2 - 0.004]);
};
const washer: Builder = (b, w, h, d, c) => {
  appliance(b, w, h, d, c);
  b.add(c.m.steel, new THREE.TorusGeometry(w * 0.3, 0.018, 12, 40), [0, h * 0.48, d / 2 - 0.004]);
  b.cyl(c.m.glassDark, w * 0.29, w * 0.29, 0.012, [0, h * 0.48, d / 2], [Math.PI / 2, 0, 0], 40);
  b.cyl(c.m.steel, 0.025, 0.025, 0.02, [w * 0.18, h * 0.91, d / 2 + 0.008], [Math.PI / 2, 0, 0]);
};

function tap(b: Batch, m: THREE.Material, y: number, z: number) {
  b.cyl(m, 0.012, 0.014, 0.22, [0, y + 0.11, z], undefined, 12);
  b.cyl(m, 0.01, 0.01, 0.15, [0, y + 0.215, z + 0.07], [Math.PI / 2, 0, 0], 12);
}
const sink: Builder = (b, w, h, d, { m, builtIn, bottom }) => {
  if (builtIn) { // the box top is the rim, just above the worktop
    b.box(m.steel, [w, 0.008, d], [0, h - 0.016, 0]);
    b.box(m.black, [w - 0.06, 0.004, d - 0.1], [0, h - 0.0115, 0.02]);
    return tap(b, m.brass, h - 0.012, -d / 2 + 0.03);
  }
  const base = bottom > 0.3 ? 0 : Math.max(0.22, h - 0.62), top = h - 0.14;
  if (top > base) {
    b.box(m.oak, [w, top - base, d - 0.03], [0, (base + top) / 2, -0.015]);
    fronts(b, m.oak, m.seam, w - 0.01, top - base - 0.01, d / 2 - 0.028, base + 0.005, 1, 2);
  }
  b.soft(m.ceramic, [w, 0.05, d], [0, top + 0.025, 0], 0.012);
  const rim = Math.min(w * 0.3, d * 0.4);
  b.add(m.ceramic, new THREE.LatheGeometry([[0.02, 0.012], [rim * 0.75, 0.02], [rim, 0.09], [rim - 0.012, 0.09], [rim * 0.7, 0.032], [0, 0.026]].map(([x, y]) => new THREE.Vector2(x, y)), 36), [0, top + 0.05, 0.02]);
  tap(b, m.brass, top + 0.05, -d / 2 + 0.035);
};

const toilet: Builder = (b, w, h, d, { m }) => {
  b.box(m.ceramic, [w * 0.98, h, 0.13], [0, h / 2, -d / 2 + 0.065]);
  b.box(m.steel, [0.16, 0.1, 0.006], [0, h - 0.12, -d / 2 + 0.133]);
  const r = w / 2 - 0.01, long = (d - 0.15) / 2 / r;
  const bowl = new THREE.LatheGeometry([[0.0, 0.08], [r * 0.55, 0.09], [r * 0.86, 0.22], [r, 0.38], [r, 0.4], [0, 0.4]].map(([x, y]) => new THREE.Vector2(x, y)), 32);
  b.add(m.ceramic, bowl.scale(1, 1, long), [0, 0, 0.07]);
  b.add(m.white, new THREE.CylinderGeometry(r, r, 0.022, 32).scale(1, 1, long), [0, 0.413, 0.07]);
};

const bathtub: Builder = (b, w, h, d, { m }) => {
  const outline = (x: number, z: number, r: number, path: THREE.Path) => {
    path.moveTo(-x + r, -z).lineTo(x - r, -z).quadraticCurveTo(x, -z, x, -z + r).lineTo(x, z - r).quadraticCurveTo(x, z, x - r, z)
      .lineTo(-x + r, z).quadraticCurveTo(-x, z, -x, z - r).lineTo(-x, -z + r).quadraticCurveTo(-x, -z, -x + r, -z);
    return path;
  };
  const rim = outline(w / 2, d / 2, 0.02, new THREE.Shape()) as THREE.Shape;
  rim.holes.push(outline(w / 2 - 0.07, d / 2 - 0.07, Math.min(0.24, d * 0.3), new THREE.Path()));
  b.add(m.ceramic, new THREE.ExtrudeGeometry(rim, { depth: h - 0.14, bevelEnabled: false, curveSegments: 10 }), [0, h, 0], [Math.PI / 2, 0, 0]);
  b.box(m.ceramic, [w, 0.14, d], [0, 0.07, 0]);
  b.cyl(m.brass, 0.012, 0.012, 0.2, [-w / 2 + 0.05, h + 0.1, 0], undefined, 12);
  b.cyl(m.brass, 0.01, 0.01, 0.16, [-w / 2 + 0.12, h + 0.19, 0], [0, 0, Math.PI / 2], 12);
};

const fireplace: Builder = (b, w, h, d, { m }) => {
  b.box(m.trim, [w, h, d], [0, h / 2, 0]);
  b.box(m.glassDark, [w * 0.6, h * 0.55, 0.01], [0, h * 0.35, d / 2 + 0.005]);
};
const stairs: Builder = (b, w, h, d, { m }) => {
  const n = Math.max(2, Math.round(h / 0.17));
  for (let i = 0; i < n; i++) b.box(m.oak, [w, h / n, d - (i * d) / n], [0, (i + 0.5) * (h / n), -(i * d) / n / 2]);
};
const unknown: Builder = (b, w, h, d, { m }) => { b.soft(m.wool, [w, h, d], [0, h / 2, 0], 0.03); };

const BUILDERS: Record<string, Builder> = { sofa, chair, table, storage, television, bed, refrigerator, stove, oven, dishwasher: appliance, washerDryer: washer, sink, toilet, bathtub, fireplace, stairs };
export const furnish = (category: string): Builder => BUILDERS[category] ?? unknown;

// --- Decor: not in the scan, listed by hand in tour.json -------------------------------------

export function rug(b: Batch, m: Materials, w: number, d: number, colour?: string) {
  b.box(colour ? m.colour(colour, 1) : m.wool, [w, 0.012, d], [0, 0.007, 0]);
  b.box(m.linen, [w - 0.16, 0.004, d - 0.16], [0, 0.0135, 0]);
  b.box(colour ? m.colour(colour, 1) : m.wool, [w - 0.22, 0.004, d - 0.22], [0, 0.015, 0]);
}
export function plant(b: Batch, m: Materials, h: number) {
  const pot = Math.min(0.17, h * 0.14);
  b.cyl(m.pot, pot, pot * 0.75, pot * 1.9, [0, pot * 0.95, 0], undefined, 28);
  b.cyl(m.seam, pot * 0.93, pot * 0.93, 0.01, [0, pot * 1.88, 0], undefined, 24);
  const leaf = new THREE.PlaneGeometry(1, 1, 4, 6), p = leaf.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) + 0.5, x = p.getX(i);
    p.setXYZ(i, x * Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.06)) * 0.62, t * Math.cos(t * 0.55), -(t * t) * 0.42 + Math.abs(x) * 0.12);
  }
  leaf.computeVertexNormals();
  const n = Math.round(11 + h * 7);
  for (let i = 0; i < n; i++) {
    const t = i / n, turn = i * 2.4, size = h * (0.27 - t * 0.09), y = pot * 1.9 + (h - pot * 1.9) * (0.1 + t * 0.66), r = 0.02 + (1 - t) * 0.07;
    b.add(m.leaf, leaf.clone().scale(size, size, size).rotateX(0.95 - t * 0.75).rotateY(turn), [-Math.sin(turn) * r * -1, y, Math.cos(turn) * r]);
    b.cyl(m.leaf, 0.004, 0.006, y - pot * 1.8, [Math.sin(turn) * r * 0.6, (y + pot * 1.8) / 2, Math.cos(turn) * r * 0.6], undefined, 6);
  }
}
export function pendant(b: Batch, m: Materials, ceiling: number, drop: number) {
  b.cyl(m.black, 0.004, 0.004, drop, [0, ceiling - drop / 2, 0], undefined, 6);
  b.cyl(m.black, 0.05, 0.05, 0.02, [0, ceiling - 0.01, 0]);
  b.add(m.lamp, new THREE.SphereGeometry(0.19, 28, 16).scale(1, 0.72, 1), [0, ceiling - drop, 0]);
}
/** Wall decor: local frame on the wall, +z into the room, y from the floor. */
export function picture(b: Batch, m: Materials, w: number, h: number, y: number, colour = '#c0785a') {
  b.box(m.oak, [w, h, 0.025], [0, y, 0.0135]);
  b.box(m.trim, [w - 0.03, h - 0.03, 0.004], [0, y, 0.028]);
  const k = Math.min(w, h), flat = (r: number) => new THREE.CircleGeometry(r, 40);
  b.add(m.colour(colour), flat(k * 0.23), [k * 0.07, y + h * 0.1, 0.0312]);
  b.add(m.colour('#2f4a44'), new THREE.CircleGeometry(k * 0.3, 40, 0, Math.PI), [-k * 0.05, y - h * 0.26, 0.0322]);
  b.box(m.colour('#d9a441'), [k * 0.5, 0.012, 0.001], [0, y - h * 0.3, 0.0325]);
}
export function mirror(b: Batch, m: Materials, w: number, h: number, y: number) {
  b.soft(m.brass, [w, h, 0.02], [0, y, 0.011], 0.008);
  b.box(m.mirror, [w - 0.02, h - 0.02, 0.004], [0, y, 0.0215]);
}
export function curtains(b: Batch, m: Materials, w: number, h: number) {
  b.cyl(m.black, 0.011, 0.011, w + 0.1, [0, h, 0.09], [0, 0, Math.PI / 2], 10);
  const span = Math.min(0.42, w * 0.2);
  for (const s of [-1, 1]) {
    const g = new THREE.PlaneGeometry(span, h - 0.03, 40, 1), p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(((p.getX(i) + span / 2) / span) * Math.PI * 9) * 0.028);
    g.computeVertexNormals();
    b.add(m.curtain, g, [s * (w - span) / 2, h / 2 + 0.005, 0.09]);
  }
}
