// Generates the social preview image and the home-screen icon from the real page.
// Usage: node tools/seo-assets.mjs [baseUrl]   (needs the dev server running)
//   public/og-image.png          1200x630 landing screen for og:image / twitter:image
//   public/apple-touch-icon.png  180x180 crown icon for iOS home screens
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, connect, sleep } from './cdp.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pub = join(root, 'public');
const base = process.argv[2] || 'http://localhost:3000';

const CROWN = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180" width="180" height="180">
  <rect width="180" height="180" fill="#120b08"/>
  <rect x="6" y="6" width="168" height="168" rx="34" fill="#1d120c" stroke="#c9963f" stroke-width="4"/>
  <g transform="translate(28 34) scale(1.95)">
    <path d="M10 40l5-22 11 11L32 12l6 17 11-11 5 22z" fill="#f2b24a" stroke="#5a3210" stroke-width="3" stroke-linejoin="round"/>
    <rect x="10" y="42" width="44" height="10" rx="3" fill="#f2b24a" stroke="#5a3210" stroke-width="3"/>
  </g>
</svg>`;

const browser = await launch({ port: 9391 });
const page = await connect(browser);
try {
  // ---- social preview: the real landing screen
  await page.viewport(1200, 630);
  await page.navigate(`${base}/`);
  await page.waitFor(`window.__bluff && document.getElementById('curtain').classList.contains('lift')`, { timeout: 25000, label: 'boot' });
  await sleep(1800);
  await page.screenshot(join(pub, 'og-image.png'));
  console.log('saved public/og-image.png');

  // ---- home-screen icon: the crown mark on the brand dark
  await page.viewport(180, 180);
  await page.navigate('about:blank');
  await sleep(300);
  const html = `<!doctype html><html><body style="margin:0;background:#120b08;overflow:hidden">${CROWN}</body></html>`;
  const { frameTree } = await page.send('Page.getFrameTree');
  await page.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html });
  await sleep(400);
  const shot = await page.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 180, height: 180, scale: 1 } });
  writeFileSync(join(pub, 'apple-touch-icon.png'), Buffer.from(shot.data, 'base64'));
  console.log('saved public/apple-touch-icon.png');
  console.log('console errors:', JSON.stringify(page.consoleErrors()));
} finally {
  try { await page.close(); } catch { /* */ }
  try { browser.proc.kill(); } catch { /* */ }
}
