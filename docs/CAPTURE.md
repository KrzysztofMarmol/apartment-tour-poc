# Skanowanie iPhone'em / Capturing with an iPhone

[Polski](#polski) · [English](#english)

## Polski

**Potrzebujesz:** iPhone'a Pro lub iPada Pro z LiDAR-em (iPhone 12 Pro albo nowszy Pro, iOS 17+) i darmowej aplikacji [3D Model Anything](https://apps.apple.com/app/3d-model-anything/id6825843398). iPhone 11 Pro i modele bez „Pro” nie mają LiDAR-u, więc nie zeskanują pokoju.

### Przed skanem

- Posprzątaj i schowaj wszystko, co osobiste: zdjęcia, dokumenty, ekrany, listy. W wersji fotorealistycznej będzie to widać.
- Zapal wszystkie światła, odsłoń okna, otwórz drzwi między pokojami. Najlepiej skanuj w pochmurny dzień.
- Zwolnij miejsce na telefonie: aplikacja wymaga co najmniej 500 MB, a całe mieszkanie zajmuje więcej.

### Skan

1. **Scan a room** → wpisz nazwę (`Salon`, `Kuchnia`, `Sypialnia`, `Łazienka`, `Przedpokój`). Nazwa trafi na publiczną stronę, więc nie wpisuj imion.
2. Idź powoli wzdłuż ścian, z telefonem skierowanym **do środka** pokoju. Czerwone miejsca wymagają zdjęć, zielone są gotowe.
3. Zrób drugie okrążenie niżej, na wysokości pasa. Podejdź do okien, blatów i luster.
4. Przejdź też środkiem pokoju i zatrzymaj się w każdym miejscu, z którego ktoś ma oglądać. Fotografując ścianę lub sufit, trzymaj w kadrze mebel, drzwi albo okno.
5. Nie obracaj się w miejscu i nie machaj telefonem. Rozmyte zdjęcia zostaną odrzucone.
6. **Finish room**, przejdź do następnego pokoju i skanuj dalej **w tej samej sesji**. Wtedy pokoje same ułożą się względem siebie.
7. Po czterech pokojach aplikacja zaczyna nową sesję. Połącz ją z poprzednią przez **Connect to another room** (wskazujesz wspólne drzwi). Pokoje bez połączenia importer pominie i wypisze.

### Eksport

- Jeden pokój: otwórz go → **Share room**. Całe mieszkanie: ekran domu → **Share whole house**.
- Wyślij ZIP przez AirDrop na Maca albo zapisz w Plikach. Nie rozpakowuj.

```sh
npm run import-scan -- ~/Downloads/Mieszkanie.zip --tour dluga-5 --title "ul. Długa 5"
```

Dalej: [PHOTOREAL.md](PHOTOREAL.md) (obraz ze zdjęć) albo [AGENT.md](AGENT.md) (dokładny model od agenta).

### Prywatność

Eksport zawiera zdjęcia wnętrza, mapę pomieszczeń i dane urządzenia. Trzymaj go poza repozytorium (`data/captures-in/` i `*.zip` są w `.gitignore`). `import_scan.py` publikuje tylko ściany, otwory i bryły mebli. Splat z `scan_to_splat.py` pokazuje prawdziwe wnętrze: opublikuj go dopiero za zgodą właściciela.

## English

**You need** an iPhone Pro or iPad Pro with LiDAR (iPhone 12 Pro or a newer Pro, iOS 17+) and the free app [3D Model Anything](https://apps.apple.com/app/3d-model-anything/id6825843398). iPhone 11 Pro and non-Pro iPhones have no LiDAR and cannot scan.

**Before:** tidy up and hide anything personal (photos, papers, screens). Turn on all lights, open the curtains and the doors between rooms. An overcast day gives the most even light.

**Scan:**

1. **Scan a room**, then name it (`Living room`, `Kitchen`…). The name is published, so leave people's names out.
2. Walk slowly along the walls with the phone facing **into** the room. Red areas still need photos; green ones are done.
3. Do a second lap at waist height, and get close to windows, worktops and mirrors.
4. Walk through the middle too, and stop wherever a visitor might stand. When you point at a wall or the ceiling, keep some furniture, a door or a window in the frame.
5. Do not spin on the spot. Blurry photos get rejected.
6. **Finish room**, then carry on to the next room **in the same session**, so the rooms line up by themselves.
7. After four rooms the app starts a new session. Join it with **Connect to another room**. The importer skips rooms that are not connected, and lists them.

**Export:** open a room → **Share room**, or on the house screen → **Share whole house**. AirDrop the ZIP and import it as shown above, without unpacking.

**Privacy:** the export contains photos of a home. Keep it out of Git. `import_scan.py` publishes only walls, openings and furniture boxes. A splat shows the real interior, so publish one only with the owner's consent.
