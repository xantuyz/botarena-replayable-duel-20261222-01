// BotArena built-in bots: four reference strategies plus two later versions of them,
// all deterministic. Each is a defineBot() object whose bid(state) sees only the
// visible state from bot-interface.js and returns an integer bid or PASS.
import { defineBot, PASS } from './bot-interface.js';

const clampBid = (want, state) => {
  if (state.ownCapacity < state.order.size) return PASS;
  const bid = Math.min(want, state.order.ceiling);
  return bid > state.cost ? bid : PASS;
};

// The opponent's remaining capacity is not shown, but the revealed history
// gives it away: 24 minus the sizes of the orders they have already won.
// When they cannot cover this order, any valid bid wins — so bid the ceiling.
export function opponentCapacityLeft(state) {
  const spent = state.history
    .filter((h) => h.winner === 'opp')
    .reduce((sum, h) => sum + h.size, 0);
  return 24 - spent;
}
const ceilingIfOpponentStuck = (state) =>
  opponentCapacityLeft(state) < state.order.size ? clampBid(state.order.ceiling, state) : null;

// Sprint: bids a point over cost to win volume, spends capacity early and often.
export const sprintBot = defineBot({
  id: 'sprint', name: 'Sprint', colour: '#e4572e',
  tagline: 'bids low, wins volume, spends capacity fast',
  bid(state) {
    const extra = state.order.size >= 4 ? 4 : 3;
    return clampBid(state.cost + extra, state);
  },
});

// Sprint v2: same appetite, but skips fat low-ceiling orders that eat capacity.
export const sprintV2Bot = defineBot({
  id: 'sprint-v2', name: 'Sprint v2', colour: '#c2410c',
  tagline: 'volume, but refuses capacity traps',
  bid(state) {
    const stuck = ceilingIfOpponentStuck(state);
    if (stuck !== null) return stuck;
    const density = state.order.ceiling / state.order.size;
    if (state.order.size >= 4 && density < 4.2) return PASS;
    if (state.ownCapacity <= 6 && density < 5) return PASS;
    return clampBid(state.cost + (density > 6 ? 3 : 4), state);
  },
});

// Marge: bids for margin per unit and lets cheap orders go to somebody else.
export const margeBot = defineBot({
  id: 'marge', name: 'Marge', colour: '#7c3aed',
  tagline: 'margin per unit or nothing',
  bid(state) {
    const { size, ceiling } = state.order;
    const marginPerUnit = (ceiling - state.cost) / size;
    if (marginPerUnit < 1.3) return PASS;
    const want = state.cost + Math.ceil(size * 2.1);
    return clampBid(Math.max(want, ceiling - 2), state);
  },
});

// Taktik: adapts to remaining capacity versus orders left, and shades its bid
// toward what the opponent has actually been bidding in the revealed history.
export const taktikBot = defineBot({
  id: 'taktik', name: 'Taktik', colour: '#0f766e',
  tagline: 'adapts to capacity, orders left, your bids',
  bid(state) {
    const { size, ceiling } = state.order;
    if (state.ownCapacity < size) return PASS;
    const stuck = ceilingIfOpponentStuck(state);
    if (stuck !== null) return stuck;
    const density = ceiling / size;
    const capacityPerOrder = state.ownCapacity / (state.ordersLeft + 1);
    let margin = Math.max(3, ceiling - state.cost - 3); // open near the ceiling
    if (capacityPerOrder > 1.6) margin = 3;        // capacity to burn: bid lower
    else if (capacityPerOrder > 1.0) margin = Math.max(3, margin - 2);
    else if (density < 4.5) return PASS;           // scarce capacity: save it
    const oppBids = state.history.map((h) => h.oppBid).filter((b) => b !== null);
    if (oppBids.length >= 3) {
      const oppAvg = oppBids.reduce((a, b) => a + b, 0) / oppBids.length;
      const undercut = Math.floor(oppAvg) - 1;
      if (undercut > state.cost) margin = Math.min(margin, undercut - state.cost);
    }
    if (density > 6.5) margin = Math.max(2, margin - 2); // rich order: fight for it
    return clampBid(state.cost + Math.max(1, margin), state);
  },
});

// Taktik v2: reserves capacity for rich orders still to come, undercuts the
// opponent's median revealed bid instead of the mean, and prices scarcity harder.
export const taktikV2Bot = defineBot({
  id: 'taktik-v2', name: 'Taktik v2', colour: '#115e59',
  tagline: 'reserves capacity, undercuts your median',
  bid(state) {
    const { size, ceiling } = state.order;
    if (state.ownCapacity < size) return PASS;
    const stuck = ceilingIfOpponentStuck(state);
    if (stuck !== null) return stuck;
    const density = ceiling / size;
    const ordersLeft = state.ordersLeft + 1;
    const reserve = Math.min(state.ownCapacity, Math.round(ordersLeft * 0.55));
    if (density < 4.6 && state.ownCapacity <= reserve && ordersLeft > 6) return PASS;
    let margin = Math.max(2, ceiling - state.cost - (density > 5 ? 2 : 1));
    if (state.ownCapacity / ordersLeft > 1.8) margin = Math.min(margin, 3);
    const oppBids = state.history.map((h) => h.oppBid).filter((b) => b !== null)
      .sort((a, b) => a - b);
    if (oppBids.length >= 3) {
      const median = oppBids[Math.floor(oppBids.length / 2)];
      if (median - 1 > state.cost) margin = Math.min(margin, median - 1 - state.cost);
    }
    if (ordersLeft <= 4 && state.ownCapacity >= size) margin = Math.min(margin, 2); // endgame: use it or lose it
    return clampBid(state.cost + Math.max(1, margin), state);
  },
});

// Zufall-fix: seeded pseudo-random margins. Same seed, same bids, every replay.
export const zufallFixBot = defineBot({
  id: 'zufall-fix', name: 'Zufall-fix', colour: '#b45309',
  tagline: 'seeded dice, fixed forever',
  bid(state) {
    if (state.ownCapacity < state.order.size) return PASS;
    const roll = state.random();
    if (roll < 0.14) return PASS;
    const headroom = state.order.ceiling - state.cost;
    if (headroom < 1) return PASS;
    const margin = 1 + Math.floor(state.random() * Math.min(headroom, 7));
    return clampBid(state.cost + margin, state);
  },
});

export const BUILT_IN_BOTS = [sprintBot, margeBot, taktikBot, zufallFixBot, sprintV2Bot, taktikV2Bot];
export const REFERENCE_BOTS = [sprintBot, margeBot, taktikBot, zufallFixBot];
export const botById = (id) => BUILT_IN_BOTS.find((b) => b.id === id) ?? sprintBot;
