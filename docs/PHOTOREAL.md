# The photo layer

The scan already contains sharp photos with the exact position of the phone for each one. `scan_to_splat.py` turns them into a **Gaussian splat**: hundreds of thousands of small coloured blobs that together look like the photographs from any nearby spot. Visitors walk through the real interior instead of a model.

It runs on your computer. Nothing is uploaded, and it costs nothing.

## Once: install the trainer

[Brush 0.3.0](https://github.com/ArthurBrussee/brush/releases/tag/v0.3.0) (Apache-2.0) runs on any recent GPU: Apple Silicon, NVIDIA, AMD or Intel. Unpack it into `~/.cache/apartment-tour/brush/`, or set `BRUSH=/path/to/brush_app`.

Install [uv](https://docs.astral.sh/uv/) too. It runs [`refine_poses.py`](../scripts/refine_poses.py), which corrects the phone's position for each photo with [COLMAP](https://colmap.github.io/) and evens out the exposure. In our first iPhone 17 Pro scan the photos disagreed by 3.2 pixels as recorded and by 1.0 after the correction. It takes 8 to 10 minutes on a laptop CPU and makes the picture visibly sharper.

## Each flat

```sh
npm run import-scan -- ~/Downloads/Flat.zip --tour dluga-5
python3 scripts/scan_to_splat.py ~/Downloads/Flat.zip --tour dluga-5
npm run dev          # http://127.0.0.1:5199/?tour=dluga-5
npm run shots -- dluga-5
```

The script writes `public/tours/dluga-5/splat.spz` and links it in `tour.json`. Both scripts use the same coordinates, so the photos land on the measured walls without manual alignment.

Progress is printed every 10%. On our laptop with integrated Intel Arc graphics, 311 photos took 39 minutes for 12,000 steps, so expect about 50 for the default 15,000. Our 274-photo iPhone scan took 45. A dedicated GPU or Apple Silicon Max is likely faster; we have not measured one.

| Option | Default | Use it to |
|---|---|---|
| `--steps` | 15000 | `5000` for a quick preview, `30000` for a large flat |
| `--max-splats` | 900000 | Go lower for old phones or a smaller file |
| `--resolution` | 1400 | Longest photo edge used; higher is slower and sharper |
| `--max-blur` | 4 | Raise it if too many photos are skipped |
| `--margin` | 3 | Metres kept outside the walls, for the view through the windows |
| `--ply file.ply` | | Publish a splat trained elsewhere from the same dataset |
| `--no-refine` | | Skip the position correction |
| `--reuse-dataset` | | Train again without preparing the photos again |
| `--dataset-only` | | Stop at a standard COLMAP dataset (`.cache/splat/<id>/dataset`) for another trainer |

Keep the `.spz` under **25 MiB**, the per-file limit on Cloudflare Pages. The script warns you.

## What to expect

- **Good where the phone has been.** Places no photo shows are blurred or empty. Walk through every spot a visitor might stand in.
- **Weak spots:** mirrors, glass, net curtains, lamps, plain white walls and ceilings, and anything that moved during the scan. Grey streaks on white walls come from the phone changing exposure; scan in even daylight, and keep a door, window or piece of furniture in the frame.
- **Dollhouse and plan show the model**, because photographs have a ceiling on.
- **Phones:** aim for a million splats or fewer. The photo renderer adds about 1 MB of code, loaded only by tours that have a photo layer.

## Privacy

The splat shows the real interior: family photos, papers, screens. Look at it from every side before you publish, and get the owner's written consent. The source photos stay in `.cache/`, which Git ignores.

## Splats from other apps

Put the `.spz` or `.ply` in the tour folder and place it by hand in `tour.json`:

```json
"splat": { "file": "splat.spz", "placement": { "x": 0, "y": 0, "z": 0, "rotY": 0, "scale": 1 } }
```

Check the app's terms first. [Scaniverse](https://nianticspatial.com/pricing), for example, reserves commercial use for a paid plan.

## The public photo demo

`public/tours/foto-salon` is made by [`make_photo_sample.py`](../scripts/make_photo_sample.py) from 311 photographs of a real living room ([Mip-NeRF 360](https://jonbarron.info/mipnerf360/), CC BY 4.0). It has no LiDAR scan, so its plan was drawn by hand and its scale is an estimate. That is why the tour shows no areas.
