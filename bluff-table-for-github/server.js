'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const express = require('express');
const { Server } = require('socket.io');
const Game = require('./game');
const Bots = require('./bots');

const AVATARS = ['bear', 'fox', 'frog', 'panda', 'lion', 'owl', 'hare', 'cat'];
const BOT_NAMES = ['Bram', 'Sly', 'Toadie', 'Duchess', 'Gus', 'Moxie', 'Reginald', 'Nell'];
const BOT_AVATARS = ['bear', 'cat', 'frog', 'owl', 'fox', 'hare', 'panda', 'lion'];
const EMOTES = ['😏', '😱', '😂', '🤔'];
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const DROP_GRACE_MS = 60_000;
const LOBBY_GRACE_MS = 60_000;
const EMPTY_CLEANUP_MS = 90_000;
const CHANNEL = (code) => `room:${code}`;
// Canonical address written into public/index.html, robots.txt and sitemap.xml.
// Those files ship with this default, and the server rewrites it to the address
// the request actually arrived on (or PUBLIC_URL when set), so the SEO tags stay
// correct if the game moves to another onrender subdomain or a custom domain.
const DEFAULT_ORIGIN = 'https://bluff-table.onrender.com';

function cleanName(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);
}

function cleanCode(raw) {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}

function createBluffServer(options = {}) {
  const config = {
    turnMs: Number(options.turnMs) || Number(process.env.BLUFF_TURN_MS) || Game.TURN_MS,
    revealMs: Number(options.revealMs) || Number(process.env.BLUFF_REVEAL_MS) || Game.REVEAL_MS,
    // Quick match ("play with strangers"): how long the seats stay open for more
    // humans before bots fill the empty chairs and the cards are dealt.
    quickFillMs: Number(options.quickFillMs) || Number(process.env.BLUFF_QUICK_FILL_MS) || 12_000,
    // Public origin forced into canonical / Open Graph / sitemap URLs. Blank means
    // "use the host the visitor asked for", which is right behind Render's proxy.
    publicOrigin: String(options.publicOrigin || process.env.PUBLIC_URL || '').trim().replace(/\/+$/, ''),
  };

  const app = express();
  app.set('trust proxy', 1);
  const httpServer = http.createServer(app);
  const io = new Server(httpServer, { serveClient: true });
  const rooms = new Map();
  // Quick-match waiting room: [{ socketId, name, avatar, joinedAt, fillAt }].
  const queue = [];
  let queueTimer = null;
  let queueFillAt = null;

  app.disable('x-powered-by');
  app.get('/healthz', (_req, res) => res.json({ ok: true, rooms: rooms.size, waiting: queue.length }));

  // ---- page + crawler files, with the canonical origin matching the live address
  const publicDir = path.join(__dirname, 'public');
  const seoPages = {
    index: fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8'),
    robots: fs.readFileSync(path.join(publicDir, 'robots.txt'), 'utf8'),
    sitemap: fs.readFileSync(path.join(publicDir, 'sitemap.xml'), 'utf8'),
  };
  function originFor(req) {
    if (config.publicOrigin) return config.publicOrigin;
    const host = String(req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
    if (!/^[a-z0-9.\-]+(:\d+)?$/i.test(host)) return DEFAULT_ORIGIN;
    const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
    const proto = String(req.get('x-forwarded-proto') || '').split(',')[0].trim() || (local ? 'http' : (req.protocol || 'https'));
    return `${proto === 'http' ? 'http' : 'https'}://${host}`;
  }
  function sendSeo(res, req, type, template) {
    const origin = originFor(req);
    res.type(type).set('Cache-Control', 'no-cache');
    res.send(origin === DEFAULT_ORIGIN ? template : template.split(DEFAULT_ORIGIN).join(origin));
  }
  app.get(['/', '/index.html'], (req, res) => sendSeo(res, req, 'html', seoPages.index));
  app.get('/robots.txt', (req, res) => sendSeo(res, req, 'text/plain', seoPages.robots));
  app.get('/sitemap.xml', (req, res) => sendSeo(res, req, 'application/xml', seoPages.sitemap));

  app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules', 'three', 'build')));
  app.use(express.static(publicDir));

  // ------------------------------------------------------------------ helpers

  const newToken = () => crypto.randomBytes(18).toString('hex');

  function generateCode() {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      let code = '';
      for (let i = 0; i < 4; i += 1) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
      if (!rooms.has(code)) return code;
    }
    throw new Error('Could not allocate a room code.');
  }

  function createRoomRecord(code) {
    return {
      code,
      game: Game.createRoom(code),
      tokens: new Map(),
      sockets: new Map(),
      turnTimer: null,
      revealTimer: null,
      botTimer: null,
      cleanupTimer: null,
    };
  }

  function getRoom(code) {
    return rooms.get(cleanCode(code)) || null;
  }

  function socketFor(room, playerId) {
    const sid = room.sockets.get(playerId);
    return (sid && io.sockets.sockets.get(sid)) || null;
  }

  function isHost(room, playerId) {
    return !!room.game.hostId && room.game.hostId === playerId;
  }

  function connectedHumanCount(room) {
    return room.game.players.filter((p) => !p.isBot && !p.left && p.connected).length;
  }

  function ensureHost(room) {
    const g = room.game;
    const humans = g.players.filter((p) => !p.isBot && !p.left);
    const current = humans.find((p) => p.id === g.hostId) || null;
    if (current && current.connected) return;
    const connected = humans.find((p) => p.connected);
    const next = connected || current || humans[0] || null;
    g.hostId = next ? next.id : null;
    for (const p of g.players) if (!p.isBot) p.isHost = p.id === g.hostId;
  }

  function broadcast(room) {
    const g = room.game;
    for (const p of g.players) {
      if (p.isBot) continue;
      const sock = socketFor(room, p.id);
      if (!sock) continue;
      sock.emit('state', Game.getStateFor(g, p.id, {
        youAreHost: g.hostId === p.id,
        turnMs: config.turnMs,
        revealMs: config.revealMs,
      }));
    }
  }

  function scheduleCleanupIfOrphaned(room) {
    if (connectedHumanCount(room) > 0) return;
    if (room.cleanupTimer) return;
    room.cleanupTimer = setTimeout(() => {
      room.cleanupTimer = null;
      const current = rooms.get(room.code);
      if (!current) return;
      if (connectedHumanCount(current) === 0) {
        const phase = current.game.phase;
        const humanSeated = current.game.players.some((p) => !p.isBot && !p.left);
        if (phase === 'lobby' || phase === 'ended' || !humanSeated) deleteRoom(current);
      }
    }, EMPTY_CLEANUP_MS);
    if (room.cleanupTimer.unref) room.cleanupTimer.unref();
  }

  function deleteRoom(room) {
    clearTimeout(room.turnTimer);
    clearTimeout(room.revealTimer);
    clearTimeout(room.botTimer);
    clearTimeout(room.cleanupTimer);
    for (const p of room.game.players) {
      if (p._dropTimer) clearTimeout(p._dropTimer);
    }
    io.to(CHANNEL(room.code)).emit('room:closed');
    rooms.delete(room.code);
  }

  // ------------------------------------------------------------------- timers

  function armTimers(room, prev = {}) {
    const g = room.game;
    clearTimeout(room.turnTimer);
    clearTimeout(room.revealTimer);
    clearTimeout(room.botTimer);
    room.turnTimer = null;
    room.revealTimer = null;
    room.botTimer = null;

    if (g.phase === 'playing' && g.currentPlayerId) {
      const pid = g.currentPlayerId;
      const keepClock = prev.phase === 'playing'
        && prev.currentPlayerId === pid
        && g.turnDeadline
        && g.turnDeadline > Date.now() + 500;
      if (!keepClock) {
        g.turnStartedAt = Date.now();
        g.turnDeadline = Date.now() + config.turnMs;
      }
      room.turnTimer = setTimeout(() => onTurnTimeout(room, pid), Math.max(0, g.turnDeadline - Date.now()));
      const p = Game.playerById(g, pid);
      if (p && p.isBot) {
        // Bots act quickly; the regular turn timer stays armed as a safety net.
        const maxDelay = Math.max(120, Math.min(2400, config.turnMs - 1200));
        const minDelay = Math.min(900, maxDelay);
        const delay = minDelay + Math.random() * (maxDelay - minDelay);
        room.botTimer = setTimeout(() => onBotTurn(room, pid), delay);
      }
      return;
    }

    if (g.phase === 'reveal') {
      const at = (g.reveal && g.reveal.at) || Date.now();
      const wait = Math.max(120, config.revealMs - (Date.now() - at));
      room.revealTimer = setTimeout(() => {
        room.revealTimer = null;
        const current = rooms.get(room.code);
        if (!current || current.game.phase !== 'reveal') return;
        Game.beginNextRound(current.game);
        afterChange(current, { phase: 'reveal' });
      }, wait);
    }
  }

  function afterChange(room, prev = {}) {
    if (!rooms.has(room.code)) return;
    room.game.updatedAt = Date.now();
    armTimers(room, prev);
    if (room.game.phase === 'ended' || room.game.phase === 'lobby') scheduleCleanupIfOrphaned(room);
    broadcast(room);
  }

  function snapshotClock(room) {
    return { phase: room.game.phase, currentPlayerId: room.game.currentPlayerId };
  }

  function onTurnTimeout(room, playerId) {
    room.turnTimer = null;
    if (!rooms.has(room.code)) return;
    const g = room.game;
    if (g.phase !== 'playing' || g.currentPlayerId !== playerId) return;
    const prev = snapshotClock(room);
    try {
      Game.handleTimeout(g, playerId);
    } catch (err) {
      console.error('[bluff-table] timeout handling failed:', err);
    }
    afterChange(room, prev);
  }

  function onBotTurn(room, playerId) {
    room.botTimer = null;
    if (!rooms.has(room.code)) return;
    const g = room.game;
    if (g.phase !== 'playing' || g.currentPlayerId !== playerId) return;
    const me = Game.playerById(g, playerId);
    if (!me || !me.isBot) return;
    const prev = snapshotClock(room);
    try {
      const action = Bots.chooseAction(g, playerId);
      if (action.type === 'call' && g.lastPlay) {
        Game.callBluff(g, playerId);
      } else {
        Game.playCards(g, playerId, action.indices);
      }
    } catch (err) {
      // Never let a bot bug freeze the table: fall back to the forced timer action.
      try {
        Game.handleTimeout(g, playerId);
      } catch (inner) {
        console.error('[bluff-table] bot fallback failed:', inner);
      }
    }
    afterChange(room, prev);
  }

  // ---------------------------------------------------------------- seating

  function detachSocket(room, playerId, notify) {
    const sock = socketFor(room, playerId);
    room.sockets.delete(playerId);
    if (sock) {
      if (notify) sock.emit('room:left');
      sock.leave(CHANNEL(room.code));
      sock.data = {};
    }
  }

  function attachSocket(socket, room, playerId, token) {
    const existing = socketFor(room, playerId);
    if (existing && existing.id !== socket.id) {
      // Same seat opened in another tab/window: the newest connection wins.
      room.sockets.delete(playerId);
      existing.emit('session:replaced');
      existing.leave(CHANNEL(room.code));
      existing.data = {};
    }
    const p = Game.playerById(room.game, playerId);
    if (p) {
      if (p._dropTimer) {
        clearTimeout(p._dropTimer);
        p._dropTimer = null;
      }
      p.connected = true;
    }
    room.sockets.set(playerId, socket.id);
    socket.join(CHANNEL(room.code));
    socket.data = { code: room.code, playerId, token };
  }

  function seatHuman(room, socket, { name, avatar }, token) {
    const g = room.game;
    const id = crypto.randomUUID();
    const p = Game.createPlayer({ id, name, avatar, isBot: false, isHost: !g.hostId });
    if (!g.hostId) g.hostId = id;
    g.players.push(p);
    room.tokens.set(id, token);
    attachSocket(socket, room, id, token);
    return p;
  }

  /**
   * Remove a player from the table. In lobby/ended they are simply unseated;
   * mid-game the engine eliminates them and continues the match.
   */
  function leaveSeat(room, playerId, { notify = true } = {}) {
    if (!rooms.has(room.code)) return;
    const g = room.game;
    const player = Game.playerById(g, playerId);
    if (!player || player.isBot) return;
    const prev = snapshotClock(room);
    const res = Game.leaveGame(g, playerId);
    detachSocket(room, playerId, notify);
    room.tokens.delete(playerId);
    if (player._dropTimer) {
      clearTimeout(player._dropTimer);
      player._dropTimer = null;
    }

    if (g.phase === 'lobby' || g.phase === 'ended') {
      // Unseat entirely so the chair opens up (or drops out of the standings).
      g.players = g.players.filter((p) => p.id !== playerId);
    }

    // Keep the room alive while any human still holds a seat (a just-ended game
    // stays open so the winner sees the result screen and can rematch).
    const humansStillSeated = g.players.some((p) => !p.isBot && !p.left);
    ensureHost(room);
    if (!humansStillSeated) {
      deleteRoom(room);
      return;
    }
    afterChange(room, prev);
  }

  function seatOf(socket) {
    const d = socket.data;
    if (!d || !d.code || !d.playerId) return null;
    const room = rooms.get(d.code);
    if (!room) return null;
    const player = Game.playerById(room.game, d.playerId);
    if (!player || player.isBot) return null;
    return { room, player };
  }

  /** Wrap a socket handler with seat resolution and consistent error replies. */
  function guarded(socket, ack, fn) {
    const reply = (payload) => { if (typeof ack === 'function') ack(payload); };
    const seat = seatOf(socket);
    if (!seat) {
      reply({ ok: false, error: 'You are not seated at a table. Return to the entrance and take a seat.' });
      return;
    }
    try {
      const result = fn(seat.room, seat.player, seat.room.game);
      reply({ ok: true, ...(result || {}) });
    } catch (err) {
      if (err instanceof Game.GameError) reply({ ok: false, error: err.message, code: err.code });
      else {
        console.error('[bluff-table] action failed:', err);
        reply({ ok: false, error: 'Something went wrong at the table. Try again.' });
      }
    }
  }

  function leaveCurrentSeat(socket) {
    const seat = seatOf(socket);
    if (!seat) return;
    leaveSeat(seat.room, seat.player.id, { notify: false });
  }

  // ------------------------------------------------------------ quick match
  // "Play with strangers": everyone who asks is put in one waiting room. The
  // first four humans are dealt in immediately; if fewer than four have turned
  // up when the short fill window ends, bots take the empty chairs so a game
  // always starts.

  function queueSnapshot() {
    return {
      waiting: queue.length,
      seats: Game.MAX_PLAYERS,
      fillMs: config.quickFillMs,
      fillAt: queueFillAt,
      serverNow: Date.now(),
    };
  }

  function sendQueueState() {
    if (queue.length === 0) return;
    const snap = queueSnapshot();
    for (const entry of queue) {
      const sock = io.sockets.sockets.get(entry.socketId);
      if (sock) sock.emit('match:queue', snap);
    }
  }

  function removeFromQueue(socketId) {
    const i = queue.findIndex((e) => e.socketId === socketId);
    if (i < 0) return false;
    queue.splice(i, 1);
    return true;
  }

  function clearQueueTimer() {
    if (queueTimer) clearTimeout(queueTimer);
    queueTimer = null;
    queueFillAt = null;
  }

  /** Keep a fill timer armed for the earliest moment a waiting seat may be bot-filled. */
  function armQueueTimer() {
    clearQueueTimer();
    if (queue.length === 0 || queue.length >= Game.MAX_PLAYERS) return;
    const earliest = Math.min(...queue.map((e) => e.fillAt));
    queueFillAt = earliest;
    queueTimer = setTimeout(() => {
      queueTimer = null;
      queueFillAt = null;
      if (queue.length === 0) return;
      const batch = queue.splice(0, Game.MAX_PLAYERS);
      startQuickMatch(batch);
      sendQueueState();
      if (queue.length > 0) armQueueTimer();
    }, Math.max(0, earliest - Date.now()));
    if (queueTimer.unref) queueTimer.unref();
  }

  /** Build a private-seat room for a batch of queued humans and deal at once. */
  function startQuickMatch(entries) {
    const live = entries.filter((e) => {
      const sock = io.sockets.sockets.get(e.socketId);
      return sock && sock.connected;
    });
    if (live.length === 0) return;

    const code = generateCode();
    const room = createRoomRecord(code);
    room.quick = true;
    rooms.set(code, room);
    const g = room.game;
    const usedNames = new Set();
    const usedAvatars = new Set();

    for (const e of live) {
      const sock = io.sockets.sockets.get(e.socketId);
      leaveCurrentSeat(sock);
      let name = cleanName(e.name) || 'Stranger';
      if (usedNames.has(name.toLowerCase())) {
        const base = name.slice(0, 11);
        let n = 2;
        while (usedNames.has(`${base} ${n}`.toLowerCase())) n += 1;
        name = `${base} ${n}`;
      }
      usedNames.add(name.toLowerCase());
      let avatar = AVATARS.includes(e.avatar) ? e.avatar : AVATARS[0];
      if (usedAvatars.has(avatar)) avatar = AVATARS.find((a) => !usedAvatars.has(a)) || avatar;
      usedAvatars.add(avatar);
      const token = newToken();
      seatHuman(room, sock, { name, avatar }, token);
      sock.emit('match:found', { code, token, quick: true });
    }

    ensureHost(room);
    const humans = g.players.length;
    while (g.players.length < Game.MAX_PLAYERS) {
      const freeNames = BOT_NAMES.filter((n) => !usedNames.has(n.toLowerCase()));
      const freeAvatars = BOT_AVATARS.filter((a) => !usedAvatars.has(a));
      const name = freeNames[0] || `Regular ${g.players.length + 1}`;
      const avatar = freeAvatars[0] || AVATARS.find((a) => !usedAvatars.has(a)) || AVATARS[0];
      usedNames.add(name.toLowerCase());
      usedAvatars.add(avatar);
      g.players.push(Game.createPlayer({ id: `bot-${crypto.randomUUID()}`, name, avatar, isBot: true }));
    }
    Game.addLog(
      g,
      humans >= 4
        ? 'Four strangers pulled up chairs. Let the lying begin.'
        : `Quick match: ${humans} ${humans === 1 ? 'stranger' : 'strangers'} and ${4 - humans} bot${4 - humans === 1 ? '' : 's'} take the table.`,
      'system',
    );
    Game.startMatch(g);
    afterChange(room, {});
  }

  function handleQueue(socket, payload, ack) {
    const reply = (p) => { if (typeof ack === 'function') ack(p); };
    removeFromQueue(socket.id);
    if (socket.data && socket.data.code) leaveCurrentSeat(socket);
    const now = Date.now();
    queue.push({
      socketId: socket.id,
      name: cleanName(payload && payload.name) || 'Stranger',
      avatar: AVATARS.includes(payload && payload.avatar) ? payload.avatar : AVATARS[0],
      joinedAt: now,
      fillAt: now + config.quickFillMs,
    });
    const started = queue.length >= Game.MAX_PLAYERS;
    if (started) clearQueueTimer();
    else armQueueTimer();
    reply({ ok: true, queued: true, ...queueSnapshot() });
    if (started) {
      const batch = queue.splice(0, Game.MAX_PLAYERS);
      startQuickMatch(batch);
      if (queue.length > 0) armQueueTimer();
    }
    sendQueueState();
  }

  // ---------------------------------------------------------------- sockets

  io.on('connection', (socket) => {
    socket.on('match:quick', (payload, ack) => handleQueue(socket, payload, ack));

    socket.on('match:cancel', (_payload, ack) => {
      if (typeof ack === 'function') ack({ ok: true });
      if (removeFromQueue(socket.id)) {
        armQueueTimer();
        sendQueueState();
      }
    });

    socket.on('room:create', (payload, ack) => {
      const reply = (p) => { if (typeof ack === 'function') ack(p); };
      try {
        if (removeFromQueue(socket.id)) { armQueueTimer(); sendQueueState(); }
        if (socket.data && socket.data.code) leaveCurrentSeat(socket);
        const name = cleanName(payload && payload.name) || 'Stranger';
        const avatar = AVATARS.includes(payload && payload.avatar) ? payload.avatar : AVATARS[0];
        const code = generateCode();
        const room = createRoomRecord(code);
        rooms.set(code, room);
        const token = newToken();
        const player = seatHuman(room, socket, { name, avatar }, token);
        ensureHost(room);
        Game.addLog(room.game, `${player.name} opened the table. Waiting for one to three more players.`, 'system');
        reply({ ok: true, code, token });
        afterChange(room);
      } catch (err) {
        console.error('[bluff-table] create failed:', err);
        reply({ ok: false, error: 'Could not open a table. Try again.' });
      }
    });

    socket.on('room:join', (payload, ack) => {
      const reply = (p) => { if (typeof ack === 'function') ack(p); };
      try {
        if (removeFromQueue(socket.id)) { armQueueTimer(); sendQueueState(); }
        const code = cleanCode(payload && payload.code);
        const room = getRoom(code);
        if (!room) return reply({ ok: false, error: 'No table with that code. Check the letters and try again.' });
        const g = room.game;
        if (g.phase !== 'lobby') {
          return reply({ ok: false, error: g.phase === 'ended' ? 'That game just finished. Ask the host to reopen the table.' : 'That game is already under way — this table seats at most four.' });
        }
        if (g.players.length >= Game.MAX_PLAYERS) return reply({ ok: false, error: 'This table is full.' });
        if (socket.data && socket.data.code) leaveCurrentSeat(socket);
        const name = cleanName(payload && payload.name) || 'Stranger';
        if (g.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
          return reply({ ok: false, error: 'Someone at this table already goes by that name. Pick another.' });
        }
        const wanted = AVATARS.includes(payload && payload.avatar) ? payload.avatar : null;
        const used = new Set(g.players.map((p) => p.avatar));
        const avatar = wanted && !used.has(wanted) ? wanted : (AVATARS.find((a) => !used.has(a)) || wanted || AVATARS[0]);
        const token = newToken();
        const player = seatHuman(room, socket, { name, avatar }, token);
        ensureHost(room);
        Game.addLog(g, `${player.name} pulled up a chair.`, 'system');
        reply({ ok: true, code: room.code, token });
        afterChange(room);
      } catch (err) {
        console.error('[bluff-table] join failed:', err);
        reply({ ok: false, error: 'Could not join that table. Try again.' });
      }
    });

    socket.on('room:resume', (payload, ack) => {
      const reply = (p) => { if (typeof ack === 'function') ack(p); };
      const code = cleanCode(payload && payload.code);
      const token = typeof (payload && payload.token) === 'string' ? payload.token : '';
      const room = getRoom(code);
      if (!room) return reply({ ok: false, error: 'That table has closed.' });
      let playerId = null;
      for (const [id, t] of room.tokens) {
        if (t === token) { playerId = id; break; }
      }
      const player = playerId && Game.playerById(room.game, playerId);
      if (!player || player.left) return reply({ ok: false, error: 'Your seat is no longer at this table.' });
      if (removeFromQueue(socket.id)) { armQueueTimer(); sendQueueState(); }
      attachSocket(socket, room, player.id, token);
      ensureHost(room);
      reply({ ok: true, code: room.code });
      afterChange(room, snapshotClock(room));
    });

    socket.on('room:addBot', (_payload, ack) => guarded(socket, ack, (room, player, g) => {
      if (!isHost(room, player.id)) throw new Game.GameError('Only the host can seat bots.', 'NOT_HOST');
      if (g.phase !== 'lobby') throw new Game.GameError('Bots can only be seated in the lobby.', 'BAD_PHASE');
      if (g.players.length >= Game.MAX_PLAYERS) throw new Game.GameError('All four chairs are taken.', 'FULL');
      const usedNames = new Set(g.players.map((p) => p.name.toLowerCase()));
      const usedAvatars = new Set(g.players.map((p) => p.avatar));
      const name = BOT_NAMES.find((n) => !usedNames.has(n.toLowerCase())) || `Regular ${g.players.length + 1}`;
      const avatar = BOT_AVATARS.find((a) => !usedAvatars.has(a)) || AVATARS.find((a) => !usedAvatars.has(a)) || AVATARS[0];
      const bot = Game.createPlayer({ id: `bot-${crypto.randomUUID()}`, name, avatar, isBot: true });
      g.players.push(bot);
      Game.addLog(g, `${bot.name} took a seat at the table.`, 'system');
      afterChange(room, snapshotClock(room));
    }));

    socket.on('room:removeBot', (payload, ack) => guarded(socket, ack, (room, player, g) => {
      if (!isHost(room, player.id)) throw new Game.GameError('Only the host can remove bots.', 'NOT_HOST');
      if (g.phase !== 'lobby') throw new Game.GameError('You can only remove bots in the lobby.', 'BAD_PHASE');
      const bot = Game.playerById(g, payload && payload.playerId);
      if (!bot || !bot.isBot) throw new Game.GameError('That bot is not at this table.', 'NO_BOT');
      g.players = g.players.filter((p) => p.id !== bot.id);
      Game.addLog(g, `${bot.name} stepped away from the table.`, 'system');
      afterChange(room, snapshotClock(room));
    }));

    socket.on('room:start', (_payload, ack) => guarded(socket, ack, (room, player, g) => {
      if (!isHost(room, player.id)) throw new Game.GameError('Only the host can deal the cards.', 'NOT_HOST');
      if (g.phase !== 'lobby') throw new Game.GameError('The game has already started.', 'BAD_PHASE');
      if (g.players.length < Game.MIN_PLAYERS) {
        throw new Game.GameError(`Bluff Table needs at least ${Game.MIN_PLAYERS} players — seat one more player or a bot.`, 'NOT_ENOUGH');
      }
      if (g.players.length > Game.MAX_PLAYERS) {
        throw new Game.GameError(`Bluff Table seats at most ${Game.MAX_PLAYERS} players.`, 'TOO_MANY');
      }
      const prev = snapshotClock(room);
      Game.startMatch(g);
      afterChange(room, prev);
    }));

    socket.on('game:play', (payload, ack) => guarded(socket, ack, (room, player, g) => {
      const prev = snapshotClock(room);
      Game.playCards(g, player.id, payload && payload.indices);
      afterChange(room, prev);
    }));

    socket.on('game:call', (_payload, ack) => guarded(socket, ack, (room, player, g) => {
      const prev = snapshotClock(room);
      Game.callBluff(g, player.id);
      afterChange(room, prev);
    }));

    socket.on('game:leave', (_payload, ack) => {
      const reply = (p) => { if (typeof ack === 'function') ack(p); };
      const seat = seatOf(socket);
      if (!seat) return reply({ ok: true });
      const wasPlaying = seat.room.game.phase === 'playing' || seat.room.game.phase === 'reveal';
      leaveSeat(seat.room, seat.player.id, { notify: true });
      reply({ ok: true, forfeited: wasPlaying });
      socket.emit('room:left');
    });

    socket.on('game:rematch', (_payload, ack) => guarded(socket, ack, (room, player, g) => {
      if (!isHost(room, player.id)) throw new Game.GameError('Only the host can reopen the table.', 'NOT_HOST');
      if (g.phase !== 'ended') throw new Game.GameError('The game is not over yet.', 'BAD_PHASE');
      const prev = snapshotClock(room);
      Game.resetToLobby(g);
      // Release seats and tokens for anyone who forfeited or walked out.
      const seated = new Set(g.players.map((p) => p.id));
      for (const id of Array.from(room.tokens.keys())) {
        if (!seated.has(id)) {
          detachSocket(room, id, true);
          room.tokens.delete(id);
        }
      }
      for (const p of g.players) if (p._dropTimer) { clearTimeout(p._dropTimer); p._dropTimer = null; }
      ensureHost(room);
      Game.addLog(g, `${player.name} called for fresh cards. Add players or bots, then deal.`, 'system');
      afterChange(room, prev);
    }));

    socket.on('emote', (payload, ack) => {
      if (typeof ack === 'function') ack({ ok: true });
      const seat = seatOf(socket);
      if (!seat) return;
      const emote = EMOTES.includes(payload && payload.emote) ? payload.emote : null;
      if (!emote) return;
      if (seat.room.game.phase === 'lobby') return;
      io.to(CHANNEL(seat.room.code)).emit('emote', { playerId: seat.player.id, emote });
    });

    socket.on('disconnect', () => {
      if (removeFromQueue(socket.id)) {
        armQueueTimer();
        sendQueueState();
      }
      const d = socket.data;
      if (!d || !d.code || !d.playerId) return;
      const room = rooms.get(d.code);
      if (!room) return;
      // Only act if this socket still owns the seat (it may have been replaced).
      if (room.sockets.get(d.playerId) !== socket.id) return;
      room.sockets.delete(d.playerId);
      const g = room.game;
      const p = Game.playerById(g, d.playerId);
      if (!p || p.isBot) return;
      p.connected = false;

      if (g.phase === 'lobby') {
        // Hold the chair briefly so a refresh or dropped Wi-Fi can reconnect.
        Game.addLog(g, `${p.name} lost connection…`, 'system');
        if (p._dropTimer) clearTimeout(p._dropTimer);
        p._dropTimer = setTimeout(() => {
          p._dropTimer = null;
          const current = rooms.get(room.code);
          if (!current || current.game.phase !== 'lobby') return;
          const pl = Game.playerById(current.game, d.playerId);
          if (pl && !pl.connected) leaveSeat(current, d.playerId, { notify: false });
        }, LOBBY_GRACE_MS);
        if (p._dropTimer.unref) p._dropTimer.unref();
      }
      ensureHost(room);
      broadcast(room);
      scheduleCleanupIfOrphaned(room);
    });
  });

  return {
    app,
    io,
    httpServer,
    rooms,
    queue,
    config,
    start(port = 0, host = '127.0.0.1') {
      return new Promise((resolve) => {
        httpServer.listen(port, host, () => resolve(httpServer.address().port));
      });
    },
    async close() {
      clearQueueTimer();
      queue.length = 0;
      for (const room of Array.from(rooms.values())) deleteRoom(room);
      for (const s of io.sockets.sockets.values()) s.disconnect(true);
      // engine.close() ends the HTTP server and every open connection (including
      // idle keep-alive fetches) in one go; the timer is only a safety net.
      await new Promise((resolve) => {
        let settled = false;
        const finish = () => { if (!settled) { settled = true; resolve(); } };
        io.close(finish);
        if (typeof httpServer.closeAllConnections === 'function') httpServer.closeAllConnections();
        setTimeout(finish, 1000).unref?.();
      });
    },
  };
}

module.exports = { createBluffServer, AVATARS, EMOTES, DROP_GRACE_MS };

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const server = createBluffServer();

  // Hosts (Docker, systemd, PaaS) stop a container with SIGTERM: close the
  // listening socket and open connections cleanly instead of hanging until the
  // platform's kill timeout. Rooms are in memory, so an open game ends here.
  let closing = false;
  const shutdown = (signal) => {
    if (closing) return;
    closing = true;
    console.log(`\n  ${signal} received — closing the table…`);
    const force = setTimeout(() => process.exit(0), 3000);
    if (force.unref) force.unref();
    server.close().finally(() => process.exit(0));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  server.start(port, process.env.HOST || '0.0.0.0').then((boundPort) => {
    console.log(`\n  ♠ Bluff Table is shuffling at http://localhost:${boundPort}\n`);
    console.log(`  Turn timer: ${server.config.turnMs / 1000}s · Seats: 2–4 · Liar deck: 6 Kings, 6 Queens, 6 Aces, 2 Jokers\n`);
    console.log(`  Quick match fill window: ${server.config.quickFillMs / 1000}s · Reveal pause: ${server.config.revealMs / 1000}s`);
    console.log(`  Health check: GET /healthz\n`);
  }).catch((err) => {
    console.error('  Could not open the table:', err && err.message ? err.message : err);
    process.exit(1);
  });
}
