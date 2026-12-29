"""Importer checks on synthetic exports: session, whole house, ZIP, privacy, refresh."""
import json
import math
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

REPO = Path(__file__).resolve().parent.parent
SCRIPTS = REPO / 'scripts'


def run(script, *args):
    return subprocess.run([sys.executable, str(SCRIPTS / script), *map(str, args)], capture_output=True, text=True)


class ImportTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.export, self.out = self.base / 'export', self.base / 'tours'
        self.assertEqual(run('make_demo_export.py', self.export).returncode, 0)

    def load(self, source, *extra, code=0, tour='flat'):
        result = run('import_scan.py', source, '--tour', tour, '--out', self.out, *extra)
        self.assertEqual(result.returncode, code, result.stdout + result.stderr)
        return json.loads((self.out / tour / 'tour.json').read_text()) if code != 2 or (self.out / tour).exists() else None

    def place(self, tour, name):
        return next(r['placement'] for r in tour['rooms'] if r['id'] == name)

    def test_rooms_keep_their_relative_positions(self):
        t = self.load(self.export)
        salon, bedroom = self.place(t, 'salon'), self.place(t, 'sypialnia')
        # Centres in the source plan: (3.1, 4.25) and (8.16, 4.25).
        self.assertAlmostEqual(math.hypot(bedroom['x'] - salon['x'], bedroom['z'] - salon['z']), 5.06, places=2)
        self.assertAlmostEqual(bedroom['rotY'], 0, places=3)

    def test_zip_with_macos_junk(self):
        wrapped = self.base / 'wrapped'
        shutil.copytree(self.export, wrapped / 'Moje mieszkanie')
        (wrapped / '__MACOSX').mkdir()
        (wrapped / '__MACOSX/manifest.json').write_text('junk')
        archive = shutil.make_archive(str(self.base / 'share'), 'zip', wrapped)
        self.assertEqual(self.load(archive)['rooms'], self.load(self.export, tour='other')['rooms'])

    def test_photos_and_capture_metadata_are_not_published(self):
        pose = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
        (self.export / 'photos/photos.json').write_text(json.dumps([{'file': 'photos/0001.jpg', 'room': 0, 'transform': pose,
            'intrinsics': [100, 0, 0, 0, 100, 0, 20, 10, 1], 'width': 40, 'height': 20}]))
        (self.export / 'photos/0001.jpg').write_bytes(b'private')
        self.load(self.export)
        files = [p for p in (self.out / 'flat').rglob('*') if p.is_file()]
        self.assertEqual({p.suffix for p in files}, {'.json'})
        self.assertNotIn('0001.jpg', ''.join(p.read_text() for p in files))

    def test_force_keeps_manual_edits(self):
        t = self.load(self.export)
        t['rooms'][0]['accent'] = '#123456'
        t['rooms'][0]['placement'] = {'x': 99, 'z': 99, 'rotY': 0}
        t['hotspots'] = [{'room': 'salon'}]
        (self.out / 'flat/tour.json').write_text(json.dumps(t))
        self.load(self.export, code=2)  # refuses without --force
        t = self.load(self.export, '--force')
        self.assertEqual((t['rooms'][0]['accent'], len(t['hotspots'])), ('#123456', 1))
        self.assertAlmostEqual(self.place(t, 'salon')['x'], 0, places=3)

    def test_house_with_an_unaligned_session(self):
        house = self.base / 'house'
        for s in ('one', 'two'):
            shutil.copytree(self.export, house / 'sessions' / s)
        eye = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
        shifted = eye[:12] + [20, 0, 0, 1]
        rooms = [('salon', 'Salon', 'one', 0), ('kuchnia', 'Kuchnia', 'two', 1), ('lazienka', 'Łazienka', 'lost', 4)]
        (house / 'house.json').write_text(json.dumps({'format': 'house-project/1', 'id': 'h', 'name': 'H',
            'zones': [{'id': 'z', 'aligned': True, 'toHouse': eye}],
            'sessions': [{'id': 'one', 'zone': 'z', 'alignment': {'method': 'first', 'toZone': eye}},
                         {'id': 'two', 'zone': 'z', 'alignment': {'method': 'manual', 'toZone': shifted}},
                         {'id': 'lost', 'zone': 'z', 'alignment': {'method': 'unaligned', 'toZone': eye}}],
            'rooms': [{'id': i, 'name': n, 'zone': 'z', 'active': {'session': s, 'index': k}} for i, n, s, k in rooms]}))
        result = run('import_scan.py', house, '--tour', 'house', '--out', self.out)
        self.assertEqual(result.returncode, 2)
        self.assertIn('SKIPPED Łazienka', result.stdout)
        t = json.loads((self.out / 'house/tour.json').read_text())
        self.assertEqual([r['id'] for r in t['rooms']], ['salon', 'kuchnia'])
        self.assertGreater(math.hypot(*[self.place(t, 'kuchnia')[k] for k in 'xz']), 15)


if __name__ == '__main__':
    unittest.main()
