#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10,<3.14"
# dependencies = ["pycolmap==4.2.1", "numpy", "pillow"]
# ///
"""Sharpen a dataset from scan_to_splat.py: correct camera poses and exposure with the photos themselves.

usage: uv run scripts/refine_poses.py <dataset folder>

ARKit tracks live and is a centimetre or so off, which blurs the splat. This finds the same details in
neighbouring photos (SIFT) and adjusts the poses until they agree. The phone's own positions stay in as a
prior, so the result keeps its scale and still fits the measured walls. COLMAP does the work, on the CPU.

The phone also changes exposure from photo to photo, which leaves grey clouds on plain walls. The same
shared details show how bright each photo is compared with the others, so every photo is evened out.
Rewrites images.bin and points3D.bin in sparse/0; the originals are kept in the folder refine/ next to the dataset.
"""
import os
from pathlib import Path
import shutil
import sqlite3
import struct
import sys
import time

import numpy as np
from PIL import Image
import pycolmap

PRIOR = 0.02  # metres: how far the phone's position may plausibly be off
ROUNDS = 2
THREADS = max(1, (os.cpu_count() or 2) // 2)
started = time.time()


def say(*parts):
    print(f'refine {time.time() - started:4.0f} s:', *parts, flush=True)


def overlapping(images, cameras, points):
    """Photo pairs worth comparing: those that should see the same LiDAR points."""
    seen = []
    for im in images:
        c, q = cameras[im.camera_id], im.cam_from_world() * points
        with np.errstate(divide='ignore', invalid='ignore'):
            u = q[:, :2] / q[:, 2:] * c.focal_length_x + [c.principal_point_x, c.principal_point_y]
        seen.append((q[:, 2] > 0.15) & (q[:, 2] < 5) & (u > 0).all(1) & (u < [c.width, c.height]).all(1))
    seen = np.array(seen, float)
    both, n = seen @ seen.T, seen.sum(1)
    share = both / np.maximum(n[:, None] + n[None] - both, 1)
    np.fill_diagonal(share, 0)
    return sorted({tuple(sorted((i, int(j)))) for i in range(len(images)) for j in np.argsort(-share[i])[:28] if share[i, j] > 0.08})


def match(dataset, work, model):
    images = sorted(model.images.values(), key=lambda i: i.name)
    points = np.array([p.xyz for p in list(model.points3D.values())[::max(1, len(model.points3D) // 2500)]])
    pairs = overlapping(images, model.cameras, points)
    (work / 'pairs.txt').write_text('\n'.join(f'{images[a].name} {images[b].name}' for a, b in pairs))
    say(f'{len(images)} photos, {len(pairs)} overlapping pairs')
    extract = pycolmap.FeatureExtractionOptions()
    extract.num_threads, extract.max_image_size, extract.sift.max_num_features = THREADS, 1600, 5000
    partial = work / 'partial.db'
    partial.unlink(missing_ok=True)
    pycolmap.extract_features(partial, dataset / 'images', camera_mode=pycolmap.CameraMode.PER_IMAGE, extraction_options=extract, device=pycolmap.Device.cpu)
    say('details found')
    options, pairing = pycolmap.FeatureMatchingOptions(), pycolmap.ImportedPairingOptions()
    options.num_threads, pairing.match_list_path = THREADS, str(work / 'pairs.txt')
    pycolmap.match_image_pairs(partial, matching_options=options, pairing_options=pairing, device=pycolmap.Device.cpu)
    partial.rename(work / 'matches.db')
    say('photos matched')


def with_database_ids(model, work):
    """COLMAP numbers photos its own way; give our model the same numbers and the database our lenses."""
    db, cameras, images = sqlite3.connect(work / 'matches.db'), [], []
    for i in model.images.values():
        c, pose = model.cameras[i.camera_id], i.cam_from_world()
        number, lens = db.execute('select image_id, camera_id from images where name = ?', (i.name,)).fetchone()
        params = struct.pack('<4d', *c.params)
        db.execute('update cameras set model = 1, width = ?, height = ?, params = ?, prior_focal_length = 1 where camera_id = ?', (c.width, c.height, params, lens))
        x, y, z, w = pose.rotation.quat
        cameras.append((lens, struct.pack('<iiQQ', lens, 1, c.width, c.height) + params))
        images.append((number, struct.pack('<i7di', number, w, x, y, z, *pose.translation, lens) + i.name.encode() + b'\0' + struct.pack('<Q', 0)))
    db.commit()
    db.close()
    (work / 'ids').mkdir(exist_ok=True)
    for name, rows in (('cameras', cameras), ('images', images), ('points3D', [])):
        (work / f'ids/{name}.bin').write_bytes(struct.pack('<Q', len(rows)) + b''.join(row for _, row in sorted(rows)))
    return pycolmap.Reconstruction(work / 'ids')


def adjust(model, dataset, work):
    priors = [pycolmap.PosePrior(corr_data_id=i.data_id, position=i.projection_center(), position_covariance=np.eye(3) * PRIOR ** 2,
                                 coordinate_system=pycolmap.PosePriorCoordinateSystem.CARTESIAN) for i in model.images.values()]
    find = pycolmap.IncrementalPipelineOptions()
    find.num_threads = THREADS
    find.ba_refine_focal_length = find.ba_refine_principal_point = find.ba_refine_extra_params = False
    options = pycolmap.BundleAdjustmentOptions()
    options.refine_focal_length = options.refine_principal_point = options.refine_extra_params = False
    options.ceres.loss_function_type = pycolmap.LossFunctionType.SOFT_L1
    options.ceres.solver_options.num_threads = THREADS
    first = last = None
    for n in range(ROUNDS + 1):
        angle, pixels = (3, 14) if n == 0 else (1.5, 5)  # generous at first, or badly placed photos never get matched
        find.triangulation.create_max_angle_error = find.triangulation.continue_max_angle_error = angle
        find.triangulation.merge_max_reproj_error = find.triangulation.complete_max_reproj_error = find.mapper.filter_max_reproj_error = pixels
        (work / 'model').mkdir(exist_ok=True)
        model = pycolmap.triangulate_points(model, work / 'matches.db', dataset / 'images', work / 'model', clear_points=True, options=find)
        last = model.compute_mean_reprojection_error()
        first = first or last
        say(f'round {n}: {len(model.points3D)} shared details, photos disagree by {last:.2f} px')
        if n < ROUNDS:
            config = pycolmap.BundleAdjustmentConfig()
            for number in model.images:
                config.add_image(number)
            pycolmap.create_pose_prior_bundle_adjuster(options, pycolmap.PosePriorBundleAdjustmentOptions(), config, priors, model).solve()
    return model, first, last


def even_exposure(model, originals, out):
    """Give every photo the brightness and tint that make shared details look alike (log space, robust fit)."""
    images, rows = sorted(model.images.values(), key=lambda i: i.name), []
    for n, i in enumerate(images):
        small = np.asarray(Image.open(originals / i.name).convert('RGB').reduce(8), float)
        for p in i.points2D:
            x, y = int(p.xy[0] / 8), int(p.xy[1] / 8)
            if p.has_point3D() and y < small.shape[0] and x < small.shape[1]:
                rows.append((n, p.point3D_id, *small[y, x]))
    rows = np.array(rows)
    rows = rows[((rows[:, 2:] > 12) & (rows[:, 2:] < 243)).all(1)]  # clipped pixels say nothing about brightness
    photo, (_, point), value = rows[:, 0].astype(int), np.unique(rows[:, 1], return_inverse=True), np.log(rows[:, 2:] / 255)
    count, gain, weight = np.bincount(photo, minlength=len(images)), np.zeros((len(images), 3)), np.ones(len(rows))
    total = lambda key, w, size: np.stack([np.bincount(key, w * v, size) for v in rest.T], 1) / np.maximum(np.bincount(key, w, size), 1e-9)[:, None]
    for _ in range(80):
        rest = value - gain[photo]
        rest = value - total(point, weight, point.max() + 1)[point]
        weight = 1 / np.maximum(np.abs(rest - gain[photo]).mean(1), 0.03)
        gain = total(photo, weight, len(images))
        gain -= np.median(gain, 0)
    known = np.flatnonzero(count >= 40)
    grey = gain.mean(1, keepdims=True)
    # Phones brighten parts of a photo separately, so one value per photo overshoots; apply most of it.
    gain = 0.7 * (np.clip(grey, -0.5, 0.5) + np.clip(gain - grey, -0.08, 0.08))
    for n, i in enumerate(images):
        if count[n] < 40:  # a plain wall: borrow from the photos taken just before and after
            near = known[np.argsort(np.abs(known - n))[:2]]
            gain[n] = gain[near].mean(0)
        look = np.arange(256)[:, None] * np.exp(-gain[n])
        table = np.clip(np.where(look > 235, 235 + 20 * np.tanh((look - 235) / 20), look), 0, 255).round().astype(np.uint8)
        pixels = np.asarray(Image.open(originals / i.name).convert('RGB'))
        Image.fromarray(np.stack([table[:, c][pixels[..., c]] for c in range(3)], -1)).save(out / i.name, quality=95)
        data = (out / i.name).read_bytes()
        (out / i.name).write_bytes(data.ljust(1 << 17, b'\0'))  # see scan_to_splat.py: Brush fails on tiny files
    say(f'exposure evened out: typical change {100 * (np.exp(np.abs(gain).mean()) - 1):.0f}%, {len(images) - len(known)} plain photos estimated from neighbours')


def main():
    dataset = Path(sys.argv[1])
    work, sparse = dataset.with_name('refine'), dataset / 'sparse/0'  # outside: Brush trains on any COLMAP model it finds in the dataset
    work.mkdir(exist_ok=True)
    pycolmap.logging.minloglevel = 2
    for name in ('images.bin', 'points3D.bin'):  # always start from what the phone recorded
        if (work / name).exists():
            shutil.copy(work / name, sparse)
        else:
            shutil.copy(sparse / name, work)
    if not (work / 'images').exists():
        shutil.copytree(dataset / 'images', work / 'images')
    before = pycolmap.Reconstruction(sparse)
    if not (work / 'matches.db').exists():
        match(dataset, work, before)
    after, first, last = adjust(with_database_ids(before, work), dataset, work)
    old, rows = {i.name: i for i in before.images.values()}, []
    new = sorted(after.images.values(), key=lambda i: i.name)  # names follow the order in which the photos were taken
    shift = [np.linalg.norm(i.projection_center() - old[i.name].projection_center()) for i in new]
    steady = [n for n, i in enumerate(new) if i.num_points3D >= 15 and shift[n] < 0.15]
    moved = [100 * shift[n] for n in steady]
    for n, i in enumerate(new):
        was = old[i.name]
        # Too few shared details, e.g. a plain wall: the phone drifted there as much as in the nearest photo that has them.
        near = new[min(steady, key=lambda k: abs(k - n))] if steady else was
        pose = i.cam_from_world() if near is i else was.cam_from_world() * old[near.name].cam_from_world().inverse() * near.cam_from_world()
        x, y, z, w = pose.rotation.quat
        rows.append(struct.pack('<i7di', was.image_id, w, x, y, z, *pose.translation, was.camera_id) + i.name.encode() + b'\0' + struct.pack('<Q', 0))
    say(f'{len(moved)} of {len(rows)} photos corrected, by {np.median(moved):.1f} cm (median), {max(moved):.1f} cm at most; disagreement {first:.1f} → {last:.1f} px')
    if last >= first or len(moved) < len(rows) / 2:
        sys.exit('No reliable improvement: keeping the poses from the phone.')
    (sparse / 'images.bin').write_bytes(struct.pack('<Q', len(rows)) + b''.join(rows))
    # Start from the shared details, which sit exactly where the photos say, plus the LiDAR points for plain surfaces.
    even_exposure(after, work / 'images', dataset / 'images')
    after.extract_colors_for_all_images(dataset / 'images')
    lidar = (work / 'points3D.bin').read_bytes()
    size, count = struct.calcsize('<Q3d3BdQ'), struct.unpack_from('<Q', lidar)[0]
    points = [lidar[8 + n * size + 8:8 + (n + 1) * size] for n in range(0, count, 2)]
    points += [struct.pack('<3d3BdQ', *p.xyz, *(int(c) for c in p.color), 0, 0) for p in after.points3D.values() if p.error < 2]
    (sparse / 'points3D.bin').write_bytes(struct.pack('<Q', len(points)) + b''.join(struct.pack('<Q', n + 1) + p for n, p in enumerate(points)))
    say(f'{len(points)} starting points')


if __name__ == '__main__':
    main()
