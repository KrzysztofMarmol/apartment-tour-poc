// Browser checks against the production build, or a deployed site: npm run test:e2e [-- https://…/ [name filter]]
// WebKit needs system libraries; without them use Playwright's image:
//   docker run --rm --ipc=host -v "$PWD:/w" -w /w mcr.microsoft.com/playwright:v1.66.1-noble node scripts/e2e.mjs
import assert from 'node:assert/strict';
import { devices, webkit } from 'playwright';
import { launch } from './browser.mjs';

let base = process.argv[2];
const only = process.argv[3] ?? '';
if (!base) {
  const { preview } = await import('vite');
  await preview({ preview: { port: 5196, strictPort: true } });
  base = 'http://127.0.0.1:5196/';
}
const chrome = await launch();
const safari = await webkit.launch().catch(() => console.log('- WebKit cannot start here: iPhone check SKIPPED (see the top of this file)'));

const ready = (page) => page.waitForSelector('body[data-ready]', { timeout: 40000 });
const pose = (page) => page.evaluate(() => window.tour.pose());
const moved = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

const checks = {
  async 'desktop: walk, rooms, modes, no errors'(open) {
    const page = await open('?tour=demo&lang=pl&layer=model');
    await ready(page);
    const a = await pose(page);
    await page.locator('#scene').focus();
    await page.keyboard.down('KeyS'); await page.keyboard.down('KeyD'); // until it moves: a busy machine renders slowly
    await page.waitForFunction((a) => { const p = window.tour.pose(); return Math.hypot(p.x - a.x, p.z - a.z) > 0.2; }, a, { timeout: 15000 });
    await page.keyboard.up('KeyD'); await page.keyboard.up('KeyS');
    await page.mouse.move(700, 350); await page.mouse.down(); await page.mouse.move(500, 330, { steps: 5 }); await page.mouse.up();
    assert.notEqual((await pose(page)).yaw, a.yaw, 'dragging looks around');
    await page.locator('.chips').getByRole('button', { name: 'Łazienka' }).click();
    await page.waitForFunction(() => document.querySelector('.chips [aria-current]')?.textContent === 'Łazienka', null, { timeout: 15000 });
    await page.getByRole('button', { name: 'Rzut' }).click();
    await page.getByText('ok. 24,2 m²').waitFor();
    await page.getByRole('button', { name: 'Makieta 3D' }).click();
    await page.waitForTimeout(1500);
    await page.locator('.pin.room', { hasText: 'Sypialnia' }).click();
    await page.waitForFunction(() => document.body.dataset.mode === 'walk' && document.querySelector('.chips [aria-current]')?.textContent === 'Sypialnia');
    assert.ok(await page.getByText('To nie jest certyfikowany pomiar').isVisible(), 'disclaimer');
  },
  async 'share: link restores the spot, iframe code points at the embed'(open) {
    const page = await open('?tour=demo&lang=en&room=sypialnia&layer=model');
    await ready(page);
    await page.getByRole('button', { name: 'Share' }).click();
    await page.getByLabel('Start from where I am standing now').check();
    const link = await page.getByLabel('Link', { exact: true }).inputValue(), code = await page.getByLabel('Embed code').inputValue();
    assert.match(code, /^<iframe src="[^"]+tour=demo&amp;lang=en&amp;embed=1" title="[^"]+" loading="lazy"/);
    const before = await pose(page);
    await page.goto(link + '&layer=model');
    await ready(page);
    assert.ok(moved(before, await pose(page)) < 0.02);
  },
  async 'listing: nothing heavy loads until the visitor taps start'(open) {
    const page = await open('listing.html');
    const frame = page.frameLocator('iframe');
    await frame.getByRole('button', { name: 'Zacznij spacer' }).waitFor();
    const heavy = () => page.evaluate(() => 0).then(() => page.requests.filter((u) => /viewer-|spark|\.spz/.test(u)));
    assert.deepEqual(await heavy(), []);
    await frame.getByRole('button', { name: 'Zacznij spacer' }).click();
    await frame.locator('body.running').waitFor({ timeout: 30000 });
    assert.equal(await frame.getByRole('link', { name: 'Otwórz w nowej karcie' }).count(), 1);
  },
  async 'photos: the splat loads, is credited, and swaps with the model'(open) {
    const page = await open('?tour=foto-salon&lang=pl');
    await ready(page);
    const photo = page.getByRole('button', { name: 'Zdjęcia' }), model = page.getByRole('button', { name: 'Model' });
    assert.equal(await photo.getAttribute('aria-pressed'), 'true');
    assert.ok(await page.getByRole('link', { name: /CC BY 4\.0/ }).isVisible(), 'attribution');
    assert.equal(await page.getByText(' m²').count(), 0, 'no areas for a plan nobody measured');
    const look = async () => { await page.waitForTimeout(1500); return page.locator('#scene').screenshot(); };
    const a = await look();
    await model.click();
    const b = await look();
    assert.ok(!a.equals(b) && a.length > b.length * 1.2, `photographs are richer than the model (${a.length} vs ${b.length} bytes)`);
  },
  async 'unknown tour shows a way out'(open) {
    const page = await open('?tour=nope&lang=pl', { errors: true });
    await page.getByRole('link', { name: 'Otwórz demo' }).waitFor();
  },
  async 'no WebGL: falls back to the floor plan'(open) {
    const page = await open('?tour=demo&lang=pl', { errors: true, init: () => { HTMLCanvasElement.prototype.getContext = () => null; } });
    await page.locator('.notice svg.plan').waitFor();
  },
};
if (safari) checks['iPhone Safari (WebKit): tap to start, joystick, fits the screen'] = async (_, openPhone) => {
  const page = await openPhone('?tour=demo&lang=pl&autostart=0&layer=model');
  await page.getByRole('button', { name: 'Zacznij spacer' }).tap();
  await ready(page);
  const a = await pose(page), pad = await page.locator('.stick').boundingBox();
  await page.evaluate(({ x, y }) => { // Playwright has no touch-drag, so send the pointer events a finger would
    const s = document.querySelector('.stick'), send = (type, dy) => s.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'touch', clientX: x, clientY: y + dy, bubbles: true }));
    s.setPointerCapture = () => {};
    send('pointerdown', 0); send('pointermove', -40); // hold it: software rendering may need seconds per frame
  }, { x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 });
  await page.waitForFunction((a) => { const p = window.tour.pose(); return Math.hypot(p.x - a.x, p.z - a.z) > 0.05; }, a, { timeout: 20000 });
  await page.screenshot({ path: '.cache/iphone.png' });
  const size = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  assert.equal(size[0], size[1], 'no sideways scroll');
};

let failed = 0;
await Promise.all(Object.entries(checks).filter(([name]) => name.includes(only)).map(async ([name, run]) => {
  const started = Date.now(), errors = [], contexts = [];
  const opener = (browser, options) => async (path, { errors: expected, init } = {}) => {
    const context = await browser.newContext(options);
    contexts.push(context);
    const page = await context.newPage();
    page.requests = [];
    page.on('request', (r) => page.requests.push(r.url()));
    if (!expected) { page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); }
    if (init) await page.addInitScript(init);
    await page.goto(new URL(path, base).href);
    return page;
  };
  try {
    await run(opener(chrome, { viewport: { width: 1100, height: 700 } }), safari && opener(safari, { ...devices['iPhone 15 Pro'], deviceScaleFactor: 1 }));
    assert.deepEqual(errors, []);
    console.log(`✔ ${name} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  } catch (error) { failed++; console.log(`✘ ${name}\n  ${String(error.message).split('\n').slice(0, 6).join('\n  ')}\n  ${errors.join('\n  ')}`); }
  await Promise.all(contexts.map((c) => c.close()));
}));
process.exit(failed ? 1 : 0);
