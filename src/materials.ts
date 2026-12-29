/** Every texture is drawn on a canvas at start-up: nothing to download, nothing to license. */
import * as THREE from 'three';

let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function canvasTexture(size: number, metres: number, draw: (c: CanvasRenderingContext2D, s: number) => void, colour = true) {
  const el = document.createElement('canvas');
  el.width = el.height = size;
  draw(el.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(el);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / metres, 1 / metres); // UVs are in metres
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Oak herringbone. Cells follow (x − y) mod 2n, which repeats every 2n planks both ways. */
function herringbone(bump: boolean) {
  const n = 5, cells = n * 4;
  return (c: CanvasRenderingContext2D, size: number) => {
    seed = 11;
    const w = size / cells;
    c.fillStyle = bump ? '#fff' : '#8d6844';
    c.fillRect(0, 0, size, size);
    const plank = (x: number, y: number, across: boolean) => {
      const len = n * w, tone = rnd(), hue = 29 + rnd() * 5;
      for (const [ox, oy] of [[0, 0], [-size, 0], [0, -size], [-size, -size]]) { // wrap around the tile edge
        c.save();
        c.translate(x * w + ox, y * w + oy);
        if (!across) { c.rotate(Math.PI / 2); c.translate(0, -w); }
        if (bump) { c.strokeStyle = '#555'; c.lineWidth = size / 700; c.strokeRect(0, 0, len, w); c.restore(); continue; }
        c.beginPath(); c.rect(0, 0, len, w); c.clip();
        c.fillStyle = `hsl(${hue} ${38 + tone * 8}% ${58 + tone * 11}%)`;
        c.fillRect(0, 0, len, w);
        const grain = Math.floor(tone * 1e6);
        const keep = seed; seed = grain + 1; // same grain in every wrapped copy
        for (let i = 0; i < 16; i++) {
          const gy = rnd() * w, bend = (rnd() - 0.5) * w * 0.5;
          c.strokeStyle = `hsl(${hue - 4} 40% ${34 + rnd() * 18}% / ${0.07 + rnd() * 0.16})`;
          c.lineWidth = 0.5 + rnd() * (size / 700);
          c.beginPath(); c.moveTo(0, gy); c.bezierCurveTo(len * 0.3, gy + bend, len * 0.7, gy - bend, len, gy + bend * 0.4); c.stroke();
        }
        seed = keep;
        c.strokeStyle = 'rgba(58,36,18,.42)'; c.lineWidth = size / 900; c.strokeRect(0, 0, len, w);
        c.restore();
      }
    };
    for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) {
      const d = (((x - y) % (2 * n)) + 2 * n) % (2 * n);
      if (d === 0) plank(x, y, true);
      if (d === 2 * n - 1) plank(x, y, false);
    }
  };
}

function wood(base: [number, number, number]) {
  return (c: CanvasRenderingContext2D, s: number) => {
    seed = 23;
    const [h, sat, l] = base;
    c.fillStyle = `hsl(${h} ${sat}% ${l}%)`;
    c.fillRect(0, 0, s, s);
    for (let i = 0; i < 150; i++) {
      const y = rnd() * s, b = (rnd() - 0.5) * s * 0.05;
      c.strokeStyle = `hsl(${h - 3} ${sat}% ${l - 14 + rnd() * 20}% / ${0.12 + rnd() * 0.22})`;
      c.lineWidth = 0.5 + rnd() * 2.5;
      c.beginPath(); c.moveTo(0, y); c.bezierCurveTo(s * 0.33, y + b, s * 0.66, y - b, s, y); c.stroke();
    }
  };
}

function tiles(nx: number, ny: number, tile: string, grout: string, vary: number, veins = false) {
  return (c: CanvasRenderingContext2D, s: number) => {
    seed = 5;
    c.fillStyle = grout; c.fillRect(0, 0, s, s);
    const w = s / nx, h = s / ny, g = Math.max(1, s / 512) * 1.6;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      c.save();
      c.beginPath(); c.rect(x * w + g / 2, y * h + g / 2, w - g, h - g); c.clip();
      c.fillStyle = tile; c.fillRect(x * w, y * h, w, h);
      c.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${rnd() * vary})` : `rgba(0,0,0,${rnd() * vary})`;
      c.fillRect(x * w, y * h, w, h);
      if (veins) for (let i = 0; i < 260; i++) {
        c.fillStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '60,55,50'},${rnd() * 0.05})`;
        c.beginPath(); c.ellipse(x * w + rnd() * w, y * h + rnd() * h, rnd() * w * 0.09, rnd() * h * 0.03, rnd() * 3, 0, 7); c.fill();
      }
      c.restore();
    }
  };
}

const weave = (c: CanvasRenderingContext2D, s: number) => {
  c.fillStyle = '#888'; c.fillRect(0, 0, s, s);
  const n = 64, w = s / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    c.fillStyle = (x + y) % 2 ? '#bbb' : '#555';
    c.fillRect(x * w, y * w, w, w);
  }
};

function books(c: CanvasRenderingContext2D, s: number) {
  seed = 31;
  c.fillStyle = '#4a3a2c'; c.fillRect(0, 0, s, s);
  const palette = ['#e9e4d8', '#2f4a44', '#b9573a', '#d9a441', '#34445c', '#8a9a86', '#c9b8a2', '#6b2f2f', '#f4f1ea', '#1f2a2e'];
  for (let x = 0; x < s;) {
    const w = s * (0.02 + rnd() * 0.035), h = s * (0.7 + rnd() * 0.28);
    c.fillStyle = palette[Math.floor(rnd() * palette.length)];
    c.fillRect(x, s - h, w - 1, h);
    c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(x + w * 0.25, s - h * 0.8, w * 0.5, h * 0.12);
    x += w;
  }
}

function make() {
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
  const fabricBump = canvasTexture(256, 0.16, weave, false);
  const fabric = (color: string) => std({ color, roughness: 1, bumpMap: fabricBump, bumpScale: 0.6 });
  return {
    oakFloor: std({ map: canvasTexture(1024, 1.8, herringbone(false)), bumpMap: canvasTexture(1024, 1.8, herringbone(true), false), bumpScale: 0.5, roughness: 0.5 }),
    tileFloor: std({ map: canvasTexture(1024, 1.2, tiles(2, 2, '#cfcac0', '#a19b90', 0.05, true)), roughness: 0.38 }),
    carpet: std({ color: '#bcb5a8', roughness: 1, bumpMap: fabricBump, bumpScale: 1.5 }),
    wallTile: std({ map: canvasTexture(1024, 0.6, tiles(12, 4, '#dfe6e1', '#f4f4f1', 0.07)), roughness: 0.18 }),
    trim: std({ color: '#f6f5f1', roughness: 0.55 }),
    ceiling: std({ color: '#fbfaf7', roughness: 0.95, emissive: '#fff8ee', emissiveIntensity: 0.2 }),
    oak: std({ map: canvasTexture(512, 0.9, wood([32, 40, 63])), roughness: 0.55 }),
    walnut: std({ map: canvasTexture(512, 0.9, wood([24, 34, 32])), roughness: 0.5 }),
    front: std({ color: '#e6e5de', roughness: 0.5 }),
    frontDark: std({ color: '#3d5049', roughness: 0.55 }),
    worktop: std({ map: canvasTexture(512, 1.4, tiles(1, 1, '#efece6', '#efece6', 0.01, true)), roughness: 0.25 }),
    seam: std({ color: '#2b2e2c', roughness: 0.9 }),
    black: std({ color: '#1b1d1d', roughness: 0.45, metalness: 0.3 }),
    steel: std({ color: '#c3c6c7', roughness: 0.28, metalness: 0.9 }),
    brass: std({ color: '#c39a55', roughness: 0.32, metalness: 0.9 }),
    glassDark: std({ color: '#0d1012', roughness: 0.08, metalness: 0.2 }),
    ceramic: std({ color: '#fdfdfb', roughness: 0.12 }),
    white: std({ color: '#f1f1ee', roughness: 0.4 }),
    sofa: fabric('#6f8577'), linen: fabric('#e9e4d9'), clay: fabric('#c0785a'), wool: fabric('#d8cdbb'), grey: fabric('#9a9c98'),
    leaf: std({ color: '#3f6b45', roughness: 0.6, side: THREE.DoubleSide }),
    pot: std({ color: '#d9d3c8', roughness: 0.9 }),
    curtain: std({ color: '#f3f0e8', roughness: 1, side: THREE.DoubleSide, transparent: true, opacity: 0.93 }),
    books: std({ map: canvasTexture(512, 1, books), roughness: 0.8 }),
    mirror: std({ color: '#dfe7e8', roughness: 0.03, metalness: 1, envMapIntensity: 1.6 }),
    lamp: std({ color: '#fff6e4', emissive: '#ffe2b0', emissiveIntensity: 1.1, roughness: 0.9 }),
    daylight: new THREE.MeshBasicMaterial({ color: '#eef5fa', transparent: true, opacity: 0.18, depthWrite: false }),
    ink: new THREE.MeshBasicMaterial({ color: '#22302b', toneMapped: false }),
    pane: new THREE.MeshBasicMaterial({ color: '#8fb6c9', toneMapped: false }),
    shade: new THREE.MeshBasicMaterial({ color: '#1c1712', vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  };
}

export type Materials = ReturnType<typeof createMaterials>;
export function createMaterials() {
  const base = make();
  const cache = new Map<string, THREE.MeshStandardMaterial>();
  return {
    ...base,
    colour(hex: string, roughness = 0.92) {
      const key = `${hex}/${roughness}`;
      if (!cache.has(key)) cache.set(key, new THREE.MeshStandardMaterial({ color: hex, roughness }));
      return cache.get(key)!;
    },
  };
}
