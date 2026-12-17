// End-to-end check of the "Play with strangers" path with two independent visitors.
// Each visitor gets its own browser process (and so its own localStorage, cookies and GPU context).
import { launch, connect, sleep } from './cdp.mjs';

const base = process.argv[2] || 'http://localhost:3210';
const browserA = await launch({ port: 9350 });
const browserB = await launch({ port: 9351, width: 1280, height: 720 });
const a = await connect(browserA);
const b = await connect(browserB);
const browser = { proc: { kill: () => { try { browserA.proc.kill(); } catch { /* */ } try { browserB.proc.kill(); } catch { /* */ } } } };

async function visitor(page, name, avatar, delayMs) {
  await page.viewport(1280, 720);
  await page.navigate(`${base}/`);
  await page.waitFor(`window.__bluff && window.__bluff.getScene() && document.getElementById('curtain').classList.contains('lift')`, { timeout: 20000 });
  await sleep(600);
  await page.evaluate(`(() => {
    const n = document.getElementById('nameInput'); n.value = ${JSON.stringify(name)}; n.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-avatar="${avatar}"]').click();
    return true;
  })()`);
  await sleep(delayMs);
  await page.evaluate(`document.getElementById('quickBtn').click()`);
}

const info = (page) => page.evaluate(`(() => { const s = window.__bluff.getState(); const q = document.getElementById('quickModal'); return { state: s ? { code: s.code, phase: s.phase, players: s.players.map(p => p.name + (p.isBot ? ' (bot)' : '')), you: (s.players.find(p => p.id === s.youId) || {}).name, round: s.roundNumber, target: s.target } : null, modalOpen: !q.classList.contains('hidden'), status: document.getElementById('quickStatus').textContent, note: document.getElementById('quickNote').textContent, slots: document.querySelectorAll('.quick-slot.filled').length }; })()`);

try {
  await visitor(a, 'Dusty', 'fox', 0);
  await sleep(900);
  console.log('A while waiting:', JSON.stringify(await info(a)));
  await visitor(b, 'Rook', 'owl', 0);
  // Wait for both to be dealt in.
  const okA = await a.waitFor(`window.__bluff.getState() && window.__bluff.getState().phase === 'playing'`, { timeout: 20000, label: 'A matched' }).catch(() => false);
  const okB = await b.waitFor(`window.__bluff.getState() && window.__bluff.getState().phase === 'playing'`, { timeout: 20000, label: 'B matched' }).catch(() => false);
  await sleep(700);
  const ia = await info(a);
  const ib = await info(b);
  console.log('A:', JSON.stringify(ia));
  console.log('B:', JSON.stringify(ib));
  console.log('same code:', ia.state && ib.state && ia.state.code === ib.state.code, '| matched:', okA, okB);
  console.log('A errors:', JSON.stringify(a.consoleErrors()));
  console.log('B errors:', JSON.stringify(b.consoleErrors()));
} catch (err) {
  console.error('FAILED', err.message);
  console.log('A:', JSON.stringify(await info(a).catch(() => null)));
  console.log('B:', JSON.stringify(await info(b).catch(() => null)));
  console.log('A errors:', JSON.stringify(a.consoleErrors()));
  console.log('B errors:', JSON.stringify(b.consoleErrors()));
  process.exitCode = 1;
} finally {
  await a.close(); await b.close(); browser.proc.kill();
}
