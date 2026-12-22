// BotArena screens: Arena (live duel), Replay, Leaderboard, Version comparison and
// Developer. Every number on every screen comes from duel-engine.js runDuel() /
// roundRobin() / compareVersions() — nothing is hard-coded or mocked.
import { runDuel, roundRobin, compareVersions, exportDuelLogJson, importDuelLogJson, START_CAPACITY } from './duel-engine.js';
import { BUILT_IN_BOTS, botById } from './built-in-bots.js';
import { VISIBLE_STATE_FIELDS } from './bot-interface.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const params = new URLSearchParams(location.search);

const state = {
  screen: 'arena',
  arena: { aId: 'taktik', bId: 'sprint', seed: params.get('seed') || '4242', step: 11, playing: false, timer: null, log: null },
  replay: { aId: 'taktik', bId: 'sprint', seed: params.get('seed') || '4242', step: 38, log: null },
  league: { seed: '1000', result: null },
  compare: { xId: 'taktik', yId: 'taktik-v2', seed: '700', result: null },
};

function botOptions(selectedId) {
  return BUILT_IN_BOTS.map((b) =>
    `<option value="${b.id}"${b.id === selectedId ? ' selected' : ''}>${esc(b.name)}</option>`).join('');
}

// Position helpers: step counts revealed orders across both legs (0..60).
function entryAt(log, step) { // the last revealed entry, or null at step 0
  if (step <= 0) return null;
  const leg = step <= 30 ? 0 : 1;
  return log.legs[leg].entries[(step - 1) % 30];
}
function legOfStep(step) { return step > 30 ? 1 : 0; }
function seatBots(log, leg) {
  return leg === 0
    ? { seatA: botById(log.botA), seatB: botById(log.botB) }
    : { seatA: botById(log.botB), seatB: botById(log.botA) };
}
// Running totals per bot (not per seat) after `step` revealed orders.
function totalsAt(log, step) {
  let totalA = 0, totalB = 0;
  for (let s = 1; s <= step; s++) {
    const e = entryAt(log, s);
    if (e.leg === 1) { totalA += e.profitA; totalB += e.profitB; }
    else { totalB += e.profitA; totalA += e.profitB; }
  }
  return { totalA, totalB };
}
function capacitiesAt(log, step) {
  const leg = legOfStep(Math.max(step, 1));
  const revealedInLeg = step === 0 ? 0 : ((step - 1) % 30) + 1;
  if (revealedInLeg === 0) return { capSeatA: START_CAPACITY, capSeatB: START_CAPACITY, leg };
  const e = log.legs[leg].entries[revealedInLeg - 1];
  return { capSeatA: e.capA, capSeatB: e.capB, leg };
}

function timelineHtml(log, step, clickable) {
  const rows = log.legs.map((leg, legIdx) => {
    const { seatA, seatB } = seatBots(log, legIdx);
    const cells = leg.entries.map((e) => {
      const globalStep = legIdx * 30 + e.index + 1;
      const cls = ['ticket-cell'];
      if (globalStep <= step) cls.push(e.winnerSeat === 'A' ? 'won-a' : e.winnerSeat === 'B' ? 'won-b' : 'nobody');
      else cls.push('future');
      if (globalStep === step) cls.push('current');
      const bid = globalStep > step ? '·' : e.winnerSeat === 'A' ? e.bidA : e.winnerSeat === 'B' ? e.bidB : '—';
      const title = `Leg ${legIdx + 1} order ${e.index + 1}: ${e.size}u ceiling ${e.ceiling}, bids ${e.bidA ?? 'pass'} / ${e.bidB ?? 'pass'}`;
      return `<button class="${cls.join(' ')}" data-goto="${globalStep}" title="${esc(title)}" ${clickable ? '' : 'tabindex="-1"'}>${e.size}u<small>${bid}</small></button>`;
    }).join('');
    return `<div class="leg-row"><div class="leg-label">Leg ${legIdx + 1} · ${esc(seatA.name)} seats A</div><div class="tickets">${cells}</div></div>`;
  }).join('');
  return `<div class="timeline"><h3>All 60 orders — cell = size / winning bid · coral seat A · teal seat B · grey nobody</h3>${rows}</div>`;
}

function logTableHtml(log, step, lastN) {
  const rows = [];
  for (let s = Math.max(1, step - lastN + 1); s <= step; s++) {
    const e = entryAt(log, s);
    const { seatA, seatB } = seatBots(log, e.leg - 1);
    const winner = e.winnerSeat === 'A' ? `<span class="winner-a">${esc(seatA.name)}</span>`
      : e.winnerSeat === 'B' ? `<span class="winner-b">${esc(seatB.name)}</span>` : '<span class="muted">nobody</span>';
    const profit = e.winnerSeat === 'A' ? e.profitA : e.winnerSeat === 'B' ? e.profitB : 0;
    rows.push(`<tr class="${s === step ? 'current-row' : ''}"><td>L${e.leg} #${e.index + 1}</td>
      <td>${e.size}u</td><td>${e.ceiling}</td><td>${e.cost}</td>
      <td>${e.bidA ?? 'pass'}</td><td>${e.bidB ?? 'pass'}</td><td>${winner}</td>
      <td>${profit ? '+' + profit : '0'}</td><td>${e.capA} / ${e.capB}</td><td>${e.scoreA} / ${e.scoreB}</td></tr>`);
  }
  const { seatA, seatB } = seatBots(log, legOfStep(Math.max(step, 1)));
  return `<table><thead><tr><th>Order</th><th>Size</th><th>Ceil</th><th>Cost</th>
    <th>${esc(seatA.name)} bid</th><th>${esc(seatB.name)} bid</th><th>Winner</th><th>Profit</th>
    <th>Capacity A/B</th><th>Leg score A/B</th></tr></thead><tbody>${rows.join('') || '<tr><td colspan="10" class="muted">No order revealed yet — press Step or Play.</td></tr>'}</tbody></table>`;
}

function botCardHtml(bot, seat, capacity, legScore, totalScore, entry, isSeatA) {
  const bid = entry ? (isSeatA ? entry.bidA : entry.bidB) : null;
  const note = entry ? (isSeatA ? entry.noteA : entry.noteB) : '';
  const won = entry && entry.winnerSeat === seat;
  const profit = entry ? (isSeatA ? entry.profitA : entry.profitB) : 0;
  const cells = Array.from({ length: START_CAPACITY }, (_, i) =>
    `<i class="${i < capacity ? (isSeatA ? 'full-a' : 'full-b') : ''}"></i>`).join('');
  return `<article class="bot-card ${isSeatA ? 'seat-a' : 'seat-b'}">
    ${won ? '<div class="winner-flag">WINS ORDER</div>' : ''}
    <div class="seat-tag">Seat ${seat}${seat === 'A' ? ' · tie priority' : ''}</div>
    <h2><span class="bot-dot" style="background:${bot.colour}"></span>${esc(bot.name)}</h2>
    <p class="tagline">${esc(bot.tagline)}</p>
    <div class="big-numbers">
      <div><div class="num">${totalScore}</div><div class="lbl">duel score</div></div>
      <div><div class="num">${legScore}</div><div class="lbl">this leg</div></div>
      <div><div class="num">${capacity}<span style="font-size:20px;color:var(--ink-soft)">/24</span></div><div class="lbl">capacity left</div></div>
    </div>
    <div class="cap-bar" aria-label="Capacity ${capacity} of 24">${cells}</div>
    <div class="bid-reveal ${entry ? (won ? 'won' : 'lost') : ''}">
      ${entry ? (bid !== null
        ? `bid <span class="bid">${bid}</span>${won ? ` · profit +${profit}` : ' · beaten'}`
        : `no valid bid <span class="muted">(${esc(note)})</span>`)
      : 'waiting for the first order…'}
    </div>
  </article>`;
}

// ---------------- Arena ----------------
function renderArena() {
  const a = state.arena;
  a.log = runDuel(botById(a.aId), botById(a.bId), a.seed);
  const log = a.log;
  const entry = entryAt(log, a.step);
  const leg = legOfStep(Math.max(a.step, 1));
  const { seatA, seatB } = seatBots(log, leg);
  const { totalA, totalB } = totalsAt(log, a.step);
  const { capSeatA, capSeatB } = capacitiesAt(log, a.step);
  const legScoreA = entry && entry.leg === leg + 1 ? entry.scoreA : 0;
  const legScoreB = entry && entry.leg === leg + 1 ? entry.scoreB : 0;
  const totalSeatA = leg === 0 ? totalA : totalB;
  const totalSeatB = leg === 0 ? totalB : totalA;
  const nextOrder = a.step < 60 ? log.orders[a.step % 30] : null;
  const shownOrder = entry ?? log.orders[0];
  const finished = a.step >= 60;
  const verdict = finished
    ? (log.winner === 'draw' ? `Draw, ${log.totalA} – ${log.totalB}.`
      : `${esc(botById(log.winner).name)} wins the duel ${Math.max(log.totalA, log.totalB)} – ${Math.min(log.totalA, log.totalB)}.`)
    : entry ? esc(entry.reason) : 'Sealed bids: both bots bid blind, lowest valid bid takes the order.';

  $('#screen-arena').innerHTML = `
    <div class="controls">
      <label class="field">Bot A (leg 1 seat A)<select id="arena-a">${botOptions(a.aId)}</select></label>
      <label class="field">Bot B<select id="arena-b">${botOptions(a.bId)}</select></label>
      <label class="field">Seed<input id="arena-seed" class="seed-input" value="${esc(a.seed)}"></label>
      <button class="btn" id="arena-random-seed">New seed</button>
      <div class="transport">
        <span class="progress-label">Leg ${leg + 1} · order ${entry ? entry.index + 1 : 0}/30 · ${a.step}/60 revealed</span>
        <button id="arena-back" ${a.step === 0 ? 'disabled' : ''}>◀ Step back</button>
        <button id="arena-play" class="primary">${a.playing ? '❚❚ Pause' : '▶ Play'}</button>
        <button id="arena-fwd" ${finished ? 'disabled' : ''}>Step ▶</button>
        <button id="arena-reset">Restart</button>
      </div>
    </div>
    <div class="stage">
      ${botCardHtml(seatA, 'A', capSeatA, legScoreA, totalSeatA, entry, true)}
      <div class="order-ticket">
        <div class="ticket-head">${finished ? 'Duel finished' : entry ? `Order ${entry.index + 1} of 30 · leg ${entry.leg}` : 'First order on the block'}</div>
        <div class="ticket-size">${shownOrder.size}<small> units</small></div>
        <div class="units">${Array.from({ length: 5 }, (_, i) => `<i class="${i < shownOrder.size ? 'on' : ''}"></i>`).join('')}</div>
        <div class="ticket-rows">
          <div><div class="num">${shownOrder.ceiling}</div><div class="lbl">ceiling</div></div>
          <div><div class="num">${shownOrder.size * 3}</div><div class="lbl">cost 3/unit</div></div>
          <div><div class="num">${Math.max(0, shownOrder.ceiling - shownOrder.size * 3 - 1)}</div><div class="lbl">max profit</div></div>
        </div>
        <p class="ticket-verdict">${verdict}</p>
        ${nextOrder && !finished ? `<div class="muted" style="font-size:13px;font-weight:700">next: ${nextOrder.size}u · ceiling ${nextOrder.ceiling}</div>` : ''}
      </div>
      ${botCardHtml(seatB, 'B', capSeatB, legScoreB, totalSeatB, entry, false)}
    </div>
    ${timelineHtml(log, a.step, true)}
    <div class="lower">
      <div class="panel"><h3>Revealed orders — bids, winner, capacity, running score</h3>${logTableHtml(log, a.step, 6)}</div>
      <div class="panel"><h3>Duel identity — replay it from the seed</h3>
        <div class="score-line">${esc(botById(log.botA).name)} <span class="num">${totalA}</span> — <span class="num">${totalB}</span> ${esc(botById(log.botB).name)}
        <span class="muted" style="font-size:14px">(final ${log.totalA} – ${log.totalB}${log.winner === 'draw' ? ', draw' : ', ' + esc(botById(log.winner).name) + ' wins'})</span></div>
        <div class="hash-line">seed <code>${esc(log.seed)}</code> · log hash <code>${log.hash.slice(0, 12)}</code></div>
        <p class="method-note">Same seed + same two bots = byte-identical log, every time. Leg 2 replays the
        same 30 orders with seats swapped and capacity reset to 24; seat A wins equal bids in both legs.</p>
        <button class="btn" id="arena-to-replay">Open this duel in Replay</button>
      </div>
    </div>`;

  $('#chip-seed').textContent = log.seed;
  $('#chip-hash').textContent = log.hash.slice(0, 12);
  $('#arena-a').onchange = (e) => { a.aId = e.target.value; a.step = 0; stopPlay(); renderArena(); };
  $('#arena-b').onchange = (e) => { a.bId = e.target.value; a.step = 0; stopPlay(); renderArena(); };
  $('#arena-seed').onchange = (e) => { a.seed = e.target.value.trim() || '4242'; a.step = 0; stopPlay(); renderArena(); };
  $('#arena-random-seed').onclick = () => { a.seed = String(1000 + Math.floor(Math.random() * 9000)); a.step = 0; renderArena(); };
  $('#arena-back').onclick = () => { a.step = Math.max(0, a.step - 1); renderArena(); };
  $('#arena-fwd').onclick = () => { a.step = Math.min(60, a.step + 1); renderArena(); };
  $('#arena-reset').onclick = () => { a.step = 0; stopPlay(); renderArena(); };
  $('#arena-play').onclick = () => (a.playing ? (stopPlay(), renderArena()) : startPlay());
  $('#arena-to-replay').onclick = () => {
    state.replay = { ...state.replay, aId: a.aId, bId: a.bId, seed: a.seed, step: Math.max(1, a.step) };
    switchScreen('replay');
  };
  document.querySelectorAll('#screen-arena [data-goto]').forEach((el) => {
    el.onclick = () => { a.step = Number(el.dataset.goto); renderArena(); };
  });
}
function startPlay() {
  const a = state.arena;
  if (a.step >= 60) a.step = 0;
  a.playing = true;
  a.timer = setInterval(() => {
    a.step = Math.min(60, a.step + 1);
    if (a.step >= 60) stopPlay();
    renderArena();
  }, 850);
  renderArena();
}
function stopPlay() {
  state.arena.playing = false;
  if (state.arena.timer) clearInterval(state.arena.timer);
  state.arena.timer = null;
}

// ---------------- Replay ----------------
function renderReplay() {
  const r = state.replay;
  r.log = runDuel(botById(r.aId), botById(r.bId), r.seed);
  const log = r.log;
  const entry = entryAt(log, r.step) ?? log.legs[0].entries[0];
  const { seatA, seatB } = seatBots(log, entry.leg - 1);
  const { totalA, totalB } = totalsAt(log, r.step);
  $('#screen-replay').innerHTML = `
    <div class="controls">
      <label class="field">Bot A<select id="replay-a">${botOptions(r.aId)}</select></label>
      <label class="field">Bot B<select id="replay-b">${botOptions(r.bId)}</select></label>
      <label class="field">Replay from seed<input id="replay-seed" class="seed-input" value="${esc(r.seed)}"></label>
      <div class="transport">
        <span class="progress-label">Leg ${entry.leg} · order ${entry.index + 1}/30</span>
        <button id="replay-back" ${r.step <= 1 ? 'disabled' : ''}>◀ Prev order</button>
        <button id="replay-fwd" ${r.step >= 60 ? 'disabled' : ''}>Next order ▶</button>
      </div>
    </div>
    <div class="replay-banner">
      <div><div class="lbl">Seed</div><div class="huge">${esc(log.seed)}</div></div>
      <div><div class="lbl">Duel-log hash</div><div class="huge">${log.hash.slice(0, 12)}</div></div>
      <div class="why">Leg ${entry.leg}, order ${entry.index + 1}: ${entry.size} units, ceiling ${entry.ceiling},
        cost ${entry.cost}. ${esc(entry.reason)}
        <div style="font-size:15px;color:#c9d8dc;margin-top:4px">Running duel score:
        ${esc(botById(log.botA).name)} ${totalA} — ${totalB} ${esc(botById(log.botB).name)}
        · final ${log.totalA} – ${log.totalB} (${log.winner === 'draw' ? 'draw' : esc(botById(log.winner).name) + ' wins'})
        · capacity after this order: ${esc(seatA.name)} ${entry.capA}/24, ${esc(seatB.name)} ${entry.capB}/24</div>
      </div>
    </div>
    <input type="range" id="replay-slider" min="1" max="60" value="${r.step}" aria-label="Step through every order">
    ${timelineHtml(log, r.step, true)}
    <div class="panel" style="margin-top:10px"><h3>Orders around the replay cursor — why each was won or lost is in the banner above</h3>
      ${logTableHtml(log, Math.min(60, r.step + 3), 7)}</div>`;
  $('#chip-seed').textContent = log.seed;
  $('#chip-hash').textContent = log.hash.slice(0, 12);
  $('#replay-a').onchange = (e) => { r.aId = e.target.value; renderReplay(); };
  $('#replay-b').onchange = (e) => { r.bId = e.target.value; renderReplay(); };
  $('#replay-seed').onchange = (e) => { r.seed = e.target.value.trim() || '4242'; renderReplay(); };
  $('#replay-back').onclick = () => { r.step = Math.max(1, r.step - 1); renderReplay(); };
  $('#replay-fwd').onclick = () => { r.step = Math.min(60, r.step + 1); renderReplay(); };
  $('#replay-slider').oninput = (e) => { r.step = Number(e.target.value); renderReplay(); };
  document.querySelectorAll('#screen-replay [data-goto]').forEach((el) => {
    el.onclick = () => { r.step = Number(el.dataset.goto); renderReplay(); };
  });
}

// ---------------- Leaderboard ----------------
function renderLeaderboard() {
  const l = state.league;
  l.result = roundRobin(BUILT_IN_BOTS, l.seed);
  const { standings, matrix } = l.result;
  const rows = standings.map((r, i) => `<tr class="${i === 0 ? 'champion' : ''}">
    <td><span class="rank-badge">${i + 1}</span> <span class="bot-dot" style="background:${r.bot.colour}"></span><strong>${esc(r.bot.name)}</strong>
      <span class="muted" style="font-size:12.5px">${esc(r.bot.tagline)}</span></td>
    <td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td>
    <td><strong>${r.points}</strong></td><td>${r.avgScore.toFixed(1)}</td>
    <td>${r.scoreFor} / ${r.scoreAgainst}</td></tr>`).join('');
  const head = BUILT_IN_BOTS.map((b) => `<th>${esc(b.name.replace(' v2', '²'))}</th>`).join('');
  const matrixRows = BUILT_IN_BOTS.map((a) => `<tr><td><span class="bot-dot" style="background:${a.colour}"></span><strong>${esc(a.name)}</strong></td>${
    BUILT_IN_BOTS.map((b) => {
      if (a.id === b.id) return '<td class="self">—</td>';
      const c = matrix.get(`${a.id}|${b.id}`);
      const cls = c.wins > c.losses ? 'cell-win' : c.wins < c.losses ? 'cell-loss' : 'cell-draw';
      return `<td class="${cls}" title="${esc(a.name)} vs ${esc(b.name)}: score ${c.scoreFor}–${c.scoreAgainst}">${c.wins}W ${c.draws}D ${c.losses}L</td>`;
    }).join('')}</tr>`).join('');
  $('#screen-leaderboard').innerHTML = `
    <div class="controls">
      <label class="field">League base seed<input id="league-seed" class="seed-input" value="${esc(l.seed)}"></label>
      <span class="progress-label">Round-robin: every pair, both seat orders, seeds ${esc(l.seed)}-0 / -1 / -2 · 3 pts win, 1 pt draw</span>
    </div>
    <div class="two-col">
      <div class="panel"><h3>Standings — wins, draws, losses, league points, average score</h3>
        <table><thead><tr><th>Bot</th><th>P</th><th>W</th><th>D</th><th>L</th><th>Pts</th><th>Avg score</th><th>For / against</th></tr></thead>
        <tbody>${rows}</tbody></table>
        <p class="method-note">Each duel is the full discipline: 30 orders, then the same 30 with seats swapped.
        “Both seat orders” runs A-vs-B and B-vs-A, so the fixed seat-A tie priority helps each bot equally.
        Change the base seed and the whole league re-runs deterministically.</p>
      </div>
      <div class="panel"><h3>Head-to-head matrix (row bot's record, 3 duels per cell)</h3>
        <table class="matrix"><thead><tr><th></th>${head}</tr></thead><tbody>${matrixRows}</tbody></table>
        <p class="method-note">Green = winning record, red = losing, amber = level. Hover a cell for total score for–against.</p>
      </div>
    </div>`;
  $('#league-seed').onchange = (e) => { l.seed = e.target.value.trim() || '1000'; renderLeaderboard(); };
}

// ---------------- Version comparison ----------------
function renderCompare() {
  const c = state.compare;
  const botX = botById(c.xId), botY = botById(c.yId);
  const opponents = BUILT_IN_BOTS.filter((b) => b.id !== c.xId && b.id !== c.yId).slice(0, 3);
  const seeds = [0, 1, 2].map((i) => `${c.seed}-${i}`);
  c.result = compareVersions(botX, botY, opponents, seeds);
  const r = c.result;
  const rows = r.rows.map((row) => `<tr><td><span class="bot-dot" style="background:${row.opponent.colour}"></span><strong>${esc(row.opponent.name)}</strong></td>
    <td>${row.scoreX} <span class="muted">(opp ${row.oppVsX})</span></td>
    <td>${row.scoreY} <span class="muted">(opp ${row.oppVsY})</span></td>
    <td class="${row.diff > 0 ? 'diff-pos' : row.diff < 0 ? 'diff-neg' : ''}">${row.diff > 0 ? '+' : ''}${row.diff}</td></tr>`).join('');
  const changed = r.changedOrders.slice(0, 13).map((o) => `<tr>
    <td>${esc(o.opponent)}</td><td>${esc(o.seed)}</td><td>L${o.leg} #${o.index + 1}</td>
    <td>${o.size}u / ceil ${o.ceiling}</td>
    <td>${o.bidX ?? 'pass'}${o.wonX ? ' ✓ +' + o.profitX : ''}</td>
    <td>${o.bidY ?? 'pass'}${o.wonY ? ' ✓ +' + o.profitY : ''}</td>
    <td class="${o.profitY - o.profitX > 0 ? 'diff-pos' : o.profitY - o.profitX < 0 ? 'diff-neg' : ''}">${o.profitY - o.profitX > 0 ? '+' : ''}${o.profitY - o.profitX}</td></tr>`).join('');
  $('#screen-compare').innerHTML = `
    <div class="controls">
      <label class="field">Version X<select id="compare-x">${botOptions(c.xId)}</select></label>
      <label class="field">Version Y<select id="compare-y">${botOptions(c.yId)}</select></label>
      <label class="field">Seed base<input id="compare-seed" class="seed-input" value="${esc(c.seed)}"></label>
      <span class="progress-label">Same 3 opponents, same seeds (${seeds.map(esc).join(', ')}) — only the version changes</span>
    </div>
    <div class="compare-hero">
      <div class="version-card"><h2><span class="bot-dot" style="background:${botX.colour}"></span>${esc(botX.name)} <span class="muted" style="font-size:16px">version X</span></h2>
        <div class="total">${r.totalX}</div><div class="muted" style="font-weight:700">total score vs the 3 opponents · ${r.winsX} duel wins</div></div>
      <div class="vs-badge"><div class="vs">VS</div><div class="diff">Y − X = ${r.diff > 0 ? '+' : ''}${r.diff} points</div>
        <div style="color:#c9d8dc;font-weight:700;margin-top:6px">${r.changedOrders.length} orders changed</div></div>
      <div class="version-card"><h2><span class="bot-dot" style="background:${botY.colour}"></span>${esc(botY.name)} <span class="muted" style="font-size:16px">version Y</span></h2>
        <div class="total">${r.totalY}</div><div class="muted" style="font-weight:700">total score vs the 3 opponents · ${r.winsY} duel wins</div></div>
    </div>
    <div class="two-col">
      <div class="panel"><h3>Per opponent — identical tasks, both versions</h3>
        <table><thead><tr><th>Opponent</th><th>${esc(botX.name)} score</th><th>${esc(botY.name)} score</th><th>Diff Y−X</th></tr></thead>
        <tbody>${rows}</tbody></table>
        <p class="method-note">Each cell is 3 full duels (both legs) on seeds ${seeds.map(esc).join(', ')}.
        Because the order sequences are identical, every point of difference is the version change itself.</p>
      </div>
      <div class="panel"><h3>Orders where the result changed (first ${Math.min(13, r.changedOrders.length)} of ${r.changedOrders.length})</h3>
        <div class="changed-list"><table><thead><tr><th>Vs</th><th>Seed</th><th>Order</th><th>Size/ceil</th>
        <th>${esc(botX.name)}</th><th>${esc(botY.name)}</th><th>Δ profit</th></tr></thead>
        <tbody>${changed || '<tr><td colspan="7" class="muted">No order changed — the versions bid identically here.</td></tr>'}</tbody></table></div>
      </div>
    </div>`;
  $('#compare-x').onchange = (e) => { c.xId = e.target.value; renderCompare(); };
  $('#compare-y').onchange = (e) => { c.yId = e.target.value; renderCompare(); };
  $('#compare-seed').onchange = (e) => { c.seed = e.target.value.trim() || '700'; renderCompare(); };
}

// ---------------- Developer ----------------
function renderDeveloper() {
  const log = state.arena.log ?? runDuel(botById(state.arena.aId), botById(state.arena.bId), state.arena.seed);
  $('#screen-developer').innerHTML = `
    <div class="dev-grid">
      <div class="panel"><h3>The bot interface — a JavaScript function of the visible state</h3>
<pre class="code"><span class="kw">import</span> { defineBot, PASS } <span class="kw">from</span> './bot-interface.js';

<span class="kw">export const</span> myBot = defineBot({
  id: 'my-bot', name: 'My Bot',
  tagline: 'what it tries to do',
  bid(state) {
    <span class="cm">// state: ${VISIBLE_STATE_FIELDS.join(', ')}</span>
    <span class="kw">if</span> (state.ownCapacity &lt; state.order.size) <span class="kw">return</span> PASS;
    <span class="kw">const</span> margin = state.ordersLeft &lt; 5 ? 1 : 2;
    <span class="kw">const</span> bid = state.cost + margin;   <span class="cm">// cost = 3 × size</span>
    <span class="kw">return</span> bid &lt;= state.order.ceiling ? bid : PASS;
  },
});</pre>
        <p class="method-note">A bid counts only when it is an integer, above cost (3/unit), at or below the
        ceiling, with enough capacity left; anything else is a pass. Lowest valid bid wins, seat A wins ties.
        Use <code>state.random()</code> — the seeded stream — never <code>Math.random()</code>, or your duel
        stops replaying. Add the bot to <code>BUILT_IN_BOTS</code> in <code>built-in-bots.js</code> and it
        appears in every screen, league and comparison.</p>
        <table><thead><tr><th>Visible state field</th><th>Meaning</th></tr></thead><tbody>
          <tr><td><code>order</code></td><td>{ size 1–5, ceiling 8–28 } for this order</td></tr>
          <tr><td><code>cost / ownCapacity / ownScore</code></td><td>3×size · units left (start 24) · leg profit</td></tr>
          <tr><td><code>leg / orderIndex / ordersLeft</code></td><td>1 or 2 (seats swapped) · 0–29 · orders after this</td></tr>
          <tr><td><code>seat / history</code></td><td>'A' wins ties · revealed past bids, both sides</td></tr>
          <tr><td><code>seed / random()</code></td><td>duel seed · seeded pseudo-random in [0, 1)</td></tr>
        </tbody></table>
      </div>
      <div class="panel"><h3>Duel log — JSON export / import</h3>
        <p class="method-note" style="margin-top:0">Current Arena duel: ${esc(botById(log.botA).name)} vs
        ${esc(botById(log.botB).name)}, seed <strong>${esc(log.seed)}</strong>, hash <code>${log.hash.slice(0, 12)}</code>,
        final ${log.totalA} – ${log.totalB}. Export it, edit nothing, import it back: the hash is recomputed
        and must match, or the log was tampered with.</p>
        <textarea class="log-json" id="dev-json" aria-label="Duel log JSON" placeholder="Export fills this box; paste a duel log here to import it."></textarea>
        <div class="dev-actions">
          <button class="btn primary" id="dev-export">Export duel log JSON</button>
          <button class="btn" id="dev-download">Download .json</button>
          <button class="btn" id="dev-import">Import &amp; verify hash</button>
          <label class="btn" style="display:inline-block">Import file<input type="file" id="dev-file" accept=".json,application/json" hidden></label>
        </div>
        <div class="status-msg" id="dev-status" role="status"></div>
      </div>
    </div>`;
  const status = (msg, ok) => { const el = $('#dev-status'); el.textContent = msg; el.className = 'status-msg ' + (ok ? 'ok' : 'err'); };
  $('#dev-export').onclick = () => {
    $('#dev-json').value = exportDuelLogJson(log);
    status(`Exported seed ${log.seed}, hash ${log.hash.slice(0, 12)} — ${$('#dev-json').value.length} characters.`, true);
  };
  $('#dev-download').onclick = () => {
    const blob = new Blob([exportDuelLogJson(log)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `botarena-duel-${log.seed}-${log.hash.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const doImport = (text) => {
    try {
      const { log: imported, hashOk, recomputed } = importDuelLogJson(text);
      if (!hashOk) { status(`Hash mismatch: log claims ${String(imported.hash).slice(0, 12)}, recomputed ${recomputed.slice(0, 12)}. Not loaded.`, false); return; }
      state.replay = { ...state.replay, aId: imported.botA, bId: imported.botB, seed: imported.seed, step: 30 };
      status(`Verified: seed ${imported.seed}, hash ${recomputed.slice(0, 12)} matches. Loaded into Replay (final ${imported.totalA} – ${imported.totalB}).`, true);
    } catch (err) { status(`Import failed: ${err.message}`, false); }
  };
  $('#dev-import').onclick = () => doImport($('#dev-json').value);
  $('#dev-file').onchange = async (e) => { if (e.target.files[0]) doImport(await e.target.files[0].text()); };
}

// ---------------- shell ----------------
const renderers = { arena: renderArena, replay: renderReplay, leaderboard: renderLeaderboard, compare: renderCompare, developer: renderDeveloper };
function switchScreen(name) {
  state.screen = name;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('is-active', t.dataset.screen === name));
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('is-active', s.id === `screen-${name}`));
  renderers[name]();
}
document.querySelectorAll('.tab').forEach((t) => { t.onclick = () => switchScreen(t.dataset.screen); });

// Screenshot / deep-link states: ?shot=arena|replay|leaderboard|compare|developer&seed=4242
{
  const chipLog = runDuel(botById(state.arena.aId), botById(state.arena.bId), state.arena.seed);
  $('#chip-seed').textContent = chipLog.seed;
  $('#chip-hash').textContent = chipLog.hash.slice(0, 12);
}
const shot = params.get('shot');
if (shot && renderers[shot]) {
  if (shot === 'arena') state.arena.step = 11;
  if (shot === 'replay') state.replay.step = 38;
  switchScreen(shot);
} else {
  renderArena();
}
