#!/usr/bin/env python3
"""Builds the public photo demo (public/tours/foto-salon) from real photographs of a real living room.

usage: make_photo_sample.py <folder with images/ and sparse/0/> [scan_to_splat options]
The published version stopped at step 12,000 of 15,000.

Source: Mip-NeRF 360, scene "room" (Barron et al.), CC BY 4.0 as stated on https://smerf-3d.github.io/#data.
COLMAP version: https://huggingface.co/datasets/nvs-bench/mipnerf360/tree/main/room (330 MB, not kept in this repository).

It has no LiDAR scan, so the floor plan below is drawn by hand from the point cloud and the scale is an estimate.
A scan from "3D Model Anything" needs none of this: use import_scan.py and scan_to_splat.py.
"""
import json
from pathlib import Path
import shutil
import struct
import sys

from import_scan import REPO
from scan_to_splat import parser, publish, quaternion, train

SCALE = 0.46  # metres per dataset unit, from the camera height and the sofa
TURN = [[-0.156506, 0.449103, -0.879666], [-0.01702, -0.891736, -0.452237], [-0.98753, -0.055806, 0.147206]]
SHIFT = [-0.40995, 1.56849, 0.14041]
OUTLINE = [[-2.85, -1.48], [3.08, -1.48], [3.08, 0.3], [2.57, 1.2], [0.95, 1.2], [0.95, 1.6], [-2.85, 1.6]]
HEIGHT = 2.6
# category, x, z, width, height, depth, rotation about +Y
THINGS = [('sofa', -0.4, 1.12, 2.4, 0.9, 0.9, 3.1416), ('chair', -2.4, 0.0, 0.85, 1.0, 0.85, 1.5708),
          ('storage', -0.6, -1.2, 2.2, 0.55, 0.5, 0), ('television', -0.6, -1.0, 1.4, 0.8, 0.08, 0), ('table', 0.05, 0.7, 0.5, 0.65, 0.5, 0)]


def dataset(source, out):
    """Same COLMAP model, moved into tour space: metres, floor at y = 0, walls along the axes."""
    if out.exists():
        shutil.rmtree(out)
    (out / 'images').mkdir(parents=True)
    (out / 'sparse/0').mkdir(parents=True)
    old, new = source / 'sparse/0', out / 'sparse/0'
    shutil.copy(old / 'cameras.bin', new)
    data, at, rows = (old / 'images.bin').read_bytes(), 8, []
    for _ in range(struct.unpack_from('<Q', data)[0]):
        number, w, x, y, z, *t, camera = struct.unpack_from('<i7di', data, at)
        end = data.index(b'\0', at + 64)
        name = data[at + 64:end]
        at = end + 9 + 24 * struct.unpack_from('<Q', data, end + 1)[0]
        r = [[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
             [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]]
        turned = [[sum(r[i][k] * TURN[j][k] for k in range(3)) for j in range(3)] for i in range(3)]
        moved = [SCALE * t[i] - sum(turned[i][j] * SHIFT[j] for j in range(3)) for i in range(3)]
        rows.append(struct.pack('<i7di', number, *quaternion(turned), *moved, camera) + name + b'\0' + struct.pack('<Q', 0))
        shutil.copy(source / 'images' / name.decode(), out / 'images')
    (new / 'images.bin').write_bytes(struct.pack('<Q', len(rows)) + b''.join(rows))
    data, at, rows = (old / 'points3D.bin').read_bytes(), 8, []
    for number in range(struct.unpack_from('<Q', data)[0]):
        _, *p, red, green, blue, error, track = struct.unpack_from('<Q3d3BdQ', data, at)
        at += 51 + 8 * track
        if error < 2 and track > 2:
            q = [SCALE * sum(TURN[i][k] * p[k] for k in range(3)) + SHIFT[i] for i in range(3)]
            rows.append(struct.pack('<Q3d3BdQ', number + 1, *q, red, green, blue, 0, 0))
    (new / 'points3D.bin').write_bytes(struct.pack('<Q', len(rows)) + b''.join(rows))


def room():
    walls = []
    for i, (a, b) in enumerate(zip(OUTLINE, OUTLINE[1:] + OUTLINE[:1])):
        d = [b[0] - a[0], b[1] - a[1]]
        length = (d[0] ** 2 + d[1] ** 2) ** 0.5
        u = [d[0] / length, 0, d[1] / length]
        openings = [{'kind': 'window', 'u0': 0.9, 'u1': 2.2, 'v0': 0.8, 'v1': 2.3}] if i == 6 else []
        walls.append({'index': i, 'height': HEIGHT, 'origin': [a[0], 0, a[1]], 'u': u, 'n': [-u[2], 0, u[0]], 'length': length, 'openings': openings})
    things = [{'category': c, 'center': [x, h / 2 + (0.55 if c == 'television' else 0), z], 'size': [w, h, d], 'rotY': turn} for c, x, z, w, h, d, turn in THINGS]
    return {'polygon': OUTLINE, 'walls': walls, 'objects': things}


def main():
    a = parser(__doc__).parse_args([sys.argv[1], '--tour', 'foto-salon', *sys.argv[2:]])
    tour, scan = REPO / 'public/tours/foto-salon', room()
    (tour / 'rooms').mkdir(parents=True, exist_ok=True)
    (tour / 'rooms/salon.json').write_text(json.dumps(scan, indent=1) + '\n')
    (tour / 'tour.json').write_text(json.dumps({
        'format': 'apartment-tour/1', 'id': 'foto-salon',
        'title': {'pl': 'Salon ze zdjęć', 'en': 'Living room from photos'},
        'subtitle': {'pl': 'Przykład z 311 prawdziwych zdjęć', 'en': 'Sample made from 311 real photos'},
        'measured': False,
        'credit': {'text': 'Mip-NeRF 360 “room”, Barron et al., CC BY 4.0, converted to a Gaussian splat', 'url': 'https://jonbarron.info/mipnerf360/'},
        'rooms': [{'id': 'salon', 'label': {'pl': 'Salon', 'en': 'Living room'}, 'scan': 'rooms/salon.json', 'placement': {'x': 0, 'z': 0, 'rotY': 0},
                   'floor': 'oak', 'wall': '#e6dcc6', 'view': {'x': 2.0, 'z': 0.2, 'yaw': 80}}],
    }, ensure_ascii=False, indent=2) + '\n')
    work = REPO / '.cache/splat/foto-salon'
    ply = a.ply
    if not ply:
        dataset(a.export, work / 'dataset')
        if a.dataset_only:
            return
        ply = train(work, a)
    publish(ply, [{'to_tour': [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], 'room': scan}], tour, a.margin)


if __name__ == '__main__':
    main()
