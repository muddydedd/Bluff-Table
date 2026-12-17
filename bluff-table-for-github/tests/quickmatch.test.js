/**
 * Quick match ("play with strangers") under load: real Socket.IO clients over a
 * real port. Strangers who click at the same time are grouped four at a time;
 * anyone left over after the fill window gets bots in the empty chairs, so no
 * one is ever stranded in the waiting room.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { io: ioClient } = require('socket.io-client');
const { createBluffServer } = require('../server');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function boot(options = {}) {
  const server = createBluffServer({ turnMs: 30000, revealMs: 4000, quickFillMs: 500, ...options });
  const port = await server.start(0, '127.0.0.1');
  const url = `http://127.0.0.1:${port}`;
  const clients = [];

  async function connect() {
    const socket = ioClient(url, { transports: ['websocket'], forceNew: true, reconnection: false });
    const client = { socket, states: [], found: [], events: [] };
    socket.on('state', (s) => client.states.push(s));
    socket.on('match:found', (p) => client.found.push(p));
    socket.on('match:queue', (p) => client.events.push({ name: 'match:queue', payload: p }));
    socket.on('room:closed', (p) => client.events.push({ name: 'room:closed', payload: p }));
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

async function waitFor(fn, { timeout = 6000, interval = 25, label = 'condition' } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const v = fn();
    if (v) return v;
    await sleep(interval);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

const NAMES = ['Ada', 'Bram', 'Cleo', 'Dmitri', 'Edie', 'Fitz', 'Gus', 'Hattie', 'Ivo', 'Juno'];
const AVATARS = ['bear', 'fox', 'frog', 'panda', 'lion', 'owl', 'hare', 'cat'];

async function stranger(env, i, name = NAMES[i % NAMES.length]) {
  const c = await env.connect();
  c.name = name;
  const res = await c.emit('match:quick', { name, avatar: AVATARS[i % AVATARS.length] });
  assert.equal(res.ok, true, 'quick match accepted');
  return c;
}

test('nine strangers at once: the first eight are dealt into two tables, the ninth gets bots after the fill window', async () => {
  const env = await boot({ quickFillMs: 600 });
  try {
    const people = [];
    for (let i = 0; i < 9; i += 1) people.push(await stranger(env, i));

    // The first eight are matched immediately, four at a time.
    await waitFor(() => people.slice(0, 8).every((c) => c.found.length === 1), { label: 'first eight matched' });
    const codes = people.slice(0, 8).map((c) => c.found[0].code);
    const tableA = codes.slice(0, 4);
    const tableB = codes.slice(4, 8);
    assert.equal(new Set(tableA).size, 1, 'first four share one table');
    assert.equal(new Set(tableB).size, 1, 'next four share a second table');
    assert.notEqual(tableA[0], tableB[0], 'the two tables are separate rooms');
    for (const c of people.slice(0, 8)) {
      assert.equal(c.found[0].quick, true);
      assert.equal(typeof c.found[0].token, 'string');
    }

    // The ninth is still waiting for a human table while the others are playing.
    assert.equal(people[8].found.length, 0);
    const waiting = env.server.queue.length;
    assert.equal(waiting, 1, 'exactly one stranger is still queued');

    // After the fill window the ninth is dealt in with three bots.
    await waitFor(() => people[8].found.length === 1, { label: 'ninth matched with bots' });
    const ninth = people[8];
    const state = await waitFor(() => {
      const s = ninth.last();
      return s && s.phase === 'playing' && s.code === ninth.found[0].code ? s : null;
    }, { label: 'ninth dealt' });
    const code = ninth.found[0].code;
    assert.notEqual(code, tableA[0]);
    assert.notEqual(code, tableB[0]);
    assert.equal(state.players.length, 4);
    const humans = state.players.filter((p) => !p.isBot);
    const bots = state.players.filter((p) => p.isBot);
    assert.equal(humans.length, 1);
    assert.equal(bots.length, 3);
    assert.equal(humans[0].hand.length, 5);
    assert.equal(state.roundNumber, 1);
    assert.ok(['King', 'Queen', 'Ace'].includes(state.target));
    assert.equal(state.youAreHost, true, 'the one human hosts the bot-filled table');
    assert.equal(env.server.queue.length, 0, 'queue drains');
    // Nobody sees a revolver order or another player's hand.
    for (const p of state.players) {
      assert.equal('revolver' in p, false);
      if (p.id !== state.youId) assert.equal(p.hand, undefined);
    }
    // Bots start playing on their own once the human has taken a turn — the table is alive.
    assert.ok(['playing', 'reveal'].includes(env.server.rooms.get(code).game.phase));
  } finally {
    await env.close();
  }
});

test('a stranger who gives up in the queue frees the chair; the rest still get a table', async () => {
  const env = await boot({ quickFillMs: 500 });
  try {
    const a = await stranger(env, 0, 'Ada');
    const b = await stranger(env, 1, 'Bram');
    const c = await stranger(env, 2, 'Cleo');
    assert.equal(env.server.queue.length, 3);

    // Cleo closes the tab before anyone else turns up.
    c.socket.disconnect();
    await waitFor(() => env.server.queue.length === 2, { label: 'queue drops the leaver' });

    await waitFor(() => a.found.length === 1 && b.found.length === 1, { label: 'remaining two dealt' });
    assert.equal(a.found[0].code, b.found[0].code);
    const state = await waitFor(() => {
      const s = a.last();
      return s && s.phase === 'playing' && s.code === a.found[0].code ? s : null;
    }, { label: 'table dealt' });
    assert.equal(state.players.length, 4);
    assert.equal(state.players.filter((p) => !p.isBot).length, 2, 'two humans');
    assert.equal(state.players.filter((p) => p.isBot).length, 2, 'two bots filled the empty chairs');
    assert.deepEqual(state.players.filter((p) => !p.isBot).map((p) => p.name).sort(), ['Ada', 'Bram']);
    assert.equal(c.found.length, 0, 'the leaver was never seated elsewhere');
  } finally {
    await env.close();
  }
});

test('strangers with the same name get distinct labels at one table', async () => {
  const env = await boot({ quickFillMs: 5000 });
  try {
    const people = [];
    for (let i = 0; i < 4; i += 1) people.push(await stranger(env, i, 'Dusty'));
    await waitFor(() => people.every((c) => c.found.length === 1), { label: 'four matched' });
    const state = await waitFor(() => {
      const s = people[0].last();
      return s && s.phase === 'playing' ? s : null;
    }, { label: 'dealt' });
    const names = state.players.map((p) => p.name);
    assert.equal(new Set(names.map((n) => n.toLowerCase())).size, 4, `unique names, got ${names.join(', ')}`);
    assert.equal(state.players.filter((p) => p.isBot).length, 0, 'four humans need no bots');
    assert.ok(names.every((n) => n.startsWith('Dusty')));
    assert.equal(new Set(state.players.map((p) => p.avatar)).size, 4, 'unique avatars');
    // Each human sees themselves in their own seat with five cards.
    for (const c of people) {
      const st = await waitFor(() => {
        const s = c.last();
        return s && s.code === c.found[0].code ? s : null;
      }, { label: 'each client state' });
      assert.equal(st.players.find((p) => p.id === st.youId).hand.length, 5);
    }
  } finally {
    await env.close();
  }
});
