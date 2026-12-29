# Rebuilding a room with an AI agent

Use this when a listing needs a clean, editable model that looks like the actual furniture. It is optional: an imported scan already gives a walkable tour, and [PHOTOREAL.md](PHOTOREAL.md) gives real photographs. Expect an iterative session with several review rounds, not a one-click conversion.

The skill is Wes Bos's **scan-to-threejs**, vendored unchanged (MIT) at [`.agents/skills/scan-to-threejs/SKILL.md`](../.agents/skills/scan-to-threejs/SKILL.md) from [wesbos/3d-model-anything](https://github.com/wesbos/3d-model-anything) at commit `b83e6dc`. Its modelling runtime and capture page live only in his repository, so do the rebuild there and bring the result back as a GLB.

## 1. Set up

```sh
git clone https://github.com/wesbos/3d-model-anything && cd 3d-model-anything && npm ci
mkdir -p data/captures-in && unzip ~/Downloads/Salon.zip -d data/captures-in/salon
python3 -m venv .venv && .venv/bin/pip install pillow numpy   # photo comparison
npm i -g agent-browser                                         # matched-camera screenshots
```

`data/captures-in/` is ignored by Git there too. Keep it that way.

## 2. Prompt

Open the repository in Claude Code, Codex or another agent that reads `.agents/skills`, and paste:

> Use the scan-to-threejs skill (`.agents/skills/scan-to-threejs/SKILL.md`) to rebuild the room in `data/captures-in/salon`.
>
> 1. Run `bundle_plan.py` and `bundle_to_room.py --room 0`. Show me the plan, wall lengths and ceiling height before you model anything.
> 2. Create `demos/salon/` and register it in `demos/index.ts` as `{ id: 'salon' }`. Put a wall index from the converted JSON in every `WallDef.name` (`wall-0`, `wall-1`…). Keep the coordinates of that JSON: do not rotate, mirror or recentre the room.
> 3. Model the shell first, then the large furniture from the photos, then lighting. Use standard PBR materials and image or canvas textures: custom shaders are lost in the GLB export.
> 4. Budget for phones: under 300k triangles, textures up to 1024 px.
> 5. Leave out anything personal: photos of people, documents, screens, names.
> 6. Compare with `cmp_photo.sh` for at least four photos, list the biggest differences, fix them, and repeat twice.
> 7. Tell me what is measured, what is modelled from photos, and what is a guess.

The wall indexes let this viewer hide the right walls in the dollhouse view.

## 3. Bring it into the tour

```sh
cd ../apartment-tour-poc
npm run import-scan -- ~/Downloads/Salon.zip --tour dluga-5
node scripts/export_wes_room.mjs ../3d-model-anything salon dluga-5 salon
npm run dev        # http://127.0.0.1:5199/?tour=dluga-5
```

`export_wes_room.mjs` opens the room in his viewer, exports a GLB, compresses it (meshopt + WebP) and links it in `tour.json` as `"model"` with `"modelReplaces": "room"`. Walls for walking, labels, plan and dimensions still come from the scan. The room starts with the scan-based version and switches once the GLB has loaded.

Any other GLB works too, if it uses metres, +Y up, and the room-local origin of the scan JSON. Set `"modelReplaces": "furniture"` to keep the measured walls and replace only the contents.

## 4. Check, then deploy

- Walk through every doorway, on a phone as well.
- Dollhouse: walls facing the camera disappear and none float.
- Look for anything personal in the textures.
- `npm test && npm run test:e2e`, then [HOSTING.md](HOSTING.md).

## Dressing a tour by hand

Everything below is optional, in `public/tours/<id>/tour.json`. Coordinates are room-local metres. `import-scan -- … --force` refreshes the geometry and keeps these edits.

| Field | Example | Effect |
|---|---|---|
| `title`, `subtitle`, `label` | `"Salon"` or `{"pl": "Salon", "en": "Living room"}` | Texts |
| `start` | `"salon"` | First room |
| `floor` | `"oak"`, `"tile"`, `"carpet"` | Floor finish |
| `wall`, `accent`, `accentWalls` | `"#f1efe9"`, `"#b4c0b0"`, `[3]` | Paint |
| `tiledTo` | `2.1` | Wall tiles up to this height |
| `view` | `{"x": -2.3, "z": -1.5, "yaw": -122}` | Arrival point; computed when absent |
| `decor` | `{"type": "rug", "x": 0, "z": 0, "size": [2, 3]}` | `rug`, `plant`, `picture`, `mirror`, `pendant`, `curtains` |
| `hotspots` (top level) | `{"room": "salon", "at": [x, y, z], "title": …, "text": …}` | Tappable notes |

Decor is staging, not something the scan measured. Do not use it to suggest features the flat lacks.
