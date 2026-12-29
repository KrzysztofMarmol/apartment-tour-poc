import type { Lang, Mode, Text } from './types.ts';

const STRINGS = {
  pl: {
    walk: 'Spacer', orbit: 'Makieta 3D', top: 'Rzut', modes: 'Tryb oglądania', rooms: 'Pomieszczenia',
    start: 'Zacznij spacer', loading: 'Wczytuję mieszkanie…', share: 'Udostępnij', close: 'Zamknij', fullscreen: 'Pełny ekran', open: 'Otwórz w nowej karcie',
    lang: 'Switch to English', map: 'Plan mieszkania', move: 'Joystick ruchu',
    hintTouch: 'Przeciągnij, żeby się rozejrzeć. Stuknij podłogę, żeby tam podejść.',
    hintMouse: 'Przeciągnij, żeby się rozejrzeć. Kliknij podłogę albo użyj WASD, żeby iść.',
    shareTitle: 'Udostępnij spacer', link: 'Link', fromHere: 'Zacznij od miejsca, w którym teraz stoję', embed: 'Kod do osadzenia w ogłoszeniu',
    copyLink: 'Kopiuj link', copyEmbed: 'Kopiuj kod', copied: 'Skopiowano', copyFailed: 'Zaznaczono. Skopiuj ręcznie.', send: 'Wyślij…',
    disclaimer: 'Wizualizacja marketingowa (PoC). To nie jest certyfikowany pomiar metrażu ani rzut w rozumieniu prawa.',
    measures: 'Wymiary orientacyjne ze skanu', photos: 'Zdjęcia', total: 'razem ok.', about: 'ok.',
    layers: 'Co pokazać w spacerze', photo: 'Zdjęcia', model: 'Model', photoLoading: 'Wczytuję zdjęcia', photoFailed: 'Nie udało się wczytać zdjęć',
    missing: 'Nie ma takiego spaceru.', missingHelp: 'Sprawdź adres albo otwórz mieszkanie demo.', demo: 'Otwórz demo',
    broken: 'Ta przeglądarka nie wyświetli widoku 3D.', brokenHelp: 'Poniżej jest plan mieszkania. Spacer zadziała w aktualnym Safari, Chrome, Edge lub Firefoksie.',
  },
  en: {
    walk: 'Walk', orbit: 'Dollhouse', top: 'Floor plan', modes: 'View mode', rooms: 'Rooms',
    start: 'Start the tour', loading: 'Loading the apartment…', share: 'Share', close: 'Close', fullscreen: 'Full screen', open: 'Open in a new tab',
    lang: 'Przełącz na polski', map: 'Apartment plan', move: 'Movement joystick',
    hintTouch: 'Drag to look around. Tap the floor to walk there.',
    hintMouse: 'Drag to look around. Click the floor or use WASD to walk.',
    shareTitle: 'Share this tour', link: 'Link', fromHere: 'Start from where I am standing now', embed: 'Embed code for a listing',
    copyLink: 'Copy link', copyEmbed: 'Copy code', copied: 'Copied', copyFailed: 'Selected. Copy it manually.', send: 'Send…',
    disclaimer: 'Marketing visualisation (PoC). Not a certified floor-area measurement or a legal floor plan.',
    measures: 'Approximate dimensions from the scan', photos: 'Photos', total: 'about', about: 'approx.',
    layers: 'What the walk shows', photo: 'Photos', model: 'Model', photoLoading: 'Loading photos', photoFailed: 'Photos could not be loaded',
    missing: 'There is no such tour.', missingHelp: 'Check the address, or open the demo apartment.', demo: 'Open the demo',
    broken: 'This browser cannot show the 3D view.', brokenHelp: 'Here is the floor plan instead. The walkthrough works in current Safari, Chrome, Edge or Firefox.',
  },
} satisfies Record<Lang, Record<string, string>>;

export const createI18n = (lang: Lang) => ({
  lang,
  t: (key: keyof (typeof STRINGS)['pl']) => STRINGS[lang][key],
  text: (value: Text | undefined) => (value === undefined ? '' : typeof value === 'string' ? value : value[lang]),
  number: (n: number, digits = 1) => n.toLocaleString(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits }),
});
export type I18n = ReturnType<typeof createI18n>;
export const MODES: Mode[] = ['walk', 'orbit', 'top'];
