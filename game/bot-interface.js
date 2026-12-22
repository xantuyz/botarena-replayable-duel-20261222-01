// BotArena bot interface: a bot is a plain JavaScript object made by defineBot().
// Its bid(state) function receives only the visible state (below) and returns an
// integer bid in points, or PASS (null) to sit the order out. No network, no clock,
// no Math.random: state.random() is the seeded stream, so a duel replays exactly.

export const PASS = null;

export function defineBot({ id, name, tagline, colour, bid }) {
  if (!id || !name || typeof bid !== 'function') {
    throw new Error('defineBot needs { id, name, tagline, colour, bid(state) }');
  }
  return Object.freeze({ id, name, tagline: tagline ?? '', colour: colour ?? '#888', bid });
}

// The visible state handed to bid(state) on every order, and nothing else:
//   state.seed          the duel seed (string, as typed)
//   state.leg           1 or 2 (the sequence is played twice, seats swapped)
//   state.orderIndex    0..29, state.ordersLeft  orders after this one
//   state.order         { size: 1..5 capacity units, ceiling: 8..28 points }
//   state.cost          your cost for this order: 3 points per unit
//   state.ownCapacity   your remaining capacity units (you start each leg with 24)
//   state.ownScore      your running profit in this leg
//   state.seat          'A' or 'B'; seat A wins ties (fixed seat priority)
//   state.history       revealed past orders of this leg:
//                       { size, ceiling, myBid, oppBid, winner: 'me'|'opp'|'none', profit }
//   state.random()      next seeded pseudo-random number in [0, 1)
// A bid counts only when it is an integer, above state.cost, at or below the
// ceiling, and state.ownCapacity covers the order size. Anything else is a pass.
export const VISIBLE_STATE_FIELDS = [
  'seed', 'leg', 'orderIndex', 'ordersLeft', 'order', 'cost',
  'ownCapacity', 'ownScore', 'seat', 'history', 'random',
];

export function isValidBid(bid, state) {
  return Number.isInteger(bid)
    && bid > state.cost
    && bid <= state.order.ceiling
    && state.ownCapacity >= state.order.size;
}

export function invalidBidReason(bid, state) {
  if (bid === PASS || bid === undefined) return 'passed';
  if (!Number.isInteger(bid)) return 'bid was not an integer';
  if (state.ownCapacity < state.order.size) return 'not enough capacity left';
  if (bid <= state.cost) return `bid ${bid} is not above cost ${state.cost}`;
  if (bid > state.order.ceiling) return `bid ${bid} is above the ceiling ${state.order.ceiling}`;
  return 'valid';
}
