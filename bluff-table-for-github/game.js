'use strict';

/**
 * Bluff Table — authoritative rules engine (Liar's Bar ruleset).
 * No sockets, timers, or filesystem access live here: everything is a pure-ish
 * state transition on `room`, which keeps the rules easy to unit test.
 *
 * Rules in one breath:
 *  - 2 to 4 players, seated in random order, one random first player for round 1.
 *  - Liar deck: 6 Kings, 6 Queens, 6 Aces, 2 Jokers. Table deck: 1 King, 1 Queen, 1 Ace.
 *  - Each player has a revolver: 1 Death + 5 Blanks, shuffled face down before the game.
 *  - Every round the Table deck is shuffled and its top card revealed; that rank
 *    (plus Jokers) is Truth for the round. The Liar deck is shuffled and 5 cards
 *    are dealt to each player still in the game.
 *  - On your turn (30s): play 1–3 cards face down, or call LIAR on the previous
 *    play (not on the first turn of the round). Empty-handed players are skipped.
 *    If you are the only player still holding cards, you must call LIAR.
 *  - A LIAR call flips the previous play. Any card that is neither the table
 *    type nor a Joker makes it a Lie: the accused plays Russian roulette.
 *    Otherwise the caller does. Top card of the shooter's revolver: Death =
 *    eliminated, Blank = discarded and they survive.
 *  - One player left = winner. Otherwise the next round's first player is the
 *    caught liar (if they survived), or the next player in turn order.
 */

const crypto = require('node:crypto');

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;
const HAND_SIZE = 5;
const CHAMBERS = 6; // 1 Death + 5 Blanks in every revolver
const TURN_MS = 30_000;
const REVEAL_MS = 20_000; // total pause after any LIAR reveal before the next round is dealt
const AFK_TIMEOUTS = 2;
const MAX_PLAY = 3;
const TABLE_RANKS = ['King', 'Queen', 'Ace'];
const WILD = 'Joker';
const RANKS = ['King', 'Queen', 'Ace', WILD];
const RANK_ORDER = { King: 0, Queen: 1, Ace: 2, Joker: 3 };
const DECK_SPEC = [
  ['King', 6],
  ['Queen', 6],
  ['Ace', 6],
  [WILD, 2],
];
const DEATH = 'Death';
const BLANK = 'Blank';
const LOG_LIMIT = 60;

class GameError extends Error {
  constructor(message, code = 'INVALID_ACTION') {
    super(message);
    this.name = 'GameError';
    this.code = code;
  }
}

function cryptoRandom() {
  // 48 bits of CSPRNG entropy mapped into [0, 1).
  return crypto.randomBytes(6).readUIntBE(0, 6) / 2 ** 48;
}

function shuffle(list, rng = cryptoRandom) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function pick(list, rng = cryptoRandom) {
  return list[Math.floor(rng() * list.length)];
}

function sortHand(hand) {
  hand.sort((a, b) => RANK_ORDER[a.rank] - RANK_ORDER[b.rank] || a.id.localeCompare(b.id));
  return hand;
}

/** The single 20-card Liar deck: 6 Kings, 6 Queens, 6 Aces, 2 Jokers. */
function makeDeck() {
  const deck = [];
  let n = 0;
  for (const [rank, count] of DECK_SPEC) {
    for (let i = 0; i < count; i += 1) {
      deck.push({ id: `card-${n}`, rank });
      n += 1;
    }
  }
  return deck;
}

/** The 3-card Table deck: 1 King, 1 Queen, 1 Ace. */
function makeTableDeck() {
  return TABLE_RANKS.slice();
}

/** One player's revolver: 1 Death + 5 Blanks. Index 0 is the top (next) chamber. */
function makeRevolver() {
  return [DEATH, ...Array.from({ length: CHAMBERS - 1 }, () => BLANK)];
}

/** A card is Truth if it matches the round's table type or is a Joker. */
function isTruthful(cards, tableType) {
  return cards.every((card) => card.rank === tableType || card.rank === WILD);
}

function createRoom(code, now = Date.now()) {
  return {
    code,
    phase: 'lobby',
    hostId: null,
    players: [],
    tableType: null,
    starterId: null,
    currentPlayerId: null,
    lastPlay: null,
    mustCall: false,
    roundNumber: 0,
    reveal: null,
    winnerId: null,
    nextStarterId: null,
    log: [],
    eventSeq: 0,
    lastEvent: null,
    turnDeadline: null,
    turnStartedAt: null,
    createdAt: now,
    updatedAt: now,
    rng: cryptoRandom,
    _playSeq: 0,
  };
}

function createPlayer({ id, name, avatar, isBot = false, isHost = false }) {
  return {
    id,
    name,
    avatar,
    isBot,
    isHost,
    hand: [],
    revolver: [], // face-down cards, [0] = top. Never sent to clients.
    eliminated: false,
    connected: true,
    left: false,
    afk: false,
    timeoutStreak: 0,
  };
}

function addLog(room, text, kind = 'system', now = Date.now()) {
  room.log.unshift({ id: `${now}-${room.log.length}-${Math.floor(room.rng() * 1e6)}`, text, kind, at: now });
  if (room.log.length > LOG_LIMIT) room.log.length = LOG_LIMIT;
}

function emitEvent(room, event) {
  room.eventSeq += 1;
  room.lastEvent = { seq: room.eventSeq, ...event };
}

function playerById(room, id) {
  return room.players.find((p) => p.id === id) || null;
}

function isAlive(p) {
  return !!p && !p.eliminated && !p.left;
}

function alivePlayers(room) {
  return room.players.filter(isAlive);
}

function _indexFrom(room, fromId) {
  const i = room.players.findIndex((p) => p.id === fromId);
  return i >= 0 ? i : room.players.length - 1;
}

/** Next player in turn order after `fromId` who is still in the game. */
function nextAlive(room, fromId) {
  const start = _indexFrom(room, fromId);
  for (let step = 1; step <= room.players.length; step += 1) {
    const p = room.players[(start + step) % room.players.length];
    if (isAlive(p)) return p;
  }
  return null;
}

/** Next player in turn order after `fromId` who is still in the game and holds cards. */
function nextAliveWithCards(room, fromId) {
  const start = _indexFrom(room, fromId);
  for (let step = 1; step <= room.players.length; step += 1) {
    const p = room.players[(start + step) % room.players.length];
    if (isAlive(p) && p.hand.length > 0) return p;
  }
  return null;
}

/** The forced-call rule: the one player left holding cards must call LIAR on the previous play. */
function _refreshMustCall(room) {
  const withCards = alivePlayers(room).filter((p) => p.hand.length > 0);
  room.mustCall = withCards.length === 1
    && withCards[0].id === room.currentPlayerId
    && !!room.lastPlay
    && room.lastPlay.playerId !== room.currentPlayerId;
  return room.mustCall;
}

function sortSeats(room) {
  // room.players is kept in turn order for the whole match.
  return room.players;
}

/**
 * Start a match: randomise the seating order, shuffle every player's revolver
 * (1 Death + 5 Blanks) face down, pick a random first player and deal round 1.
 */
function startMatch(room, { rng = room.rng, now = Date.now(), starterId = null } = {}) {
  if (room.players.length < MIN_PLAYERS) {
    throw new GameError(`Bluff Table needs at least ${MIN_PLAYERS} players.`, 'NOT_ENOUGH');
  }
  if (room.players.length > MAX_PLAYERS) {
    throw new GameError(`Bluff Table seats at most ${MAX_PLAYERS} players.`, 'TOO_MANY');
  }
  room.rng = rng;
  room.phase = 'playing';
  room.winnerId = null;
  room.nextStarterId = null;
  room.roundNumber = 0;
  room.tableType = null;
  room.log = [];
  room._playSeq = 0;
  room.eventSeq += 1;

  // "Players should be sitting in a random order."
  room.players = shuffle(room.players, rng);
  for (const p of room.players) {
    p.hand = [];
    p.revolver = shuffle(makeRevolver(), rng); // 1 Death + 5 Blanks, face down
    p.eliminated = false;
    p.left = false;
    p.afk = false;
    p.timeoutStreak = 0;
    p.connected = true;
  }
  addLog(room, 'The table is set and six chambers are loaded for everyone — one of them is real.', 'system', now);
  const first = starterId && alivePlayers(room).some((p) => p.id === starterId)
    ? starterId
    : pick(alivePlayers(room), rng).id; // random first player for round 1
  beginRound(room, { starterId: first, now });
  return room;
}

/**
 * Start a round: shuffle the Table deck and reveal its top card as the table
 * type, shuffle the full Liar deck and deal 5 cards to every player still in
 * the game, then hand the first turn to the round's starter.
 */
function beginRound(room, { starterId = null, now = Date.now() } = {}) {
  const rng = room.rng;
  const alive = alivePlayers(room);
  if (alive.length <= 1) {
    return endGame(room, alive[0]?.id ?? null, now);
  }

  let starter = starterId ? playerById(room, starterId) : null;
  if (!isAlive(starter)) {
    // The intended starter was eliminated (e.g. by the revolver) or left.
    const anchor = starterId || room.nextStarterId || room.players[0]?.id;
    starter = anchor ? nextAlive(room, anchor) : alive[0];
  }
  if (!starter) return endGame(room, alive[0].id, now);

  room.phase = 'playing';
  room.roundNumber += 1;
  room.reveal = null;
  room.lastPlay = null;
  room.mustCall = false;
  room.winnerId = null;
  room.nextStarterId = null;
  room.turnDeadline = null;
  room.turnStartedAt = now;

  // The Table deck is reshuffled every round; its top card is the table type.
  room.tableType = shuffle(makeTableDeck(), rng)[0];

  const deck = shuffle(makeDeck(), rng);
  for (const p of room.players) {
    p.hand = isAlive(p) ? sortHand(deck.splice(0, HAND_SIZE)) : [];
  }
  room.starterId = starter.id;
  room.currentPlayerId = starter.id;
  room.mustCall = false;

  addLog(
    room,
    `Round ${room.roundNumber}: the table card is ${room.tableType}. ${starter.name} goes first.`,
    'round',
    now,
  );
  emitEvent(room, {
    type: 'round-start',
    roundNumber: room.roundNumber,
    target: room.tableType,
    starterId: starter.id,
  });
  return room;
}

/** Called when the reveal pause is over. */
function beginNextRound(room, { now = Date.now() } = {}) {
  if (room.phase !== 'reveal') return room;
  const alive = alivePlayers(room);
  if (alive.length <= 1) return endGame(room, alive[0]?.id ?? null, now);
  return beginRound(room, { starterId: room.nextStarterId, now });
}

function endGame(room, winnerId, now = Date.now()) {
  room.phase = 'ended';
  room.winnerId = winnerId;
  room.currentPlayerId = null;
  room.turnDeadline = null;
  room.lastPlay = null;
  room.mustCall = false;
  const winner = winnerId ? playerById(room, winnerId) : null;
  addLog(room, winner ? `${winner.name} is the last one standing and wins the game!` : 'The table is empty. No winner.', 'win', now);
  emitEvent(room, { type: 'game-over', winnerId });
  return room;
}

function _assertTurn(room, playerId, phase = 'playing') {
  if (room.phase !== phase) throw new GameError('That action is not available right now.', 'BAD_PHASE');
  const p = playerById(room, playerId);
  if (!p) throw new GameError('You are not seated at this table.', 'NOT_SEATED');
  if (room.currentPlayerId !== p.id) throw new GameError('It is not your turn.', 'NOT_YOUR_TURN');
  return p;
}

/**
 * Play 1–3 cards face down, claiming they match the round's table type.
 * `indices` are zero-based positions in the player's hand.
 */
function playCards(room, playerId, indices, { auto = false, now = Date.now() } = {}) {
  const p = _assertTurn(room, playerId);
  if (room.mustCall) {
    throw new GameError('You must call LIAR — you are the only player left holding cards.', 'MUST_CALL');
  }
  if (!Array.isArray(indices) || indices.length < 1 || indices.length > MAX_PLAY) {
    throw new GameError(`Choose between 1 and ${MAX_PLAY} cards to play.`, 'BAD_COUNT');
  }
  const unique = new Set(indices);
  if (unique.size !== indices.length) throw new GameError('Those cards were selected twice.', 'BAD_SELECTION');
  for (const i of indices) {
    if (!Number.isInteger(i) || i < 0 || i >= p.hand.length) {
      throw new GameError('That card is not in your hand.', 'BAD_SELECTION');
    }
  }
  if (!auto) p.timeoutStreak = 0;

  const taken = [];
  for (const i of indices.slice().sort((a, b) => a - b)) taken.push(p.hand[i]);
  const takenSet = new Set(indices);
  p.hand = p.hand.filter((_, i) => !takenSet.has(i));
  const emptied = p.hand.length === 0;

  room._playSeq += 1;
  room.lastPlay = {
    playId: room._playSeq,
    playerId: p.id,
    cards: taken,
    count: taken.length,
    claimedRank: room.tableType,
  };

  const next = nextAliveWithCards(room, p.id);
  if (!next) {
    // Defensive: nobody alive holds a card any more. Settle the round cleanly:
    // the play is revealed without a caller and the next round is dealt.
    room.currentPlayerId = null;
    room.phase = 'reveal';
    room.mustCall = false;
    room.turnDeadline = null;
    room.nextStarterId = room.starterId;
    room.reveal = {
      callerId: null,
      accusedId: p.id,
      cards: taken,
      target: room.tableType,
      wasLie: !isTruthful(taken, room.tableType),
      shooterId: null,
      rouletteCard: null,
      eliminated: false,
      chambersLeft: null,
      forfeit: true,
      at: now,
    };
    return { cards: taken, nextPlayerId: null };
  }

  room.currentPlayerId = next.id;
  room.turnDeadline = null;
  room.turnStartedAt = now;
  _refreshMustCall(room);

  if (auto) {
    addLog(room, `${p.name} timed out — one random card is played automatically.`, 'timeout', now);
  }
  addLog(
    room,
    `${p.name} lays ${taken.length} card${taken.length === 1 ? '' : 's'} face down${emptied ? ' and is out of cards.' : '.'}`,
    'play',
    now,
  );
  emitEvent(room, {
    type: 'play',
    playerId: p.id,
    count: taken.length,
    playId: room._playSeq,
    emptied,
    auto,
    nextPlayerId: next.id,
  });
  return { cards: taken, nextPlayerId: next.id };
}

/**
 * Call LIAR on the previous play. The cards are revealed: if at least one is a
 * Lie (neither the table type nor a Joker) the accused plays Russian roulette;
 * otherwise the caller does. The shooter's top revolver card decides it:
 * Death = eliminated, Blank = discarded and they survive.
 */
function callBluff(room, playerId, { auto = false, now = Date.now() } = {}) {
  const caller = _assertTurn(room, playerId);
  if (!room.lastPlay) throw new GameError('There is nothing to call yet — you must play.', 'NOTHING_TO_CALL');
  if (room.lastPlay.playerId === caller.id) {
    throw new GameError('You cannot call LIAR on your own play.', 'OWN_PLAY');
  }
  if (!auto) caller.timeoutStreak = 0;

  const accused = playerById(room, room.lastPlay.playerId);
  if (!accused) throw new GameError('The previous player is no longer at the table.', 'NO_ACCUSED');

  const cards = room.lastPlay.cards.slice();
  const tableType = room.tableType;
  const wasLie = !isTruthful(cards, tableType);
  const shooter = wasLie ? accused : caller;

  // Russian roulette: reveal the top card of the shooter's revolver deck.
  const rouletteCard = shooter.revolver.shift() || DEATH;
  const eliminated = rouletteCard === DEATH;
  if (eliminated) {
    shooter.eliminated = true;
    shooter.hand = [];
    shooter.timeoutStreak = 0;
  }
  const chambersLeft = shooter.revolver.length;

  room.reveal = {
    callerId: caller.id,
    accusedId: accused.id,
    cards,
    target: tableType,
    wasLie,
    shooterId: shooter.id,
    rouletteCard,
    eliminated,
    chambersLeft,
    forfeit: false,
    at: now,
  };
  room.phase = 'reveal';
  room.currentPlayerId = null;
  room.lastPlay = null;
  room.mustCall = false;
  room.turnDeadline = null;

  // First player of the next round: the player caught lying, if they survived;
  // otherwise the next player in turn order after whoever faced the revolver.
  const nextStarter = wasLie && !eliminated ? accused : nextAlive(room, shooter.id);
  room.nextStarterId = nextStarter ? nextStarter.id : null;

  if (wasLie) {
    addLog(room, `${caller.name} called LIAR on ${accused.name} — CAUGHT! ${accused.name} was lying.`, 'caught', now);
  } else {
    addLog(room, `${caller.name} called LIAR on ${accused.name} — the play was true. Wrong call.`, 'wrong-call', now);
  }
  addLog(
    room,
    eliminated
      ? `${shooter.name} takes the revolver… BANG! ${shooter.name} is eliminated.`
      : `${shooter.name} takes the revolver… click. A blank — ${shooter.name} survives.`,
    eliminated ? 'out' : 'blank',
    now,
  );

  emitEvent(room, {
    type: 'reveal',
    wasLie,
    callerId: caller.id,
    accusedId: accused.id,
    shooterId: shooter.id,
    rouletteCard,
    eliminated,
    chambersLeft,
    cards: cards.map((c) => ({ rank: c.rank })),
    target: tableType,
  });
  return room.reveal;
}

/**
 * Advance the table after a player is removed during an unresolved round
 * (they left or went AFK). Mutates the room; the caller reschedules timers.
 */
function _advanceAfterRemoval(room, removedId, now = Date.now()) {
  if (room.phase !== 'playing') return;
  const alive = alivePlayers(room);
  if (alive.length <= 1) {
    endGame(room, alive[0]?.id ?? null, now);
    return;
  }

  if (room.lastPlay && room.lastPlay.playerId === removedId) {
    // A departed player's face-down play cannot be called; clear the pile so
    // the next player leads fresh instead of accusing someone who is gone.
    room.lastPlay = null;
    room.mustCall = false;
    addLog(room, 'The unresolved play is swept away.', 'system', now);
  }

  if (room.currentPlayerId === removedId || !playerById(room, room.currentPlayerId) || !isAlive(playerById(room, room.currentPlayerId))) {
    const next = nextAliveWithCards(room, removedId);
    room.currentPlayerId = next ? next.id : null;
    room.turnStartedAt = now;
    room.turnDeadline = null;
    if (next) addLog(room, `${next.name} takes the turn.`, 'system', now);
  }

  if (!room.currentPlayerId) {
    // Nobody still in the game holds a card. Re-deal rather than leave a dead table.
    addLog(room, 'Nobody is left holding cards — the round is re-dealt.', 'system', now);
    beginRound(room, { starterId: room.starterId, now });
    return;
  }
  _refreshMustCall(room);
}

/**
 * Explicitly leave the table. In a live game the leaver is eliminated (out of
 * the game) and play continues, or ends if only one player remains.
 * Returns { removed: true } so the server can release the seat/socket.
 */
function leaveGame(room, playerId, { now = Date.now() } = {}) {
  const p = playerById(room, playerId);
  if (!p) return { removed: false };
  if (room.phase === 'lobby' || room.phase === 'ended') {
    return { removed: false, lobbyLeave: true };
  }

  const wasAlive = isAlive(p);
  p.left = true;
  p.connected = false;
  p.eliminated = true;
  p.hand = [];
  p.timeoutStreak = 0;
  if (wasAlive) addLog(room, `${p.name} walked out and is out of the game.`, 'left', now);
  emitEvent(room, { type: 'left', playerId: p.id, wasAlive });

  const alive = alivePlayers(room);
  if (alive.length <= 1) {
    endGame(room, alive[0]?.id ?? null, now);
  } else if (room.phase === 'playing') {
    _advanceAfterRemoval(room, p.id, now);
  }
  // During a reveal the pending beginNextRound call picks a living starter.
  return { removed: true, gameOver: room.phase === 'ended' };
}

/**
 * 30-second turn timer fired. First timeout: auto-play one random card (or make
 * the forced LIAR call when the rule demands it). Second consecutive timeout by
 * the same player: they are marked AFK, eliminated, and the game continues.
 */
function handleTimeout(room, playerId, { now = Date.now(), rng = room.rng } = {}) {
  const p = _assertTurn(room, playerId);
  p.timeoutStreak += 1;

  if (p.timeoutStreak >= AFK_TIMEOUTS) {
    p.afk = true;
    p.eliminated = true;
    p.hand = [];
    p.timeoutStreak = 0;
    addLog(room, `${p.name} timed out twice in a row and went AFK — out of the game.`, 'afk', now);
    emitEvent(room, { type: 'afk', playerId: p.id, eliminated: true });
    _advanceAfterRemoval(room, p.id, now);
    return { action: 'afk', eliminated: true, gameOver: room.phase === 'ended' };
  }

  if (room.mustCall) {
    // A forced LIAR call is the only legal action, so that is what the server does.
    callBluff(room, p.id, { auto: true, now });
    return { action: 'call', eliminated: room.phase === 'reveal' ? room.reveal.eliminated : false, gameOver: false };
  }

  const index = Math.floor(rng() * p.hand.length);
  playCards(room, p.id, [index], { auto: true, now });
  return { action: 'play', eliminated: false, gameOver: false };
}

/**
 * Host returns the room to its lobby after a finished match. Departed seats are
 * released; everyone still seated keeps their name/avatar for the next match.
 */
function resetToLobby(room, now = Date.now()) {
  if (room.phase !== 'ended') throw new GameError('Finish the current game first.', 'BAD_PHASE');
  room.players = room.players.filter((p) => !p.left);
  for (const p of room.players) {
    p.hand = [];
    p.revolver = [];
    p.eliminated = false;
    p.afk = false;
    p.timeoutStreak = 0;
  }
  room.phase = 'lobby';
  room.tableType = null;
  room.starterId = null;
  room.currentPlayerId = null;
  room.lastPlay = null;
  room.mustCall = false;
  room.roundNumber = 0;
  room.reveal = null;
  room.winnerId = null;
  room.nextStarterId = null;
  room.turnDeadline = null;
  room.turnStartedAt = null;
  room.log = [];
  room.updatedAt = now;
  emitEvent(room, { type: 'lobby' });
  return room;
}

/**
 * Viewer-safe snapshot. Other players' hands, the contents of every revolver
 * and unrevealed played cards never leave the server; only the viewer's own
 * hand is included. `chambersLeft` is public (blanks are discarded openly).
 */
function getStateFor(room, viewerId, extra = {}) {
  const now = Date.now();
  return {
    code: room.code,
    phase: room.phase,
    hostId: room.hostId,
    youId: viewerId,
    roundNumber: room.roundNumber,
    target: room.tableType, // the revealed Table card for this round
    starterId: room.starterId,
    currentPlayerId: room.currentPlayerId,
    mustCall: room.mustCall,
    turnMs: TURN_MS,
    revealMs: REVEAL_MS,
    turnDeadline: room.turnDeadline,
    serverNow: now,
    lastPlay: room.lastPlay
      ? {
        playId: room.lastPlay.playId,
        playerId: room.lastPlay.playerId,
        count: room.lastPlay.count,
        claimedRank: room.lastPlay.claimedRank,
      }
      : null,
    reveal: room.reveal
      ? {
        callerId: room.reveal.callerId,
        accusedId: room.reveal.accusedId,
        cards: room.reveal.cards.map((c) => ({ rank: c.rank })),
        target: room.reveal.target,
        wasLie: room.reveal.wasLie,
        shooterId: room.reveal.shooterId,
        rouletteCard: room.reveal.rouletteCard,
        eliminated: room.reveal.eliminated,
        chambersLeft: room.reveal.chambersLeft,
        forfeit: room.reveal.forfeit,
        at: room.reveal.at,
      }
      : null,
    winnerId: room.winnerId,
    log: room.log,
    lastEvent: room.lastEvent,
    players: sortSeats(room).map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      isBot: p.isBot,
      isHost: p.isHost,
      eliminated: p.eliminated,
      chambersLeft: p.revolver.length,
      cardCount: p.hand.length,
      connected: p.connected,
      left: p.left,
      afk: p.afk,
      timeoutStreak: p.timeoutStreak,
      hand: p.id === viewerId ? p.hand.map((c) => ({ id: c.id, rank: c.rank })) : undefined,
    })),
    ...extra,
  };
}

module.exports = {
  MIN_PLAYERS,
  MAX_PLAYERS,
  HAND_SIZE,
  CHAMBERS,
  TURN_MS,
  REVEAL_MS,
  AFK_TIMEOUTS,
  MAX_PLAY,
  TABLE_RANKS,
  WILD,
  RANKS,
  DECK_SPEC,
  DEATH,
  BLANK,
  GameError,
  cryptoRandom,
  shuffle,
  pick,
  makeDeck,
  makeTableDeck,
  makeRevolver,
  isTruthful,
  isAlive,
  createRoom,
  createPlayer,
  addLog,
  playerById,
  alivePlayers,
  nextAlive,
  nextAliveWithCards,
  startMatch,
  beginRound,
  beginNextRound,
  endGame,
  playCards,
  callBluff,
  leaveGame,
  handleTimeout,
  resetToLobby,
  getStateFor,
  sortHand,
};
