// End-to-end check of the private room path: host opens a room, a friend joins with the code,
// the host seats two bots and deals. Uses two separate browser processes as two visitors.
import { launch, connect, sleep } from './cdp.mjs';

const base = process.argv[2] || 'http://localhost:3210';
const browserA = await launch({ port: 9360 });
const browserB = await launch({ port: 9361, width: 1280, height: 720 });
const a = await connect(browserA);
const b = await connect(browserB);

const boot = async (page, name, avatar) => {
  await page.viewport(1280, 720);
  await page.navigate(`${base}/`);
  await page.waitFor(`window.__bluff && window.__bluff.getScene() && document.getElementById('curtain').classList.contains('lift')`, { timeout: 20000 });
  await sleep(500);
  await page.evaluate(`(() => {
    const n = document.getElementById('nameInput'); n.value = ${JSON.stringify(name)}; n.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-avatar="${avatar}"]').click();
    return true;
  })()`);
  await sleep(200);
};
const snapshot = (page) => page.evaluate(`(() => {
  const s = window.__bluff.getState();
  if (!s) return { state: null, startVisible: !document.getElementById('startScreen').classList.contains('hidden') };
  return { code: s.code, phase: s.phase, you: (s.players.find(p => p.id === s.youId) || {}).name, host: s.youAreHost, players: s.players.map(p => p.name + (p.isBot ? ' (bot)' : '') + (p.id === s.hostId ? ' [host]' : '')), round: s.roundNumber || null, hand: ((s.players.find(p => p.id === s.youId) || {}).hand || []).map(c => c.rank), lobbyText: document.getElementById('lobbyStatus').textContent };
})()`);

try {
  // ---- A opens a private room
  await boot(a, 'Dusty', 'fox');
  await a.evaluate(`document.getElementById('createBtn').click()`);
  await a.waitFor(`window.__bluff.getState() && window.__bluff.getState().phase === 'lobby'`, { label: 'A lobby' });
  await sleep(300);
  const sa = await snapshot(a);
  console.log('A created room', sa.code, '| lobby:', sa.lobbyText);
  // Add the two bots before the friend arrives; the friend fills the last chair.
  for (let n = 1; n <= 2; n += 1) {
    await a.evaluate(`document.querySelector('[data-add-bot]').click()`);
    await a.waitFor(`window.__bluff.getState().players.length === ${n + 1}`, { label: `bot ${n}` });
    await sleep(150);
  }
  console.log('A after 2 bots:', JSON.stringify(await snapshot(a)));

  // ---- B joins with the code
  await boot(b, 'Rook', 'owl');
  await b.evaluate(`(() => { const c = document.getElementById('codeInput'); c.value = ${JSON.stringify(sa.code.toLowerCase())}; c.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('joinForm').requestSubmit(); return true; })()`);
  await b.waitFor(`window.__bluff.getState() && window.__bluff.getState().phase === 'lobby'`, { label: 'B lobby' });
  await a.waitFor(`window.__bluff.getState().players.length === 4`, { label: 'A sees 4' });
  await sleep(300);
  console.log('B joined:', JSON.stringify(await snapshot(b)));
  console.log('A now    :', JSON.stringify(await snapshot(a)));
  const startEnabledB = await b.evaluate(`!document.getElementById('lobbyStartBtn').disabled`);
  const startEnabledA = await a.evaluate(`!document.getElementById('lobbyStartBtn').disabled`);
  console.log('start enabled → host:', startEnabledA, '| guest:', startEnabledB);

  // ---- A deals
  await a.evaluate(`document.getElementById('lobbyStartBtn').click()`);
  await a.waitFor(`window.__bluff.getState().phase === 'playing'`, { label: 'A playing' });
  await b.waitFor(`window.__bluff.getState().phase === 'playing'`, { label: 'B playing' });
  await sleep(500);
  const pa = await snapshot(a);
  const pb = await snapshot(b);
  console.log('dealt → A:', JSON.stringify({ ...pa, lobbyText: undefined }));
  console.log('dealt → B:', JSON.stringify({ ...pb, lobbyText: undefined }));
  console.log('same table:', pa.code === pb.code, '| hands dealt:', pa.hand.length === 5 && pb.hand.length === 5);
  console.log('A errors:', JSON.stringify(a.consoleErrors()), '| B errors:', JSON.stringify(b.consoleErrors()));
} catch (err) {
  console.error('FAILED', err.message);
  console.log('A:', JSON.stringify(await snapshot(a).catch(() => null)));
  console.log('B:', JSON.stringify(await snapshot(b).catch(() => null)));
  console.log('A errors:', JSON.stringify(a.consoleErrors()), '| B errors:', JSON.stringify(b.consoleErrors()));
  process.exitCode = 1;
} finally {
  await a.close(); await b.close();
  try { browserA.proc.kill(); } catch { /* */ }
  try { browserB.proc.kill(); } catch { /* */ }
}
