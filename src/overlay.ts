/** HTML on top of the canvas: room labels, doorway signs, info hotspots, minimap. */
import { el, svg } from './dom.ts';
import type { I18n } from './i18n.ts';
import { area, blocked, dist, extents, labelPoint, type Plan } from './plan.ts';
import type { Tour, V3 } from './types.ts';
import type { Frame } from './viewer.ts';

export function planSvg(plan: Plan, i18n: I18n, labels: boolean) {
  const pad = 0.3, [x0, z0] = plan.min, [x1, z1] = plan.max;
  const root = svg('svg', { viewBox: `${x0 - pad} ${z0 - pad} ${x1 - x0 + pad * 2} ${z1 - z0 + pad * 2}`, class: 'plan' });
  plan.rooms.forEach((r, i) => {
    root.append(svg('polygon', { points: r.polygon.map((p) => p.join()).join(' '), 'data-room': i }));
    if (!labels) return;
    const [x, z] = labelPoint(r.polygon), t = svg('text', { x, y: z });
    t.textContent = i18n.text(r.info.label);
    root.append(t);
  });
  for (const p of plan.passages) root.append(svg('polygon', { points: p.corners.map((c) => c.join()).join(' '), class: 'door' }));
  return root;
}

interface Pin { node: HTMLElement; at: V3; /** lifted above the walls in the dollhouse */ lift?: number; shown(f: Frame): boolean }

export function createOverlay(host: HTMLElement, plan: Plan, tour: Tour, i18n: I18n, goTo: (room: number) => void) {
  const { t, text, number } = i18n;
  const layer = el('div', { class: 'pins' });
  const pins: Pin[] = [];
  const name = (i: number) => text(plan.rooms[i].info.label);

  plan.rooms.forEach((r, i) => {
    const [x, z] = labelPoint(r.polygon), [w, d] = extents(r);
    const node = el('button', { class: 'pin room', type: 'button', click: () => goTo(i) }, el('b', {}, name(i)),
      ...(tour.measured === false ? [] : [el('span', { class: 'size' }, `${t('about')} ${number(area(r.polygon))} m²`), el('span', { class: 'size' }, `${number(w, 2)} × ${number(d, 2)} m`)]));
    pins.push({ node, at: [x, r.y + 0.3, z], lift: 1.3, shown: (f) => f.mode !== 'walk' });
  });
  for (const p of plan.passages) for (const [from, to] of [p.rooms, [p.rooms[1], p.rooms[0]]]) {
    const node = el('button', { class: 'pin sign', type: 'button', click: () => goTo(to) }, name(to));
    pins.push({ node, at: [p.centre[0], plan.rooms[to].y + Math.min(p.height - 0.35, 1.75), p.centre[1]],
      shown: (f) => f.mode === 'walk' && f.room === from && dist(f.at, p.centre) > 1 && !blocked(plan, f.at, p.centre) });
  }
  for (const h of tour.hotspots ?? []) {
    const room = plan.rooms.findIndex((r) => r.info.id === h.room);
    if (room < 0) continue;
    const { x, y = 0, z, rotY } = plan.rooms[room].info.placement, c = Math.cos(rotY), s = Math.sin(rotY);
    const at: V3 = [h.at[0] * c + h.at[2] * s + x, h.at[1] + y, -h.at[0] * s + h.at[2] * c + z];
    const card = el('span', { class: 'card', role: 'status' }, el('b', {}, text(h.title)), text(h.text));
    const node = el('div', { class: 'pin spot' }, el('button', { type: 'button', 'aria-expanded': 'false', 'aria-label': text(h.title), click: () => {
      const open = !node.classList.contains('open');
      layer.querySelectorAll('.spot.open').forEach((n) => { n.classList.remove('open'); n.firstElementChild!.setAttribute('aria-expanded', 'false'); });
      node.classList.toggle('open', open);
      node.firstElementChild!.setAttribute('aria-expanded', String(open));
    } }), card);
    pins.push({ node, at, shown: (f) => f.mode === 'walk' && f.room === room && !blocked(plan, f.at, [at[0], at[2]]) });
  }
  pins.forEach((p) => { p.node.hidden = true; layer.append(p.node); });
  host.append(layer);

  const map = planSvg(plan, i18n, false);
  const cone = svg('path', { d: 'M0 0 L-0.95 -1.5 A1.8 1.8 0 0 1 0.95 -1.5 Z', class: 'cone' });
  const me = svg('g', {}, cone, svg('circle', { r: 0.24 }));
  map.append(me);
  map.addEventListener('click', (e) => { const i = (e.target as Element).getAttribute('data-room'); if (i) goTo(Number(i)); });
  const mini = el('div', { class: 'minimap', role: 'img', 'aria-label': t('map') }, map);
  host.append(mini);

  return (f: Frame) => {
    for (const p of pins) {
      const at = p.shown(f) ? f.project(f.mode === 'orbit' && p.lift ? [p.at[0], p.at[1] + p.lift, p.at[2]] : p.at) : undefined;
      p.node.hidden = !at?.visible;
      if (at?.visible) {
        p.node.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
        if (p.node.classList.contains('spot')) p.node.classList.toggle('flip', at.x > host.clientWidth / 2);
      }
    }
    me.setAttribute('transform', `translate(${f.at[0]} ${f.at[1]}) rotate(${(-f.yaw * 180) / Math.PI})`);
    map.querySelectorAll('[data-room]').forEach((n, i) => n.classList.toggle('here', i === f.room));
  };
}
