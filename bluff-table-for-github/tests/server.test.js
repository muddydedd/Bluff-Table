'use strict';

/**
 * Socket.IO integration tests: real server, real clients over a real port.
 * Each test builds its own server with short timers where time matters.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { io: ioClient } = require('socket.io-client');
const { createBluffServer } = require('../server');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function boot(options = {}) {
  const server = createBluffServer({ turnMs: 30000, revealMs: 250, ...options });
  const port = await server.start(0, '127.0.0.1');
  const url = `http://127.0.0.1:${port}`;
  const clients = [];

  async function connect() {
    const socket = ioClient(url, { transports: ['websocket'], forceNew: true, reconnection: false });
    const client = { socket, states: [], events: [] };
    for (const name of ['state', 'room:left', 'room:closed', 'session:replaced', 'emote', 'match:queue', 'match:found']) {
      socket.on(name, (payload) => {
        if (name === 'state') client.states.push(payload);
        else client.events.push({ name, payload });
      });
    }
    clients.push(client);
    await new Promise((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    client.last = () => client.states[client.states.length - 1] || null;
    client.emit = (event, payload = {}) => new Promise((resolve, reject) => {
      socket.timeout(4000).emit(event, payload, (err, res) => (err ? reject(err) : resolve(res)));
    });
    return client;
  }

  async function close() {
    for (const c of clients) c.socket.disconnect();
    await server.close();
  }

  return { server, port, url, connect, close };
}

async function waitFor(fn, { timeout = 5000, interval = 25, label = 'condition' } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const v = fn();
    if (v) return v;
    await sleep(interval);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function seatedTable(env, { code = null } = {}) {
  const host = await env.connect();
  const created = await host.emit('room:create', { name: 'Ada', avatar: 'bear' });
  assert.equal(created.ok, true);
  const res = { host, code: created.code, token: created.token, others: [] };
  for (const name of ['Bram', 'Cleo', 'Dmitri']) {
    const c = await env.connect();
    const joined = await c.emit('room:join', { code: created.code, name, avatar: 'fox' });
    assert.equal(joined.ok, true, `join ${name}`);
    c.playerId = joined.token;
    res.others.push(c);
  }
  return res;
}

/** Host + one guest, dealt in. Returns both seats, their clients and the live context. */
async function twoPlayerTable(env) {
  const host = await env.connect();
  const created = await host.emit('room:create', { name: 'Ada', avatar: 'bear' });
  assert.equal(created.ok, true);
  const guest = await env.connect();
  const joined = await guest.emit('room:join', { code: created.code, name: 'Bram', avatar: 'fox' });
  assert.equal(joined.ok, true);
  assert.equal((await host.emit('room:start', {})).ok, true);
  const hostSt = await waitFor(() => host.last() && host.last().phase === 'playing' && host.last(), { label: 'host dealt' });
  await waitFor(() => guest.last() && guest.last().phase === 'playing', { label: 'guest dealt' });
  const ctx = ctxOf(env, created.code);
  const leaderId = hostSt.currentPlayerId;
  const nextId = hostSt.players.find((p) => p.id !== leaderId).id;
  const clientFor = (id) => (hostSt.youId === id ? host : guest);
  const playerOf = (id) => ctx.game.players.find((p) => p.id === id);
  return {
    host, guest, ctx, code: created.code, leaderId, nextId,
    leader: clientFor(leaderId), next: clientFor(nextId),
    leaderP: playerOf(leaderId), nextP: playerOf(nextId),
  };
}

function ctxOf(env, code) {
  return env.server.rooms.get(code);
}

function idOfClient(env, tab, client) {
  const ctx = ctxOf(env, tab.code);
  const token = client === tab.host ? tab.token : client.playerId;
  for (const [id, t] of ctx.tokens) if (t === token) return id;
  throw new Error('client has no seat');
}

test('serves the game page, health check and vendored three.js', async () => {
  const env = await boot();
  try {
    const page = await fetch(`${env.url}/`);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /Bluff Table/);
    assert.match(html, /js\/main\.js/);

    const health = await (await fetch(`${env.url}/healthz`)).json();
    assert.deepEqual(health, { ok: true, rooms: 0, waiting: 0 });

    const three = await fetch(`${env.url}/vendor/three/three.module.js`);
    assert.equal(three.status, 200);
    assert.match(three.headers.get('content-type'), /javascript/);

    const css = await fetch(`${env.url}/styles.css`);
    assert.equal(css.status, 200);
  } finally {
    await env.close();
  }
});

test('search and social metadata are served: head tags, structured data, robots, sitemap, preview image', async () => {
  const env = await boot();
  try {
    const html = await (await fetch(`${env.url}/`)).text();

    // Title, description, canonical and social cards. The canonical origin follows
    // the address the page was requested on (here http://127.0.0.1:<port>).
    assert.match(html, /<title>[^<]*Bluff Table[^<]*Liar[^<]*<\/title>/);
    assert.match(html, /<meta name="description" content="[^"]{80,}"/);
    assert.ok(html.includes(`<link rel="canonical" href="${env.url}/">`), 'canonical points at the serving origin');
    assert.match(html, /<meta property="og:title" content="[^"]+"/);
    assert.ok(html.includes(`<meta property="og:image" content="${env.url}/og-image.png">`), 'og:image on the serving origin');
    assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
    assert.doesNotMatch(html, /noindex/);

    // JSON-LD parses and describes a free 2–4 player game with a visible FAQ.
    const block = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(block, 'JSON-LD block present');
    const graph = JSON.parse(block[1])['@graph'];
    const game = graph.find((n) => [].concat(n['@type']).includes('VideoGame'));
    assert.equal(game.name, 'Bluff Table');
    assert.equal(game.offers.price, '0');
    assert.equal(game.numberOfPlayers.minValue, 2);
    assert.equal(game.numberOfPlayers.maxValue, 4);
    const faq = graph.find((n) => n['@type'] === 'FAQPage');
    assert.ok(faq.mainEntity.length >= 4, 'at least four FAQ entries');

    // The same copy is readable in the page itself, not only in the JSON-LD.
    assert.match(html, /<details id="about" class="about-card">/);
    assert.match(html, /<h2>Bluff Table — a free online bluffing card game<\/h2>/);
    for (const q of faq.mainEntity) {
      assert.ok(html.includes(`<dt>${q.name}</dt>`), `FAQ question rendered on the page: ${q.name}`);
    }

    // robots.txt points crawlers at the sitemap; the sitemap lists the serving origin.
    const robots = await fetch(`${env.url}/robots.txt`);
    assert.equal(robots.status, 200);
    const robotsTxt = await robots.text();
    assert.ok(robotsTxt.includes(`Sitemap: ${env.url}/sitemap.xml`), 'robots.txt sitemap URL');
    assert.doesNotMatch(robotsTxt, /^Disallow:\s*\/\s*$/m);
    const sitemap = await fetch(`${env.url}/sitemap.xml`);
    assert.equal(sitemap.status, 200);
    assert.ok((await sitemap.text()).includes(`<loc>${env.url}/</loc>`), 'sitemap lists the serving origin');

    // The preview image is a real 1200×630 PNG; the home-screen icon and manifest exist too.
    const og = await fetch(`${env.url}/og-image.png`);
    assert.equal(og.status, 200);
    assert.match(og.headers.get('content-type'), /image\/png/);
    const png = Buffer.from(await og.arrayBuffer());
    assert.equal(png.readUInt32BE(0), 0x89504e47, 'PNG signature');
    assert.equal(png.readUInt32BE(16), 1200, 'og-image width');
    assert.equal(png.readUInt32BE(20), 630, 'og-image height');
    assert.equal((await fetch(`${env.url}/apple-touch-icon.png`)).status, 200);
    const manifest = await fetch(`${env.url}/site.webmanifest`);
    assert.equal(manifest.status, 200);
    assert.equal((await manifest.json()).name, 'Bluff Table');
  } finally {
    await env.close();
  }
});

test('canonical, social and sitemap URLs follow the public address the game is served on', async () => {
  const http = require('node:http');
  const env = await boot();
  try {
    const get = (pathname, headers) => new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: env.port, path: pathname, headers }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { body += c; });
        res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'] || '', body }));
      });
      req.on('error', reject);
      req.end();
    });
    // A crawler arriving through a proxy / custom domain.
    const proxied = { host: 'cards.example.com', 'x-forwarded-host': 'cards.example.com', 'x-forwarded-proto': 'https' };
    const page = await get('/', proxied);
    assert.equal(page.status, 200);
    assert.match(page.type, /text\/html/);
    assert.match(page.body, /<link rel="canonical" href="https:\/\/cards\.example\.com\/">/);
    assert.match(page.body, /<meta property="og:image" content="https:\/\/cards\.example\.com\/og-image\.png">/);
    assert.match(page.body, /"url": "https:\/\/cards\.example\.com\/"/);
    assert.doesNotMatch(page.body, /bluff-table\.onrender\.com/, 'no stale origin left in the page');
    assert.equal((await get('/robots.txt', proxied)).body.includes('Sitemap: https://cards.example.com/sitemap.xml'), true);
    assert.equal((await get('/sitemap.xml', proxied)).body.includes('<loc>https://cards.example.com/</loc>'), true);

    // An odd Host header cannot break the page or inject markup.
    const odd = await get('/', { host: 'evil"><script>alert(1)</script>' });
    assert.equal(odd.status, 200);
    assert.doesNotMatch(odd.body, /<script>alert\(1\)<\/script>/);
    assert.match(odd.body, /<link rel="canonical" href="https:\/\/bluff-table\.onrender\.com\/">/);
  } finally {
    await env.close();
  }
});

test('PUBLIC_URL forces the canonical origin (for a fixed domain in front of the host)', async () => {
  const env = await boot({ publicOrigin: 'https://play.example.org/' });
  try {
    const html = await (await fetch(`${env.url}/`)).text();
    assert.match(html, /<link rel="canonical" href="https:\/\/play\.example\.org\/">/);
    assert.match(html, /<meta property="og:image" content="https:\/\/play\.example\.org\/og-image\.png">/);
    assert.match(await (await fetch(`${env.url}/robots.txt`)).text(), /Sitemap: https:\/\/play\.example\.org\/sitemap\.xml/);
    assert.match(await (await fetch(`${env.url}/sitemap.xml`)).text(), /<loc>https:\/\/play\.example\.org\/<\/loc>/);
    assert.equal(env.server.config.publicOrigin, 'https://play.example.org');
  } finally {
    await env.close();
  }
});

test('a table seats at most four: host, joiners, bots — and only the host deals', async () => {
  const env = await boot();
  try {
    const tab = await seatedTable(env);
    const ctx = ctxOf(env, tab.code);
    assert.equal(ctx.game.players.length, 4);

    // A fifth player is turned away.
    const late = await env.connect();
    const full = await late.emit('room:join', { code: tab.code, name: 'Fifth', avatar: 'owl' });
    assert.equal(full.ok, false);
    assert.match(full.error, /full/i);

    // Nobody may join a table while the game is running.
    const nonHost = await tab.others[0].emit('room:start', {});
    assert.equal(nonHost.ok, false);
    assert.equal(nonHost.code, 'NOT_HOST');

    const started = await tab.host.emit('room:start', {});
    assert.equal(started.ok, true);
    assert.equal(ctx.game.phase, 'playing');

    const intruder = await tab.others[1].emit('room:join', { code: tab.code, name: 'Sixth', avatar: 'owl' });
    assert.equal(intruder.ok, false);
    assert.match(intruder.error, /already under way|four/i);

    // Unknown codes are rejected cleanly.
    const nowhere = await late.emit('room:join', { code: 'ZZZZ', name: 'Lost', avatar: 'owl' });
    assert.equal(nowhere.ok, false);
  } finally {
    await env.close();
  }
});

test('host seats and removes bots; one player cannot start, two to four can', async () => {
  const env = await boot();
  try {
    const host = await env.connect();
    const { code } = await host.emit('room:create', { name: 'Ada', avatar: 'bear' });

    // A host alone is one player short.
    const alone = await host.emit('room:start', {});
    assert.equal(alone.ok, false);
    assert.equal(alone.code, 'NOT_ENOUGH');
    assert.match(alone.error, /needs at least 2 players/i);

    // Bots can fill the other three chairs, and no more.
    assert.equal((await host.emit('room:addBot', {})).ok, true);
    assert.equal((await host.emit('room:addBot', {})).ok, true);
    assert.equal((await host.emit('room:addBot', {})).ok, true);
    const overfull = await host.emit('room:addBot', {});
    assert.equal(overfull.ok, false, 'no fifth chair');
    assert.equal(overfull.code, 'FULL');

    let st = host.last();
    assert.equal(st.players.length, 4);
    const bots = st.players.filter((p) => p.isBot);
    assert.equal(bots.length, 3);
    assert.equal(new Set(st.players.map((p) => p.name)).size, 4, 'names are unique');
    assert.equal(new Set(st.players.map((p) => p.avatar)).size, 4, 'avatars are unique');

    // A guest arrives once a bot is removed: from then on guests can't touch the bots.
    assert.equal((await host.emit('room:removeBot', { playerId: bots[0].id })).ok, true);
    const guest = await env.connect();
    assert.equal((await guest.emit('room:join', { code, name: 'Bram', avatar: 'fox' })).ok, true);
    st = await waitFor(() => { const cur = host.last(); return cur.players.length === 4 ? cur : null; }, { label: 'guest seated' });
    assert.equal(st.players.length, 4);
    assert.equal((await guest.emit('room:addBot', {})).ok, false, 'guests cannot seat bots');
    assert.equal((await guest.emit('room:removeBot', { playerId: bots[1].id })).ok, false);
    assert.equal((await host.emit('room:removeBot', { playerId: bots[1].id })).ok, true);
    st = host.last();
    assert.equal(st.players.length, 3);
    assert.equal((await guest.emit('room:start', {})).ok, false, 'only the host deals');
    assert.equal((await guest.emit('room:start', {})).code, 'NOT_HOST');

    // Three players is a perfectly good table.
    assert.equal((await host.emit('room:start', {})).ok, true);
    const three = await waitFor(() => !!guest.last() && guest.last().phase === 'playing' && guest.last(), { label: '3p deal' });
    assert.equal(three.players.length, 3);
    for (const c of [host, guest]) {
      const stNow = c.last();
      assert.equal(stNow.players.find((p) => p.id === stNow.youId).hand.length, 5);
      assert.ok(stNow.players.every((p) => p.chambersLeft === 6));
    }
  } finally {
    await env.close();
  }
});

test('two players are enough to deal a match', async () => {
  const env = await boot();
  try {
    const host = await env.connect();
    const { code } = await host.emit('room:create', { name: 'Ada', avatar: 'bear' });
    const guest = await env.connect();
    assert.equal((await guest.emit('room:join', { code, name: 'Bram', avatar: 'fox' })).ok, true);
    assert.equal((await host.emit('room:start', {})).ok, true);
    const st = await waitFor(() => guest.last() && guest.last().phase === 'playing' && guest.last(), { label: '2p deal' });
    const hostSt = await waitFor(() => host.last() && host.last().phase === 'playing' && host.last(), { label: '2p deal at host' });
    assert.equal(st.players.length, 2);
    assert.equal(st.roundNumber, 1);
    assert.ok(st.players.every((p) => p.cardCount === 5 && p.chambersLeft === 6 && !p.eliminated));
    assert.equal(st.players.map((p) => p.id).join('|'), hostSt.players.map((p) => p.id).join('|'), 'both players see the same seating order');
    assert.equal(st.players.filter((p) => p.id === st.currentPlayerId).length, 1);
  } finally {
    await env.close();
  }
});

test('views are private: each client sees only its own hand and face-down plays', async () => {
  const env = await boot();
  try {
    const tab = await seatedTable(env);
    await tab.host.emit('room:start', {});
    const dealt = [tab.host, ...tab.others];
    await waitFor(() => dealt.every((c) => c.last() && c.last().phase === 'playing'), { label: 'deal to everyone' });
    const ctx = ctxOf(env, tab.code);
    for (const c of dealt) {
      const st = c.last();
      const me = st.players.find((p) => p.id === st.youId);
      assert.equal(me.hand.length, 5);
      for (const o of st.players) {
        if (o.id === st.youId) continue;
        assert.equal(o.hand, undefined);
      }
    }
    // The leader plays; everyone learns the count, nobody learns the ranks.
    const leader = ctx.game.currentPlayerId;
    const client = [tab.host, ...tab.others].find((c) => idOfClient(env, tab, c) === leader);
    const played = await client.emit('game:play', { indices: [0] });
    assert.equal(played.ok, true);
    await waitFor(() => tab.others.every((c) => c.last() && c.last().lastPlay), { label: 'play broadcast' });
    for (const c of [tab.host, ...tab.others]) {
      const lp = c.last().lastPlay;
      assert.equal(lp.count, 1);
      assert.equal(lp.cards, undefined);
      assert.equal('cards' in lp, false);
    }
  } finally {
    await env.close();
  }
});

test('full turn cycle: play, call LIAR, reveal + roulette, then the surviving liar starts a fresh round', async () => {
  const env = await boot({ revealMs: 180 });
  try {
    const tab = await seatedTable(env);
    await tab.host.emit('room:start', {});
    await waitFor(() => tab.host.last() && tab.host.last().phase === 'playing', { label: 'deal' });
    const ctx = ctxOf(env, tab.code);
    const clients = [tab.host, ...tab.others];
    const clientFor = (id) => clients.find((c) => idOfClient(env, tab, c) === id);

    const leaderId = ctx.game.currentPlayerId;
    const nextId = ctx.game.players[(ctx.game.players.findIndex((p) => p.id === leaderId) + 1) % ctx.game.players.length].id;
    const leader = clientFor(leaderId);
    const next = clientFor(nextId);

    // Wrong player cannot act.
    const early = await next.emit('game:call', {});
    assert.equal(early.ok, false);
    assert.equal(early.code, 'NOT_YOUR_TURN');
    const earlyPlay = await next.emit('game:play', { indices: [0] });
    assert.equal(earlyPlay.ok, false);
    assert.equal(earlyPlay.code, 'NOT_YOUR_TURN');

    // First turn of a round: calling LIAR is refused.
    const noCall = await leader.emit('game:call', {});
    assert.equal(noCall.ok, false);
    assert.equal(noCall.code, 'NOTHING_TO_CALL');

    // Bad selections are refused without changing anything.
    assert.equal((await leader.emit('game:play', { indices: [] })).code, 'BAD_COUNT');
    assert.equal((await leader.emit('game:play', { indices: [0, 1, 2, 3] })).code, 'BAD_COUNT');
    assert.equal((await leader.emit('game:play', { indices: [0, 0] })).code, 'BAD_SELECTION');
    assert.equal((await leader.emit('game:play', { indices: [9] })).code, 'BAD_SELECTION');

    // Force a known hand so the outcome is deterministic: a table card mixed
    // with an off-rank card, claimed as the table type. That is a lie.
    const target = ctx.game.tableType;
    assert.ok(['King', 'Queen', 'Ace'].includes(target));
    const other = ['King', 'Queen', 'Ace'].find((r) => r !== target);
    const lp = ctx.game.players.find((p) => p.id === leaderId);
    lp.hand = [
      { id: 'test-a', rank: target },
      { id: 'test-b', rank: other },
      { id: 'test-c', rank: target },
      { id: 'test-d', rank: other },
      { id: 'test-e', rank: 'Joker' },
    ];
    // Stack the leader's revolver worst-case: five blanks before the bullet.
    lp.revolver = ['Blank', 'Blank', 'Blank', 'Blank', 'Blank', 'Death'];

    // Nobody sees the face-down cards before the call.
    const okPlay = await leader.emit('game:play', { indices: [0, 1] });
    assert.equal(okPlay.ok, true);
    await waitFor(() => next.last() && next.last().lastPlay, { label: 'play seen' });
    assert.equal(next.last().currentPlayerId, nextId);
    assert.equal(next.last().lastPlay.count, 2);
    assert.equal(next.last().lastPlay.playerId, leaderId);
    assert.equal(next.last().lastPlay.cards, undefined);

    const called = await next.emit('game:call', {});
    assert.equal(called.ok, true);
    const view = await waitFor(() => next.last().phase === 'reveal' && next.last(), { label: 'reveal' });
    const r = view.reveal;
    assert.equal(r.wasLie, true, 'one table card + one off-rank card is a lie');
    assert.equal(r.callerId, nextId);
    assert.equal(r.accusedId, leaderId);
    assert.equal(r.shooterId, leaderId, 'the liar faces the revolver');
    assert.deepEqual(r.cards.map((c) => c.rank).sort(), [target, other].sort());
    assert.equal(r.rouletteCard, 'Blank');
    assert.equal(r.eliminated, false);
    assert.equal(r.chambersLeft, 5, 'one blank chamber was spent');
    assert.equal(r.target, target);
    assert.equal(view.roundNumber, 1);
    assert.equal(view.players.find((p) => p.id === leaderId).chambersLeft, 5);
    assert.equal(ctx.game.phase, 'reveal');
    // The revolver's remaining contents stay on the server.
    for (const c of clients) {
      const st = c.last();
      if (!st) continue;
      for (const p of st.players) assert.equal('revolver' in p, false);
      if (st.reveal) assert.equal('revolver' in st.reveal, false);
    }
    assert.equal('revolver' in r, false);

    // After the reveal pause the next round is dealt automatically.
    const round2 = await waitFor(() => {
      const st = next.last();
      return st.phase === 'playing' && st.roundNumber === 2 ? st : null;
    }, { label: 'round 2' });
    assert.equal(round2.currentPlayerId, leaderId, 'the liar who survived starts the next round');
    assert.equal(round2.starterId, leaderId);
    assert.equal(round2.lastPlay, null);
    assert.equal(round2.reveal, null);
    assert.ok(['King', 'Queen', 'Ace'].includes(round2.target));
    for (const p of round2.players) {
      assert.equal(p.cardCount, 5);
      assert.equal(p.eliminated, false);
    }
    assert.equal(round2.players.find((p) => p.id === leaderId).chambersLeft, 5, 'chambers carry over between rounds');
    assert.equal(round2.mustCall, false);
    assert.equal(round2.players.find((p) => p.id === nextId).hand.length, 5);
  } finally {
    await env.close();
  }
});

test('two players: emptying your hand forces the next player to call LIAR (play is refused)', async () => {
  const env = await boot({ revealMs: 150 });
  try {
    const tab = await twoPlayerTable(env);
    const { leaderId, nextId, ctx, leader, next, leaderP, nextP } = tab;
    leaderP.hand = [{ id: 'only-card', rank: ctx.game.tableType }]; // one truthful card left
    nextP.revolver = ['Blank', 'Death', 'Blank', 'Blank', 'Blank', 'Blank']; // the forced caller survives

    assert.equal((await leader.emit('game:play', { indices: [0] })).ok, true);
    await waitFor(() => next.last() && next.last().mustCall, { label: 'mustCall' });
    assert.equal(next.last().currentPlayerId, nextId);
    const refused = await next.emit('game:play', { indices: [0] });
    assert.equal(refused.ok, false);
    assert.equal(refused.code, 'MUST_CALL');
    assert.equal((await next.emit('game:call', {})).ok, true);
    const reveal = await waitFor(() => next.last().phase === 'reveal' && next.last().reveal, { label: 'reveal' });
    assert.equal(reveal.callerId, nextId, 'the forced caller made the call');
    assert.equal(reveal.accusedId, leaderId);
    assert.equal(reveal.wasLie, false, 'the single card matched the table type');
    assert.equal(reveal.shooterId, nextId, 'the wrong caller faces the revolver');
    assert.equal(reveal.rouletteCard, 'Blank');
    assert.equal(reveal.eliminated, false);
    assert.equal(reveal.chambersLeft, 5);
  } finally {
    await env.close();
  }
});

test('the reveal pause defaults to 20 s and is timed from the moment the result appears', async () => {
  // The shipped default: no revealMs option, no BLUFF_REVEAL_MS override.
  const saved = process.env.BLUFF_REVEAL_MS;
  delete process.env.BLUFF_REVEAL_MS;
  const plain = createBluffServer({ turnMs: 30000 });
  try {
    assert.equal(plain.config.revealMs, 20000);
    assert.equal(require('../game').REVEAL_MS, 20000);
  } finally {
    await plain.close();
    if (saved !== undefined) process.env.BLUFF_REVEAL_MS = saved;
  }

  // Same pause logic on a short clock: play → LIAR → result on screen → next deal
  // only when the whole pause has elapsed. Covers a wrong call that costs a Blank.
  const pause = 900;
  const env = await boot({ revealMs: pause });
  try {
    const tab = await twoPlayerTable(env);
    const { leaderId, nextId, ctx, leader, next, leaderP, nextP } = tab;
    leaderP.hand = [{ id: 'truth', rank: ctx.game.tableType }, { id: 'extra', rank: ctx.game.tableType }];
    nextP.revolver = ['Blank', 'Death', 'Blank', 'Blank', 'Blank', 'Blank']; // the wrong caller survives

    assert.equal((await leader.emit('game:play', { indices: [0] })).ok, true);
    await waitFor(() => next.last() && next.last().currentPlayerId === nextId, { label: 'next turn' });
    assert.equal((await next.emit('game:call', {})).ok, true);
    const st = await waitFor(() => next.last().phase === 'reveal' && next.last().reveal, { label: 'reveal' });
    assert.equal(st.wasLie, false);
    assert.equal(st.eliminated, false);
    const revealAt = st.at;
    assert.equal(next.last().revealMs, pause, 'clients get the configured pause for their countdown');

    // Half-way through the pause the table is still showing the result.
    await sleep(pause / 2);
    assert.equal(ctx.game.phase, 'reveal', 'still revealing mid-pause');
    assert.equal(next.last().phase, 'reveal');

    const round2 = await waitFor(() => {
      const s = next.last();
      return s.phase === 'playing' && s.roundNumber === 2 ? s : null;
    }, { label: 'round 2 dealt', timeout: 4000 });
    const waited = Date.now() - revealAt;
    assert.ok(waited >= pause - 20, `round 2 must wait the full pause (waited ${waited} ms of ${pause})`);
    assert.ok(waited < pause + 900, `round 2 should follow promptly once the pause ends (waited ${waited} ms)`);
    assert.equal(round2.currentPlayerId, leaderId, 'nobody was caught lying, so the round passes on from the player who faced the revolver');
  } finally {
    await env.close();
  }
});

test('Death eliminates a player; the last one standing wins and the host can reopen the table', async () => {
  const env = await boot({ revealMs: 500 });
  try {
    const tab = await seatedTable(env);
    await tab.host.emit('room:start', {});
    await waitFor(() => tab.host.last() && tab.host.last().phase === 'playing', { label: 'deal' });
    const ctx = ctxOf(env, tab.code);
    const g = ctx.game;
    const clients = [tab.host, ...tab.others];
    const clientFor = (id) => clients.find((c) => idOfClient(env, tab, c) === id);
    const seatAfter = (id) => {
      const order = g.players;
      const i = order.findIndex((p) => p.id === id);
      for (let step = 1; step <= order.length; step += 1) {
        const cand = order[(i + step) % order.length];
        if (!cand.eliminated && !cand.left) return cand;
      }
      return null;
    };
    const waitRound = (client, n) => waitFor(() => {
      const st = client.last();
      return st && st.phase === 'playing' && st.roundNumber === n ? st : null;
    }, { label: `round ${n}` });
    const waitReveal = (client) => waitFor(() => {
      const st = client.last();
      return st && st.phase === 'reveal' && st.reveal ? st.reveal : null;
    }, { label: 'reveal' });

    // ---- Round 1: the leader plays a truthful card; the next player says LIAR,
    // is wrong, and draws the bullet.
    const leader1 = g.currentPlayerId;
    const victim1 = seatAfter(leader1).id;
    const p1 = g.players.find((p) => p.id === victim1);
    p1.revolver = ['Death', 'Blank', 'Blank', 'Blank', 'Blank', 'Blank'];
    const lp = g.players.find((p) => p.id === leader1);
    lp.hand = [{ id: 'a1', rank: g.tableType }, { id: 'a2', rank: g.tableType }, { id: 'a3', rank: g.tableType }];
    assert.equal((await clientFor(leader1).emit('game:play', { indices: [0] })).ok, true);
    const victimClient = clientFor(victim1);
    await waitFor(() => victimClient.last() && victimClient.last().currentPlayerId === victim1, { label: 'victim1 turn' });
    assert.equal((await victimClient.emit('game:call', {})).ok, true);
    const r1 = await waitReveal(victimClient);
    assert.equal(r1.wasLie, false, 'the play was true');
    assert.equal(r1.shooterId, victim1, 'the wrong caller faces the revolver');
    assert.equal(r1.rouletteCard, 'Death');
    assert.equal(r1.eliminated, true);
    assert.equal(r1.chambersLeft, 5);
    assert.equal(p1.eliminated, true);
    assert.equal(p1.hand.length, 0);

    // ---- Round 2: the eliminated caller does not start; the next player in turn
    // order does. They play true, the next player accuses falsely and is shot too.
    const starter2 = seatAfter(victim1).id;
    const r2start = await waitRound(clientFor(starter2), 2);
    assert.equal(r2start.currentPlayerId, starter2, 'next player in turn order after the eliminated shooter starts');
    assert.equal(r2start.starterId, starter2);
    assert.equal(r2start.players.find((p) => p.id === victim1).cardCount, 0, 'the eliminated player is not dealt in');
    assert.equal(r2start.players.find((p) => p.id === victim1).eliminated, true);
    assert.equal(r2start.players.find((p) => p.id === victim1).hand, undefined);
    // The victim can still see the table, with their own hand empty.
    assert.deepEqual(victimClient.last().players.find((p) => p.id === victim1).hand, []);

    const victim2 = seatAfter(starter2).id;
    const p2 = g.players.find((p) => p.id === victim2);
    p2.revolver = ['Death', 'Blank', 'Blank', 'Blank', 'Blank', 'Blank'];
    const sp2 = g.players.find((p) => p.id === starter2);
    sp2.hand = [{ id: 'b1', rank: g.tableType }, { id: 'b2', rank: g.tableType }];
    assert.equal((await clientFor(starter2).emit('game:play', { indices: [0] })).ok, true);
    const victim2Client = clientFor(victim2);
    await waitFor(() => victim2Client.last() && victim2Client.last().currentPlayerId === victim2, { label: 'victim2 turn' });
    assert.equal((await victim2Client.emit('game:call', {})).ok, true);
    const r2 = await waitReveal(victim2Client);
    assert.equal(r2.wasLie, false);
    assert.equal(r2.shooterId, victim2);
    assert.equal(r2.eliminated, true);
    assert.equal(p2.eliminated, true);

    // ---- Round 3: two players remain. The starter plays their last truthful card;
    // the only other player still holding cards MUST call LIAR, is wrong, and is shot.
    const starter3 = seatAfter(victim2).id;
    const other3 = seatAfter(starter3).id;
    assert.equal(seatAfter(other3).id, starter3, 'only two players are left alive, so turn order wraps between them');
    assert.equal(g.players.filter((p) => !p.eliminated && !p.left).length, 2);
    const r3start = await waitRound(clientFor(starter3), 3);
    assert.equal(r3start.currentPlayerId, starter3);
    assert.equal(r3start.players.find((p) => p.id === victim2).cardCount, 0);
    assert.equal(r3start.players.find((p) => p.id === other3).cardCount, 5);

    const p3 = g.players.find((p) => p.id === other3);
    p3.revolver = ['Death', 'Blank', 'Blank', 'Blank', 'Blank', 'Blank'];
    const sp3 = g.players.find((p) => p.id === starter3);
    sp3.hand = [{ id: 'c1', rank: g.tableType }];
    assert.equal((await clientFor(starter3).emit('game:play', { indices: [0] })).ok, true);
    const other3Client = clientFor(other3);
    await waitFor(() => other3Client.last() && other3Client.last().currentPlayerId === other3, { label: 'forced call turn' });
    assert.equal(other3Client.last().mustCall, true, 'the only player left holding cards must call LIAR');
    const refused = await other3Client.emit('game:play', { indices: [0] });
    assert.equal(refused.ok, false);
    assert.equal(refused.code, 'MUST_CALL');
    assert.equal((await other3Client.emit('game:call', {})).ok, true);
    const r3 = await waitReveal(other3Client);
    assert.equal(r3.callerId, other3);
    assert.equal(r3.accusedId, starter3);
    assert.equal(r3.wasLie, false);
    assert.equal(r3.shooterId, other3);
    assert.equal(r3.eliminated, true);
    assert.equal(r3.chambersLeft, 5);

    // Only the round-3 starter remains: the game ends in their favour once the
    // reveal pause is over, and every client still seated sees the result.
    const starterClient = clientFor(starter3);
    const over = await waitFor(() => starterClient.last().phase === 'ended' && starterClient.last(), { label: 'ended' });
    assert.equal(over.winnerId, starter3);
    assert.equal(over.players.find((p) => p.id === starter3).eliminated, false);
    assert.equal(victimClient.last().phase, 'ended', 'eliminated humans still see the result');
    assert.equal(victim2Client.last().phase, 'ended');
    assert.ok(starterClient.last().log.some((l) => /last one standing/i.test(l.text)));
    assert.equal(g.phase, 'ended');
    assert.equal(g.players.filter((p) => !p.eliminated && !p.left).length, 1);

    // Only the host may reopen the table.
    const guestTry = await tab.others[0].emit('game:rematch', {});
    assert.equal(guestTry.ok, false);
    assert.equal(guestTry.code, 'NOT_HOST');
    const hostClient = tab.host;
    assert.equal((await hostClient.emit('game:rematch', {})).ok, true);
    const lobby = await waitFor(() => hostClient.last() && hostClient.last().phase === 'lobby' && hostClient.last(), { label: 'lobby' });
    assert.equal(lobby.players.length, 4, 'everyone still seated comes back for the next match');
    assert.ok(lobby.players.every((p) => p.chambersLeft === 0 && p.eliminated === false && p.cardCount === 0));
    const hostId = idOfClient(env, tab, hostClient);
    assert.ok(lobby.players.every((p) => p.id === hostId || p.hand === undefined), 'no hands in the lobby');
    assert.equal(lobby.youAreHost, true);

    // A fresh match deals new cards and reloads every revolver.
    assert.equal((await hostClient.emit('room:start', {})).ok, true);
    const fresh = await waitFor(() => {
      const st = hostClient.last();
      return st.phase === 'playing' && st.roundNumber === 1 ? st : null;
    }, { label: 'new match' });
    assert.ok(fresh.players.every((p) => p.cardCount === 5 && p.chambersLeft === 6 && !p.eliminated));
  } finally {
    await env.close();
  }
});

test('turns are private to each socket, and leaving eliminates you while the table carries on', async () => {
  const env = await boot();
  try {
    const tab = await seatedTable(env);
    await tab.host.emit('room:start', {});
    await waitFor(() => tab.host.last() && tab.host.last().phase === 'playing', { label: 'deal' });
    const ctx = ctxOf(env, tab.code);
    // Dmitri (the third guest) walks out on his own feet.
    const dmitriClient = tab.others[2];
    const leavingId = idOfClient(env, tab, dmitriClient);
    const dmitri = ctx.game.players.find((p) => p.id === leavingId);
    assert.ok(dmitri, 'the guest holds a seat');

    const left = await dmitriClient.emit('game:leave', {});
    assert.equal(left.ok, true);
    assert.equal(left.forfeited, true);
    await waitFor(() => dmitriClient.events.some((e) => e.name === 'room:left'), { label: 'room:left ack' });
    assert.equal(dmitri.left, true);
    assert.equal(dmitri.eliminated, true);
    assert.equal(dmitri.hand.length, 0, 'a player who walks out takes no cards with them');
    assert.equal(ctx.game.phase, 'playing', 'three players carry on');
    assert.equal(ctx.game.players.filter((p) => !p.eliminated && !p.left).length, 3);
    const hostView = await waitFor(() => {
      const st = tab.host.last();
      return st.players.find((p) => p.id === dmitri.id).left ? st : null;
    }, { label: 'left broadcast' });
    const seen = hostView.players.find((p) => p.id === dmitri.id);
    assert.equal(seen.eliminated, true);
    assert.equal(seen.cardCount, 0);
    assert.equal(seen.hand, undefined, 'the leaver\'s hand is never shown to others');

    // His old seat cannot act any more.
    const ghost = await dmitriClient.emit('emote', { emote: '😏' });
    assert.equal(ghost.ok, true, 'emotes are fire-and-forget');
    const ghostPlay = await dmitriClient.emit('game:play', { indices: [0] });
    assert.equal(ghostPlay.ok, false);

    // Reconnecting with his token fails: the seat is gone.
    const returner = await env.connect();
    const resumed = await returner.emit('room:resume', { code: tab.code, token: tab.others[2].playerId });
    assert.equal(resumed.ok, false);
    assert.match(resumed.error, /no longer/i);
  } finally {
    await env.close();
  }
});

test('the last player wins when everyone else walks out mid-game (winner keeps the result screen)', async () => {
  const env = await boot();
  try {
    const tab = await seatedTable(env);
    await tab.host.emit('room:start', {});
    await waitFor(() => tab.host.last() && tab.host.last().phase === 'playing', { label: 'deal' });
    const ctx = ctxOf(env, tab.code);
    const hostId = idOfClient(env, tab, tab.host);
    // Knock out the two guests who are staying, then the third guest walks out.
    const leaver = tab.others[2];
    const leaverId = idOfClient(env, tab, leaver);
    for (const p of ctx.game.players) {
      if (p.id !== hostId && p.id !== leaverId) {
        p.eliminated = true;
        p.hand = [];
      }
    }
    const res = await leaver.emit('game:leave', {});
    assert.equal(res.forfeited, true);
    const over = await waitFor(() => tab.host.last().phase === 'ended' && tab.host.last(), { label: 'ended for host' });
    assert.equal(over.winnerId, hostId);
    assert.equal(over.players.filter((p) => !p.eliminated && !p.left).length, 1);
    assert.equal(tab.host.events.some((e) => e.name === 'room:closed'), false, 'winner must not be kicked out');
    assert.ok(env.server.rooms.has(tab.code));
  } finally {
    await env.close();
  }
});

test('refresh and reconnect: a token resumes the same seat; a second tab hijacks it', async () => {
  const env = await boot();
  try {
    const tab = await seatedTable(env);
    await tab.host.emit('room:start', {});
    const bram = tab.others[0];
    await waitFor(() => bram.last() && bram.last().phase === 'playing' && tab.host.last().phase === 'playing', { label: 'deal' });
    const bramId = idOfClient(env, tab, bram);
    const handBefore = bram.last().players.find((p) => p.id === bramId).hand;

    // Simulate a dropped connection / page refresh.
    bram.socket.disconnect();
    await waitFor(() => tab.host.last().players.find((p) => p.id === bramId).connected === false, { label: 'offline flag' });
    assert.equal(ctxOf(env, tab.code).game.phase, 'playing', 'a dropped tab does not forfeit');
    const bramServer = ctxOf(env, tab.code).game.players.find((p) => p.id === bramId);
    assert.equal(bramServer.eliminated, false);
    assert.equal(bramServer.revolver.length, 6, 'a dropped tab loses no chambers');

    const again = await env.connect();
    const resumed = await again.emit('room:resume', { code: tab.code, token: bram.playerId });
    assert.equal(resumed.ok, true);
    const st = await waitFor(() => again.last() && again.last().phase === 'playing' && again.last(), { label: 'resumed state' });
    assert.equal(st.youId, bramId);
    assert.deepEqual(st.players.find((p) => p.id === bramId).hand, handBefore, 'same hand after resuming');
    await waitFor(() => tab.host.last().players.find((p) => p.id === bramId).connected === true, { label: 'online flag' });

    // Opening the same seat in a second window replaces the first.
    const second = await env.connect();
    assert.equal((await second.emit('room:resume', { code: tab.code, token: bram.playerId })).ok, true);
    await waitFor(() => again.events.some((e) => e.name === 'session:replaced'), { label: 'session:replaced' });
    // The replaced socket is no longer seated: actions fail, while the new one works.
    assert.equal((await again.emit('emote', { emote: '😏' })).ok, true);
    const replacedTry = await again.emit('room:start', {});
    assert.equal(replacedTry.ok, false);
    const st2 = await waitFor(() => second.last() && second.last().phase === 'playing' && second.last(), { label: 'second tab state' });
    assert.equal(st2.youId, bramId);

    // A bogus token is rejected.
    const stranger = await env.connect();
    assert.equal((await stranger.emit('room:resume', { code: tab.code, token: 'not-a-real-token' })).ok, false);
  } finally {
    await env.close();
  }
});

test('turn timer: a timeout auto-plays one random card; two in a row means AFK and elimination', async () => {
  const env = await boot({ turnMs: 320, revealMs: 150 });
  try {
    const tab = await seatedTable(env);
    await tab.host.emit('room:start', {});
    await waitFor(() => tab.host.last() && tab.host.last().phase === 'playing', { label: 'deal' });
    const ctx = ctxOf(env, tab.code);
    const firstId = ctx.game.currentPlayerId;

    // Nobody acts. The current player times out: 1 random card is played automatically.
    const afterTimeout = await waitFor(() => {
      const st = tab.host.last();
      return st.lastPlay && st.lastPlay.playerId === firstId ? st : null;
    }, { timeout: 4000, label: 'auto play' });
    assert.equal(afterTimeout.lastPlay.count, 1);
    const first = afterTimeout.players.find((p) => p.id === firstId);
    assert.equal(first.cardCount, 4);
    assert.equal(first.timeoutStreak, 1);
    assert.equal(first.afk, false);
    const firstIdx = ctx.game.players.findIndex((p) => p.id === firstId);
    assert.equal(afterTimeout.currentPlayerId, ctx.game.players[(firstIdx + 1) % 4].id);

    // Everyone lets the clock run out. Track when the first player hits their second consecutive timeout.
    const afkState = await waitFor(() => {
      const st = tab.host.last();
      return st.players.find((p) => p.id === firstId).afk ? st : null;
    }, { timeout: 12000, interval: 20, label: 'AFK' });
    const ghost = afkState.players.find((p) => p.id === firstId);
    assert.equal(ghost.eliminated, true);
    assert.equal(ghost.afk, true);
    assert.equal(ghost.cardCount, 0);
    assert.equal(ghost.timeoutStreak, 0);
    assert.equal(ghost.left, false, 'AFK is not the same as leaving');
    assert.ok(afkState.log.some((l) => l.kind === 'afk' && /AFK/.test(l.text)));
    assert.equal(ctx.game.phase, 'playing', 'the table plays on');
    assert.notEqual(ctx.game.currentPlayerId, firstId);
  } finally {
    await env.close();
  }
});

test('emotes are broadcast to the whole table and validated', async () => {
  const env = await boot();
  try {
    const tab = await seatedTable(env);
    await tab.host.emit('room:start', {});
    await waitFor(() => tab.host.last() && tab.host.last().phase === 'playing', { label: 'deal' });
    const sender = tab.others[1];
    const senderId = idOfClient(env, tab, sender);
    sender.socket.emit('emote', { emote: '😏' });
    await waitFor(() => tab.host.events.some((e) => e.name === 'emote'), { label: 'emote at host' });
    const got = tab.host.events.find((e) => e.name === 'emote');
    assert.deepEqual(got.payload, { playerId: senderId, emote: '😏' });
    assert.ok(tab.others[0].events.some((e) => e.name === 'emote' && e.payload.playerId === senderId));

    // Unknown emotes are ignored.
    tab.host.events.length = 0;
    sender.socket.emit('emote', { emote: '<script>' });
    await sleep(120);
    assert.equal(tab.host.events.some((e) => e.name === 'emote'), false);
  } finally {
    await env.close();
  }
});

// ------------------------------------------------------------- quick match

/** Wait until a client has received match:found and its first game state. */
async function matched(c) {
  await waitFor(() => c.events.some((e) => e.name === 'match:found'), { timeout: 4000, label: 'match:found' });
  const found = c.events.find((e) => e.name === 'match:found').payload;
  await waitFor(() => c.last() && c.last().phase === 'playing', { timeout: 4000, label: 'first deal' });
  return { found, state: c.last() };
}

test('quick match: four strangers are seated at one table and dealt in immediately', async () => {
  const env = await boot({ quickFillMs: 5000 });
  try {
    // Two of them even share a name and an avatar; the table sorts that out.
    const profiles = [
      { name: 'Sam', avatar: 'fox' },
      { name: 'Sam', avatar: 'fox' },
      { name: 'Rook', avatar: 'owl' },
      { name: 'Juno', avatar: 'cat' },
    ];
    const clients = [];
    for (const p of profiles) {
      const c = await env.connect();
      clients.push(c);
      c.socket.emit('match:quick', p);
    }
    const results = [];
    for (const c of clients) results.push(await matched(c));

    const codes = new Set(results.map((r) => r.found.code));
    assert.equal(codes.size, 1, 'all four land at the same table');
    const tokens = new Set(results.map((r) => r.found.token));
    assert.equal(tokens.size, 4, 'each player gets their own seat token');
    for (const r of results) assert.equal(r.found.quick, true);

    const states = results.map((r) => r.state);
    for (const st of states) {
      assert.equal(st.players.length, 4);
      assert.ok(st.players.every((p) => !p.isBot), 'four humans means no bots');
      assert.equal(st.roundNumber, 1);
      assert.equal(st.target !== null, true);
      const me = st.players.find((p) => p.id === st.youId);
      assert.equal(me.hand.length, 5);
      for (const o of st.players) if (o.id !== st.youId) assert.equal(o.hand, undefined);
    }
    const roster = states[0].players.map((p) => p.id).join('|');
    for (const st of states) assert.equal(st.players.map((p) => p.id).join('|'), roster, 'same seating order for everyone');
    assert.equal(new Set(states[0].players.map((p) => p.name)).size, 4, 'duplicate names are made unique');
    assert.equal(new Set(states[0].players.map((p) => p.avatar)).size, 4, 'duplicate avatars are made unique');
    assert.equal(states.filter((st) => st.youAreHost).length, 1, 'exactly one host');
    assert.equal(env.server.queue.length, 0, 'queue is empty once the table starts');
    assert.equal(env.server.rooms.size, 1);

    // The table plays like any other: the current player can act.
    const ctx = ctxOf(env, results[0].found.code);
    const actor = states.find((st) => st.currentPlayerId === st.youId);
    const actorClient = clients[states.indexOf(actor)];
    const played = await actorClient.emit('game:play', { indices: [0] });
    assert.equal(played.ok, true);
  } finally {
    await env.close();
  }
});

test('quick match: a lone player waits, sees the queue update, then bots fill the empty chairs', async () => {
  const env = await boot({ quickFillMs: 300 });
  try {
    const solo = await env.connect();
    solo.socket.emit('match:quick', { name: 'Dusty', avatar: 'frog' });

    // First signal: queued, one seat taken, fill window open.
    await waitFor(() => solo.events.some((e) => e.name === 'match:queue'), { label: 'queue update' });
    const q = solo.events.find((e) => e.name === 'match:queue').payload;
    assert.equal(q.waiting, 1);
    assert.equal(q.seats, 4);
    assert.ok(q.fillAt > q.serverNow, 'a fill deadline is published');

    // When nobody else turns up, the table fills with bots and deals itself.
    const { found, state } = await matched(solo);
    assert.equal(found.quick, true);
    assert.equal(state.players.length, 4);
    assert.equal(state.players.filter((p) => !p.isBot).length, 1);
    assert.equal(state.players.filter((p) => p.isBot).length, 3);
    assert.equal(new Set(state.players.map((p) => p.name)).size, 4);
    assert.equal(new Set(state.players.map((p) => p.avatar)).size, 4);
    assert.equal(state.youAreHost, true, 'the human runs the table');
    assert.equal(state.players.find((p) => p.id === state.youId).hand.length, 5);
    // And the bots actually play: the game moves on by itself.
    await waitFor(() => {
      const st = solo.last();
      return st && (st.currentPlayerId === st.youId || (st.lastPlay && st.log.length > 3));
    }, { timeout: 6000, label: 'bot activity' });
  } finally {
    await env.close();
  }
});

test('quick match: waiting humans are grouped; cancelling or disconnecting leaves the queue', async () => {
  const env = await boot({ quickFillMs: 5000 });
  try {
    const a = await env.connect();
    const b = await env.connect();
    const c = await env.connect();
    const d = await env.connect();
    const e = await env.connect();
    for (const [cl, name, avatar] of [[a, 'Ada', 'bear'], [b, 'Bram', 'fox'], [c, 'Cleo', 'frog'], [d, 'Dmitri', 'panda'], [e, 'Eve', 'owl']]) {
      const res = await cl.emit('match:quick', { name, avatar });
      assert.equal(res.ok, true);
      assert.equal(res.queued, true);
    }
    // Five clicked at once: the first four are dealt in, the fifth keeps waiting.
    for (const cl of [a, b, c, d]) await matched(cl);
    await waitFor(() => env.server.queue.length === 1, { label: 'one left waiting' });
    assert.equal(e.events.some((ev) => ev.name === 'match:found'), false);
    const code = a.events.find((ev) => ev.name === 'match:found').payload.code;
    const ctx = ctxOf(env, code);
    assert.equal(ctx.game.players.filter((p) => !p.isBot).length, 4);

    // The fifth changes their mind: cancelled, nothing happens to them.
    assert.equal((await e.emit('match:cancel', {})).ok, true);
    assert.equal(env.server.queue.length, 0);
    await sleep(120);
    assert.equal(e.events.some((ev) => ev.name === 'match:found'), false);
    assert.equal(e.last(), null);

    // A queued player who closes the tab is removed after a moment.
    const f = await env.connect();
    await f.emit('match:quick', { name: 'Fay', avatar: 'hare' });
    assert.equal(env.server.queue.length, 1);
    f.socket.disconnect();
    await waitFor(() => env.server.queue.length === 0, { label: 'queue cleaned after disconnect' });
    assert.equal(ctx.game.players.filter((p) => !p.isBot).length, 4, 'the running table is untouched');
  } finally {
    await env.close();
  }
});

test('quick match: a second wave of humans reuses the queue after the first table is full', async () => {
  const env = await boot({ quickFillMs: 400 });
  try {
    // Three humans queue; a fourth arrives before the deadline: all four play together, no bots.
    const clients = [];
    for (const [name, avatar] of [['Ada', 'bear'], ['Bram', 'fox'], ['Cleo', 'frog']]) {
      const c = await env.connect();
      clients.push(c);
      c.socket.emit('match:quick', { name, avatar });
    }
    await waitFor(() => env.server.queue.length === 3, { label: 'three waiting' });
    const last = await env.connect();
    clients.push(last);
    last.socket.emit('match:quick', { name: 'Dmitri', avatar: 'panda' });

    const results = [];
    for (const c of clients) results.push(await matched(c));
    assert.equal(new Set(results.map((r) => r.found.code)).size, 1);
    assert.ok(results[0].state.players.every((p) => !p.isBot), 'no bots when four humans showed up in time');
    assert.equal(env.server.rooms.size, 1);
  } finally {
    await env.close();
  }
});

test('walking out of the lobby frees the chair and passes the host badge along', async () => {
  const env = await boot();
  try {
    const host = await env.connect();
    const { code, token } = await host.emit('room:create', { name: 'Ada', avatar: 'bear' });
    const guest = await env.connect();
    const joined = await guest.emit('room:join', { code, name: 'Bram', avatar: 'fox' });
    assert.equal(joined.ok, true);
    assert.equal(host.last().youAreHost, true);
    assert.equal(guest.last().youAreHost, false);

    // Duplicate names are refused politely.
    const twin = await env.connect();
    const dup = await twin.emit('room:join', { code, name: 'bram', avatar: 'owl' });
    assert.equal(dup.ok, false);
    assert.match(dup.error, /already goes by that name/i);

    assert.equal((await guest.emit('game:leave', {})).ok, true);
    await waitFor(() => host.last().players.length === 1, { label: 'chair freed' });

    // The host leaves too: nobody is left, so the room closes.
    await host.emit('game:leave', {});
    await waitFor(() => !env.server.rooms.has(code), { label: 'room deleted' });
  } finally {
    await env.close();
  }
});
