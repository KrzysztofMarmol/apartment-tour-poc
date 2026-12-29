import { chromium } from 'playwright';

/** Headless Chromium on the GPU when the machine has one (10× faster), software WebGL otherwise. */
export async function launch() {
  for (const args of [['--use-angle=gl-egl', '--ignore-gpu-blocklist'], ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']]) {
    const browser = await chromium.launch({ args });
    const page = await browser.newPage();
    const ok = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
    await page.close();
    if (ok) return browser;
    await browser.close();
  }
  throw new Error('No WebGL 2 in headless Chromium. Run: npx playwright install chromium');
}
