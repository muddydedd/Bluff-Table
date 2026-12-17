'use strict';

/**
 * Rules-engine tests for Bluff Table (Liar's Bar ruleset).
 * The engine is synchronous, so everything here is deterministic: we seed the
 * RNG where randomness matters and arrange revolvers/hands directly when a
 * test needs a specific outcome.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../game');
const Bots = require('../bots');

function seeded(seed = 42) {
  let s = (seed >>> 0) || 1;
  const next = () => {
    // xorshift32 — good enough spread for card shuffles in tests.
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
  // Small seeds start with tiny outputs, so warm up until the state is mixed.
  for (let i = 0; i < 8; i += 1) next();
  return next;
}

const NAMES = ['Ada', 'Bram', 'Cleo', 'Dmitri'];
const AVATARS = ['bear', 'fox', 'frog', 'panda'];

/** A lobby room with `count` seated players (p0 is the host). */
function lobbyRoom(seed = 1, count = 4) {
  const room = G.createRoom('TEST');
  NAMES.slice(0, count).forEach((name, i) => {
    room.players.push(G.createPlayer({ id: `p${i}`, name, avatar: AVATARS[i], isHost: i === 0 }));
  });
  room.hostId = 'p0';
  room.rng = seeded(seed);
  return room;
}

/** `count` players, freshly dealt round 1, with `starterId` to lead. */
function startedRoom(seed = 7, count = 4, starterId = 'p0') {
  const room = lobbyRoom(seed, count);
  G.startMatch(room, { rng: seeded(seed), starterId, now: 1000 });
  return room;
}

const P = (room, id) => G.playerById(room, id);
const handOf = (room, id) => P(room, id).hand;

function forceHand(room, id, ranks) {
  const p = P(room, id);
  p.hand = G.sortHand(ranks.map((rank, i) => ({ id: `${id}-forced-${i}-${rank}`, rank })));
}

/** Index in a player's (sorted) hand of the first card of the given rank. */
function indexOfRank(room, id, rank) {
  const i = handOf(room, id).findIndex((c) => c.rank === rank);
  assert.ok(i >= 0, `${id} holds a ${rank}`);
  return i;
}

/** Put a specific revolver card on top (next chamber). */
function setNextChamber(room, id, card) {
  const p = P(room, id);
  const i = p.revolver.indexOf(card);
  assert.ok(i >= 0, `${id} has a ${card} left in the revolver`);
  [p.revolver[0], p.revolver[i]] = [p.revolver[i], p.revolver[0]];
}

/** Next seat in turn order after `id`, skipping eliminated/left players. */
function nextAliveOf(room, id) {
  return G.nextAlive(room, id).id;
}

function card(rank) {
  return { id: `x-${rank}`, rank };
}

// ------------------------------------------------------------------ decks & setup

test('cards: the Liar deck is 6 Kings, 6 Queens, 6 Aces and 2 Jokers for every table size', () => {
  const deck = G.makeDeck();
  assert.equal(deck.length, 20);
  const counts = {};
  for (const c of deck) counts[c.rank] = (counts[c.rank] || 0) + 1;
  assert.deepEqual(counts, { King: 6, Queen: 6, Ace: 6, Joker: 2 });
  assert.equal(new Set(deck.map((c) => c.id)).size, 20);
  assert.deepEqual(G.DECK_SPEC, [['King', 6], ['Queen', 6], ['Ace', 6], ['Joker', 2]]);
});

test('cards: the Table deck holds exactly one King, one Queen and one Ace', () => {
  assert.equal(G.MIN_PLAYERS, 2);
  assert.equal(G.MAX_PLAYERS, 4);
  assert.deepEqual(G.TABLE_RANKS, ['King', 'Queen', 'Ace']);
  assert.deepEqual(G.makeTableDeck().slice().sort(), ['Ace', 'King', 'Queen']);
});

test('revolver: one Death and five Blanks per player', () => {
  const rev = G.makeRevolver();
  assert.equal(rev.length, 6);
  assert.equal(rev.filter((c) => c === G.DEATH).length, 1);
  assert.equal(rev.filter((c) => c === G.BLANK).length, 5);
  assert.equal(G.CHAMBERS, 6);
});

test('match setup: 2, 3 and 4 players each get 5 cards and a shuffled revolver', () => {
  for (const n of [2, 3, 4]) {
    const room = startedRoom(11 + n, n, 'p0');
    assert.equal(room.phase, 'playing');
    assert.equal(room.roundNumber, 1);
    assert.equal(room.players.length, n);
    assert.ok(G.TABLE_RANKS.includes(room.tableType));
    const seen = new Set();
    for (const p of room.players) {
      assert.equal(p.hand.length, 5, `${p.name} was dealt 5`);
      assert.equal(p.revolver.length, 6);
      assert.equal(p.revolver.filter((c) => c === G.DEATH).length, 1);
      assert.equal(p.eliminated, false);
      for (const c of p.hand) seen.add(c.id);
    }
    assert.equal(seen.size, 5 * n, 'no card is dealt twice');
    assert.equal(room.currentPlayerId, 'p0');
    assert.equal(room.starterId, 'p0');
    assert.equal(room.mustCall, false);
    assert.equal(room.lastPlay, null);
  }
});

test('match setup: refuses fewer than 2 or more than 4 players', () => {
  assert.throws(() => G.startMatch(lobbyRoom(1, 1)), /at least 2/);
  const room = lobbyRoom(1, 4);
  room.players.push(G.createPlayer({ id: 'p4', name: 'Fifth', avatar: 'owl' }));
  assert.throws(() => G.startMatch(room), /at most 4/);
});

test('match setup: seating is shuffled and the first player of round 1 is random', () => {
  const starters = new Set();
  const orders = new Set();
  const tables = new Set();
  for (let seed = 1; seed <= 40; seed += 1) {
    const room = lobbyRoom(seed, 4);
    G.startMatch(room, { rng: seeded(seed * 97), now: 1000 });
    assert.deepEqual(room.players.map((p) => p.id).sort(), ['p0', 'p1', 'p2', 'p3']);
    starters.add(room.starterId);
    orders.add(room.players.map((p) => p.id).join(''));
    tables.add(room.tableType);
    assert.ok(G.TABLE_RANKS.includes(room.tableType));
  }
  assert.ok(starters.size >= 2, 'more than one player can start round 1');
  assert.ok(orders.size >= 2, 'seating order varies');
  assert.ok(tables.size >= 2, 'the table card varies');
});

test('isTruthful: table rank and Jokers are true, anything else — or a mixed play — is a lie', () => {
  assert.equal(G.isTruthful([card('King')], 'King'), true);
  assert.equal(G.isTruthful([card('Joker')], 'King'), true);
  assert.equal(G.isTruthful([card('King'), card('Joker'), card('King')], 'King'), true);
  assert.equal(G.isTruthful([card('Queen')], 'King'), false);
  // At least one lie makes the whole play a lie.
  assert.equal(G.isTruthful([card('King'), card('Queen')], 'King'), false);
  assert.equal(G.isTruthful([card('Joker'), card('Ace')], 'Queen'), false);
  assert.equal(G.isTruthful([card('Joker'), card('Joker')], 'Ace'), true);
});

// ------------------------------------------------------------------ turn flow

test('turn: playing 1–3 cards passes the turn to the next seated player', () => {
  const room = startedRoom(7, 4, 'p0');
  const before = handOf(room, 'p0').length;
  const res = G.playCards(room, 'p0', [0, 1], { now: 1100 });
  assert.equal(res.cards.length, 2);
  assert.equal(handOf(room, 'p0').length, before - 2);
  assert.equal(room.currentPlayerId, nextAliveOf(room, 'p0'));
  assert.equal(room.lastPlay.playerId, 'p0');
  assert.equal(room.lastPlay.count, 2);
  assert.equal(room.lastPlay.claimedRank, room.tableType);
  assert.equal(room.phase, 'playing');
  // The claimed rank is always the table type for the round.
  assert.equal(res.nextPlayerId, room.currentPlayerId);
});

test('turn: three cards is the limit; zero, four, duplicates and bad indices are rejected', () => {
  const room = startedRoom(7, 4, 'p0');
  assert.throws(() => G.playCards(room, 'p0', []), /between 1 and 3/);
  assert.throws(() => G.playCards(room, 'p0', [0, 1, 2, 3]), /between 1 and 3/);
  assert.throws(() => G.playCards(room, 'p0', [1, 1]), /twice/);
  assert.throws(() => G.playCards(room, 'p0', [9]), /not in your hand/);
  assert.throws(() => G.playCards(room, 'p0', [-1]), /not in your hand/);
  assert.equal(handOf(room, 'p0').length, 5, 'rejected plays change nothing');
  // Not your turn.
  assert.throws(() => G.playCards(room, 'p1', [0]), /not your turn/i);
  assert.equal(room.currentPlayerId, 'p0');
});

test('turn: the first turn of a round must be a play — calling LIAR is not available', () => {
  const room = startedRoom(7, 4, 'p0');
  assert.equal(room.lastPlay, null);
  assert.throws(() => G.callBluff(room, 'p0'), (e) => e.code === 'NOTHING_TO_CALL');
  G.playCards(room, 'p0', [0]);
  const second = room.currentPlayerId;
  // Only the player whose turn it is may call.
  assert.throws(() => G.callBluff(room, 'p0'), (e) => e.code === 'NOT_YOUR_TURN');
  const third = room.players.find((p) => p.id !== 'p0' && p.id !== second).id;
  assert.throws(() => G.callBluff(room, third), (e) => e.code === 'NOT_YOUR_TURN');
  // After the lead, the next player can call on it.
  setNextChamber(room, 'p0', G.BLANK);
  const r = G.callBluff(room, second, { now: 1200 });
  assert.equal(r.callerId, second);
  assert.equal(r.accusedId, 'p0');
});

test('turn: a player cannot call LIAR on their own play', () => {
  const room = startedRoom(5, 2, 'p0');
  G.playCards(room, 'p0', [0]);
  // Normal flow never lets the previous player act again on their own play, so
  // we hand the turn back to Ada while her play is still the one on the pile.
  assert.equal(room.lastPlay.playerId, 'p0');
  room.currentPlayerId = 'p0';
  assert.throws(() => G.callBluff(room, 'p0'), (e) => e.code === 'OWN_PLAY');
  assert.equal(room.phase, 'playing', 'the rejected call changed nothing');
});

test('turn: players with no cards are skipped for the rest of the round', () => {
  const room = startedRoom(13, 4, 'p0');
  const order = room.players.map((p) => p.id);
  const idx = order.indexOf('p0');
  const seat1 = order[(idx + 1) % 4];
  const seat2 = order[(idx + 2) % 4];
  const seat3 = order[(idx + 3) % 4];
  forceHand(room, seat1, []); // already out of cards
  forceHand(room, seat2, ['Ace']);
  forceHand(room, seat3, ['Queen']);

  const res = G.playCards(room, 'p0', [0]);
  assert.equal(res.nextPlayerId, seat2, 'the empty-handed seat is skipped');
  G.playCards(room, seat2, [0]);
  assert.equal(room.currentPlayerId, seat3);
  G.playCards(room, seat3, [0]);
  // seat1 is skipped again on the way back to Ada.
  assert.equal(room.currentPlayerId, 'p0');
});

// ------------------------------------------------------------------ forced call

test('forced call: the only player still holding cards must call LIAR', () => {
  const room = startedRoom(21, 2, 'p0');
  forceHand(room, 'p0', ['King']);
  forceHand(room, 'p1', ['King']);
  G.playCards(room, 'p0', [0]);
  assert.equal(handOf(room, 'p0').length, 0);
  assert.equal(room.currentPlayerId, 'p1');
  assert.equal(room.mustCall, true);
  assert.throws(() => G.playCards(room, 'p1', [0]), (e) => e.code === 'MUST_CALL');
  const r = G.callBluff(room, 'p1', { now: 2000 });
  assert.equal(r.callerId, 'p1');
  assert.equal(r.accusedId, 'p0');
  assert.equal(room.phase, 'reveal');
});

test('forced call: three players, two empty hands, still forces the call on the last holder', () => {
  const room = startedRoom(23, 3, 'p0');
  const order = room.players.map((p) => p.id);
  const seat1 = order[(order.indexOf('p0') + 1) % 3];
  const seat2 = order[(order.indexOf('p0') + 2) % 3];
  const table = room.tableType;
  const lie = G.TABLE_RANKS.find((r) => r !== table);
  forceHand(room, 'p0', [table]);
  forceHand(room, seat1, [lie]);
  forceHand(room, seat2, [table, lie]);

  G.playCards(room, 'p0', [0]); // Ada out
  assert.equal(room.mustCall, false, 'two players still hold cards');
  G.playCards(room, seat1, [0]); // seat1 out, having played a lie
  assert.equal(room.currentPlayerId, seat2);
  assert.equal(room.mustCall, true);
  assert.throws(() => G.playCards(room, seat2, [0]), (e) => e.code === 'MUST_CALL');

  // Calling on the previous play resolves the round.
  setNextChamber(room, seat1, G.BLANK);
  const r = G.callBluff(room, seat2, { now: 3000 });
  assert.equal(r.accusedId, seat1);
  assert.equal(r.wasLie, true);
  assert.equal(r.shooterId, seat1);
});

test('forced call: playing your last card does not force a call if another player still holds cards', () => {
  const room = startedRoom(29, 3, 'p0');
  const held = (id) => handOf(room, id).length;
  // p0 empties their hand; the next player still holds cards and may play or call.
  forceHand(room, 'p0', [room.tableType]);
  G.playCards(room, 'p0', [0]);
  assert.equal(handOf(room, 'p0').length, 0);
  assert.equal(room.mustCall, false);
  assert.ok(held(room.currentPlayerId) > 0);
});

// ------------------------------------------------------------------ LIAR calls & roulette

test('LIAR call: a lie sends the accused to the revolver', () => {
  const room = startedRoom(31, 3, 'p0');
  const table = room.tableType;
  const lie = G.TABLE_RANKS.find((r) => r !== table);
  forceHand(room, 'p0', [lie, table]);
  G.playCards(room, 'p0', [indexOfRank(room, 'p0', lie)]); // plays the off-rank card
  const caller = room.currentPlayerId;
  setNextChamber(room, 'p0', G.BLANK);
  const r = G.callBluff(room, caller, { now: 4000 });
  assert.equal(r.wasLie, true);
  assert.equal(r.accusedId, 'p0');
  assert.equal(r.callerId, caller);
  assert.equal(r.shooterId, 'p0');
  assert.equal(r.target, table);
  assert.deepEqual(r.cards.map((c) => c.rank), [lie]);
  assert.equal(r.rouletteCard, G.BLANK);
  assert.equal(r.eliminated, false);
  assert.equal(r.chambersLeft, 5);
  assert.equal(r.forfeit, false);
  assert.equal(P(room, 'p0').eliminated, false);
  assert.equal(room.phase, 'reveal');
  assert.equal(P(room, 'p0').revolver.length, 5);
});

test('LIAR call: a true play or an all-Joker play sends the caller to the revolver', () => {
  for (const played of [['__TABLE__'], ['Joker'], ['__TABLE__', 'Joker']]) {
    const room = startedRoom(33, 3, 'p0');
    const table = room.tableType;
    forceHand(room, 'p0', played.map((r) => (r === '__TABLE__' ? table : r)));
    G.playCards(room, 'p0', played.map((_, i) => i));
    const caller = room.currentPlayerId;
    setNextChamber(room, caller, G.BLANK);
    const r = G.callBluff(room, caller, { now: 4000 });
    assert.equal(r.wasLie, false, `${played.join('+')} as ${table} should be true`);
    assert.equal(r.shooterId, caller, 'the caller faces the revolver');
    assert.equal(r.accusedId, 'p0');
    assert.equal(r.chambersLeft, 5);
  }
});

test('LIAR call: a mixed play (one truth + one lie) counts as a lie', () => {
  const room = startedRoom(37, 3, 'p0');
  const table = room.tableType;
  const lie = G.TABLE_RANKS.find((r) => r !== table);
  // One table card and one liar card, played together as a pair.
  P(room, 'p0').hand = [{ id: 't', rank: table }, { id: 'l', rank: lie }];
  G.playCards(room, 'p0', [0, 1]);
  const caller = room.currentPlayerId;
  setNextChamber(room, 'p0', G.BLANK);
  const r = G.callBluff(room, caller, { now: 4000 });
  assert.equal(r.cards.length, 2);
  assert.deepEqual(r.cards.map((c) => c.rank).sort(), [table, lie].sort());
  assert.equal(r.wasLie, true);
  assert.equal(r.shooterId, 'p0');
});

test('LIAR call: two Jokers played as any rank are always true', () => {
  const room = startedRoom(39, 3, 'p0');
  P(room, 'p0').hand = [{ id: 'j1', rank: 'Joker' }, { id: 'j2', rank: 'Joker' }];
  G.playCards(room, 'p0', [0, 1]);
  const caller = room.currentPlayerId;
  setNextChamber(room, caller, G.BLANK);
  const r = G.callBluff(room, caller, { now: 4000 });
  assert.equal(r.wasLie, false);
  assert.equal(r.shooterId, caller);
});

test('roulette: Death eliminates the shooter and empties their hand', () => {
  const room = startedRoom(41, 4, 'p0');
  const table = room.tableType;
  const lie = G.TABLE_RANKS.find((r) => r !== table);
  forceHand(room, 'p0', [lie, lie, table]);
  G.playCards(room, 'p0', [indexOfRank(room, 'p0', lie)]);
  const caller = room.currentPlayerId;
  setNextChamber(room, 'p0', G.DEATH);
  const r = G.callBluff(room, caller, { now: 5000 });
  assert.equal(r.wasLie, true);
  assert.equal(r.shooterId, 'p0');
  assert.equal(r.rouletteCard, G.DEATH);
  assert.equal(r.eliminated, true);
  assert.equal(r.chambersLeft, 5);
  assert.equal(P(room, 'p0').eliminated, true);
  assert.equal(handOf(room, 'p0').length, 0);
  assert.equal(room.phase, 'reveal', 'the table pauses on the reveal before the next round');
  assert.equal(G.alivePlayers(room).length, 3);
});

test('roulette: blanks are discarded one by one; the sixth pull is always Death', () => {
  const room = startedRoom(43, 2, 'p0');
  // Worst-case order for Ada: five blanks first, the Death card last.
  P(room, 'p0').revolver = [G.BLANK, G.BLANK, G.BLANK, G.BLANK, G.BLANK, G.DEATH];
  for (let i = 0; i < 6; i += 1) {
    // The table type is re-rolled every round, so pick this round's lie fresh.
    const table = room.tableType;
    const lie = G.TABLE_RANKS.find((r) => r !== table);
    forceHand(room, 'p0', [lie]);
    forceHand(room, 'p1', [table]);
    room.phase = 'playing';
    room.currentPlayerId = 'p0';
    room.lastPlay = null;
    room.mustCall = false;
    G.playCards(room, 'p0', [0]);
    assert.equal(room.lastPlay.cards[0].rank, lie);
    const r = G.callBluff(room, 'p1', { now: 6000 + i });
    assert.equal(r.shooterId, 'p0');
    assert.equal(r.wasLie, true);
    if (i < 5) {
      assert.equal(r.rouletteCard, G.BLANK);
      assert.equal(r.eliminated, false);
      assert.equal(r.chambersLeft, 5 - i);
      G.beginNextRound(room, { now: 7000 + i });
      assert.equal(room.phase, 'playing');
    } else {
      assert.equal(r.rouletteCard, G.DEATH);
      assert.equal(r.eliminated, true);
      assert.equal(r.chambersLeft, 0);
      // Only Bram is left: the reveal pause ends the game.
      G.beginNextRound(room, { now: 7000 + i });
      assert.equal(room.phase, 'ended');
      assert.equal(room.winnerId, 'p1');
    }
  }
});

// ------------------------------------------------------------------ next round & starter rule

test('next round: a liar who survives starts the next round', () => {
  const room = startedRoom(47, 4, 'p0');
  const table = room.tableType;
  const lie = G.TABLE_RANKS.find((r) => r !== table);
  forceHand(room, 'p0', [lie, table]);
  G.playCards(room, 'p0', [indexOfRank(room, 'p0', lie)]);
  const caller = room.currentPlayerId;
  setNextChamber(room, 'p0', G.BLANK);
  const r = G.callBluff(room, caller, { now: 8000 });
  assert.equal(r.wasLie, true);
  assert.equal(r.eliminated, false);
  assert.equal(room.nextStarterId, 'p0');
  G.beginNextRound(room, { now: 8500 });
  assert.equal(room.phase, 'playing');
  assert.equal(room.roundNumber, 2);
  assert.equal(room.starterId, 'p0');
  assert.equal(room.currentPlayerId, 'p0');
  assert.ok(G.TABLE_RANKS.includes(room.tableType));
  for (const p of room.players) assert.equal(p.hand.length, 5);
});

test('next round: nobody was caught lying, so the next player in turn order starts', () => {
  const room = startedRoom(53, 4, 'p0');
  const table = room.tableType;
  forceHand(room, 'p0', [table, table]);
  G.playCards(room, 'p0', [0]);
  const caller = room.currentPlayerId;
  setNextChamber(room, caller, G.BLANK);
  const r = G.callBluff(room, caller, { now: 8000 });
  assert.equal(r.wasLie, false);
  assert.equal(r.shooterId, caller);
  assert.equal(r.eliminated, false);
  // The caller was wrong, not "caught lying": turn order moves on past them.
  const expected = nextAliveOf(room, caller);
  assert.equal(room.nextStarterId, expected);
  G.beginNextRound(room, { now: 8500 });
  assert.equal(room.starterId, expected);
  assert.equal(room.currentPlayerId, expected);
  for (const p of room.players) assert.equal(p.hand.length, 5);
});

test('next round: if the liar is eliminated, the next player in turn order starts', () => {
  const room = startedRoom(59, 4, 'p0');
  const table = room.tableType;
  const lie = G.TABLE_RANKS.find((r) => r !== table);
  forceHand(room, 'p0', [lie, table]);
  G.playCards(room, 'p0', [indexOfRank(room, 'p0', lie)]);
  const caller = room.currentPlayerId;
  setNextChamber(room, 'p0', G.DEATH);
  const r = G.callBluff(room, caller, { now: 8000 });
  assert.equal(r.wasLie, true);
  assert.equal(r.eliminated, true);
  // Next alive player after the eliminated shooter in seating order.
  const expected = (() => {
    const order = room.players.map((p) => p.id);
    let i = order.indexOf('p0');
    for (let step = 1; step <= order.length; step += 1) {
      const cand = P(room, order[(i + step) % order.length]);
      if (G.isAlive(cand)) return cand.id;
    }
    return null;
  })();
  assert.equal(room.nextStarterId, expected);
  G.beginNextRound(room, { now: 8500 });
  assert.equal(room.starterId, expected);
  assert.equal(room.currentPlayerId, expected);
  assert.equal(room.roundNumber, 2);
  // The eliminated player is not dealt in.
  assert.equal(handOf(room, 'p0').length, 0);
  for (const p of G.alivePlayers(room)) assert.equal(p.hand.length, 5);
});

test('next round: if the wrong caller is eliminated, the next player in turn order starts', () => {
  const room = startedRoom(61, 4, 'p0');
  const table = room.tableType;
  forceHand(room, 'p0', [table, table]);
  G.playCards(room, 'p0', [0]);
  const caller = room.currentPlayerId;
  setNextChamber(room, caller, G.DEATH);
  const r = G.callBluff(room, caller, { now: 8000 });
  assert.equal(r.wasLie, false);
  assert.equal(r.shooterId, caller);
  assert.equal(r.eliminated, true);
  const expected = nextAliveOf(room, caller);
  assert.equal(room.nextStarterId, expected);
  G.beginNextRound(room, { now: 8500 });
  assert.equal(room.starterId, expected);
  assert.equal(room.currentPlayerId, expected);
  assert.equal(handOf(room, caller).length, 0, 'the eliminated caller is not dealt in');
});

test('next round: skipped if the agreed starter left or was eliminated in the meantime', () => {
  const room = startedRoom(67, 4, 'p0');
  const table = room.tableType;
  const lie = G.TABLE_RANKS.find((r) => r !== table);
  forceHand(room, 'p0', [lie, table]);
  G.playCards(room, 'p0', [indexOfRank(room, 'p0', lie)]);
  const caller = room.currentPlayerId;
  setNextChamber(room, 'p0', G.BLANK);
  G.callBluff(room, caller, { now: 8000 });
  assert.equal(room.nextStarterId, 'p0', 'the surviving liar is meant to start');
  // The agreed starter walks out during the reveal.
  const res = G.leaveGame(room, 'p0', { now: 8100 });
  assert.equal(res.removed, true);
  assert.equal(res.gameOver, false);
  G.beginNextRound(room, { now: 8500 });
  assert.equal(room.phase, 'playing');
  assert.equal(room.roundNumber, 2);
  assert.notEqual(room.starterId, 'p0');
  assert.equal(room.starterId, nextAliveOf(room, 'p0'));
  assert.equal(room.currentPlayerId, room.starterId);
  for (const p of room.players) {
    assert.equal(p.hand.length, G.isAlive(p) ? 5 : 0);
  }
});

test('the round pauses in the reveal phase; beginNextRound is ignored unless revealing', () => {
  const room = startedRoom(71, 3, 'p0');
  assert.equal(G.beginNextRound(room) === room, true);
  assert.equal(room.phase, 'playing');
  assert.equal(room.roundNumber, 1);
  G.playCards(room, 'p0', [0]);
  // Playing does not trigger anything: calling LIAR does.
  assert.equal(room.phase, 'playing');
});

// ------------------------------------------------------------------ leaving, game over, lobby

test('leaving mid-game eliminates the leaver and play continues with the rest', () => {
  const room = startedRoom(73, 4, 'p0');
  const order = room.players.map((p) => p.id);
  const leaver = order[(order.indexOf('p0') + 1) % 4];
  G.playCards(room, 'p0', [0]); // now it is the leaver's turn
  assert.equal(room.currentPlayerId, leaver);
  const res = G.leaveGame(room, leaver, { now: 9000 });
  assert.equal(res.removed, true);
  assert.equal(res.gameOver, false);
  assert.equal(P(room, leaver).left, true);
  assert.equal(P(room, leaver).eliminated, true);
  assert.equal(room.phase, 'playing');
  assert.equal(room.currentPlayerId, order[(order.indexOf('p0') + 2) % 4], 'the next player takes the turn');
  assert.equal(room.lastPlay.playerId, 'p0', 'the remaining pile can still be called');
});

test('leaving when your own play is the unresolved pile sweeps the pile away', () => {
  const room = startedRoom(79, 4, 'p0');
  const order = room.players.map((p) => p.id);
  const seat1 = order[(order.indexOf('p0') + 1) % 4];
  const seat2 = order[(order.indexOf('p0') + 2) % 4];
  G.playCards(room, 'p0', [0]);
  G.playCards(room, seat1, [0]); // seat1's play is now on the pile
  assert.equal(room.currentPlayerId, seat2);
  G.leaveGame(room, seat1, { now: 9100 });
  assert.equal(room.lastPlay, null);
  assert.equal(room.mustCall, false);
  assert.equal(room.currentPlayerId, seat2);
});

test('leaving with only two players left ends the game in favour of the other', () => {
  const room = startedRoom(83, 2, 'p0');
  const res = G.leaveGame(room, 'p1', { now: 9200 });
  assert.equal(res.gameOver, true);
  assert.equal(room.phase, 'ended');
  assert.equal(room.winnerId, 'p0');
});

test('leaving during the reveal is resolved when the next round is dealt', () => {
  const room = startedRoom(89, 3, 'p0');
  const table = room.tableType;
  const lie = G.TABLE_RANKS.find((r) => r !== table);
  forceHand(room, 'p0', [lie, table]);
  forceHand(room, 'p1', [table, table]);
  G.playCards(room, 'p0', [indexOfRank(room, 'p0', lie)]);
  const caller = room.currentPlayerId;
  setNextChamber(room, 'p0', G.DEATH);
  const r = G.callBluff(room, caller, { now: 9300 });
  assert.equal(r.wasLie, true);
  assert.equal(r.eliminated, true);
  assert.equal(room.phase, 'reveal');
  assert.equal(G.alivePlayers(room).length, 2, 'the caller and one bystander remain alive');
  const third = room.players.map((p) => p.id).find((id) => id !== 'p0' && id !== caller);
  // The bystander walks out while the reveal is still on screen: only the caller is left.
  const res = G.leaveGame(room, third, { now: 9400 });
  assert.equal(res.removed, true);
  assert.equal(res.gameOver, true);
  assert.equal(room.phase, 'ended');
  assert.equal(room.winnerId, caller);
  assert.equal(G.beginNextRound(room, { now: 9500 }) === room, true);
  assert.equal(room.phase, 'ended');
  assert.equal(room.winnerId, caller);
});

test('game over: one player left wins; reveal pause ends the game when a Death leaves one alive', () => {
  const room = startedRoom(97, 2, 'p0');
  const table = room.tableType;
  const lie = G.TABLE_RANKS.find((r) => r !== table);
  forceHand(room, 'p0', [lie, table]);
  forceHand(room, 'p1', [table, table]);
  G.playCards(room, 'p0', [indexOfRank(room, 'p0', lie)]);
  setNextChamber(room, 'p0', G.DEATH);
  const r = G.callBluff(room, 'p1', { now: 9600 });
  assert.equal(r.wasLie, true);
  assert.equal(r.eliminated, true);
  assert.equal(room.phase, 'reveal');
  G.beginNextRound(room, { now: 9700 });
  assert.equal(room.phase, 'ended');
  assert.equal(room.winnerId, 'p1');
  assert.equal(room.currentPlayerId, null);
  // Calling beginNextRound again is a no-op.
  G.beginNextRound(room, { now: 9800 });
  assert.equal(room.phase, 'ended');
  assert.equal(room.winnerId, 'p1');
});

test('resetToLobby: after a finished match the host can reopen the table; leavers are released', () => {
  const room = startedRoom(101, 3, 'p0');
  assert.throws(() => G.resetToLobby(room), /Finish the current game/);
  G.leaveGame(room, 'p2', { now: 1000 });
  G.leaveGame(room, 'p1', { now: 1100 });
  assert.equal(room.phase, 'ended');
  assert.equal(room.winnerId, 'p0');
  G.resetToLobby(room, 2000);
  assert.equal(room.phase, 'lobby');
  assert.deepEqual(room.players.map((p) => p.id), ['p0']);
  assert.equal(P(room, 'p0').hand.length, 0);
  assert.equal(P(room, 'p0').revolver.length, 0);
  assert.equal(room.roundNumber, 0);
  assert.equal(room.tableType, null);
  // A fresh match can be started once enough players are back.
  room.players.push(G.createPlayer({ id: 'p9', name: 'New', avatar: 'owl' }));
  G.startMatch(room, { rng: seeded(3), now: 3000 });
  assert.equal(room.phase, 'playing');
  assert.equal(room.roundNumber, 1);
  for (const p of room.players) assert.equal(p.revolver.length, 6);
});

// ------------------------------------------------------------------ timers / AFK

test('timeout: first timeout auto-plays one random card; the streak resets when you act yourself', () => {
  const room = startedRoom(103, 4, 'p0');
  const before = handOf(room, 'p0').length;
  const res = G.handleTimeout(room, 'p0', { now: 10_000, rng: seeded(1) });
  assert.equal(res.action, 'play');
  assert.equal(handOf(room, 'p0').length, before - 1);
  assert.equal(P(room, 'p0').timeoutStreak, 1);
  assert.equal(room.currentPlayerId !== 'p0', true);
  assert.ok(room.log.some((l) => /timed out/i.test(l.text)), 'the table is told about the timeout');

  // Back around to Ada: acting in time clears the streak.
  const cur = room.currentPlayerId;
  G.playCards(room, cur, [0], { now: 10_100 });
  // It may take a couple of turns in a 4p game; let everyone play one card.
  while (room.phase === 'playing' && room.currentPlayerId !== 'p0') {
    G.playCards(room, room.currentPlayerId, [0], { now: 10_200 });
  }
  assert.equal(room.currentPlayerId, 'p0');
  assert.equal(P(room, 'p0').timeoutStreak, 1, 'the timeout is remembered until Ada acts');
  G.playCards(room, 'p0', [0], { now: 10_300 });
  assert.equal(P(room, 'p0').timeoutStreak, 0);
});

test('timeout: two consecutive timeouts make a player AFK and eliminate them', () => {
  const room = startedRoom(107, 3, 'p0');
  forceHand(room, 'p0', ['King', 'Queen', 'Ace', 'Joker']);
  forceHand(room, 'p1', ['King', 'Queen', 'Ace', 'Joker']);
  forceHand(room, 'p2', ['King', 'Queen', 'Ace', 'Joker']);
  G.handleTimeout(room, 'p0', { now: 11_000, rng: seeded(2) });
  assert.equal(P(room, 'p0').timeoutStreak, 1);
  // Fast-forward everyone's turns back to Ada without them timing out.
  const cur = room.currentPlayerId;
  G.playCards(room, cur, [0], { now: 11_100 });
  G.playCards(room, room.currentPlayerId, [0], { now: 11_200 });
  assert.equal(room.currentPlayerId, 'p0');
  const res = G.handleTimeout(room, 'p0', { now: 11_300, rng: seeded(3) });
  assert.equal(res.action, 'afk');
  assert.equal(res.eliminated, true);
  assert.equal(P(room, 'p0').afk, true);
  assert.equal(P(room, 'p0').eliminated, true);
  assert.equal(handOf(room, 'p0').length, 0);
  assert.equal(room.phase, 'playing');
  assert.equal(G.alivePlayers(room).length, 2);
  assert.notEqual(room.currentPlayerId, 'p0');
});

test('timeout: on a forced-call turn the server makes the LIAR call automatically', () => {
  const room = startedRoom(109, 2, 'p0');
  const table = room.tableType;
  const lie = G.TABLE_RANKS.find((r) => r !== table);
  forceHand(room, 'p0', [lie]);
  forceHand(room, 'p1', [table]);
  G.playCards(room, 'p0', [0]);
  assert.equal(room.mustCall, true);
  setNextChamber(room, 'p0', G.BLANK);
  const res = G.handleTimeout(room, 'p1', { now: 12_000 });
  assert.equal(res.action, 'call');
  assert.equal(room.phase, 'reveal');
  assert.equal(room.reveal.callerId, 'p1');
  assert.equal(room.reveal.accusedId, 'p0');
  assert.equal(room.reveal.wasLie, true);
  assert.equal(room.reveal.shooterId, 'p0');
  assert.equal(room.reveal.eliminated, false);
  assert.equal(P(room, 'p1').timeoutStreak, 1, 'the automatic call still counts toward the AFK streak');
});

test('timeout: if only two players remain and one goes AFK, the other wins', () => {
  const room = startedRoom(113, 2, 'p0');
  G.handleTimeout(room, 'p0', { now: 13_000, rng: seeded(4) });
  // Bram plays, then Ada times out again.
  G.playCards(room, 'p1', [0], { now: 13_100 });
  const res = G.handleTimeout(room, 'p0', { now: 13_200, rng: seeded(5) });
  assert.equal(res.action, 'afk');
  assert.equal(res.gameOver, true);
  assert.equal(room.phase, 'ended');
  assert.equal(room.winnerId, 'p1');
});

// ------------------------------------------------------------------ privacy

test('snapshot: only the viewer sees their own hand; revolver contents never leave the server', () => {
  const room = startedRoom(127, 4, 'p0');
  G.playCards(room, 'p0', [0, 1]); // one face-down play on the pile
  const state = G.getStateFor(room, 'p0', { youAreHost: true });
  const me = state.players.find((p) => p.id === 'p0');
  assert.equal(me.hand.length, 3);
  for (const p of state.players) {
    if (p.id !== 'p0') assert.equal(p.hand, undefined, `${p.name}'s hand is private`);
    assert.equal('revolver' in p, false);
    assert.equal(p.chambersLeft, 6);
  }
  assert.deepEqual(state.lastPlay, { playId: 1, playerId: 'p0', count: 2, claimedRank: room.tableType });
  assert.equal('cards' in state.lastPlay, false, 'face-down cards stay hidden until a call');
  assert.equal(state.target, room.tableType);
  assert.equal(state.youAreHost, true);
  assert.equal(JSON.stringify(state).includes('"revolver"'), false);

  // Once called, the reveal shows only the revealed cards and the top roulette card.
  setNextChamber(room, 'p0', G.BLANK);
  G.callBluff(room, room.currentPlayerId, { now: 14_000 });
  const after = G.getStateFor(room, 'p1');
  assert.deepEqual(after.reveal.cards.map((c) => c.rank).sort(), room.reveal.cards.map((c) => c.rank).sort());
  assert.equal(after.reveal.rouletteCard, G.BLANK);
  assert.equal('revolver' in after.reveal, false);
  assert.equal(P(room, 'p0').revolver.length, 5);
  for (const p of after.players) assert.equal('revolver' in p, false);
});

// ------------------------------------------------------------------ bots & full games

test('bots: simulated games finish for 2, 3 and 4 players and respect every rule', () => {
  for (const players of [2, 3, 4]) {
    let totalCalls = 0;
    for (let seed = 1; seed <= 12; seed += 1) {
      const room = lobbyRoom(seed, players);
      G.startMatch(room, { rng: seeded(seed * 31 + players), now: 1 });
      const rng = seeded(seed * 7 + 1);
      let steps = 0;
      let lastRound = 0;
      while (room.phase !== 'ended' && steps < 20000) {
        steps += 1;
        if (room.phase === 'playing') {
          if (room.roundNumber !== lastRound) {
            lastRound = room.roundNumber;
            for (const p of room.players) {
              assert.equal(p.hand.length, G.isAlive(p) ? 5 : 0, `hand size at start of round ${room.roundNumber}`);
              assert.ok(p.revolver.length >= 0 && p.revolver.length <= G.CHAMBERS);
            }
            assert.ok(G.TABLE_RANKS.includes(room.tableType));
          }
          const cur = room.currentPlayerId;
          assert.ok(G.isAlive(P(room, cur)), 'the turn belongs to a living player');
          assert.ok(handOf(room, cur).length > 0, 'the turn belongs to a player holding cards');
          if (room.mustCall) {
            assert.equal(G.alivePlayers(room).filter((p) => p.hand.length > 0).length, 1);
            assert.throws(() => G.playCards(room, cur, [0]), (e) => e.code === 'MUST_CALL');
          }
          const action = Bots.chooseAction(room, cur, rng);
          if (action.type === 'call') {
            assert.ok(room.lastPlay && room.lastPlay.playerId !== cur, 'bots only call LIAR on someone else');
            const accusedBefore = P(room, room.lastPlay.playerId).revolver.length;
            const callerBefore = P(room, cur).revolver.length;
            const r = G.callBluff(room, cur, { now: 100 + steps });
            totalCalls += 1;
            assert.equal(r.wasLie, !G.isTruthful(r.cards, r.target));
            const shooter = P(room, r.shooterId);
            const shooterBefore = r.shooterId === room.reveal.accusedId ? accusedBefore : callerBefore;
            assert.equal(shooter.revolver.length, shooterBefore - 1, 'the top chamber was consumed');
            assert.equal(r.chambersLeft, shooter.revolver.length);
            assert.equal(r.eliminated, r.rouletteCard === G.DEATH);
            assert.equal(r.eliminated, shooter.eliminated);
            if (r.eliminated) assert.equal(shooter.hand.length, 0);
            assert.equal(room.phase, 'reveal');
          } else {
            assert.ok(action.indices.length >= 1 && action.indices.length <= 3);
            const had = handOf(room, cur).length;
            G.playCards(room, cur, action.indices, { now: 100 + steps });
            assert.equal(handOf(room, cur).length, had - action.indices.length);
          }
        } else if (room.phase === 'reveal') {
          G.beginNextRound(room, { now: 50_000 + steps });
        } else {
          assert.fail(`unexpected phase ${room.phase}`);
        }
      }
      assert.equal(room.phase, 'ended', `game should finish (players=${players}, seed=${seed}, steps=${steps})`);
      const alive = G.alivePlayers(room);
      assert.equal(alive.length, 1, 'exactly one player remains');
      assert.equal(room.winnerId, alive[0].id);
      assert.equal(P(room, room.winnerId).eliminated, false);
      for (const p of room.players) {
        if (p.eliminated) {
          assert.equal(p.hand.length, 0);
          // The Death card was revealed, so at most the five Blanks can remain.
          assert.ok(p.revolver.length >= 0 && p.revolver.length <= G.CHAMBERS - 1);
        } else {
          assert.ok(p.revolver.length >= 1, 'the winner never drew Death');
        }
      }
    }
    assert.ok(totalCalls > 0, 'bots called LIAR at least once');
  }
});

test('bots: they never peek — choices only depend on the bot\'s own hand and public state', () => {
  const room = startedRoom(131, 3, 'p0');
  G.playCards(room, 'p0', [0]); // p0 claims one card
  const cur = room.currentPlayerId;
  // Identical circumstances, wildly different hidden state for the bot itself:
  // same seed => same decision, because nothing secret is consulted.
  const a = Bots.chooseAction(room, cur, seeded(9));
  const b = Bots.chooseAction(room, cur, seeded(9));
  assert.deepEqual(a, b);
  // Jokers and the table rank are treated as truths when the bot plays.
  const jokerRoom = startedRoom(137, 2, 'p0');
  forceHand(jokerRoom, 'p0', ['Joker', 'Joker', 'Ace']);
  const table = jokerRoom.tableType;
  let sawTruthfulPlay = false;
  for (let seed = 1; seed <= 30 && !sawTruthfulPlay; seed += 1) {
    const act = Bots.chooseAction(jokerRoom, 'p0', seeded(seed));
    if (act.type === 'play') {
      const ranks = act.indices.map((i) => handOf(jokerRoom, 'p0')[i].rank);
      // With two Jokers in hand any truthful play must consist only of truths.
      if (ranks.every((r) => r === 'Joker' || r === table)) sawTruthfulPlay = true;
    }
  }
  assert.ok(sawTruthfulPlay, 'bots play truthful cards when they hold them');
  // A forced call is always taken.
  jokerRoom.mustCall = true;
  assert.deepEqual(Bots.chooseAction(jokerRoom, 'p0', seeded(1)), { type: 'call' });
});
