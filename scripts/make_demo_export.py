#!/usr/bin/env python3
"""Write a synthetic `house-capture/5` session: a made-up flat, no real home.

It has the same files the "3D Model Anything" app exports (manifest.json, rooms/room-N.json in
RoomPlan's Codable layout, photos/photos.json), in a rotated ARKit world with an offset floor.
So the demo goes through the same importer as a real scan.

usage: make_demo_export.py <output-dir>
"""
import json
import math
from pathlib import Path
import sys
import uuid

HEADING, FLOOR, SHIFT = math.radians(17), -1.42, (1.3, -2.1)  # where ARKit happened to start
HEIGHT = 2.65
N, E, S, W = 'NESW'

# x0, z0, x1, z1 (metres, interior faces), openings per wall, furniture.
# opening: kind, side, from, to (absolute x or z), bottom, top
# furniture: category, x, z, bottom, (width, height, depth), side its front faces
ROOMS = [
    ('Salon', (0, 2.3, 6.2, 6.2),
     [('opening', N, 1.0, 2.6, 0, 2.3), ('door', N, 4.6, 5.5, 0, 2.05),
      ('window', S, 3.5, 5.5, 0.04, 2.35), ('window', S, 0.9, 2.5, 0.85, 2.35), ('window', W, 3.7, 5.3, 0.85, 2.35)],
     [('sofa', 3.0, 4.65, 0, (2.3, 0.82, 0.95), E), ('table', 4.25, 4.65, 0, (1.05, 0.4, 0.6), E),
      ('storage', 5.97, 4.65, 0, (2.0, 0.5, 0.42), W), ('television', 6.14, 4.65, 1.0, (1.45, 0.83, 0.06), W),
      ('storage', 3.55, 2.49, 0, (1.3, 2.05, 0.34), S), ('chair', 4.5, 3.05, 0, (0.78, 0.8, 0.8), S),
      ('table', 1.15, 4.5, 0, (1.7, 0.75, 0.88), E),
      ('chair', 0.5, 4.1, 0, (0.48, 0.82, 0.52), E), ('chair', 0.5, 4.9, 0, (0.48, 0.82, 0.52), E),
      ('chair', 1.8, 4.1, 0, (0.48, 0.82, 0.52), W), ('chair', 1.8, 4.9, 0, (0.48, 0.82, 0.52), W)]),
    ('Kuchnia', (0, 0, 3.4, 2.18),
     [('opening', S, 1.0, 2.6, 0, 2.3), ('window', W, 0.75, 1.75, 1.05, 2.3)],
     [('storage', 1.35, 0.31, 0, (2.7, 0.9, 0.62), S), ('storage', 1.65, 0.18, 1.5, (2.1, 0.75, 0.36), S),
      ('sink', 0.75, 0.32, 0.72, (0.6, 0.2, 0.45), S), ('stove', 1.9, 0.32, 0.88, (0.6, 0.04, 0.52), S),
      ('oven', 1.9, 0.33, 0.12, (0.6, 0.6, 0.62), S), ('refrigerator', 3.05, 0.34, 0, (0.66, 2.02, 0.68), S)]),
    ('Przedpokój', (3.52, 0, 7.6, 2.18),
     [('door', N, 4.4, 5.35, 0, 2.08), ('door', S, 4.6, 5.5, 0, 2.05), ('door', S, 6.5, 7.35, 0, 2.05), ('door', E, 0.95, 1.8, 0, 2.05)],
     [('storage', 6.65, 0.31, 0, (1.7, 2.4, 0.6), S), ('storage', 3.71, 1.3, 0, (1.1, 0.52, 0.36), E)]),
    ('Sypialnia', (6.32, 2.3, 10, 6.2),
     [('door', N, 6.5, 7.35, 0, 2.05), ('window', S, 7.4, 9.3, 0.85, 2.35)],
     [('bed', 8.93, 4.45, 0, (1.7, 0.98, 2.1), W), ('storage', 9.79, 3.32, 0, (0.46, 0.5, 0.4), W),
      ('storage', 9.79, 5.58, 0, (0.46, 0.5, 0.4), W), ('storage', 9.0, 2.61, 0, (1.95, 2.4, 0.6), S),
      ('table', 6.63, 4.9, 0, (1.2, 0.75, 0.6), E), ('chair', 7.12, 4.9, 0, (0.48, 0.82, 0.52), W)]),
    ('Łazienka', (7.72, 0, 10, 2.18),
     [('door', W, 0.95, 1.8, 0, 2.05)],
     [('bathtub', 9.61, 1.09, 0, (1.7, 0.58, 0.76), W), ('toilet', 8.82, 0.33, 0, (0.38, 0.82, 0.62), S),
      ('sink', 8.55, 1.93, 0, (0.85, 0.86, 0.48), N), ('washerDryer', 8.05, 0.32, 0, (0.6, 0.85, 0.6), S)]),
]
FRONT = {N: (0, -1), S: (0, 1), E: (1, 0), W: (-1, 0)}  # x, z


def world(x, z):
    c, s = math.cos(HEADING), math.sin(HEADING)
    return x * c + z * s + SHIFT[0], -x * s + z * c + SHIFT[1]


def transform(x, y, z, front):
    """Column-major pose whose local +z faces `front`, like RoomPlan surfaces and objects."""
    fx, fz = front
    ox, oz = world(0, 0)
    direction = lambda dx, dz: tuple(a - b for a, b in zip(world(dx, dz), (ox, oz)))
    right, forward = direction(fz, -fx), direction(fx, fz)
    px, pz = world(x, z)
    return [right[0], 0, right[1], 0, 0, 1, 0, 0, forward[0], 0, forward[1], 0, px, y + FLOOR, pz, 1]


def element(kind, pose, size, parent=None, detail=None):
    return {'identifier': str(uuid.uuid5(uuid.NAMESPACE_URL, f'{kind}{pose}')).upper(), 'parentIdentifier': parent,
            'category': {kind: detail or {}}, 'confidence': {'high': {}}, 'dimensions': list(size), 'transform': pose}


def captured_room(rect, openings, furniture):
    x0, z0, x1, z1 = rect
    sides = {N: ((x0 + x1) / 2, z0, x1 - x0, (0, 1)), S: ((x0 + x1) / 2, z1, x1 - x0, (0, -1)),
             W: (x0, (z0 + z1) / 2, z1 - z0, (1, 0)), E: (x1, (z0 + z1) / 2, z1 - z0, (-1, 0))}
    room = {'version': 2, 'story': 0, 'sections': [], 'walls': [], 'doors': [], 'windows': [], 'openings': [], 'objects': []}
    ids = {}
    for side, (x, z, length, front) in sides.items():
        wall = element('wall', transform(x, HEIGHT / 2, z, front), (length, HEIGHT, 0))
        ids[side] = wall['identifier']
        room['walls'].append(wall)
    for kind, side, start, end, bottom, top in openings:
        x, z, _, front = sides[side]
        mid = (start + end) / 2
        x, z = (mid, z) if side in (N, S) else (x, mid)
        room[kind + 's'].append(element(kind, transform(x, (bottom + top) / 2, z, front), (end - start, top - bottom, 0),
                                        ids[side], {'isOpen': False} if kind == 'door' else None))
    for kind, x, z, bottom, size, side in furniture:
        room['objects'].append(element(kind, transform(x, bottom + size[1] / 2, z, FRONT[side]), size))
    # Floor plane: local x/y span the floor, so the corners are given in that plane.
    cx, cz = world((x0 + x1) / 2, (z0 + z1) / 2)
    c, s = math.cos(HEADING), math.sin(HEADING)
    floor = element('floor', [c, 0, -s, 0, s, 0, c, 0, 0, -1, 0, 0, cx, FLOOR, cz, 1], (x1 - x0, z1 - z0, 0))
    hx, hz = (x1 - x0) / 2, (z1 - z0) / 2
    floor['polygonCorners'] = [[-hx, -hz, 0], [hx, -hz, 0], [hx, hz, 0], [-hx, hz, 0]]
    room['floors'] = [floor]
    return room


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + '\n')


def main(out):
    for i, (_, rect, openings, furniture) in enumerate(ROOMS):
        write(out / f'rooms/room-{i}.json', captured_room(rect, openings, furniture))
    write(out / 'photos/photos.json', [])
    write(out / 'manifest.json', {
        'format': 'house-capture/5', 'device': 'synthetic', 'session': 'demo', 'house': 'demo', 'zone': 'demo',
        'photos': 'photos/photos.json', 'photoCount': 0,
        'rooms': [{'index': i, 'name': name, 'file': f'rooms/room-{i}.json'} for i, (name, *_) in enumerate(ROOMS)]})
    print(f'{len(ROOMS)} synthetic rooms → {out}')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(Path(sys.argv[1]))
