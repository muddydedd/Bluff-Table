// Deterministic screenshots of the two verdict screens (Liar's Bar ruleset):
//   11-caught-bluffing.png      — you got caught lying and draw a Blank ("CAUGHT!")
//   12-wrong-guess.png          — you called LIAR, were wrong, and draw Death ("WRONG GUESS!")
//   13-wrong-guess-mobile.png   — the same screen on a phone viewport
//   14-spectator-above-table.png, 15-spectator-mobile.png — the eliminated player watching the
//                               remaining bots from the overhead spectator camera
//
// Hosts its own server on an ephemeral port and briefly steers bot choices (and
// the order of the human's revolver chambers) so the outcome of each reveal is
// predictable. Everything is played through the real UI.
// Usage: node tools/caught-shots.mjs
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, connect, sleep } from './cdp.mjs';

const require = createRequire(import.meta.url);
const Bots = require('../bots.js');
const { createBluffServer } = require('../server.js');

// Bot steering: 'callOnce' makes the next bot call LIAR; 'playOneAll' makes every
// bot play one card (so the turn comes back round to the human with a claim up).
let forced = null;
const realChoose = Bots.chooseAction;
Bots.chooseAction = (g, pid) => {
  if (forced === 'callOnce') {
    if (!g.lastPlay) return realChoose(g, pid);
    forced = null;
    return { type: 'call' };
  }
  if (forced === 'playOneAll') {
    const me = g.players.find((p) => p.id === pid);
    if (me && me.hand && me.hand.length > 0) return { type: 'play', indices: [0] };
  }
  return realChoose(g, pid);
};

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'artifacts');
mkdirSync(outDir, { recursive: true });

const server = createBluffServer({ turnMs: 30000, revealMs: 7000, quickFillMs: 5000 });
const port = await server.start(0, '127.0.0.1');
const base = `http://127.0.0.1:${port}`;
const browser = await launch({ port: 9370 });
const page = await connect(browser);

const shot = async (name) => { await page.screenshot(join(outDir, name)); console.log('saved', name); };
const click = (sel) => page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`);
const key = (k) => page.evaluate(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true })); return true; })()`);
const state = () => page.evaluate('window.__bluff.getState()');
const verdict = (kind) => `(() => {
  const el = document.getElementById('caughtScreen');
  return !el.classList.contains('hidden') && el.classList.contains('${kind}');
})()`;
const verdictText = `(() => ({
  title: document.getElementById('caughtTitle').textContent,
  stamp: document.getElementById('caughtStamp').textContent,
  line: document.getElementById('caughtLine').textContent,
  roulette: document.getElementById('caughtRoulette').textContent,
  chambers: document.getElementById('caughtChambers').children.length,
  chambersLive: document.getElementById('caughtChambers').querySelectorAll('.ch:not(.spent)').length,
  lifelines: document.getElementById('caughtLifelines').textContent,
  next: document.getElementById('caughtNext').textContent,
}))()`;

try {
  await page.viewport(1600, 900);
  await page.navigate(`${base}/`);
  await page.waitFor(`window.__bluff && window.__bluff.getScene() && document.getElementById('curtain').classList.contains('lift')`, { timeout: 20000, label: 'boot' });
  await sleep(1200);

  // Create a private room with three bots and deal.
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
  for (let n = 1; n <= 3; n += 1) {
    await page.waitFor(`document.querySelector('[data-add-bot]') && window.__bluff.getState().players.length === ${n}`, { label: `before bot ${n}` });
    await click('[data-add-bot]');
    await page.waitFor(`window.__bluff.getState().players.length === ${n + 1}`, { label: `bot ${n}` });
    await sleep(200);
  }
  await click('#lobbyStartBtn');
  await page.waitFor(`window.__bluff.getState().phase === 'playing'`, { label: 'round 1' });
  const code = (await state()).code;
  const gameOf = () => server.rooms.get(code).game;

  // ---------------------------------------------------- 1) CAUGHT IN A LIE (blank chamber)
  // Wait until it is our turn and we hold a card that is neither the table type
  // nor a Joker — a real lie to tell.
  await page.waitFor(`(() => {
    const s = window.__bluff && window.__bluff.getState();
    if (!s || s.phase !== 'playing' || s.currentPlayerId !== s.youId || s.mustCall) return false;
    const me = s.players.find((p) => p.id === s.youId);
    return me && me.hand.some((c) => c.rank !== s.target && c.rank !== 'Joker');
  })()`, { timeout: 60000, label: 'our turn with a lie in hand' });
  await sleep(300);
  const s1 = await state();
  const hand1 = s1.players.find((p) => p.id === s1.youId).hand;
  const lieIdx = hand1.findIndex((c) => c.rank !== s1.target && c.rank !== 'Joker');
  console.log(`round ${s1.roundNumber}: table type ${s1.target}; hand ${hand1.map((c) => c.rank).join(', ')}; lying with index ${lieIdx} (${hand1[lieIdx].rank})`);

  // Stack our revolver so the first chamber under the hammer is a Blank: five left.
  const meServer = gameOf().players.find((p) => p.id === s1.youId);
  meServer.revolver = ['Blank', 'Blank', 'Death', 'Blank', 'Blank', 'Blank'];
  forced = 'callOnce';
  await key(String(lieIdx + 1));
  await sleep(300);
  await key('Enter');
  await page.waitFor(`window.__bluff.getState().phase === 'reveal'`, { timeout: 12000, label: 'guilty reveal' });
  await page.waitFor(verdict('guilty'), { timeout: 4000, label: 'caught screen (guilty)' });
  const r1 = (await state()).reveal;
  console.log('caught reveal:', JSON.stringify({
    wasLie: r1.wasLie, accusedIsYou: r1.accusedId === s1.youId, shooterIsYou: r1.shooterId === s1.youId,
    rouletteCard: r1.rouletteCard, chambersLeft: r1.chambersLeft, eliminated: r1.eliminated, cards: r1.cards.map((c) => c.rank),
  }));
  await sleep(1200);
  await shot('11-caught-bluffing.png');
  console.log('caught screen text:', JSON.stringify(await page.evaluate(verdictText)));

  // ---------------------------------------------------- 2) WRONG GUESS (Death chamber)
  // The player caught lying (us) survived, so we lead the next round. We play one
  // card, each bot plays one card, and the turn returns to us with a claim on the table.
  const r2 = await page.waitFor(`(() => { const s = window.__bluff.getState(); return s.phase === 'playing' && s.roundNumber >= 2 ? s : null; })()`, { timeout: 15000, label: 'round 2' });
  console.log(`round ${r2.roundNumber}: table type ${r2.target}; starter is you: ${r2.currentPlayerId === r2.youId}`);
  await sleep(400);
  forced = 'playOneAll';
  await key('1');
  await sleep(250);
  await key('Enter');
  await page.waitFor(`(() => {
    const s = window.__bluff.getState();
    return s.phase === 'playing' && s.currentPlayerId === s.youId && s.lastPlay && s.lastPlay.playerId !== s.youId;
  })()`, { timeout: 20000, label: 'our turn to call' });
  // Make the bot's claim on the table a TRUE one (the client only ever saw its count),
  // and load Death as our next chamber so the verdict is the eliminated one.
  const g2 = gameOf();
  g2.lastPlay.cards = [{ id: 'truth-card', rank: g2.tableType }];
  g2.lastPlay.count = 1;
  g2.players.find((p) => p.id === s1.youId).revolver = ['Death', 'Blank', 'Blank', 'Blank', 'Blank', 'Blank'];
  forced = null;
  await sleep(250);
  const lp = (await state()).lastPlay;
  console.log(`calling LIAR on ${lp.count} card(s) that really are ${g2.tableType}`);
  await click('#callBtn');
  await page.waitFor(verdict('wrong'), { timeout: 6000, label: 'wrong-guess screen' });
  const r3 = (await state()).reveal;
  console.log('wrong-guess reveal:', JSON.stringify({
    wasLie: r3.wasLie, callerIsYou: r3.callerId === s1.youId, shooterIsYou: r3.shooterId === s1.youId,
    rouletteCard: r3.rouletteCard, chambersLeft: r3.chambersLeft, eliminated: r3.eliminated, cards: r3.cards.map((c) => c.rank),
  }));
  await sleep(1300);
  await shot('12-wrong-guess.png');
  console.log('wrong-guess screen text:', JSON.stringify(await page.evaluate(verdictText)));

  // Phone viewport while the same screen is still up.
  await page.viewport(390, 844);
  await sleep(600);
  const box = await page.evaluate(`(() => { const r = document.getElementById('caughtScreen').getBoundingClientRect(); const c = document.querySelector('.caught-card').getBoundingClientRect(); return { screen: [r.left, r.top, r.width, r.height], card: [c.left, c.top, c.width, c.height], fits: c.left >= 0 && c.right <= innerWidth && c.top >= 0 && c.bottom <= innerHeight }; })()`);
  console.log('mobile card box:', JSON.stringify(box), '| still visible:', await page.evaluate(verdict('wrong')));
  await shot('13-wrong-guess-mobile.png');
  await page.viewport(1600, 900);

  // ---------------------------------------------------- 3) SPECTATING (we drew Death)
  // We are out, so the next round is dealt without us and the camera lifts above
  // the table to watch the three bots fight it out.
  await page.waitFor(`(() => { const s = window.__bluff.getState(); return s.phase === 'playing' && s.roundNumber >= 3; })()`, { timeout: 25000, label: 'round 3 dealt' });
  await sleep(2600); // let the camera finish rising
  const specInfo = `(() => {
    const s = window.__bluff.getState();
    const you = s.players.find((p) => p.id === s.youId);
    const tag = document.getElementById('spectateTag');
    const dbg = window.__bluff.getScene().debugInfo();
    return {
      phase: s.phase, round: s.roundNumber, eliminated: you.eliminated, yourCards: (you.hand || []).length,
      tagVisible: !tag.classList.contains('hidden'), tagText: tag.textContent.replace(/\\s+/g, ' ').trim(),
      callHidden: document.getElementById('callBtn').classList.contains('hidden'),
      playHidden: document.getElementById('playBtn').classList.contains('hidden'),
      hintHidden: document.getElementById('hint').classList.contains('hidden'),
      verdictHidden: document.getElementById('caughtScreen').classList.contains('hidden'),
      scene: { spectator: dbg.spectator, blend: dbg.specBlend, cam: dbg.cam, hand: dbg.hand },
      alive: s.players.filter((p) => !p.eliminated).map((p) => p.name),
    };
  })()`;
  const sp = await page.evaluate(specInfo);
  console.log('spectator:', JSON.stringify(sp));
  const tagBox = await page.evaluate(`(() => { const r = document.getElementById('spectateTag').getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), vw: innerWidth, vh: innerHeight, fits: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight }; })()`);
  console.log('spectator tag box (desktop):', JSON.stringify(tagBox));
  await shot('14-spectator-above-table.png');

  await page.viewport(390, 844);
  await sleep(1000);
  await page.evaluate('window.dispatchEvent(new Event("resize"))');
  await sleep(400);
  const spMobile = await page.evaluate(specInfo);
  const tagBoxM = await page.evaluate(`(() => { const r = document.getElementById('spectateTag').getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), vw: innerWidth, vh: innerHeight, fits: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight }; })()`);
  console.log('spectator (mobile):', JSON.stringify({ phase: spMobile.phase, tagVisible: spMobile.tagVisible, scene: spMobile.scene }), '| box:', JSON.stringify(tagBoxM));
  await shot('15-spectator-mobile.png');
  await page.viewport(1600, 900);

  const errors = page.consoleErrors();
  console.log('console errors:', JSON.stringify(errors));
  if (errors.length) process.exitCode = 1;
} catch (err) {
  console.error('FAILED:', err.message);
  try {
    const dbg = await page.evaluate(`(() => { const s = window.__bluff && window.__bluff.getState(); return s ? { phase: s.phase, round: s.roundNumber, you: s.youId, current: s.currentPlayerId, lastPlay: s.lastPlay, caughtHidden: document.getElementById('caughtScreen').classList.contains('hidden'), classes: document.getElementById('caughtScreen').className, bannerHidden: document.getElementById('revealBanner').classList.contains('hidden') } : null; })()`);
    console.log('debug:', JSON.stringify(dbg));
    console.log('console errors:', JSON.stringify(page.consoleErrors()));
  } catch { /* page gone */ }
  process.exitCode = 1;
} finally {
  try { await page.close(); } catch { /* */ }
  try { browser.proc.kill(); } catch { /* */ }
  await server.close();
}
