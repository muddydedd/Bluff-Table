// Drives a real match in headless Edge/Chrome and saves prototype screenshots.
// Usage: node tools/capture.mjs [baseUrl]
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, connect, sleep } from './cdp.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'artifacts');
mkdirSync(outDir, { recursive: true });
const base = process.argv[2] || 'http://localhost:3210';
const only = process.argv[3] || '';

const browser = await launch({ port: 9333 + (Number(process.env.CDP_PORT_OFFSET) || 0) });
const page = await connect(browser);
const shot = async (name) => { const p = join(outDir, name); await page.screenshot(p); console.log('saved', name); return p; };
const state = () => page.evaluate('window.__bluff && window.__bluff.getState()');
const phase = () => page.evaluate('window.__bluff && window.__bluff.getState() ? window.__bluff.getState().phase : null');
const youTurn = `(() => { const s = window.__bluff && window.__bluff.getState(); return !!s && s.phase === 'playing' && s.currentPlayerId === s.youId; })()`;
const click = (sel) => page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`);
const key = (k) => page.evaluate(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true })); return true; })()`);

const report = { steps: [], shots: [], errors: [] };
const step = (s) => { console.log('·', s); report.steps.push(s); };

try {
  await page.viewport(1600, 900);
  await page.navigate(`${base}/`);
  await page.waitFor(`window.__bluff && window.__bluff.getScene() && document.getElementById('curtain').classList.contains('lift')`, { timeout: 20000, label: 'boot' });
  await sleep(1400);

  // ---------------------------------------------------------------- landing
  await shot('01-landing.png');

  // ------------------------------------------------------ quick match dialog (visual only)
  step('quick match dialog preview');
  if (!only || only === 'shots') {
    await page.evaluate(`(() => { window.__bluff.getSocket().emit('match:cancel', {}); return true; })()`);
    // Show the waiting-room dialog by triggering the real click, then cancel before the fill timer.
    await click('#quickBtn');
    await page.waitFor(`window.__bluff.getState() === null && !document.getElementById('quickModal').classList.contains('hidden') && document.querySelectorAll('.quick-slot.filled').length >= 1`, { timeout: 6000, label: 'quick modal' });
    await sleep(700);
    await shot('10-quick-match.png');
    await click('#quickCancel');
    await sleep(350);
  }

  // ---------------------------------------------------------------- create table
  step('create table');
  await page.evaluate(`(() => {
    const n = document.getElementById('nameInput');
    n.value = 'Dusty';
    n.dispatchEvent(new Event('input', { bubbles: true }));
    const a = document.querySelector('[data-avatar="fox"]');
    if (a) a.click();
    return true;
  })()`);
  await sleep(250);
  await click('#createBtn');
  await page.waitFor(`window.__bluff.getState() && window.__bluff.getState().phase === 'lobby'`, { label: 'lobby' });
  await sleep(500);

  // ---------------------------------------------------------------- seat bots
  step('seat three bots');
  for (let n = 1; n <= 3; n += 1) {
    await page.waitFor(`document.querySelector('[data-add-bot]') && window.__bluff.getState().players.length === ${n}`, { label: `before bot ${n}` });
    await click('[data-add-bot]');
    await page.waitFor(`window.__bluff.getState().players.length === ${n + 1}`, { label: `bot ${n}` });
    await sleep(250);
  }
  await sleep(500);
  await shot('02-lobby.png');

  // ---------------------------------------------------------------- deal
  step('deal the cards');
  await click('#lobbyStartBtn');
  await page.waitFor(`window.__bluff.getState().phase === 'playing'`, { label: 'round 1' });
  await sleep(900);

  // Wait for our first turn (bots may lead).
  step('wait for our turn');
  await page.waitFor(youTurn, { timeout: 25000, label: 'our turn' });
  await sleep(700);
  await shot('03-your-turn.png');

  // Select cards with the keyboard shortcuts and capture the selection state.
  const s1 = await state();
  const you1 = s1.players.find((p) => p.id === s1.youId);
  step(`select 2 of ${you1.hand.map((c) => c.rank).join(',')}`);
  await key('1');
  await key('2');
  await sleep(500);
  await shot('04-selected.png');

  // Play them.
  await key('Enter');
  await page.waitFor(`(() => { const s = window.__bluff.getState(); return s.phase !== 'playing' || s.currentPlayerId !== s.youId || (s.lastPlay && s.lastPlay.playId > 0); })()`, { timeout: 8000, label: 'play accepted' });
  await sleep(400);

  // Loop through turns, calling LIAR on the first opponent play we see.
  step('play on and call LIAR on an opponent');
  let called = false;
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline && !called) {
    const s = await state();
    if (!s) break;
    if (s.phase === 'reveal') { called = true; break; }
    if (s.phase === 'ended') break;
    if (s.phase === 'playing' && s.currentPlayerId === s.youId) {
      const oppPlayed = s.lastPlay && s.lastPlay.playerId !== s.youId;
      if (oppPlayed) {
        step(`call LIAR on ${s.lastPlay.playerId} (${s.lastPlay.count} card claim, table type ${s.target})`);
        await click('#callBtn');
        called = true;
        break;
      }
      // Our lead (or a forced-call situation we should not hit): play one card.
      if (s.mustCall) { await click('#callBtn'); called = true; break; }
      await key('1');
      await sleep(180);
      await key('Enter');
      await sleep(500);
    } else {
      await sleep(150);
    }
  }
  await page.waitFor(`window.__bluff.getState().phase === 'reveal'`, { timeout: 12000, label: 'reveal' });
  const revealAt = Date.now();
  await sleep(450);
  await shot('05-reveal.png');
  report.revealDelayMs = Date.now() - revealAt;

  // ---------------------------------------------------------------- next round
  step('wait for round 2');
  await page.waitFor(`window.__bluff.getState().phase === 'playing' && window.__bluff.getState().roundNumber >= 2`, { timeout: 30000, label: 'round 2' });
  await sleep(1100);
  await shot('06-next-round.png');

  // ---------------------------------------------------------------- clean environment plate
  step('environment plate (HUD hidden)');
  await page.evaluate(`(() => { for (const id of ['hudTop','tableTalk','plates','hint','callBtn','playBtn','toasts']) { const el = document.getElementById(id); if (el) el.style.visibility = 'hidden'; } const fx = document.querySelectorAll('.fx'); fx.forEach(f => f.style.display = 'none'); return true; })()`);
  await sleep(700);
  await shot('07-environment.png');
  await page.evaluate(`(() => { for (const id of ['hudTop','tableTalk','plates','hint','callBtn','playBtn','toasts']) { const el = document.getElementById(id); if (el) el.style.visibility = ''; } document.querySelectorAll('.fx').forEach(f => f.style.display = ''); return true; })()`);

  // ------------------------------------------------------------------ mobile
  step('mobile portrait');
  await page.viewport(390, 844, { mobile: true, scale: 2 });
  await sleep(900);
  // If it is our turn on mobile, select a card so the raised-card layout shows.
  try {
    await page.waitFor(youTurn, { timeout: 9000, label: 'mobile turn' });
    await key('1');
    await sleep(450);
  } catch { /* bots are mid-turn; capture whatever is on screen */ }
  await shot('08-mobile-game.png');

  // ------------------------------------------------------------------ mobile landing
  step('mobile landing');
  await page.evaluate(`(() => { try { localStorage.removeItem('bluff-table-session'); window.__bluff.getSocket().emit('game:leave', {}); } catch (e) {} return true; })()`);
  await sleep(600);
  await page.navigate(`${base}/`);
  await page.waitFor(`window.__bluff && document.getElementById('curtain').classList.contains('lift')`, { timeout: 20000, label: 'mobile boot' });
  await sleep(1200);
  await shot('09-mobile-landing.png');

  report.errors = page.consoleErrors();
  console.log(JSON.stringify({ steps: report.steps, errors: report.errors, revealDelayMs: report.revealDelayMs }, null, 2));
} catch (err) {
  console.error('CAPTURE FAILED:', err.message);
  try { await shot('failure.png'); } catch { /* ignore */ }
  console.error('console errors:', page.consoleErrors());
  process.exitCode = 1;
} finally {
  await page.close();
  browser.proc.kill();
}
