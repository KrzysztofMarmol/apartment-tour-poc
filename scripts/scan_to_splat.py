#!/usr/bin/env python3
"""Photorealistic layer: train a Gaussian splat from the photos in a "3D Model Anything" export.

usage: scan_to_splat.py <export folder or .zip> --tour <id> [--steps 15000] [--dataset-only]

Run import_scan.py first, with the same export: both scripts derive the same tour coordinates, so
the splat lands on the measured walls with no manual alignment.

  1. photos + ARKit poses + LiDAR points → a COLMAP dataset in .cache/splat/<id>/
     refine_poses.py then corrects the poses, using the photos themselves
  2. Brush (Apache-2.0, any Vulkan/Metal/DX12 GPU) trains the splat on this computer
  3. splat-transform (MIT) crops stray splats and compresses the result into public/tours/<id>/

The dataset is standard COLMAP, so another trainer works too (--dataset-only, then --ply).
The source photos stay in .cache and are never published, but the splat IS a photographic record
of the home: get the owner's consent first.
"""
import argparse
import json
import math
import os
from pathlib import Path
import random
import shutil
import struct
import subprocess
import sys
import tempfile
import time

from import_scan import REPO, apply, load_export, mat, mul

POINTS = 150_000
SIZES = {'char': 'b', 'int8': 'b', 'uchar': 'B', 'uint8': 'B', 'short': 'h', 'int16': 'h', 'ushort': 'H', 'uint16': 'H',
         'int': 'i', 'int32': 'i', 'uint': 'I', 'uint32': 'I', 'float': 'f', 'float32': 'f', 'double': 'd', 'float64': 'd'}


def mesh_points(path, keep):
    """Random vertices (x, y, z, r, g, b) of the LiDAR mesh: a far better start than random points."""
    data = path.read_bytes()
    end = data.index(b'end_header\n') + 11
    fields, count, reading = [], 0, False
    for line in data[:end].decode('ascii', 'replace').splitlines():
        w = line.split()
        if w[:1] == ['format'] and w[1] != 'binary_little_endian':
            raise ValueError(f'{path.name}: only binary PLY is supported')
        if w[:1] == ['element']:
            reading = w[1] == 'vertex'
            count = int(w[2]) if reading else count
        elif w[:1] == ['property'] and reading:
            fields.append((w[2], SIZES[w[1]]))
    row = struct.Struct('<' + ''.join(f for _, f in fields))
    paint = path.with_name(path.stem + '-colors.bin')  # RGB bytes per vertex, as the app previews them
    paint = paint.read_bytes() if paint.exists() else b''
    if len(paint) != 3 * count:
        paint = bytes((150, 145, 138)) * count
    x, y, z = (next(i for i, (n, _) in enumerate(fields) if n == axis) for axis in 'xyz')
    for i in random.sample(range(count), min(keep, count)):
        v = row.unpack_from(data, end + i * row.size)
        yield v[x], v[y], v[z], *paint[3 * i:3 * i + 3]


def quaternion(r):
    """Rotation matrix → (w, x, y, z), choosing the numerically stable branch."""
    t = [1 + r[0][0] + r[1][1] + r[2][2], 1 + r[0][0] - r[1][1] - r[2][2], 1 - r[0][0] + r[1][1] - r[2][2], 1 - r[0][0] - r[1][1] + r[2][2]]
    k = max(range(4), key=lambda i: t[i])
    s = 2 * math.sqrt(t[k])
    a, b, c = r[2][1] - r[1][2], r[0][2] - r[2][0], r[1][0] - r[0][1]
    d, e, f = r[0][1] + r[1][0], r[0][2] + r[2][0], r[1][2] + r[2][1]
    return [(s / 4, a / s, b / s, c / s), (a / s, s / 4, d / s, e / s), (b / s, d / s, s / 4, f / s), (c / s, e / s, f / s, s / 4)][k]


def without_exif(jpeg):
    """The app stores sensor pixels plus an EXIF "rotate me" flag. The poses match the sensor pixels, so the
    flag must go, or a trainer that honours it turns every photo by 90°. GPS data goes with it."""
    out, at = bytearray(jpeg[:2]), 2
    while jpeg[at:at + 1] == b'\xff' and jpeg[at + 1] != 0xda:  # 0xda: the picture itself starts here
        size = 2 + int.from_bytes(jpeg[at + 2:at + 4], 'big')
        if jpeg[at + 1] != 0xe1:
            out += jpeg[at:at + size]
        at += size
    return bytes(out) + jpeg[at:]


def write_dataset(rooms, out, max_blur):
    """COLMAP binary model: cameras.bin, images.bin, points3D.bin + images/, all in tour space."""
    for old in (out, out.with_name('refine')):
        if old.exists():
            shutil.rmtree(old)
    (out / 'images').mkdir(parents=True)
    sparse = out / 'sparse/0'
    sparse.mkdir(parents=True)
    cameras, images, points, blurred = [], [], [], 0
    for number, r in enumerate(rooms):
        to_tour = mul(r['to_tour'], mat(r['room']['transform']['worldToRoom']))  # ARKit session → tour
        source = r['bundle'] / 'photos/photos.json'
        for p in json.loads(source.read_text()) if source.exists() else []:
            if p['room'] != r['index']:
                continue
            if not p.get('manual') and (p.get('blurPixels') or 0) > max_blur:
                blurred += 1
                continue
            file = (r['bundle'] / p['file'] if '/' in p['file'] else r['bundle'] / 'photos' / p['file']).resolve()
            if not file.is_file() or r['bundle'].resolve() not in file.parents:
                continue
            n, name = len(images) + 1, f'{number}-{file.name}'
            data = without_exif(file.read_bytes())
            # Brush 0.3 reads a fixed-size header block and fails on tiny files (a photo of a plain wall).
            (out / 'images' / name).write_bytes(data.ljust(1 << 17, b'\0'))
            pose = mul(to_tour, mat(p['transform']))  # camera → tour; ARKit cameras look along −Z
            rotation = [[pose[i][0], -pose[i][1], -pose[i][2]] for i in range(3)]  # → COLMAP: +Y down, +Z ahead
            inverse = [[rotation[j][i] for j in range(3)] for i in range(3)]
            t = [-sum(inverse[i][j] * pose[j][3] for j in range(3)) for i in range(3)]
            k = p['intrinsics']
            cameras.append(struct.pack('<iiQQ4d', n, 1, p['width'], p['height'], k[0], k[4], k[6], k[7]))  # 1 = PINHOLE
            images.append(struct.pack('<i7di', n, *quaternion(inverse), *t, n) + name.encode() + b'\0' + struct.pack('<Q', 0))
        mesh = r['bundle'] / f'mesh/room-{r["index"]}.ply'
        if mesh.exists():
            points += [(*apply(to_tour, p[:3]), *p[3:]) for p in mesh_points(mesh, POINTS // len(rooms))]
    cloud = [struct.pack('<Q3d3BdQ', i + 1, *p, 0, 0) for i, p in enumerate(points)]
    for name, rows in (('cameras', cameras), ('images', images), ('points3D', cloud)):
        (sparse / f'{name}.bin').write_bytes(struct.pack('<Q', len(rows)) + b''.join(rows))
    return len(images), len(points), blurred


def find_brush():
    local = sorted((Path.home() / '.cache/apartment-tour/brush').glob('*/brush_app*'))
    brush = os.environ.get('BRUSH') or shutil.which('brush_app') or next((str(p) for p in local if p.is_file()), None)
    return brush or sys.exit('Brush not found. Download it from https://github.com/ArthurBrussee/brush/releases and set BRUSH=/path/to/brush_app')


def train(work, a):
    """Run Brush, which is silent when headless: a snapshot every 10% of the steps shows the progress."""
    for old in work.glob('trained_*.ply'):
        old.unlink()
    cache = Path.home() / '.cache/apartment-tour'  # Brush writes its GPU tuning cache to ./target
    cache.mkdir(parents=True, exist_ok=True)
    started = time.monotonic()
    brush = subprocess.Popen([find_brush(), str(work / 'dataset'), '--total-steps', str(a.steps), '--max-splats', str(a.max_splats),
                              '--max-resolution', str(a.resolution), '--sh-degree', '1', '--export-every', str(max(1, a.steps // 10)),
                              '--export-path', str(work), '--export-name', 'trained_{iter}.ply'], cwd=cache, env={**os.environ, 'RUST_LOG': 'warn'})
    seen = 0
    try:
        while brush.poll() is None:
            time.sleep(1)
            step = max((int(p.stem.split('_')[1]) for p in work.glob('trained_*.ply')), default=0)
            if step > seen:
                seen, minutes = step, (time.monotonic() - started) / 60
                print(f'training: step {step}/{a.steps}, {minutes:.1f} min so far, about {minutes * (a.steps - step) / step:.0f} min left', flush=True)
    finally:
        if brush.poll() is None:
            brush.terminate()
    snapshots = sorted(work.glob('trained_*.ply'), key=lambda p: int(p.stem.split('_')[1]))
    if brush.returncode or not snapshots:
        sys.exit(f'Brush stopped with code {brush.returncode} before writing a splat')
    for old in snapshots[:-1]:
        old.unlink()
    return snapshots[-1]


def publish(ply, rooms, tour_dir, margin):
    corners = [apply(r['to_tour'], [x, 0, z]) for r in rooms for x, z in r['room']['polygon'] or [w['a'] for w in r['room']['walls']]]
    top = max(w['height'] for r in rooms for w in r['room']['walls'])
    lo = [min(c[0] for c in corners) - margin, min(c[1] for c in corners) - 0.3, min(c[2] for c in corners) - margin]
    hi = [max(c[0] for c in corners) + margin, max(c[1] for c in corners) + top + 0.3, max(c[2] for c in corners) + margin]
    target = tour_dir / 'splat.spz'
    # splat-transform filters in its own space, turned 180° about Z from the file: x and y change sign.
    box = ','.join(f'{v:.3f}' for v in (-hi[0], -hi[1], lo[2], -lo[0], -lo[1], hi[2]))
    subprocess.run(['npx', 'splat-transform', '-w', str(ply), '--filter-nan', '--filter-box', box, str(target)], cwd=REPO, check=True)
    config = tour_dir / 'tour.json'
    tour = json.loads(config.read_text())
    tour['splat'] = {**(tour.get('splat') or {}), 'file': target.name}
    config.write_text(json.dumps(tour, ensure_ascii=False, indent=2) + '\n')
    size = target.stat().st_size / 2**20
    print(f'{target}: {size:.1f} MiB' + ('  ← over the 25 MiB per-file limit of Cloudflare Pages; lower --max-splats' if size > 25 else ''))


def parser(description):
    ap = argparse.ArgumentParser(description=description, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('export', type=Path)
    ap.add_argument('--tour', required=True)
    ap.add_argument('--steps', type=int, default=15000)
    ap.add_argument('--max-splats', type=int, default=900_000, help='phones cope with about a million')
    ap.add_argument('--resolution', type=int, default=1400, help='longest photo edge used for training')
    ap.add_argument('--max-blur', type=float, default=4, help='skip automatic photos blurrier than this many pixels')
    ap.add_argument('--dataset-only', action='store_true', help='stop after writing the COLMAP dataset')
    ap.add_argument('--no-refine', dest='refine', action='store_false', help='use the camera poses exactly as the phone recorded them')
    ap.add_argument('--reuse-dataset', action='store_true', help='train again without preparing the photos again')
    ap.add_argument('--ply', type=Path, help='publish this splat, trained elsewhere from the same dataset')
    ap.add_argument('--margin', type=float, default=3, help='metres kept outside the walls, for the view through the windows')
    return ap


def main():
    ap = parser(__doc__)
    a = ap.parse_args()
    tour_dir = REPO / 'public/tours' / a.tour
    if not (tour_dir / 'tour.json').exists():
        ap.error(f'import the scan first: npm run import-scan -- {a.export} --tour {a.tour}')
    work = REPO / '.cache/splat' / a.tour
    with tempfile.TemporaryDirectory() as temp:
        rooms, _ = load_export(a.export, Path(temp))
        ply = a.ply
        if not ply:
            if not a.reuse_dataset:
                photos, points, blurred = write_dataset(rooms, work / 'dataset', a.max_blur)
                print(f'{photos} photos ({blurred} too blurry, skipped), {points} LiDAR points → {work / "dataset"}', flush=True)
                if photos < 20:
                    sys.exit('Too few photos for a splat. Scan again and let the app take pictures all around the room.')
                if a.refine and shutil.which('uv'):
                    subprocess.run(['uv', 'run', '-q', str(REPO / 'scripts/refine_poses.py'), str(work / 'dataset')])  # optional: on failure the phone's poses stay
                elif a.refine:
                    print('uv not found, so the camera poses are used as the phone recorded them (a blurrier result)')
            if a.dataset_only:
                return
            ply = train(work, a)
        publish(ply, rooms, tour_dir, a.margin)


if __name__ == '__main__':
    main()
