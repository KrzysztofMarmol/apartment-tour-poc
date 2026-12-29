"""The COLMAP dataset must project points to the same pixels as the original ARKit photo."""
import json
import math
from pathlib import Path
import random
import struct
import subprocess
import sys
import tempfile
import unittest

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / 'scripts'))
from import_scan import apply, load_export, mat, mul  # noqa: E402
from scan_to_splat import without_exif, write_dataset  # noqa: E402


def rotation(axis, angle):
    c, s = math.cos(angle), math.sin(angle)
    i, j = [(1, 2), (2, 0), (0, 1)][axis]
    m = [[float(r == k) for k in range(4)] for r in range(4)]
    m[i][i] = m[j][j] = c
    m[i][j], m[j][i] = -s, s
    return m


def arkit_pixel(photo, p):
    """Formula from the scan-to-threejs format guide."""
    m = mat(photo['transform'])
    d = [p[i] - m[i][3] for i in range(3)]
    x, y, z = (sum(m[i][k] * d[i] for i in range(3)) for k in range(3))
    k = photo['intrinsics']
    return k[0] * x / -z + k[6], k[4] * -y / -z + k[7], -z


def colmap_pixel(camera, image, p):
    w, x, y, z, *t = image
    r = [[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
         [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
         [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]]
    q = [sum(r[i][j] * p[j] for j in range(3)) + t[i] for i in range(3)]
    fx, fy, cx, cy = camera
    return fx * q[0] / q[2] + cx, fy * q[1] / q[2] + cy, q[2]


class DatasetTests(unittest.TestCase):
    def test_projection_filtering_and_points(self):
        random.seed(1)
        with tempfile.TemporaryDirectory() as temp:
            temp = Path(temp)
            export = temp / 'export'
            subprocess.run([sys.executable, str(REPO / 'scripts/make_demo_export.py'), str(export)], check=True, capture_output=True)
            photos = []
            for i in range(40):  # phones are held at any angle, so include every kind of roll
                m = mul(mul(rotation(1, random.uniform(-3, 3)), rotation(0, random.uniform(-1.4, 1.4))), rotation(2, random.uniform(-3, 3)))
                for k in range(3):
                    m[k][3] = random.uniform(-3, 3)
                photos.append({'file': f'photos/{i:04d}.jpg', 'room': i % 5, 'width': 1920, 'height': 1440, 'blurPixels': 9 if i == 7 else 1,
                               'intrinsics': [1400, 0, 0, 0, 1390, 0, 955, 722, 1], 'transform': [m[r][c] for c in range(4) for r in range(4)]})
                (export / f'photos/{i:04d}.jpg').write_bytes(b'jpeg')
            photos.append({**photos[0], 'file': '../../outside.jpg'})
            (export / 'photos/photos.json').write_text(json.dumps(photos))
            (export / 'mesh').mkdir()
            header = b'ply\nformat binary_little_endian 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nproperty uchar inroom\nelement face 0\nproperty list uchar int vertex_indices\nend_header\n'
            (export / 'mesh/room-0.ply').write_bytes(header + struct.pack('<fffB', 1, 0.5, -2, 1))
            (export / 'mesh/room-0-colors.bin').write_bytes(bytes((10, 20, 30)))

            (temp / 'work').mkdir()
            rooms, _ = load_export(export, temp / 'work')
            self.assertEqual(write_dataset(rooms, temp / 'dataset', 4), (39, 1, 1))
            sparse = temp / 'dataset/sparse/0'
            raw = (sparse / 'cameras.bin').read_bytes()
            cameras = {row[0]: row[4:] for row in struct.iter_unpack('<iiQQ4d', raw[8:])}
            raw, at, images = (sparse / 'images.bin').read_bytes(), 8, {}
            while at < len(raw):
                row = struct.unpack_from('<i7di', raw, at)
                end = raw.index(b'\0', at + 64)
                images[raw[at + 64:end].decode().split('-')[1]] = (cameras[row[8]], row[1:8])
                at = end + 9
            to_tour = mul(rooms[0]['to_tour'], mat(rooms[0]['room']['transform']['worldToRoom']))
            for photo in photos[:-1]:
                if photo['file'][7:] not in images:
                    continue
                camera, image = images[photo['file'][7:]]
                for _ in range(5):
                    p = [random.uniform(-6, 6) for _ in range(3)]
                    a, b = arkit_pixel(photo, p), colmap_pixel(camera, image, apply(to_tour, p))
                    self.assertAlmostEqual(a[2], b[2], places=3)
                    if a[2] > 0.3:
                        self.assertAlmostEqual(a[0], b[0], delta=0.2)
                        self.assertAlmostEqual(a[1], b[1], delta=0.2)
            *point, red, green, blue = struct.unpack_from('<3d3B', (sparse / 'points3D.bin').read_bytes(), 16)
            self.assertEqual((red, green, blue), (10, 20, 30))
            for got, want in zip(point, apply(to_tour, [1, 0.5, -2])):
                self.assertAlmostEqual(got, want, places=3)

    def test_exif_rotation_is_removed_and_pixels_kept(self):
        def segment(marker, body):
            return bytes([0xff, marker]) + (len(body) + 2).to_bytes(2, 'big') + body
        head, exif, table = segment(0xe0, b'JFIF\0'), segment(0xe1, b'Exif\0\0' + b'\x12\x01\x06'), segment(0xdb, bytes(64))
        picture = segment(0xda, bytes(6)) + b'\xff\xe1 looks like EXIF but is picture data \xff\xd9'
        self.assertEqual(without_exif(b'\xff\xd8' + head + exif + table + picture), b'\xff\xd8' + head + table + picture)


if __name__ == '__main__':
    unittest.main()
