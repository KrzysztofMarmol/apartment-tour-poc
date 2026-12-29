// Renders the poster and README screenshots from the production build.
// usage: npm run shots [-- <tour-id> [name filter]]      (builds first)
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { devices } from 'playwright';
import { preview } from 'vite';
import { launch } from './browser.mjs';

const [tour = 'demo', only = ''] = process.argv.slice(2);
const server = await preview({ preview: { port: 5198, strictPort: true } });
const browser = await launch();
const at = (q) => `http://127.0.0.1:5198/?tour=${tour}&${q}`;
const phone = { ...devices['iPhone 15 Pro'], defaultBrowserType: undefined };
const desk = { viewport: { width: 1280, height: 800 } };

async function shot(name, url, context, act) {
  const page = await (await browser.newContext({ locale: 'pl-PL', reducedMotion: 'reduce', ...context })).newPage();
  page.on('pageerror', (e) => { console.error(name, e.message); process.exitCode = 1; });
  await page.goto(url);
  if (url.includes('tour=')) await page.waitForSelector('body[data-ready]', { timeout: 30000 });
  await page.waitForTimeout(900);
  await act?.(page);
  const png = await page.screenshot({ type: 'png' });
  await page.context().close();
  return png;
}
/** Chromium encodes WebP, so no image library is needed. */
async function webp(png, file, width, quality = 0.8) {
  const page = await browser.newPage();
  const data = await page.evaluate(async ([src, w, q]) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.createElement('canvas'); c.width = w; c.height = Math.round((img.height * w) / img.width);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/webp', q).split(',')[1];
  }, [`data:image/png;base64,${png.toString('base64')}`, width, quality]);
  writeFileSync(file, Buffer.from(data, 'base64'));
  await page.close();
  console.log(file, `${Math.round(statSync(file).size / 1024)} kB`);
}

const jobs = [[`public/tours/${tour}/poster.webp`, 1440, 0.72, at('ui=0'), { viewport: { width: 1440, height: 900 } }]];
if (tour === 'demo') {
  mkdirSync('docs/images', { recursive: true });
  jobs.push(
    ['docs/images/walk.webp', 1280, 0.8, at('lang=pl'), desk],
    ['docs/images/dollhouse.webp', 1280, 0.8, at('lang=pl&mode=orbit'), desk],
    ['docs/images/plan.webp', 1280, 0.8, at('lang=pl&mode=top'), desk],
    ['docs/images/share.webp', 1280, 0.8, at('lang=en'), desk, (p) => p.getByRole('button', { name: 'Share' }).click()],
    ['docs/images/phone-walk.webp', 590, 0.8, at('lang=pl&room=kuchnia'), phone],
    ['docs/images/phone-dollhouse.webp', 590, 0.8, at('lang=pl&mode=orbit'), phone],
    ['docs/images/listing.webp', 1280, 0.8, 'http://127.0.0.1:5198/listing.html', { viewport: { width: 1280, height: 1000 } }],
  );
}
if (tour === 'foto-salon') jobs.push(['docs/images/photo.webp', 1280, 0.8, at('lang=pl'), desk, (p) => p.locator('.hint').evaluate((h) => h.classList.add('gone'))]);
await Promise.all(jobs.filter(([file]) => file.includes(only)).map(async ([file, width, quality, url, context, act]) => webp(await shot(file, url, context, act), file, width, quality)));
await browser.close();
await new Promise((done) => server.httpServer.close(done));
process.exit();
