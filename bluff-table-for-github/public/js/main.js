// Bluff Table — client controller: networking, HUD state and interactions.
import { io } from '/socket.io/socket.io.esm.min.js';
import { createScene } from './scene.js';
import { drawEmblem } from './emblems.js';
import { createAudio } from './audio.js';

const $ = (id) => document.getElementById(id);

const AVATARS = [
  { key: 'bear', glyph: '🐻', label: 'Bear' },
  { key: 'fox', glyph: '🦊', label: 'Fox' },
  { key: 'frog', glyph: '🐸', label: 'Frog' },
  { key: 'panda', glyph: '🐼', label: 'Panda' },
  { key: 'lion', glyph: '🦁', label: 'Lion' },
  { key: 'owl', glyph: '🦉', label: 'Owl' },
  { key: 'hare', glyph: '🐰', label: 'Hare' },
  { key: 'cat', glyph: '🐱', label: 'Cat' },
];
const GLYPH = Object.fromEntries(AVATARS.map((a) => [a.key, a.glyph]));
const EMOTES = ['😏', '😱', '😂', '🤔'];
const SESSION_KEY = 'bluff-table-session';
const PROFILE_KEY = 'bluff-table-profile';
const CHAMBERS = 6; // one Death + five Blanks in every revolver
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;

// ------------------------------------------------------------------ elements
const canvas = $('stage');
const curtain = $('curtain');
const startScreen = $('startScreen');
const lobbyScreen = $('lobbyScreen');
const gameOver = $('gameOver');
const hudTop = $('hudTop');
const tableTalk = $('tableTalk');
const platesEl = $('plates');
const hintEl = $('hint');
const callBtn = $('callBtn');
const playBtn = $('playBtn');
const revealBanner = $('revealBanner');
const revealStamp = $('revealStamp');
const revealTitle = $('revealTitle');
const revealLine = $('revealLine');
const revealNext = $('revealNext');
const caughtScreen = $('caughtScreen');
const caughtStamp = $('caughtStamp');
const caughtTitle = $('caughtTitle');
const caughtLine = $('caughtLine');
const caughtRoulette = $('caughtRoulette');
const caughtChambers = $('caughtChambers');
const caughtLifelines = $('caughtLifelines');
const caughtNext = $('caughtNext');
const targetPlaque = $('targetPlaque');
const targetEmblem = $('targetEmblem');
const roundLabel = $('roundLabel');
const targetName = $('targetName');
const timerLabel = $('timerLabel');
const timerValue = $('timerValue');
const timerFill = $('timerFill');
const youChip = $('youChip');
const spectateTag = $('spectateTag');
const spectateHint = $('spectateHint');
const logList = $('logList');
const emoteRow = $('emoteRow');
const nameInput = $('nameInput');
const avatarPicker = $('avatarPicker');
const createBtn = $('createBtn');
const quickBtn = $('quickBtn');
const quickWaitNote = $('quickWaitNote');
const quickModal = $('quickModal');
const quickSlots = $('quickSlots');
const quickStatus = $('quickStatus');
const quickFill = $('quickFill');
const quickNote = $('quickNote');
const quickCancel = $('quickCancel');
const joinForm = $('joinForm');
const codeInput = $('codeInput');
const lobbyCode = $('lobbyCode');
const lobbyStatus = $('lobbyStatus');
const lobbySeats = $('lobbySeats');
const lobbyStartBtn = $('lobbyStartBtn');
const lobbyStartKicker = $('lobbyStartKicker');
const lobbyStartMain = $('lobbyStartMain');
const lobbyHint = $('lobbyHint');
const overAvatar = $('overAvatar');
const overName = $('overName');
const overLine = $('overLine');
const overKicker = $('overKicker');
const overStandings = $('overStandings');
const rematchBtn = $('rematchBtn');
const rematchWait = $('rematchWait');
const rulesModal = $('rulesModal');
const toasts = $('toasts');
const soundBtn = $('soundBtn');
const playBtnKicker = $('playBtnKicker');
const playBtnMain = $('playBtnMain');
const callBtnKicker = callBtn.querySelector('.btn-kicker');

// -------------------------------------------------------------------- state
let scene = null;
let audio = null;
let socket = null;
let state = null;
let session = null;
let clockOffset = 0;
let docked = false;
const selected = new Set();
const plateEls = new Map();
let platesKey = '';
let lastYouSig = '';
let lastLogSig = '';
let targetDrawn = '';
let profile = { name: '', avatar: 'bear' };

// Quick match ("play with strangers") state while the player waits in the queue.
let quickActive = false;
let quickInfo = null; // { waiting, fillAt, fillMs, offset }
let quickSlotsKey = '';
let quickNoteText = '';
let quickStatusText = '';

// ------------------------------------------------------------------- helpers
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const glyphOf = (key) => GLYPH[key] || '🐻';
const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
// A revolver cylinder: one pip per chamber, live pips lit and spent ones hollow.
const chambersHTML = (n) => Array.from({ length: CHAMBERS }, (_, i) => `<span class="cy${i < n ? '' : ' spent'}"></span>`).join('');
const playerName = (id) => state?.players.find((p) => p.id === id)?.name || 'Someone';
const youOf = () => state?.players.find((p) => p.id === state.youId) || null;
// Once you are out (eliminated, AFK or walked out) the rest of the match is
// watched as a spectator from above the table, until the game ends.
const isSpectating = (you, phase) => !!(you && (you.eliminated || you.left) && (phase === 'playing' || phase === 'reveal'));
// Rough count of cards still in living hands — shown to spectators.
const cardsInPlay = () => (state?.players || []).reduce((sum, p) => sum + (p.eliminated || p.left ? 0 : (Number(p.cardCount) || 0)), 0);

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}
function saveJSON(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* storage unavailable — sessions just won't survive a refresh */ }
}

function toast(message, ms = 2800, kind = 'error') {
  const el = document.createElement('div');
  el.className = `toast ${kind === 'info' ? 'info' : ''}`;
  el.textContent = message;
  el.style.animationDuration = `0.28s, 0.35s`;
  el.style.animationDelay = `0s, ${Math.max(0.8, ms / 1000 - 0.35)}s`;
  toasts.appendChild(el);
  setTimeout(() => el.remove(), ms + 450);
}

function statusFor(p, active) {
  if (p.left) return 'WALKED OUT';
  if (p.eliminated) return p.afk ? 'AFK — ELIMINATED' : 'ELIMINATED';
  if (!p.connected) return 'OFFLINE — SEAT HELD';
  if (active) return p.isBot ? 'SCHEMING…' : 'ON THE SPOT';
  if (state.phase === 'reveal' && state.reveal) {
    const r = state.reveal;
    if (r.shooterId === p.id) return r.eliminated ? 'SHOT — ELIMINATED' : 'CLICK — A BLANK';
    if (r.callerId === p.id) return r.wasLie ? 'CALLED LIAR — RIGHT' : 'CALLED LIAR — WRONG';
    if (r.accusedId === p.id) return r.wasLie ? 'CAUGHT IN A LIE' : 'PLAY WAS TRUE';
  }
  if (p.timeoutStreak > 0) return 'ONE TIMEOUT — CAREFUL';
  return 'WAITING';
}

// ------------------------------------------------------------- layout modes
function computeDocked() { return window.innerWidth <= 860 || window.innerHeight < 600; }

function syncDockTop() {
  if (!docked || hudTop.classList.contains('hidden')) return;
  const bottom = hudTop.getBoundingClientRect().bottom;
  platesEl.style.top = `${Math.round(bottom + 8)}px`;
}

function applyDocked() {
  docked = computeDocked();
  document.body.classList.toggle('docked', docked);
  platesEl.classList.toggle('docked', docked);
  hintEl.classList.toggle('docked', docked);
  revealBanner.classList.toggle('docked', docked);
  caughtScreen.classList.toggle('docked', docked);
  if (docked) {
    for (const rec of plateEls.values()) { rec.el.style.left = ''; rec.el.style.top = ''; }
  }
  syncDockTop();
  for (const rec of plateEls.values()) { rec.width = rec.el.offsetWidth || 160; rec.height = rec.el.offsetHeight || 56; }
}

function onResize() {
  applyDocked();
  if (scene) scene.applyLayout();
  syncPlates();
}

// ------------------------------------------------------------------ session
function setSession(code, token) {
  session = { code, token };
  saveJSON(SESSION_KEY, session);
}
function clearSession() {
  session = null;
  saveJSON(SESSION_KEY, null);
}

// -------------------------------------------------------------------- audio
function playCue(name) { try { audio?.[name]?.(); } catch { /* audio is optional */ } }

function unlockAudio() {
  if (!audio) return;
  audio.unlock();
  window.removeEventListener('pointerdown', unlockAudio);
  window.removeEventListener('keydown', unlockAudio);
}

// ------------------------------------------------------------------- profile
function renderAvatarPicker() {
  avatarPicker.innerHTML = AVATARS.map((a) => `<button type="button" class="avatar-btn${profile.avatar === a.key ? ' selected' : ''}" role="radio" aria-checked="${profile.avatar === a.key}" aria-label="${a.label}" title="${a.label}" data-avatar="${a.key}">${a.glyph}</button>`).join('');
}
avatarPicker.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-avatar]');
  if (!btn) return;
  profile.avatar = btn.dataset.avatar;
  saveJSON(PROFILE_KEY, profile);
  renderAvatarPicker();
  playCue('tick');
});

function readProfileInputs() {
  profile.name = nameInput.value.trim().slice(0, 14);
  saveJSON(PROFILE_KEY, profile);
}

// -------------------------------------------------------------- socket setup
function emitAck(event, payload, timeoutMs, cb) {
  if (!socket || !socket.connected) {
    toast('Not connected to the table. Give it a second and try again.');
    return;
  }
  socket.timeout(timeoutMs || 7000).emit(event, payload, (err, res) => {
    if (err) { toast('The table did not answer. Check your connection.'); return; }
    cb(res || {});
  });
}

function connectSocket() {
  socket = io({ reconnection: true, reconnectionDelay: 600, reconnectionDelayMax: 4000 });

  socket.on('connect', () => {
    if (session) {
      socket.emit('room:resume', session, (res) => {
        if (!res || !res.ok) {
          const msg = res && res.error ? res.error : '';
          clearSession();
          state = null;
          if (msg && !/closed|no longer/i.test(msg)) toast(msg, 3200, 'info');
          render();
        }
      });
    } else if (quickActive) {
      // Reconnected while waiting for strangers: take the seat in the queue again.
      socket.emit('match:quick', { name: profile.name || 'Stranger', avatar: profile.avatar }, (res) => {
        if (!quickActive) return;
        if (res && res.ok) applyQueue(res);
        else { cancelQuick({ silent: true }); toast((res && res.error) || 'Could not rejoin the waiting room.', 3000); }
      });
    }
  });

  socket.on('disconnect', () => {
    if (state && state.phase !== 'lobby') toast('Connection lost — holding your seat while we reconnect…', 3400, 'info');
    if (quickActive) setQuickStatusText('Connection lost — reconnecting…');
  });

  socket.on('match:queue', (snap) => {
    if (!quickActive || !snap) return;
    applyQueue(snap);
  });

  socket.on('match:found', ({ code, token, quick: isQuick } = {}) => {
    if (!code || !token) return;
    quickActive = false;
    closeQuickModal();
    setSession(code, token);
    playCue('pop');
    if (isQuick) toast('Table found — four chairs, no names on them. Good luck.', 2600, 'info');
  });

  socket.on('state', (next) => {
    const prev = state;
    state = next;
    clockOffset = (next.serverNow || Date.now()) - Date.now();

    // Prune card selection when it is no longer our move.
    const you = youOf();
    const handIds = new Set((you && you.hand ? you.hand : []).map((c) => c.id));
    if (next.phase !== 'playing' || next.currentPlayerId !== next.youId || next.mustCall) selected.clear();
    else for (const id of Array.from(selected)) if (!handIds.has(id)) selected.delete(id);

    // Audio cues driven by state transitions.
    if (prev) {
      if (next.lastPlay && (!prev.lastPlay || prev.lastPlay.playId !== next.lastPlay.playId)) {
        if (next.lastPlay.playerId !== next.youId) playCue('flip');
      }
      if (next.reveal && (!prev.reveal || prev.reveal.at !== next.reveal.at)) {
        const r = next.reveal;
        if (!r.forfeit) {
          setTimeout(() => playCue(r.wasLie ? 'caught' : 'trueClaim'), 200);
          setTimeout(() => playCue(r.eliminated ? 'bang' : 'blank'), 800);
        }
      }
      if (next.phase === 'ended' && prev.phase !== 'ended') playCue('win');
    }
    render();
  });

  const onLost = (message) => {
    clearSession();
    state = null;
    selected.clear();
    render();
    if (message) toast(message, 3000, 'info');
  };
  socket.on('room:left', () => onLost(''));
  socket.on('room:closed', () => onLost('The table closed.'));
  socket.on('session:replaced', () => onLost('This seat is now open in another window.'));

  socket.on('emote', ({ playerId, emote }) => {
    if (!state || !EMOTES.includes(emote)) return;
    if (playerId === state.youId) return; // others see it; no need to echo to yourself
    const rec = plateEls.get(playerId);
    if (!rec) return;
    rec.el.querySelectorAll('.bubble').forEach((b) => b.remove());
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.textContent = emote;
    rec.el.appendChild(bubble);
    setTimeout(() => bubble.remove(), 2600);
    playCue('pop');
  });
}

// -------------------------------------------------------------- quick match
function setQuickStatusText(text) {
  if (quickStatusText === text) return;
  quickStatusText = text;
  quickStatus.textContent = text;
}

function renderQuickSlots(waiting) {
  const key = String(waiting);
  if (key === quickSlotsKey) return;
  quickSlotsKey = key;
  const faces = ['🐻', '🦊', '🐸', '🐼'];
  let html = '';
  for (let i = 0; i < 4; i += 1) {
    if (i < waiting) {
      html += `<div class="quick-slot filled${i === 0 ? ' you' : ''}"><span class="qs-glyph">${faces[i % faces.length]}</span><span class="qs-label">${i === 0 ? 'YOU' : `SEAT ${i + 1}`}</span></div>`;
    } else {
      html += `<div class="quick-slot"><span class="qs-glyph">?</span><span class="qs-label">OPEN</span></div>`;
    }
  }
  quickSlots.innerHTML = html;
}

function applyQueue(snap) {
  const waiting = Math.max(0, Math.min(4, Number(snap.waiting) || 1));
  const fillMs = Number(snap.fillMs) || Number(snap.fillAt - snap.serverNow) || 12000;
  const offset = (Number(snap.serverNow) || Date.now()) - Date.now();
  const fillAt = snap.fillAt != null ? Number(snap.fillAt) : null;
  quickInfo = { waiting, fillMs, fillAt, offset };
  renderQuickSlots(waiting);
  if (waiting >= 4) setQuickStatusText('All four seats taken — dealing you in…');
  else if (waiting === 1) setQuickStatusText('You\'re first at the table. Looking for ' + (4 - waiting) + ' more players…');
  else setQuickStatusText(`${waiting} of 4 seats taken — looking for ${4 - waiting} more player${4 - waiting === 1 ? '' : 's'}…`);
  updateQuickClock(true);
}

function setQuickNoteText(text) {
  if (quickNoteText === text) return;
  quickNoteText = text;
  quickNote.textContent = text;
}

function updateQuickClock(force = false) {
  if (!quickActive || !quickInfo) return;
  const { waiting, fillMs, fillAt, offset } = quickInfo;
  if (waiting >= 4 || fillAt == null) {
    quickFill.style.width = '100%';
    setQuickNoteText('All four chairs are filled. Shuffling up…');
    return;
  }
  const remaining = Math.max(0, fillAt - (Date.now() + offset));
  const frac = Math.max(0, Math.min(1, remaining / fillMs));
  quickFill.style.width = `${(frac * 100).toFixed(1)}%`;
  if (remaining <= 0) {
    setQuickNoteText('Filling the empty chairs with bots and dealing…');
    return;
  }
  const secs = Math.ceil(remaining / 1000);
  setQuickNoteText(`Bots take any empty chairs in 0:${String(secs).padStart(2, '0')} unless more players turn up first.`);
}

function startQuick() {
  if (quickActive) return;
  readProfileInputs();
  if (!socket || !socket.connected) {
    toast('Still connecting to the saloon — give it a second and tap again.', 2600);
    return;
  }
  playCue('click');
  quickActive = true;
  quickInfo = null;
  quickSlotsKey = '';
  quickSlots.innerHTML = '';
  quickStatusText = '';
  setQuickStatusText('Taking a seat in the waiting room…');
  setQuickNoteText('Seats stay open for a few seconds. If the room stays quiet, bots take the empty chairs and the cards are dealt.');
  quickFill.style.width = '100%';
  quickModal.classList.remove('hidden');
  emitAck('match:quick', { name: profile.name || 'Stranger', avatar: profile.avatar }, 8000, (res) => {
    if (!quickActive) return;
    if (!res.ok) {
      cancelQuick({ silent: true });
      toast(res.error || 'Could not join the waiting room. Try again.', 3000);
      return;
    }
    if (res.fillMs) {
      const secs = Math.max(1, Math.round(Number(res.fillMs) / 1000));
      quickWaitNote.textContent = String(secs);
    }
    applyQueue(res);
  });
}

function closeQuickModal() {
  quickModal.classList.add('hidden');
  quickInfo = null;
  quickActive = false;
}

function cancelQuick({ silent = false } = {}) {
  if (!quickActive) return;
  closeQuickModal();
  if (socket && socket.connected) socket.emit('match:cancel', {}, () => {});
  if (!silent) playCue('tick');
}

// ------------------------------------------------------------------- actions
function doCreate() {
  readProfileInputs();
  playCue('click');
  emitAck('room:create', { name: profile.name || 'Stranger', avatar: profile.avatar }, 8000, (res) => {
    if (!res.ok) { toast(res.error || 'Could not open a table.'); return; }
    setSession(res.code, res.token);
  });
}

function doJoin() {
  readProfileInputs();
  const code = codeInput.value.trim().toUpperCase();
  if (code.length !== 4) { toast('Table codes are four letters or numbers.'); codeInput.focus(); playCue('nope'); return; }
  playCue('click');
  emitAck('room:join', { code, name: profile.name || 'Stranger', avatar: profile.avatar }, 8000, (res) => {
    if (!res.ok) { toast(res.error || 'Could not join that table.'); playCue('nope'); return; }
    setSession(res.code, res.token);
  });
}

function addBot() {
  playCue('click');
  emitAck('room:addBot', {}, 5000, (res) => { if (!res.ok) toast(res.error || 'Could not seat a bot.'); });
}
function removeBot(playerId) {
  playCue('tick');
  emitAck('room:removeBot', { playerId }, 5000, (res) => { if (!res.ok) toast(res.error || 'Could not remove that bot.'); });
}
function startGame() {
  playCue('click');
  emitAck('room:start', {}, 5000, (res) => { if (!res.ok) { toast(res.error || 'Could not start the game.'); playCue('nope'); } });
}
function rematch() {
  playCue('click');
  emitAck('game:rematch', {}, 5000, (res) => { if (!res.ok) toast(res.error || 'Could not reopen the table.'); });
}

function leaveTable() {
  const live = state && (state.phase === 'playing' || state.phase === 'reveal');
  if (live && !window.confirm('Walk out mid-game? You will be out of the game and the table carries on without you.')) return;
  playCue('click');
  if (socket && socket.connected) socket.emit('game:leave', {}, () => {});
  clearSession();
  state = null;
  selected.clear();
  render();
}

function canSelectCards() {
  return !!state && state.phase === 'playing' && state.currentPlayerId === state.youId && !state.mustCall;
}

function toggleCard(cardId) {
  if (!canSelectCards()) return;
  if (selected.has(cardId)) selected.delete(cardId);
  else if (selected.size >= 3) { toast('Three cards is the limit for one claim.', 1800, 'info'); playCue('nope'); return; }
  else selected.add(cardId);
  playCue('tick');
  scene.setSelected(Array.from(selected));
  updateControls();
}

function toggleCardByIndex(index) {
  if (!canSelectCards() || !scene) return;
  const ids = scene.getHandIds();
  if (index < 0 || index >= ids.length) return;
  toggleCard(ids[index]);
}

function playSelected() {
  if (!canSelectCards() || !state) return;
  const you = youOf();
  const indices = [];
  you.hand.forEach((card, i) => { if (selected.has(card.id)) indices.push(i); });
  if (indices.length < 1 || indices.length > 3) { toast('Pick between one and three cards first.', 2000, 'info'); playCue('nope'); return; }
  playCue('play');
  emitAck('game:play', { indices }, 6000, (res) => {
    if (!res.ok) { toast(res.error || 'That play was refused.'); playCue('nope'); return; }
    selected.clear();
    if (scene) scene.setSelected([]);
    updateControls();
  });
}

function callBluff() {
  if (!state || state.phase !== 'playing' || state.currentPlayerId !== state.youId) return;
  playCue('call');
  emitAck('game:call', {}, 6000, (res) => {
    if (!res.ok) { toast(res.error || 'That call was refused.'); playCue('nope'); return; }
    selected.clear();
    if (scene) scene.setSelected([]);
    updateControls();
  });
}

function copyCode() {
  if (!state) return;
  const text = state.code;
  const done = () => toast('Code copied — share it with your rivals.', 2200, 'info');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => toast(`Table code: ${text}`, 2600, 'info'));
  } else toast(`Table code: ${text}`, 2600, 'info');
}

// ----------------------------------------------------------------- rendering
function render() {
  const phase = state ? state.phase : 'none';
  const inGame = phase === 'playing' || phase === 'reveal' || phase === 'ended';
  const inLobby = phase === 'lobby';

  startScreen.classList.toggle('hidden', !!state);
  lobbyScreen.classList.toggle('hidden', !inLobby);
  gameOver.classList.toggle('hidden', phase !== 'ended');
  hudTop.classList.toggle('hidden', !inGame);
  tableTalk.classList.toggle('hidden', !(inGame && !docked));
  // A reveal where the revolver lands on YOU gets its own verdict screen instead of the banner.
  const verdict = phase === 'reveal' && state.reveal ? caughtVerdict(state.reveal) : null;
  const spectating = inGame && isSpectating(youOf(), phase);
  const suppressPlates = !inGame || phase === 'ended' || !!verdict || (phase === 'reveal' && !docked);
  platesEl.classList.toggle('hidden', suppressPlates);
  platesEl.classList.toggle('suppressed', false);
  const showButtons = (phase === 'playing' || phase === 'reveal') && !spectating;
  callBtn.classList.toggle('hidden', !showButtons);
  playBtn.classList.toggle('hidden', !showButtons);
  revealBanner.classList.toggle('hidden', phase !== 'reveal' || !!verdict);
  caughtScreen.classList.toggle('hidden', !verdict);
  if (verdict) renderCaught(verdict, state.reveal);

  // Eliminated players watch the rest of the match from above the table.
  spectateTag.classList.toggle('hidden', !spectating);
  document.body.classList.toggle('spectating', spectating);
  if (spectating) renderSpectator(phase);
  if (scene) { scene.setSpectator(spectating); scene.update(state); }
  if (inLobby) renderLobby();
  if (inGame) renderGameHud(phase);
  syncPlates();
  updateControls();
  if (docked) syncDockTop();
  if (inGame && !docked) requestAnimationFrame(() => { for (const rec of plateEls.values()) rec.width = rec.el.offsetWidth || rec.width; });
}

function renderLobby() {
  setText(lobbyCode, state.code);
  const seated = state.players.length;
  setText(lobbyStatus, seated === 4 ? 'All four chairs taken' : `${seated} of 4 seated`);
  let html = '';
  for (let i = 0; i < 4; i += 1) {
    const p = state.players[i];
    if (p) {
      const tags = [];
      if (p.id === state.youId) tags.push('YOU');
      if (p.id === state.hostId) tags.push('HOST');
      if (p.isBot) tags.push('BOT');
      const remove = (p.isBot && state.youAreHost)
        ? `<button class="seat-remove" type="button" data-remove-bot="${esc(p.id)}" aria-label="Remove ${esc(p.name)}" title="Remove ${esc(p.name)}">×</button>` : '';
      html += `<div class="seat-card${p.id === state.youId ? ' you' : ''}">${remove}
          <div class="seat-avatar">${glyphOf(p.avatar)}</div>
          <div class="seat-name">${esc(p.name)}</div>
          <div class="seat-sub"><span>${esc(tags.join(' · '))}</span></div>
        </div>`;
    } else {
      const cta = state.youAreHost
        ? '<button class="seat-add" type="button" data-add-bot>+ ADD A BOT</button>'
        : '<span class="seat-sub">Open chair</span>';
      html += `<div class="seat-card empty">
          <div class="seat-avatar">?</div>
          <div class="seat-name">Empty chair</div>
          ${cta}
        </div>`;
    }
  }
  lobbySeats.innerHTML = html;

  const enough = seated >= MIN_PLAYERS;
  const host = !!state.youAreHost;
  lobbyStartBtn.disabled = !(host && enough);
  setText(lobbyStartMain, host ? 'DEAL THE CARDS' : 'WAITING FOR HOST');
  let kicker;
  if (!enough) kicker = `NEED ${MIN_PLAYERS - seated} MORE PLAYER · 2 TO 4 SEATS`;
  else if (host) kicker = seated === MAX_PLAYERS ? 'FRESH DECK · FOUR REVOLVERS' : `${seated} PLAYERS · ONE BULLET EACH`;
  else kicker = 'THE HOST STARTS THE NIGHT';
  setText(lobbyStartKicker, kicker);
  let hintText;
  if (!enough) {
    hintText = `Share code ${state.code} with at least one more player — or ${host ? 'seat a bot' : 'the host can seat a bot'} in an empty chair.`;
  } else if (host && seated < MAX_PLAYERS) {
    hintText = `${seated} players seated. Deal when everyone is ready, or add more players or bots up to four chairs.`;
  } else if (host) {
    hintText = 'Four chairs filled. Deal the cards when everyone is ready.';
  } else {
    hintText = `${seated} players seated. Waiting for the host to deal.`;
  }
  setText(lobbyHint, hintText);
}

function renderGameHud(phase) {
  const you = youOf();

  if (state.target) {
    if (targetDrawn !== state.target) { drawEmblem(targetEmblem, state.target, 72); targetDrawn = state.target; }
    targetEmblem.style.visibility = 'visible';
    setText(roundLabel, `ROUND ${state.roundNumber} · ${phase === 'ended' ? 'FINAL' : 'TABLE TYPE'}`);
    setText(targetName, state.target);
  } else {
    targetEmblem.style.visibility = 'hidden';
    setText(roundLabel, 'SHUFFLING UP');
    setText(targetName, '…');
  }

  if (you) {
    const sig = `${you.avatar}|${you.name}|${you.chambersLeft}|${you.cardCount}|${you.eliminated}`;
    if (sig !== lastYouSig) {
      lastYouSig = sig;
      const cardsText = you.eliminated ? 'out' : `${you.cardCount} card${you.cardCount === 1 ? '' : 's'}`;
      youChip.innerHTML = `<span class="you-avatar">${glyphOf(you.avatar)}</span>
        <span class="you-meta"><span class="you-name">${esc(you.name)} · you</span>
        <span class="you-stats"><span class="chambers" title="${you.chambersLeft} of ${CHAMBERS} chambers left">${chambersHTML(you.chambersLeft)}</span><span>${cardsText}</span></span></span>`;
    }
    youChip.classList.remove('hidden');
  } else youChip.classList.add('hidden');

  const logSig = state.log.length ? state.log[0].id : '';
  if (logSig !== lastLogSig) {
    lastLogSig = logSig;
    logList.innerHTML = state.log.slice(0, 5).map((l) => `<li class="k-${esc(l.kind)}">${esc(l.text)}</li>`).join('');
  }

  if (phase === 'reveal' && state.reveal) {
    const r = state.reveal;
    if (r.forfeit || !r.shooterId) {
      revealBanner.classList.remove('caught', 'true', 'bang', 'blank');
      setText(revealStamp, 'ROUND SWEPT');
      setText(revealTitle, 'THE TABLE MOVES ON');
      revealLine.textContent = 'An unresolved play was swept away and the next round is being dealt.';
    } else {
      const caller = playerName(r.callerId);
      const accused = playerName(r.accusedId);
      const shooter = playerName(r.shooterId);
      revealBanner.classList.toggle('caught', r.wasLie);
      revealBanner.classList.toggle('true', !r.wasLie);
      revealBanner.classList.toggle('bang', !!r.eliminated);
      revealBanner.classList.toggle('blank', !r.eliminated);
      setText(revealStamp, r.wasLie ? 'LIAR CAUGHT' : 'FALSE ACCUSATION');
      setText(revealTitle, r.wasLie ? 'CAUGHT IN A LIE!' : 'A TRUE CLAIM!');
      const shown = r.cards.map((c) => c.rank).join(' + ');
      const truth = r.wasLie
        ? `${esc(accused)} laid <b>${esc(shown)}</b> as ${esc(r.target)}. ${esc(caller)} called LIAR — and was right.`
        : `${esc(accused)} laid <b>${esc(shown)}</b> as ${esc(r.target)}. ${esc(caller)} called LIAR — but the play was true.`;
      const roulette = r.eliminated
        ? `<b>${esc(shooter)} takes the revolver… BANG! Eliminated.</b>`
        : `${esc(shooter)} takes the revolver… click, a blank — survives with <b>${r.chambersLeft} chamber${r.chambersLeft === 1 ? '' : 's'}</b> left.`;
      revealLine.innerHTML = `${truth} ${roulette}`;
    }
  }

  if (phase === 'ended') renderOver();
}

// ----------------------------------------------------------- spectator line
function renderSpectator(phase) {
  const alive = (state.players || []).filter((p) => !p.eliminated && !p.left);
  const left = cardsInPlay();
  let html;
  if (phase === 'reveal' && state.reveal) {
    html = `You're out — <b>spectating from above the table</b>. Watching the fallout…`;
  } else if (alive.length === 1) {
    html = `<b>${esc(alive[0].name)}</b> is the last one standing — final cards on the table…`;
  } else {
    const cur = alive.find((p) => p.id === state.currentPlayerId) || alive[0];
    const remaining = `${alive.length} player${alive.length === 1 ? '' : 's'}, ${left} card${left === 1 ? '' : 's'} still in play`;
    html = cur
      ? `You're out — <b>spectating from above the table</b>. ${esc(cur.name)}${cur.isBot ? ' (bot)' : ''} is up · ${remaining}.`
      : `You're out — <b>spectating from above the table</b>.`;
  }
  if (spectateHint.innerHTML !== html) spectateHint.innerHTML = html;
}

// ------------------------------------------------ caught / wrong-guess screen
// Returns 'guilty' when YOU were caught lying, 'wrong' when YOU called LIAR and
// the play was true — i.e. whenever the revolver lands on you. Otherwise null.
function caughtVerdict(r) {
  if (!state || !r || r.forfeit || r.shooterId !== state.youId) return null;
  if (r.wasLie && r.accusedId === state.youId) return 'guilty';
  if (!r.wasLie && r.callerId === state.youId) return 'wrong';
  return null;
}

let lastCaughtKey = '';

function renderCaught(kind, r) {
  const key = `${r.at}|${kind}|${r.shooterId}|${r.eliminated}`;
  caughtScreen.classList.toggle('guilty', kind === 'guilty');
  caughtScreen.classList.toggle('wrong', kind === 'wrong');
  caughtScreen.classList.toggle('eliminated', !!r.eliminated);
  caughtScreen.classList.toggle('survived', !r.eliminated);
  if (key === lastCaughtKey) return; // already built; let the entry animation play out
  lastCaughtKey = key;
  // Restart the entry animations for a fresh verdict.
  caughtScreen.classList.add('hidden');
  void caughtScreen.offsetWidth;
  caughtScreen.classList.remove('hidden');

  const caller = playerName(r.callerId);
  const accused = playerName(r.accusedId);
  const shown = r.cards.map((c) => c.rank).join(' + ');
  if (kind === 'guilty') {
    setText(caughtStamp, 'CAUGHT IN A LIE');
    setText(caughtTitle, 'CAUGHT!');
    caughtLine.innerHTML = `${esc(caller)} didn't buy your ${esc(r.target)} claim — the cards showed <b>${esc(shown)}</b>. <b>You take the revolver.</b>`;
  } else {
    setText(caughtStamp, 'FALSE ACCUSATION');
    setText(caughtTitle, 'WRONG GUESS!');
    caughtLine.innerHTML = `${esc(accused)} really did lay <b>${esc(shown)}</b> as ${esc(r.target)}. You called LIAR and it was true. <b>Better try next time.</b>`;
  }

  // The chamber that just came up under the hammer.
  caughtRoulette.innerHTML = r.eliminated
    ? '<span class="cr-card death">DEATH</span><span class="cr-result">BANG — ELIMINATED</span>'
    : '<span class="cr-card blank">BLANK</span><span class="cr-result">CLICK — YOU SURVIVE</span>';

  const left = Math.max(0, Math.min(CHAMBERS, Number(r.chambersLeft) || 0));
  let html = '';
  for (let i = 0; i < CHAMBERS; i += 1) {
    if (i < left) html += '<span class="ch"></span>';
    else if (i === left) html += '<span class="ch spent just"></span>';
    else html += '<span class="ch spent"></span>';
  }
  caughtChambers.innerHTML = html;
  if (r.eliminated) {
    caughtLifelines.innerHTML = '<b>BANG — you\'re out.</b> The revolver only needs one live round.';
  } else if (left === 1) {
    caughtLifelines.innerHTML = '<b>1 chamber left</b> — and it\'s the bullet.';
  } else {
    caughtLifelines.innerHTML = `<b>${left} of ${CHAMBERS} chambers left.</b> One of them is still the bullet.`;
  }
  setText(caughtNext, r.eliminated ? 'You\'re out — watching the rest from above the table…' : 'Next round coming up…');
}

function renderOver() {
  const players = state.players.slice();
  const winner = players.find((p) => p.id === state.winnerId);
  setText(overKicker, winner ? 'LAST ONE STANDING' : 'THE TABLE EMPTIED');
  if (winner) {
    setText(overAvatar, glyphOf(winner.avatar));
    setText(overName, winner.name);
    setText(overLine, winner.id === state.youId
      ? 'You are the last one standing. The table is yours.'
      : 'Is the last one standing. The table is theirs.');
  } else {
    setText(overAvatar, '🃏');
    setText(overName, 'Nobody');
    setText(overLine, 'Everyone walked out before the dust settled.');
  }
  const sorted = players.slice().sort((a, b) =>
    (Number(b.id === state.winnerId) - Number(a.id === state.winnerId))
    || (Number(a.left) - Number(b.left))
    || (Number(a.eliminated) - Number(b.eliminated))
    || (b.chambersLeft - a.chambersLeft));
  overStandings.innerHTML = sorted.map((p) => {
    let tag = `${p.chambersLeft} CHAMBER${p.chambersLeft === 1 ? '' : 'S'} LEFT`;
    if (p.id === state.winnerId) tag = 'WINNER';
    else if (p.left) tag = 'WALKED OUT';
    else if (p.afk) tag = 'AFK — OUT';
    else if (p.eliminated) tag = 'SHOT — ELIMINATED';
    return `<div class="standing-row${p.id === state.winnerId ? ' win' : ''}">
        <span class="st-avatar">${glyphOf(p.avatar)}</span>
        <span class="st-name">${esc(p.name)}${p.id === state.youId ? ' (you)' : ''}</span>
        <span class="st-tag">${tag}</span>
      </div>`;
  }).join('');
  const host = !!state.youAreHost;
  rematchBtn.classList.toggle('hidden', !host);
  rematchWait.classList.toggle('hidden', host);
}

function platesFor() {
  const players = state.players;
  const yi = players.findIndex((p) => p.id === state.youId);
  const list = [];
  if (yi < 0) return list;
  for (let k = 1; k < players.length; k += 1) {
    const p = players[(yi + k) % players.length];
    if (p && p.id !== state.youId) list.push(p);
  }
  return list;
}

function syncPlates() {
  if (!state) {
    if (platesKey !== '') { platesEl.innerHTML = ''; plateEls.clear(); platesKey = ''; }
    return;
  }
  const list = platesFor();
  const key = list.map((p) => `${p.id}:${p.name}:${p.avatar}:${p.isBot}`).join('|');
  if (key !== platesKey) {
    platesKey = key;
    platesEl.innerHTML = '';
    plateEls.clear();
    for (const p of list) {
      const el = document.createElement('div');
      el.className = 'plate';
      el.dataset.id = p.id;
      el.innerHTML = `<div class="plate-medal"></div>
        <div class="plate-body">
          <div class="plate-name-row"><span class="plate-name"></span><span class="plate-tag"></span></div>
          <div class="plate-sub"><span class="chambers"></span><span class="plate-cards"></span></div>
          <div class="plate-meta"></div>
        </div>`;
      platesEl.appendChild(el);
      const rec = {
        id: p.id, el,
        medal: el.querySelector('.plate-medal'), name: el.querySelector('.plate-name'), tag: el.querySelector('.plate-tag'),
        chambers: el.querySelector('.chambers'), cards: el.querySelector('.plate-cards'), meta: el.querySelector('.plate-meta'),
        width: 164, height: 58, last: {},
      };
      plateEls.set(p.id, rec);
    }
  }

  for (const p of list) {
    const rec = plateEls.get(p.id);
    if (!rec) continue;
    setText(rec.medal, glyphOf(p.avatar));
    setText(rec.name, p.name);
    const badge = p.isBot ? 'BOT' : (p.id === state.hostId ? 'HOST' : '');
    setText(rec.tag, badge);
    rec.tag.className = `plate-tag${p.isBot ? ' bot' : ''}`;
    rec.tag.style.display = badge ? '' : 'none';

    if (rec.last.h !== String(p.chambersLeft)) {
      rec.last.h = String(p.chambersLeft);
      rec.chambers.innerHTML = chambersHTML(p.chambersLeft);
      rec.chambers.title = `${p.chambersLeft} of ${CHAMBERS} chambers left`;
    }
    const out = p.eliminated || p.left;
    const cardText = out ? 'out of the game' : `${p.cardCount} card${p.cardCount === 1 ? '' : 's'}`;
    const cardSig = `${cardText}:${p.timeoutStreak}`;
    if (rec.last.c !== cardSig) { rec.last.c = cardSig; setText(rec.cards, cardText); }

    const active = state.phase === 'playing' && state.currentPlayerId === p.id;
    const offline = !p.connected && !out;
    const loser = state.phase === 'reveal' && state.reveal && state.reveal.shooterId === p.id;
    rec.el.classList.toggle('active', active);
    rec.el.classList.toggle('out', out);
    rec.el.classList.toggle('offline', offline);
    rec.el.classList.toggle('loser', !!loser);
    setText(rec.meta, statusFor(p, active));
  }
}

function updateControls() {
  if (!state || !scene) {
    if (scene) { scene.setSelected([]); scene.setCanInteract(() => false); }
    return;
  }
  const phase = state.phase;
  const you = youOf();
  const spectating = isSpectating(you, phase);
  const yourTurn = phase === 'playing' && !spectating && state.currentPlayerId === state.youId;
  const canSelect = yourTurn && !state.mustCall && !!you && !you.eliminated && !you.left;
  const prevP = state.lastPlay ? state.players.find((p) => p.id === state.lastPlay.playerId) : null;
  const canCall = yourTurn && !!state.lastPlay && state.lastPlay.playerId !== state.youId;
  const canPlay = canSelect && selected.size > 0;

  scene.setCanInteract(() => canSelect && state && state.phase === 'playing');
  scene.setSelected(canSelect ? Array.from(selected) : []);

  playBtn.disabled = !canPlay;
  playBtn.classList.toggle('ready', canPlay);
  setText(playBtnKicker, state.target ? `CLAIM ${state.target.toUpperCase()}` : 'CLAIM THE TABLE TYPE');
  setText(playBtnMain, selected.size > 0 ? `PLAY ${selected.size}` : 'PLAY 1–3');
  callBtn.disabled = !canCall;
  setText(callBtnKicker, prevP ? `ON ${prevP.name.toUpperCase()}` : 'CALL THE LIE');

  let html = '';
  let warn = false;
  if (phase === 'playing' && !spectating) {
    if (yourTurn) {
      if (state.mustCall) {
        html = `<b>You must call LIAR</b> — ${esc(prevP ? prevP.name : 'the last player')} emptied their hand and you're the only one left holding cards.`;
        warn = true;
      } else if (state.lastPlay && prevP) {
        html = `Your turn. Play <b>1–3 cards</b> as <b>${esc(state.target)}</b>, or call <b>LIAR</b> on ${esc(prevP.name)}'s ${state.lastPlay.count}-card claim.`;
      } else {
        html = `You lead the round. Play <b>1–3 cards</b> face down as <b>${esc(state.target)}</b> — nothing to call yet.`;
      }
      if (!warn && selected.size === 3) html += ' Three is the limit.';
    } else {
      const cur = state.players.find((p) => p.id === state.currentPlayerId);
      html = cur ? `Waiting for <b>${esc(cur.name)}</b>${cur.isBot ? ' (bot)' : ''}…` : 'Waiting for the next move…';
      if (state.mustCall && cur) html += ` ${esc(cur.name)} must call LIAR.`;
    }
  }
  if (hintEl.innerHTML !== html) hintEl.innerHTML = html;
  hintEl.classList.toggle('warn', warn);
  hintEl.classList.toggle('hidden', !html);
}

// ------------------------------------------------------------------ the clock
function updateClock() {
  if (!state) return;
  const now = Date.now() + clockOffset;
  if (state.phase === 'playing' && state.turnDeadline) {
    const ms = state.turnMs || 30000;
    const remaining = Math.max(0, state.turnDeadline - now);
    const frac = Math.max(0, Math.min(1, remaining / ms));
    timerFill.style.width = `${(frac * 100).toFixed(1)}%`;
    setText(timerValue, `0:${String(Math.ceil(remaining / 1000)).padStart(2, '0')}`);
    const own = state.currentPlayerId === state.youId;
    setText(timerLabel, own ? 'YOUR TURN' : 'THINKING');
    targetPlaque.classList.toggle('own', own);
    targetPlaque.classList.toggle('urgent', remaining <= 10000);
    targetPlaque.classList.toggle('reveal-mode', false);
  } else if (state.phase === 'reveal' && state.reveal) {
    const total = state.revealMs || 20000;
    const remaining = Math.max(0, total - (now - state.reveal.at));
    const frac = Math.max(0, Math.min(1, remaining / total));
    timerFill.style.width = `${(frac * 100).toFixed(1)}%`;
    setText(timerValue, `${(remaining / 1000).toFixed(1)}s`);
    setText(timerLabel, 'NEXT DEAL');
    targetPlaque.classList.remove('own', 'urgent');
    targetPlaque.classList.add('reveal-mode');
    const nextText = remaining > 0.05 ? `Next round in ${remaining / 1000 < 1 ? Math.max(0, remaining / 1000).toFixed(1) : Math.ceil(remaining / 1000)}…` : 'Shuffling up…';
    setText(revealNext, nextText);
    // A player who is out keeps the "watching from above" line instead of a deal countdown.
    if (!caughtScreen.classList.contains('eliminated')) setText(caughtNext, nextText);
  }
}

// -------------------------------------------------------------- the rAF loop
function frame() {
  requestAnimationFrame(frame);
  if (quickActive) updateQuickClock();
  if (!state) return;
  updateClock();

  const phase = state.phase;
  if (docked || phase === 'ended' || platesEl.classList.contains('hidden')) return;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  for (const rec of plateEls.values()) {
    if (!scene) continue;
    const anchor = scene.getAnchor(rec.id);
    if (!anchor) continue;
    const hw = (rec.width || 164) / 2;
    const x = Math.min(vw - hw - 8, Math.max(hw + 8, anchor.x));
    const y = Math.min(vh - 120, Math.max(anchor.y, 112));
    rec.el.style.left = `${x.toFixed(1)}px`;
    rec.el.style.top = `${y.toFixed(1)}px`;
  }
}

// ---------------------------------------------------------------- DOM events
quickBtn.addEventListener('click', startQuick);
quickCancel.addEventListener('click', () => cancelQuick());
createBtn.addEventListener('click', doCreate);
joinForm.addEventListener('submit', (e) => { e.preventDefault(); doJoin(); });
codeInput.addEventListener('input', () => { codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); });

lobbySeats.addEventListener('click', (e) => {
  const add = e.target.closest('[data-add-bot]');
  if (add) { addBot(); return; }
  const rem = e.target.closest('[data-remove-bot]');
  if (rem) removeBot(rem.getAttribute('data-remove-bot'));
});
lobbyStartBtn.addEventListener('click', startGame);
$('lobbyLeaveBtn').addEventListener('click', leaveTable);
$('copyBtn').addEventListener('click', copyCode);

callBtn.addEventListener('click', callBluff);
playBtn.addEventListener('click', playSelected);
$('leaveBtn').addEventListener('click', leaveTable);
rematchBtn.addEventListener('click', rematch);
$('overLeaveBtn').addEventListener('click', leaveTable);

$('rulesBtn').addEventListener('click', () => { rulesModal.classList.remove('hidden'); playCue('click'); });
$('rulesClose').addEventListener('click', () => rulesModal.classList.add('hidden'));
$('rulesOk').addEventListener('click', () => rulesModal.classList.add('hidden'));
rulesModal.addEventListener('click', (e) => { if (e.target === rulesModal) rulesModal.classList.add('hidden'); });

soundBtn.addEventListener('click', () => {
  if (!audio) return;
  const on = audio.toggle();
  soundBtn.classList.toggle('off', !on);
  soundBtn.textContent = on ? '♪' : '♪';
  soundBtn.setAttribute('aria-pressed', String(on));
  soundBtn.title = on ? 'Sound on' : 'Sound off';
  if (on) playCue('tick');
});

emoteRow.innerHTML = EMOTES.map((e) => `<button type="button" class="emote-btn" data-emote="${e}" aria-label="Send ${e}" title="Send ${e}">${e}</button>`).join('');
emoteRow.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-emote]');
  if (!btn || !socket || !socket.connected) return;
  socket.emit('emote', { emote: btn.dataset.emote });
  playCue('tick');
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!rulesModal.classList.contains('hidden')) { rulesModal.classList.add('hidden'); return; }
    if (quickActive) { cancelQuick(); return; }
  }
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || !state) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key >= '1' && e.key <= '8') { toggleCardByIndex(Number(e.key) - 1); return; }
  if (e.key === 'Enter') { if (!playBtn.disabled) { e.preventDefault(); playSelected(); } return; }
  if (e.key === 'b' || e.key === 'B') { if (!callBtn.disabled) { e.preventDefault(); callBluff(); } }
});

window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => setTimeout(onResize, 120));

// ------------------------------------------------------------------------ boot
async function boot() {
  // Fonts first so the canvas-painted neon sign, cards and posters use them.
  try {
    await Promise.all([
      document.fonts.load('400 100px Rye'),
      document.fonts.load('400 20px "Special Elite"'),
      document.fonts.load('400 20px "Bebas Neue"'),
    ]);
    await document.fonts.ready;
  } catch { /* fall back to system fonts */ }

  profile = Object.assign({ name: '', avatar: 'bear' }, loadJSON(PROFILE_KEY, {}));
  if (!AVATARS.some((a) => a.key === profile.avatar)) profile.avatar = 'bear';
  nameInput.value = profile.name || '';
  renderAvatarPicker();

  session = loadJSON(SESSION_KEY, null);
  if (!session || !session.code || !session.token) session = null;

  const params = new URLSearchParams(window.location.search);
  const invited = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  if (invited) codeInput.value = invited;

  audio = createAudio();
  window.addEventListener('pointerdown', unlockAudio, { once: true });
  window.addEventListener('keydown', unlockAudio, { once: true });

  try {
    scene = createScene(canvas);
  } catch (err) {
    console.error('3D scene failed to start:', err);
    curtain.classList.add('error');
    curtain.querySelector('.curtain-title').textContent = 'The saloon lights are out';
    curtain.querySelector('.curtain-sub').textContent = 'This game needs WebGL. Try a current browser with hardware acceleration enabled.';
    return;
  }
  scene.onCardClick(toggleCard);
  scene.setCanInteract(() => canSelectCards());

  applyDocked();
  connectSocket();
  render();
  requestAnimationFrame(frame);

  // Lift the curtain once the first frame is on screen.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    curtain.classList.add('lift');
    if (invited) { nameInput.focus({ preventScroll: true }); } else if (!session) nameInput.focus({ preventScroll: true });
  }));

  // Small debugging surface for manual checks in the console.
  window.__bluff = { getState: () => state, getSession: () => session, getScene: () => scene, getSocket: () => socket };
}

boot().catch((err) => {
  console.error('Boot failed:', err);
  curtain.classList.add('error');
  const sub = curtain.querySelector('.curtain-sub');
  if (sub) sub.textContent = 'Something went wrong while booting: ' + (err && err.message ? err.message : err);
});
