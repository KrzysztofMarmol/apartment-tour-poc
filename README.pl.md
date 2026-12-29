# Wirtualne spacery po mieszkaniach za 0 zł

[In English](README.md)

Skanujesz mieszkanie iPhone'em Pro i dostajesz link, pod którym każdy może się po nim przejść, oraz iframe do ogłoszenia. Pliki statyczne, darmowe narzędzia, darmowy hosting.

**[Przejdź się po mieszkaniu demo](https://krzysztofmarmol.github.io/apartment-tour-poc/?tour=demo&lang=pl)** · **[Salon z prawdziwych zdjęć](https://krzysztofmarmol.github.io/apartment-tour-poc/?tour=foto-salon&lang=pl)** · [Ogłoszenie z osadzonym spacerem](https://krzysztofmarmol.github.io/apartment-tour-poc/listing.html)

> To marketingowy proof of concept. Nie jest certyfikowanym pomiarem metrażu ani rzutem w rozumieniu prawa.

| Prawdziwe zdjęcia | Model z pomiarów |
|---|---|
| ![Salon odtworzony ze zdjęć](docs/images/photo.webp) | ![Spacer po mieszkaniu demo](docs/images/walk.webp) |

| Makieta 3D | Rzut | Telefon |
|---|---|---|
| ![Makieta 3D](docs/images/dollhouse.webp) | ![Rzut](docs/images/plan.webp) | ![Telefon](docs/images/phone-walk.webp) |

## Osadzenie w ogłoszeniu

```html
<iframe src="https://krzysztofmarmol.github.io/apartment-tour-poc/?tour=demo&amp;lang=pl&amp;embed=1" title="Wirtualny spacer"
  loading="lazy" allow="fullscreen; clipboard-write" style="width:100%;height:min(75vh,640px);border:0"></iframe>
```

Przycisk **Udostępnij** w każdym spacerze daje link i ten kod, gotowe do skopiowania.

## Uruchomienie

Node 22.18 lub nowszy. Do importu skanów Python 3.10 lub nowszy.

```sh
npm ci && npm run build     # → dist/
npm run dev                 # http://127.0.0.1:5199
npm test                    # geometria planu, import skanu, przeliczanie kamer
npm run test:e2e            # zbudowana strona w prawdziwej przeglądarce (raz: npx playwright install chromium)
```

## Własne mieszkanie

```sh
npm run import-scan -- ~/Downloads/Mieszkanie.zip --tour dluga-5 --title "ul. Długa 5"   # model do chodzenia
python3 scripts/scan_to_splat.py ~/Downloads/Mieszkanie.zip --tour dluga-5                # warstwa ze zdjęć
npm run shots -- dluga-5                                                                  # obraz startowy
npm run dev                                                                               # sprawdź, potem push albo deploy
```

1. [Skanowanie iPhone'em](docs/CAPTURE.md) darmową aplikacją 3D Model Anything
2. [Warstwa ze zdjęć](docs/PHOTOREAL.md): prawdziwe wnętrze, ze zdjęć z tego samego skanu (EN)
3. [Odtworzenie pokoju z agentem AI](docs/AGENT.md): opcjonalnie, dokładny model z prawdziwymi meblami (EN)
4. [Hosting](docs/HOSTING.md): porównanie darmowych hostów, własna domena, osadzanie (EN)

To demo stoi na GitHub Pages. **Prawdziwe ogłoszenia publikuj na Cloudflare Pages**, bo GitHub nie pozwala prowadzić na swoim hostingu działalności. Opublikowany skan pokazuje czyjś dom, więc najpierw uzyskaj zgodę właściciela.

## Co działa dzisiaj

| | Stan |
|---|---|
| Spacer, makieta i rzut; etykiety, notatki, minimapa; PL/EN; link i iframe | Działa. Sprawdzone w Chromium oraz w WebKicie z wymiarami iPhone'a |
| Import prawdziwego skanu LiDAR | Działa: salon zeskanowany iPhone'em 17 Pro (niepubliczny) i biuro Wesa Bosa. Kilka połączonych pokoi sprawdzone tylko na wygenerowanych eksportach |
| Warstwa ze zdjęć | Działa. Demo powstało z 311 prawdziwych zdjęć. Cały proces przeszedł też prawdziwy skan salonu z iPhone'a 17 Pro (niepubliczny): meble są ostre, na białych ścianach widać lekkie smugi |
| Pokój odtworzony przez agenta → GLB → spacer | Działa z biurem Wesa Bosa (nie publikujemy go, licencja zasobów na to nie pozwala) |
| Całe mieszkanie, kilka pokoi w jednym prawdziwym skanie | **Jeszcze niezrobione.** Na razie jeden prawdziwy pokój |
| Płynność na prawdziwym iPhonie | **Jeszcze niezmierzona** |
| Spacer ze zwykłego filmu, bez LiDAR-u | Niezbudowane |
| Jakość Matterporta, integracje z portalami, konta, Android | Poza zakresem |

## Jak to działa

```
skan z iPhone'a (ZIP) ─┬─ import_scan.py ──── ściany, drzwi, meble ─┐
                       └─ scan_to_splat.py ── zdjęcia → splat.spz ──┴─ public/tours/<id>/ ─ vite build ─ dowolny hosting statyczny
```

- **Jeden spacer to jeden folder** z plikiem `tour.json`. Format opisuje [`src/types.ts`](src/types.ts).
- **Najpierw wczytuje się model**, więc można chodzić, zanim pobiorą się zdjęcia. Z niego warstwa zdjęć ma też ściany, plan i etykiety.
- **Przed stuknięciem osadzony spacer nie pobiera nic ciężkiego**, tylko nieruchomy obraz.
- **Technologie:** Vite, TypeScript, three.js i [Spark](https://github.com/sparkjsdev/spark) dla warstwy zdjęć. Bez frameworka, backendu i analityki.

Uzasadnienie wyborów i licencje: [README.md](README.md#how-it-works).
