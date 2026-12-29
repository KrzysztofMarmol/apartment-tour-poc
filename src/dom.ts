type Props = Record<string, string | number | boolean | EventListener | undefined>;
/** Tiny element factory. Text always goes through textContent, so tour.json cannot inject markup. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') node.addEventListener(k, v);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  node.append(...children);
  return node;
}
const NS = 'http://www.w3.org/2000/svg';
export function svg(tag: string, props: Record<string, string | number> = {}, ...children: Node[]) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(props)) node.setAttribute(k, String(v));
  node.append(...children);
  return node;
}
export const icon = (d: string) => svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', class: 'icon' }, svg('path', { d }));
export const ICONS = {
  walk: 'M13 5.2a1.7 1.7 0 1 0 0-.01M9 21l2.2-6.2M15.5 21l-1.6-5-2.7-2.4.9-5.1M7.5 12l1.6-2.6 3-0.9 2.2 2.7 2.7 1',
  orbit: 'M4 10.5 12 5l8 5.5M6 9.3V19h12V9.3M6 14h12M12 14v5',
  top: 'M4 5h16v14H4zM4 12h7M11 5v4M11 12v7M15 12h5',
  share: 'M12 15V4M8 7.5 12 3.5l4 4M6 11.5v8h12v-8',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  close: 'M6 6l12 12M18 6 6 18',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
};
