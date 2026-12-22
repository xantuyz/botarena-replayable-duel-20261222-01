// BotArena duel engine: sealed-bid delivery orders, played twice with seats swapped.
// Pure and deterministic: runDuel(botA, botB, seed) always returns the identical log,
// and hashDuelLog(log) fingerprints it. The screens only render what this file computes.
import { isValidBid, invalidBidReason } from './bot-interface.js';

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const SEAT_PRIORITY = 'A'; // fixed: on equal valid bids, seat A takes the order

// --- seeded randomness (xmur3 seed hash + mulberry32 stream) -------------------
export function seedToInt(seed) {
  const text = String(seed);
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}

export function mulberry32(a) {
  return function next() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- the order sequence: 30 orders, size 1..5 units, ceiling 8..28 points -----
export function createOrderSequence(seed) {
  const rng = mulberry32(seedToInt(`orders:${seed}`));
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    const size = 1 + Math.floor(rng() * 5);
    // Ceiling 8..28, priced around the order: cost (3/unit) plus a margin the
    // bots fight over. Small orders can still be rich, large ones can be thin,
    // and a ceiling at or below cost leaves no valid bid at all.
    const ceiling = Math.min(28, Math.max(8, COST_PER_UNIT * size + 1 + Math.floor(rng() * 13)));
    orders.push({ index: i, size, ceiling });
  }
  return orders;
}

function visibleState(bot, seat, leg, order, capacity, score, history, rng, seed) {
  return {
    seed: String(seed),
    leg,
    orderIndex: order.index,
    ordersLeft: ORDERS_PER_DUEL - order.index - 1,
    order: { size: order.size, ceiling: order.ceiling },
    cost: COST_PER_UNIT * order.size,
    ownCapacity: capacity,
    ownScore: score,
    seat,
    history: history.map((h) => ({ ...h })),
    random: rng,
  };
}

// One playing of the sequence. seatABot holds seat A (tie priority), seatBBot seat B.
// Both start again from 24 capacity units, whatever happened in the other leg.
export function runLeg(seatABot, seatBBot, orders, leg, seed) {
  const rngA = mulberry32(seedToInt(`bot:${seed}:${leg}:${seatABot.id}`));
  const rngB = mulberry32(seedToInt(`bot:${seed}:${leg}:${seatBBot.id}`));
  let capA = START_CAPACITY, capB = START_CAPACITY;
  let scoreA = 0, scoreB = 0;
  const histA = [], histB = [];
  const entries = [];

  for (const order of orders) {
    const cost = COST_PER_UNIT * order.size;
    const stateA = visibleState(seatABot, 'A', leg, order, capA, scoreA, histA, rngA, seed);
    const stateB = visibleState(seatBBot, 'B', leg, order, capB, scoreB, histB, rngB, seed);
    const rawA = seatABot.bid(stateA);
    const rawB = seatBBot.bid(stateB);
    const bidA = isValidBid(rawA, stateA) ? rawA : null;
    const bidB = isValidBid(rawB, stateB) ? rawB : null;

    let winnerSeat = null; // 'A' | 'B' | null (nobody: no valid bid)
    if (bidA !== null && bidB !== null) winnerSeat = bidA <= bidB ? 'A' : 'B'; // tie -> seat A
    else if (bidA !== null) winnerSeat = 'A';
    else if (bidB !== null) winnerSeat = 'B';

    let profitA = 0, profitB = 0;
    if (winnerSeat === 'A') { capA -= order.size; profitA = bidA - cost; scoreA += profitA; }
    if (winnerSeat === 'B') { capB -= order.size; profitB = bidB - cost; scoreB += profitB; }

    const entry = {
      leg, index: order.index, size: order.size, ceiling: order.ceiling, cost,
      bidA, bidB,
      noteA: bidA === null ? invalidBidReason(rawA, stateA) : '',
      noteB: bidB === null ? invalidBidReason(rawB, stateB) : '',
      winnerSeat, profitA, profitB,
      capA, capB, scoreA, scoreB,
    };
    entry.reason = explainOrder(entry, seatABot.name, seatBBot.name);
    entries.push(entry);
    histA.push({ size: order.size, ceiling: order.ceiling, myBid: bidA, oppBid: bidB,
      winner: winnerSeat === 'A' ? 'me' : winnerSeat === 'B' ? 'opp' : 'none', profit: profitA });
    histB.push({ size: order.size, ceiling: order.ceiling, myBid: bidB, oppBid: bidA,
      winner: winnerSeat === 'B' ? 'me' : winnerSeat === 'A' ? 'opp' : 'none', profit: profitB });
  }
  return { leg, seatA: seatABot.id, seatB: seatBBot.id, entries, scoreA, scoreB, capA, capB };
}

// Why an order went the way it did, in one sentence, from the revealed bids.
export function explainOrder(entry, nameA, nameB) {
  const { bidA, bidB, cost, ceiling, size } = entry;
  if (bidA === null && bidB === null) {
    if (ceiling <= cost) return `No valid bid exists: ceiling ${ceiling} is not above cost ${cost} for ${size} units, so the order goes to nobody.`;
    return `Both bots passed or bid invalidly, so the order goes to nobody.`;
  }
  if (bidA !== null && bidB === null) return `${nameA} bid ${bidA}, ${nameB} ${entry.noteB}; the only valid bid wins, profit ${bidA - cost}.`;
  if (bidB !== null && bidA === null) return `${nameB} bid ${bidB}, ${nameA} ${entry.noteA}; the only valid bid wins, profit ${bidB - cost}.`;
  if (bidA === bidB) return `Equal bids at ${bidA}: fixed seat priority gives the order to seat A (${nameA}), profit ${bidA - cost}.`;
  if (bidA < bidB) return `${nameA} underbid ${nameB} ${bidA} to ${bidB}; lowest valid bid wins, profit ${bidA - cost}.`;
  return `${nameB} underbid ${nameA} ${bidB} to ${bidA}; lowest valid bid wins, profit ${bidB - cost}.`;
}

// A full duel: the same 30 orders twice, seats swapped for leg 2.
export function runDuel(botA, botB, seed) {
  const orders = createOrderSequence(seed);
  const leg1 = runLeg(botA, botB, orders, 1, seed);
  const leg2 = runLeg(botB, botA, orders, 2, seed);
  // Totals are reported per bot, not per seat: botA is seat A in leg 1, seat B in leg 2.
  const totalA = leg1.scoreA + leg2.scoreB;
  const totalB = leg1.scoreB + leg2.scoreA;
  const log = {
    format: 'botarena-duel-log/v1',
    seed: String(seed),
    botA: botA.id, botB: botB.id,
    seatPriority: SEAT_PRIORITY,
    orders, legs: [leg1, leg2],
    totalA, totalB,
    winner: totalA > totalB ? botA.id : totalB > totalA ? botB.id : 'draw',
  };
  log.hash = hashDuelLog(log);
  return log;
}

// Short fingerprint of the whole log (cyrb53 over its canonical JSON, hash field aside).
export function hashDuelLog(log) {
  const { hash, ...rest } = log;
  const text = canonicalJson(rest);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  return '{' + Object.keys(value).sort()
    .map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

// --- league + version comparison, both driven by runDuel -----------------------
// Round-robin: every pair in both seat orders, three seeds each (base, base+1, base+2
// as seed strings), league points 3 per win, 1 per draw.
export function roundRobin(bots, baseSeed) {
  const table = new Map(bots.map((b) => [b.id, {
    bot: b, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreFor: 0, scoreAgainst: 0,
  }]));
  const matrix = new Map(); // "aId|bId" -> { wins, draws, losses, scoreFor, scoreAgainst } from a's view
  const duels = [];
  for (const a of bots) for (const b of bots) {
    if (a.id === b.id) continue;
    const cell = { wins: 0, draws: 0, losses: 0, scoreFor: 0, scoreAgainst: 0 };
    for (let s = 0; s < 3; s++) {
      const log = runDuel(a, b, `${baseSeed}-${s}`);
      duels.push(log);
      const row = table.get(a.id);
      row.played++; row.scoreFor += log.totalA; row.scoreAgainst += log.totalB;
      cell.scoreFor += log.totalA; cell.scoreAgainst += log.totalB;
      if (log.winner === a.id) { row.wins++; row.points += 3; cell.wins++; }
      else if (log.winner === 'draw') { row.draws++; row.points += 1; cell.draws++; }
      else { row.losses++; cell.losses++; }
    }
    matrix.set(`${a.id}|${b.id}`, cell);
  }
  const standings = [...table.values()]
    .map((r) => ({ ...r, avgScore: r.played ? r.scoreFor / r.played : 0 }))
    .sort((x, y) => y.points - x.points || y.avgScore - x.avgScore || x.bot.name.localeCompare(y.bot.name));
  return { standings, matrix, duels };
}

// Version X vs version Y against the same opponents on the same seeds, order by order.
export function compareVersions(botX, botY, opponents, seeds) {
  const rows = [];
  const changedOrders = [];
  let totalX = 0, totalY = 0, winsX = 0, winsY = 0, draws = 0;
  for (const opp of opponents) {
    let scoreX = 0, scoreY = 0, oppVsX = 0, oppVsY = 0;
    for (const seed of seeds) {
      const logX = runDuel(botX, opp, seed);
      const logY = runDuel(botY, opp, seed);
      scoreX += logX.totalA; oppVsX += logX.totalB;
      scoreY += logY.totalA; oppVsY += logY.totalB;
      if (logX.winner === botX.id) winsX++; else if (logX.winner === 'draw') draws++;
      if (logY.winner === botY.id) winsY++; else if (logY.winner === 'draw') draws++;
      for (let leg = 0; leg < 2; leg++) {
        for (let i = 0; i < ORDERS_PER_DUEL; i++) {
          const ex = logX.legs[leg].entries[i];
          const ey = logY.legs[leg].entries[i];
          // The version bot is seat A in leg 1 and seat B in leg 2 in both runs.
          const wonX = ex.winnerSeat === (leg === 0 ? 'A' : 'B');
          const wonY = ey.winnerSeat === (leg === 0 ? 'A' : 'B');
          const profitX = leg === 0 ? ex.profitA : ex.profitB;
          const profitY = leg === 0 ? ey.profitA : ey.profitB;
          if (wonX !== wonY || profitX !== profitY) {
            changedOrders.push({
              opponent: opp.name, seed: String(seed), leg: leg + 1, index: i,
              size: ex.size, ceiling: ex.ceiling,
              bidX: leg === 0 ? ex.bidA : ex.bidB, bidY: leg === 0 ? ey.bidA : ey.bidB,
              wonX, wonY, profitX, profitY,
            });
          }
        }
      }
    }
    totalX += scoreX; totalY += scoreY;
    rows.push({ opponent: opp, scoreX, scoreY, oppVsX, oppVsY, diff: scoreY - scoreX });
  }
  return { botX, botY, opponents, seeds, rows, changedOrders, totalX, totalY, diff: totalY - totalX, winsX, winsY, draws };
}

// --- duel-log export / import (Developer page) ---------------------------------
export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

export function importDuelLogJson(text) {
  const log = JSON.parse(text);
  if (!log || log.format !== 'botarena-duel-log/v1') {
    throw new Error('Not a botarena-duel-log/v1 document.');
  }
  if (!Array.isArray(log.orders) || log.orders.length !== ORDERS_PER_DUEL
      || !Array.isArray(log.legs) || log.legs.length !== 2) {
    throw new Error('Log must hold 30 orders and 2 legs.');
  }
  const recomputed = hashDuelLog(log);
  return { log, hashOk: recomputed === log.hash, recomputed };
}
