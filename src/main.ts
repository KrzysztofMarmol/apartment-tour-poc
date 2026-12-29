/** Page shell: shows a poster at once and pulls in three.js only when the tour starts. */
import './style.css';
import { el, icon, ICONS } from './dom.ts';
import { createI18n, MODES } from './i18n.ts';
import { createOverlay, planSvg } from './overlay.ts';
import { area, buildPlan, type Plan } from './plan.ts';
import type { Lang, Layer, Mode, Tour } from './types.ts';
import type { Pose, Viewer } from './viewer.ts';

const query = new URLSearchParams(location.search);
const embedded = query.has('embed');
const autostart = query.get('autostart') ? query.get('autostart') === '1' : !embedded;
const bare = query.get('ui') === '0'; // for posters and screenshots
const tourId = /^[a-z0-9][a-z0-9-]*$/.test(query.get('tour') ?? '') ? query.get('tour')! : 'demo';
const lang: Lang = query.get('lang') === 'en' || query.get('lang') === 'pl' ? (query.get('lang') as Lang) : navigator.languages?.some((l) => l.startsWith('pl')) ? 'pl' : 'en';
const i18n = createI18n(lang);
const { t, text } = i18n;
const base = new URL(`tours/${tourId}/`, document.baseURI);
const touch = matchMedia('(pointer: coarse)').matches;

const app = document.querySelector<HTMLElement>('#app')!;
const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
const poster = document.querySelector<HTMLElement>('#poster')!;
document.documentElement.lang = lang;
document.body.classList.toggle('embedded', embedded);
document.body.classList.toggle('bare', bare);

function message(title: string, help: string, ...extra: Node[]) {
  document.body.classList.add('failed');
  app.append(el('div', { class: 'notice', role: 'alert' }, el('h1', {}, title), el('p', {}, help), ...extra));
}

async function loadPlan(): Promise<{ tour: Tour; plan: Plan }> {
  const json = async (path: string) => { const r = await fetch(new URL(path, base)); if (!r.ok) throw new Error(`${r.status} ${path}`); return r.json(); };
  const tour: Tour = await json('tour.json');
  if (tour.format !== 'apartment-tour/1') throw new Error('unknown tour format');
  return { tour, plan: buildPlan(tour, await Promise.all(tour.rooms.map((r) => json(r.scan)))) };
}

function tourUrl(extra: Record<string, string>) {
  const url = new URL(location.pathname, location.href);
  url.search = new URLSearchParams({ tour: tourId, lang, ...extra }).toString();
  return url.href;
}

async function copy(field: HTMLInputElement | HTMLTextAreaElement, button: HTMLButtonElement, label: string) {
  field.select();
  let done = false;
  try { await navigator.clipboard.writeText(field.value); done = true; } catch { done = document.execCommand('copy'); } // iframes may lack clipboard permission
  button.textContent = done ? t('copied') : t('copyFailed');
  setTimeout(() => { button.textContent = label; }, 2200);
}

function shareDialog(title: string, viewer: Viewer) {
  const link = el('input', { id: 'share-link', readonly: true, value: '' });
  const code = el('textarea', { id: 'share-code', readonly: true, rows: 4, spellcheck: 'false' });
  const here = el('input', { type: 'checkbox', change: () => fill() });
  const fill = () => {
    const p = viewer.pose(), mode = viewer.mode();
    link.value = tourUrl(here.checked ? { mode, ...(mode === 'walk' ? { at: [p.x, p.z, p.yaw, p.pitch].map((v) => v.toFixed(2)).join() } : {}) } : {});
    const safe = title.replace(/[&"<>]/g, (c) => `&#${c.charCodeAt(0)};`);
    code.value = `<iframe src="${tourUrl({ embed: '1' }).replace(/&/g, '&amp;')}" title="${safe}" loading="lazy" allow="fullscreen; clipboard-write" style="width:100%;height:min(75vh,640px);border:0"></iframe>`;
  };
  const copyLink: HTMLButtonElement = el('button', { type: 'button', class: 'solid', click: () => copy(link, copyLink, t('copyLink')) }, t('copyLink'));
  const copyCode: HTMLButtonElement = el('button', { type: 'button', class: 'solid', click: () => copy(code, copyCode, t('copyEmbed')) }, t('copyEmbed'));
  const dialog = el('dialog', { class: 'share', 'aria-labelledby': 'share-title', click: (e) => { if (e.target === dialog) dialog.close(); } },
    el('div', {},
      el('header', {}, el('h2', { id: 'share-title' }, t('shareTitle')), el('button', { type: 'button', class: 'round', 'aria-label': t('close'), click: () => dialog.close() }, icon(ICONS.close))),
      el('label', { for: 'share-link' }, t('link')), link,
      el('label', { class: 'check' }, here, t('fromHere')),
      el('div', { class: 'row' }, copyLink, ...('share' in navigator ? [el('button', { type: 'button', click: () => { navigator.share({ title, url: link.value }).catch(() => {}); } }, t('send'))] : [])),
      el('label', { for: 'share-code' }, t('embed')), code, el('div', { class: 'row' }, copyCode)));
  app.append(dialog);
  return () => { fill(); dialog.showModal(); };
}

function joystick(viewer: Viewer) {
  const knob = el('i');
  const pad = el('div', { class: 'stick', role: 'img', 'aria-label': t('move') }, knob);
  let id = -1;
  const set = (x: number, y: number) => {
    const len = Math.max(1, Math.hypot(x, y));
    knob.style.transform = `translate(${(x / len) * 30}px, ${(y / len) * 30}px)`;
    viewer.steer(x / len, -y / len);
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    const r = pad.getBoundingClientRect();
    set((e.clientX - r.left - r.width / 2) / (r.width * 0.42), (e.clientY - r.top - r.height / 2) / (r.height * 0.42));
  };
  const end = (e: PointerEvent) => { if (e.pointerId === id) { id = -1; set(0, 0); } };
  pad.addEventListener('pointerdown', (e) => { id = e.pointerId; pad.setPointerCapture(id); move(e); });
  pad.addEventListener('pointermove', move);
  pad.addEventListener('pointerup', end);
  pad.addEventListener('pointercancel', end);
  return pad;
}

async function start(ready: ReturnType<typeof loadPlan>) {
  document.body.classList.add('loading');
  let tour: Tour, plan: Plan;
  try { ({ tour, plan } = await ready); } catch (error) {
    console.error(error);
    return message(t('missing'), t('missingHelp'), el('a', { href: tourUrl({ tour: 'demo' }) }, t('demo')));
  }
  const title = text(tour.title), total = plan.rooms.reduce((s, r) => s + area(r.polygon), 0);
  const measured = tour.measured !== false;
  document.title = title;

  const at = query.get('at')?.split(',').map(Number);
  const pose: Pose | undefined = at?.length === 4 && at.every(Number.isFinite) ? { x: at[0], z: at[1], yaw: at[2], pitch: at[3] } : undefined;
  const mode: Mode = MODES.find((m) => m === query.get('mode')) ?? 'walk';
  const first = Math.max(0, tour.rooms.findIndex((r) => r.id === (query.get('room') ?? tour.start)));

  let viewer: Viewer;
  let paint: ReturnType<typeof createOverlay> | undefined;
  const chips = tour.rooms.map((r, i) => el('button', { type: 'button', click: () => go(i) }, text(r.label)));
  const tabs = MODES.map((m) => el('button', { type: 'button', 'aria-pressed': String(m === mode), click: () => { viewer.setMode(m); used(); } }, icon(ICONS[m]), el('span', {}, t(m))));
  const setMode = (m: Mode) => { document.body.dataset.mode = m; tabs.forEach((b, i) => b.setAttribute('aria-pressed', String(MODES[i] === m))); };
  const hint = el('p', { class: 'hint' }, touch ? t('hintTouch') : t('hintMouse'));
  const used = () => hint.classList.add('gone');
  const go = (i: number) => { viewer.goToRoom(i); used(); };
  let current = -2;
  const layers = (['photo', 'model'] as Layer[]).map((l) => el('button', { type: 'button', 'aria-pressed': 'false', click: () => setLayer(l) }, t(l)));
  const setLayer = (l: Layer) => { viewer.setLayer(l); layers.forEach((b, i) => b.setAttribute('aria-pressed', String((i === 0) === (l === 'photo')))); };
  const layerBox = el('div', { class: 'layers', role: 'group', 'aria-label': t('layers') }, `${t('photoLoading')}…`);

  try {
    const { createViewer } = await import('./viewer.ts');
    viewer = createViewer({
      canvas, plan, tour, mode, room: first, pose, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches, onMode: setMode,
      onFrame(f) {
        paint?.(f);
        if (f.room === current) return;
        current = f.room;
        chips.forEach((c, i) => { c.toggleAttribute('aria-current', i === current); });
        const chip = chips[current];
        if (chip?.parentElement) chip.parentElement.scrollTo({ left: chip.offsetLeft - chip.parentElement.clientWidth / 2 + chip.clientWidth / 2, behavior: 'smooth' });
      },
    });
  } catch (error) {
    console.error(error);
    return message(t('broken'), t('brokenHelp'), planSvg(plan, i18n, true));
  }
  setMode(mode);
  if (!bare) {
    const openShare = shareDialog(title, viewer);
    const other = new URL(location.href);
    other.searchParams.set('lang', lang === 'pl' ? 'en' : 'pl');
    paint = createOverlay(document.querySelector('#overlay')!, plan, tour, i18n, go);
    app.append(
      el('header', { class: 'bar' },
        el('div', { class: 'title' }, el('h1', {}, title), el('p', {}, [text(tour.subtitle), measured && `${t('total')} ${i18n.number(total, 0)} m²`].filter(Boolean).join(' · ')), ...(tour.splat ? [layerBox] : [])),
        el('nav', {},
          el('a', { class: 'round', href: other.href, hreflang: lang === 'pl' ? 'en' : 'pl', 'aria-label': t('lang'), title: t('lang') }, lang === 'pl' ? 'EN' : 'PL'),
          ...(embedded ? [el('a', { class: 'round', href: tourUrl({}), target: '_blank', rel: 'noopener', 'aria-label': t('open'), title: t('open') }, icon(ICONS.external))] : []),
          ...(document.fullscreenEnabled ? [el('button', { type: 'button', class: 'round', 'aria-label': t('fullscreen'), title: t('fullscreen'), click: () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); } }, icon(ICONS.full))] : []),
          el('button', { type: 'button', class: 'pill', click: openShare }, icon(ICONS.share), el('span', {}, t('share'))))),
      ...(touch ? [joystick(viewer)] : []),
      el('footer', {}, hint,
        el('div', { class: 'chips', role: 'group', 'aria-label': t('rooms') }, ...chips),
        el('div', { class: 'tabs', role: 'group', 'aria-label': t('modes') }, ...tabs),
        el('p', { class: 'legal' }, el('span', { class: 'measures' }, measured ? `${t('measures')}. ` : ''), t('disclaimer'),
          ...(tour.credit ? [' ', el('a', { href: tour.credit.url, target: '_blank', rel: 'noopener' }, `${t('photos')}: ${tour.credit.text}`)] : []))));
    canvas.addEventListener('pointerdown', () => setTimeout(used, 1500), { once: true });
    addEventListener('keydown', used, { once: true });
    viewer.steer(0, 0);
    dispatchEvent(new Event('resize'));
  }
  document.body.classList.remove('loading');
  document.body.classList.add('running');
  setTimeout(() => { poster.remove(); }, 700);
  Object.assign(window, { tour: viewer }); // handle for scripts/ (screenshots, tests)
  await viewer.loadModels(base.href);
  if (tour.splat && query.get('layer') !== 'model') { // the model is walkable while the photos download
    try {
      await viewer.loadSplat(base.href, (p) => { layerBox.textContent = `${t('photoLoading')} ${Math.round(p * 100)}%`; });
      layerBox.replaceChildren(...layers);
      setLayer('photo');
    } catch (error) {
      console.error(error);
      layerBox.textContent = t('photoFailed');
    }
  } else layerBox.remove();
  document.body.dataset.ready = 'true';
}

const button = document.querySelector<HTMLButtonElement>('#start')!;
button.querySelector('span')!.textContent = t('start');
document.querySelector('#loading')!.textContent = t('loading');
const go = () => { button.remove(); void start(loadPlan()); };
if (autostart) go();
else { document.body.classList.add('waiting'); button.addEventListener('click', go, { once: true }); }
