# Walkable apartment tours for $0

[Po polsku](README.pl.md)

Scan a flat with an iPhone Pro, get a link anyone can open and walk through, and an iframe for the listing. Static files, free tools, free hosting.

**[Walk through the demo flat](https://krzysztofmarmol.github.io/apartment-tour-poc/?tour=demo&lang=en)** · **[Living room made from real photos](https://krzysztofmarmol.github.io/apartment-tour-poc/?tour=foto-salon&lang=en)** · [Listing page with the embed](https://krzysztofmarmol.github.io/apartment-tour-poc/listing.html)

> Marketing proof of concept. Not a certified floor-area measurement (*metraż*) or a legal floor plan.

| Real photos | Measured model |
|---|---|
| ![Living room rebuilt from photographs](docs/images/photo.webp) | ![Walking through the demo flat](docs/images/walk.webp) |

| Dollhouse | Floor plan | Phone |
|---|---|---|
| ![Dollhouse view](docs/images/dollhouse.webp) | ![Floor plan](docs/images/plan.webp) | ![Phone](docs/images/phone-walk.webp) |

## Embed

```html
<iframe src="https://krzysztofmarmol.github.io/apartment-tour-poc/?tour=demo&amp;lang=en&amp;embed=1" title="Virtual tour"
  loading="lazy" allow="fullscreen; clipboard-write" style="width:100%;height:min(75vh,640px);border:0"></iframe>
```

The **Share** button in every tour gives you the link and this code, ready to copy.

## Run it

Node 22.18 or newer. Python 3.10 or newer for importing scans.

```sh
npm ci && npm run build     # → dist/
npm run dev                 # http://127.0.0.1:5199
npm test                    # plan geometry, scan import, camera conversion
npm run test:e2e            # the built site in a real browser (once: npx playwright install chromium)
```

## Your own flat

```sh
npm run import-scan -- ~/Downloads/Flat.zip --tour dluga-5 --title "ul. Długa 5"   # walkable model
python3 scripts/scan_to_splat.py ~/Downloads/Flat.zip --tour dluga-5                # photo layer
npm run shots -- dluga-5                                                            # poster image
npm run dev                                                                         # check, then push or deploy
```

1. [Capture on the iPhone](docs/CAPTURE.md) with the free app 3D Model Anything
2. [Photo layer](docs/PHOTOREAL.md): the real interior, from the photos in the same scan
3. [Rebuild with an AI agent](docs/AGENT.md): optional, for a clean model with the actual furniture
4. [Hosting](docs/HOSTING.md): free hosts compared, custom domain, embedding

GitHub Pages serves this demo. **For real listings use Cloudflare Pages**: GitHub does not allow it for running a business. A published scan shows someone's home, so get the owner's consent.

## What works today

| | State |
|---|---|
| Walk, dollhouse and plan; labels, notes, minimap; PL/EN; link and iframe | Works. Tested in Chromium and, with iPhone dimensions, in WebKit |
| Import of a real LiDAR scan | Works: a living room scanned with an iPhone 17 Pro (kept private) and Wes Bos's office. Several connected rooms tested on generated exports only |
| Photo layer | Works. Demo made from 311 real photos. Also run end to end on a real iPhone 17 Pro scan of a living room (kept private): furniture is sharp, white walls show faint streaks |
| Agent-rebuilt room → GLB → tour | Works with Wes Bos's office (not published here: its assets are not licensed for that) |
| A whole flat, several rooms in one real scan | **Not done yet.** One real room so far |
| Real iPhone performance | **Not measured yet** |
| Tour from a plain video, without LiDAR | Not built |
| Matterport-level polish, portal integrations, accounts, Android | Out of scope |

## How it works

```
iPhone scan (ZIP) ─┬─ import_scan.py ──── walls, doors, furniture ─┐
                   └─ scan_to_splat.py ── photos → splat.spz ──────┴─ public/tours/<id>/ ─ vite build ─ any static host
```

- **One tour is one folder** with a `tour.json`. The format is in [`src/types.ts`](src/types.ts).
- **The model loads first**, so you can walk while the photos download. It also gives the photo layer its walls, plan and labels.
- **Nothing heavy loads before a tap** in an embed: only a still image.
- **Stack:** Vite, TypeScript, three.js, [Spark](https://github.com/sparkjsdev/spark) for the photo layer. No framework, no backend, no analytics.

Defaults chosen for this PoC:

| Choice | Why |
|---|---|
| Own small viewer on top of Wes Bos's scan format and tools | His viewer needs Pointer Lock to walk, which iPhone Safari lacks, and his office assets may not be redistributed |
| Demo flat is generated and fictional | No one's home is published |
| Photo demo from a research dataset | Real photographs, licensed for reuse |
| Dollhouse and plan always show the model | Photographs have a ceiling on |

## Licences

Code: [MIT](LICENSE). The scan format, converters and the [scan-to-threejs](.agents/skills/scan-to-threejs/SKILL.md) skill are by [Wes Bos](https://github.com/wesbos/3d-model-anything) (MIT).

`public/tours/foto-salon` and `docs/images/photo.webp` are derived from the "room" scene of [Mip-NeRF 360](https://jonbarron.info/mipnerf360/) by Barron et al., released under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) [according to its co-authors](https://smerf-3d.github.io/#data). Changes: scaled, rotated, trained into a Gaussian splat, cropped and compressed.
