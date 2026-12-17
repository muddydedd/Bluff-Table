'use strict';

/**
 * Bot decision making for Bluff Table (Liar's Bar ruleset). Bots only ever see
 * what a seated player can see — their own hand, the table type, public plays
 * and public chamber counts — so they play fair.
 */

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/** 0 = cautious, 1 = bold. Stable per bot so regulars feel consistent. */
function aggression(player) {
  return (hashString(player.name + player.avatar) % 100) / 100;
}

/**
 * @returns {{type: 'call'} | {type: 'play', indices: number[]}}
 */
function chooseAction(game, playerId, rng = Math.random) {
  const me = game.players.find((p) => p.id === playerId);
  if (!me) return { type: 'call' };
  if (game.mustCall) return { type: 'call' };

  const tableType = game.tableType;
  const truth = []; // cards of the table type or Jokers
  const lies = []; // everything else
  me.hand.forEach((card, index) => {
    if (card.rank === tableType || card.rank === 'Joker') truth.push(index);
    else lies.push(index);
  });
  const bold = aggression(me);

  // --- Should the bot call LIAR on the previous play? ---
  const lp = game.lastPlay;
  if (lp && lp.playerId !== me.id) {
    let callChance = 0.16;
    if (lp.count === 1) callChance = 0.07;
    if (lp.count === 2) callChance = 0.24 + bold * 0.1;
    if (lp.count === 3) callChance = 0.46 + bold * 0.2;
    // Holding many cards that match the claim makes a big play less believable.
    if (truth.length >= 3 && lp.count >= 2) callChance += 0.14;
    // A hand with no truthful cards at all is usually a hand full of lies.
    if (truth.length === 0) callChance += 0.12;
    const accused = game.players.find((p) => p.id === lp.playerId);
    // Someone who just emptied their hand was dumping cards — often the bad ones.
    if (accused && accused.hand.length === 0) callChance += 0.08;

    if (rng() < Math.min(0.86, callChance)) return { type: 'call' };
  }

  // --- Otherwise play 1-3 cards. Truthful when possible, with occasional bluffs. ---
  const playable = truth.length + lies.length;
  if (playable <= 0) return { type: 'call' };

  // A freshly dealt hand can almost always claim truthfully. When the table type
  // dries up, bots get creative.
  const bluffChance = truth.length === 0 ? 1 : (lies.length >= 2 ? 0.12 + bold * 0.14 : 0.03);
  const wantBluff = rng() < bluffChance;

  if (wantBluff && lies.length > 0) {
    // Bluff with 1 card, or 2 when feeling bold and holding enough junk.
    const count = Math.min(lies.length, bold > 0.62 && rng() < 0.28 ? 2 : 1);
    const shuffled = lies.slice().sort(() => rng() - 0.5);
    return { type: 'play', indices: shuffled.slice(0, Math.max(1, count)) };
  }

  if (truth.length > 0) {
    // Prefer shedding real cards; with several matches, sometimes dump 2-3.
    let count = 1;
    const roll = rng();
    if (truth.length >= 2 && roll < 0.34 + bold * 0.12) count = 2;
    if (truth.length >= 3 && roll < 0.16 + bold * 0.1) count = 3;
    count = Math.min(count, Math.min(3, truth.length));
    // Jokers go last so the bot keeps flexible cards, unless it wants to empty quickly.
    const ordered = truth
      .slice()
      .sort((a, b) => Number(me.hand[a].rank === 'Joker') - Number(me.hand[b].rank === 'Joker'));
    return { type: 'play', indices: ordered.slice(0, count) };
  }

  // Fallback: no truthful cards and not bluffing — play one random card.
  const indices = me.hand.map((_, i) => i);
  return { type: 'play', indices: [indices[Math.floor(rng() * indices.length)]] };
}

module.exports = { chooseAction, aggression };
