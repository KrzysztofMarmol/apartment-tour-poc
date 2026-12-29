#!/usr/bin/env python3
"""Turn a "3D Model Anything" export into a tour the viewer can open.

usage: import_scan.py <export folder or .zip> --tour <id> [--title "ul. Długa 5"] [--force]

Accepts a whole house (house.json), a session or a single shared room (manifest.json).
Geometry comes from Wes Bos's scan-to-threejs converters. Photos, camera poses, depth frames
and capture metadata are NOT copied: only walls, openings and furniture boxes get published.

--force refreshes geometry and placement but keeps labels, colours, decor, hotspots and models
already edited in tour.json. Python standard library only.
"""
import argparse
import json
import math
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unicodedata
import zipfile

REPO = Path(__file__).resolve().parent.parent
SKILL = REPO / '.agents/skills/scan-to-threejs/scripts'
sys.path.insert(0, str(SKILL))
from bundle_to_room import apply, mat, mul  # noqa: E402
from house_to_rooms import export_house, inverse_rigid  # noqa: E402

# (matches in a room name, label, floor)
KNOWN = [
    (r'salon|living|pok[oó]j dzienny', ('Salon', 'Living room'), 'oak'),
    (r'kuchni|kitchen|aneks', ('Kuchnia', 'Kitchen'), 'tile'),
    (r'sypialni|bedroom', ('Sypialnia', 'Bedroom'), 'oak'),
    (r'[lł]azien|bath|toalet|\bwc\b', ('Łazienka', 'Bathroom'), 'tile'),
    (r'przedpok|hall|korytarz|entr', ('Przedpokój', 'Hallway'), 'tile'),
    (r'gabinet|office|biuro', ('Gabinet', 'Home office'), 'oak'),
]


def describe(name):
    for pattern, (pl, en), floor in KNOWN:
        if re.search(pattern, name, re.I):
            exact = name.strip().lower() in (pl.lower(), en.lower())
            return ({'pl': pl, 'en': en} if exact else name), floor  # keep names like "Sypialnia Zosi"
    return name, 'oak'


def slug(name, taken):
    plain = unicodedata.normalize('NFKD', name.replace('ł', 'l').replace('Ł', 'L')).encode('ascii', 'ignore').decode()
    base = re.sub(r'[^a-z0-9]+', '-', plain.lower()).strip('-') or 'room'
    out, n = base, 2
    while out in taken:
        out, n = f'{base}-{n}', n + 1
    taken.add(out)
    return out


def find_root(folder):
    """The export's own folder, however deeply the ZIP wrapped it."""
    for marker in ('house.json', 'manifest.json'):
        hits = sorted((p for p in folder.rglob(marker) if '__MACOSX' not in p.parts), key=lambda p: len(p.parts))
        if hits:
            return hits[0].parent, marker
    sys.exit(f'No house.json or manifest.json in {folder}. Is this a 3D Model Anything export?')


def convert(root, marker, work):
    """→ [{name, room, to_house, bundle, index}], [skipped reasons]"""
    if marker == 'house.json':
        out = work / 'house'
        index = export_house(root, out)
        ready = [r for r in index['rooms'] if r['status'] == 'ready']
        active = {r['id']: r['active']['index'] for r in ready}
        return ([{'name': r['name'], 'room': json.loads((out / r['file']).read_text()), 'to_house': mat(r['roomToHouse']),
                  'bundle': Path(r['bundle']), 'index': active[r['id']]} for r in ready],
                [f'{r["name"]}: {r["reason"]}' for r in index['rooms'] if r['status'] != 'ready'])
    rooms, skipped = [], []
    for record in json.loads((root / 'manifest.json').read_text())['rooms']:
        index, name = int(record['index']), record.get('name') or f'Room {record["index"]}'
        target = work / f'room-{index}.json'
        run = subprocess.run([sys.executable, str(SKILL / 'bundle_to_room.py'), str(root), '--room', str(index), '-o', str(target)],
                             capture_output=True, text=True)
        if run.returncode:
            skipped.append(f'{name}: {(run.stderr.strip().splitlines() or ["conversion failed"])[-1]}')
            continue
        room = json.loads(target.read_text())
        # One session is one ARKit world, so inverting worldToRoom puts every room in the same frame.
        rooms.append({'name': name, 'room': room, 'to_house': inverse_rigid(mat(room['transform']['worldToRoom'])), 'bundle': root, 'index': index})
    return rooms, skipped


def load_export(source, temp):
    """Read a folder or ZIP and add `to_tour` (room-local → tour space) to every room."""
    if source.is_file():
        with zipfile.ZipFile(source) as z:
            z.extractall(temp / 'zip')  # zipfile strips absolute paths and ".."
        source = temp / 'zip'
    rooms, skipped = convert(*find_root(source), temp)
    if not rooms:
        sys.exit('No room could be converted:\n  ' + '\n  '.join(skipped or ['the export lists no rooms']))
    # The biggest room sets the heading; its wall directions become the tour's X/Z axes.
    base = inverse_rigid(max(rooms, key=lambda r: polygon_area(r['room']))['to_house'])
    for r in rooms:
        r['to_tour'] = mul(base, r['to_house'])
    return rooms, skipped


def polygon_area(room):
    p = room['polygon'] or []
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1]))) / 2


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('export', type=Path)
    ap.add_argument('--tour', required=True, help='URL id: lowercase letters, digits, dashes')
    ap.add_argument('--title')
    ap.add_argument('--force', action='store_true', help='update an existing tour')
    ap.add_argument('--out', type=Path, default=REPO / 'public/tours', help=argparse.SUPPRESS)
    a = ap.parse_args()
    if not re.fullmatch(r'[a-z0-9][a-z0-9-]*', a.tour):
        ap.error('--tour may only contain lowercase letters, digits and dashes')
    if not a.export.exists():
        ap.error(f'{a.export} does not exist')
    dest = a.out / a.tour
    config = dest / 'tour.json'
    if config.exists() and not a.force:
        ap.error(f'{config} exists. Use --force to refresh its geometry, or choose another --tour.')

    with tempfile.TemporaryDirectory() as temp:
        rooms, skipped = load_export(a.export, Path(temp))
    old = json.loads(config.read_text()) if config.exists() else {}
    kept = {r['id']: r for r in old.get('rooms', [])}
    taken, entries = set(), []
    (dest / 'rooms').mkdir(parents=True, exist_ok=True)
    for r in rooms:
        name, room, m = r['name'], r['room'], r['to_tour']
        room_id = slug(name, taken)
        label, floor = describe(name)
        x, y, z = apply(m, [0, 0, 0])
        entry = {'id': room_id, 'label': label, 'scan': f'rooms/{room_id}.json', 'floor': floor, **kept.pop(room_id, {})}
        entry['placement'] = {'x': round(x, 4), 'y': round(y, 4), 'z': round(z, 4), 'rotY': round(math.atan2(m[0][2], m[0][0]), 5)}
        entries.append(entry)
        public = {k: room[k] for k in ('polygon', 'walls', 'objects')}
        (dest / entry['scan']).write_text(json.dumps(public, separators=(',', ':')) + '\n')
        if not room['polygon']:
            print(f'note: {name} has no floor outline; its bounding box is used instead')
    tour = {'format': 'apartment-tour/1', 'id': a.tour, 'title': a.tour, **old, 'rooms': entries}
    if a.title:
        tour['title'] = a.title
    config.write_text(json.dumps(tour, ensure_ascii=False, indent=2) + '\n')

    for e, room in zip(entries, (r['room'] for r in rooms)):
        print(f'  {e["id"]:<16} ~{polygon_area(room):5.1f} m²  {len(room["walls"])} walls, {len(room["objects"])} objects')
    for reason in skipped:
        print(f'  SKIPPED {reason}')
    for lost in kept:
        print(f'  REMOVED {lost}: it is not in this export')
    print(f'{len(entries)} rooms → {config}\nOpen: npm run dev, then /?tour={a.tour}')
    return 2 if skipped else 0


if __name__ == '__main__':
    sys.exit(main())
