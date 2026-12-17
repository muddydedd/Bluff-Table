// Throwaway probe: does the hand get clipped by the table at fullscreen / wide sizes?
// Usage: node tools/probe-fullscreen.mjs [baseUrl]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, connect, sleep } from './cdp.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'artifacts', '_probe');
mkdirSync(outDir, { recursive: true });
const base = process.argv[2] || 'http://localhost:3000';

const browser = await launch({ port: 9390 });
const page = await connect(browser);
const click = (sel) => page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`);
const state = () => page.evaluate('window.__bluff.getState()');

try {
  await page.viewport(1600, 900);
  await page.navigate(`${base}/`);
  await page.waitFor(`window.__bluff && window.__bluff.getScene() && document.getElementById('curtain').classList.contains('lift')`, { timeout: 20000, label: 'boot' });
  await sleep(1200);
  await page.evaluate(`(() => { const n = document.getElementById('nameInput'); n.value = 'Dusty'; n.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await click('#createBtn');
  await page.waitFor(`window.__bluff.getState() && window.__bluff.getState().phase === 'lobby'`, { label: 'lobby' });
  for (let n = 1; n <= 3; n += 1) {
    await page.waitFor(`window.__bluff.getState().players.length === ${n}`, { label: `before bot ${n}` });
    await click('[data-add-bot]');
    await sleep(200);
  }
  await click('#lobbyStartBtn');
  await page.waitFor(`window.__bluff.getState().phase === 'playing'`, { label: 'round 1' });
  // Wait for our turn so the hand is shown in its normal state and buttons enabled.
  await page.waitFor(`(() => { const s = window.__bluff.getState(); return s.phase === 'playing' && s.currentPlayerId === s.youId; })()`, { timeout: 30000, label: 'our turn' });
  await sleep(500);

  const sizes = [
    [1600, 900], [1920, 1080], [1920, 1200], [1680, 1050], [1440, 900], [1280, 800], [2160, 1440],
    [2560, 1440], [2560, 1080], [3440, 1440], [1536, 864], [1536, 730], [1366, 768], [1280, 720],
    [1280, 900], [1280, 1024], [1024, 768], [1366, 1024],
  ];
  const info = () => page.evaluate(`(() => {
    const s = window.__bluff.getState();
    const you = s.players.find((p) => p.id === s.youId);
    const dbg = window.__bluff.getScene().debugInfo();
    return { vw: innerWidth, vh: innerHeight, aspect: +(innerWidth / innerHeight).toFixed(3), docked: document.body.classList.contains('docked'), handCards: (you.hand || []).length, scene: dbg };
  })()`);
  for (const [w, h] of sizes) {
    await page.viewport(w, h);
    await page.evaluate('window.dispatchEvent(new Event("resize"))');
    await sleep(700);
    console.log(`${w}x${h}`, JSON.stringify(await info()));
    await page.screenshot(join(outDir, `hand-${w}x${h}.png`));
  }

  // Worst case for the table rail: pointer in the bottom-right corner pulls the
  // camera right and DOWN, which is what lifts the near rim up the screen.
  const move = (x, y) => page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
  for (const [w, h] of [[1600, 900], [1366, 768], [1280, 900]]) {
    await page.viewport(w, h);
    await page.evaluate('window.dispatchEvent(new Event("resize"))');
    await move(w - 3, h - 3);
    await sleep(1600);
    console.log(`${w}x${h} parallax br`, JSON.stringify(await info()));
    await page.screenshot(join(outDir, `hand-${w}x${h}-br.png`));
    await move(Math.round(w / 2), 4);
    await sleep(1600);
    await page.screenshot(join(outDir, `hand-${w}x${h}-tl.png`));
  }

  // Raise a selected card at the worst pose and size: it should lift, not sink.
  await page.viewport(1600, 900);
  await page.evaluate('window.dispatchEvent(new Event("resize"))');
  await sleep(500);
  await move(800, 900 - 3);
  await sleep(1400);
  const mouseClick = async (x, y) => {
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };
  await mouseClick(800, 640);
  await sleep(900);
  const sel = await page.evaluate(`(() => { const s = window.__bluff.getState(); const keys = Object.keys(s); return { selected: keys.includes('selected') ? s.selected.length : null, hand: keys.filter((k) => /select/i.test(k)) }; })()`);
  console.log('selected after click:', JSON.stringify(sel));
  await page.screenshot(join(outDir, 'hand-1600x900-selected-br.png'));
  console.log('console errors:', JSON.stringify(page.consoleErrors()));
} catch (err) {
  console.error('FAILED:', err.message);
  console.log('console errors:', JSON.stringify(page.consoleErrors()));
  process.exitCode = 1;
} finally {
  try { await page.close(); } catch { /* */ }
  try { browser.proc.kill(); } catch { /* */ }
}
