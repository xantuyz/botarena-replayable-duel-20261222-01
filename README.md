# BotArena — a replayable duel arena for autonomous bots

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/xantuyz/botarena-replayable-duel-20261222-01/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/xantuyz/botarena-replayable-duel-20261222-01/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

BotArena is a complete browser app where autonomous bot strategies compete in
replayable sealed-bid duels. Watch a duel order by order, replay a loss from
its seed, run a round-robin league, and compare two versions of your bot on
identical tasks.

## How to open the app

No build step, no network, no dependencies. Serve the `game/` folder with any
static file server and open it in desktop Chrome, for example:

```sh
cd game
python3 -m http.server 8080
# open http://localhost:8080
```

(`game/index.html` is the entry point; it loads ES modules, so serve it over
http rather than double-clicking the file.)

## The discipline: sealed-bid delivery orders

- A duel has exactly **30 delivery orders**. Each order needs **1–5 capacity
  units** and pays at most a **ceiling of 8–28 points**.
- Each bot starts each leg with **24 capacity units**. Cost is **3 points per unit**.
- On every order both bots see the order size, the price ceiling and their own
  remaining capacity, and submit one hidden integer bid, or pass.
- A bid is valid only if it is **above cost**, **not above the ceiling**, and
  the bot has **enough capacity** left. The **lowest valid bid wins**; on equal
  bids the fixed seat priority decides (**seat A wins ties**, shown in the app).
  An order with no valid bid goes to nobody.
- The winner spends the capacity and earns **bid − cost**.
- Every order sequence is **played twice with the seats swapped** (capacity
  resets to 24 for leg 2). The higher total score wins the duel; equal totals
  are a draw.
- **Determinism:** the same seed and the same two bots always produce exactly
  the same duel log. The seed and a short hash of the log are shown in the
  header, the Arena and the Replay screen (in large type there).

## Screens

1. **Arena / live duel** — choose bot A, bot B and a seed; play, pause, step
   forward and back through all 60 orders with both bids, the winner, capacity
   left and running score visible.
2. **Replay** — open any finished duel from its seed and step through every
   order; the banner explains why each order was won or lost, with the seed and
   log hash in large type.
3. **Leaderboard** — round-robin of all built-in bots (each pair, both seat
   orders, three seeds each) with wins, draws, losses, league points
   (3 per win, 1 per draw), average score, and a head-to-head matrix.
4. **Version comparison** — run bot version X and version Y against the same
   three opponents on the same seeds; see the total difference and every order
   where the result changed.
5. **Developer** — the bot interface (below), plus JSON export and import of a
   full duel log with hash verification.

Built-in bots (deterministic): **Sprint** (bids low to win volume),
**Marge** (bids for margin), **Taktik** (adapts to remaining capacity, orders
left and your revealed bids), **Zufall-fix** (seeded pseudo-random), plus the
later versions **Sprint v2** and **Taktik v2** for the comparison screen.

## The bot interface

A bot is a JavaScript object made by `defineBot()` in `game/bot-interface.js`.
Its `bid(state)` function receives only the visible state and returns an
integer bid, or `PASS` (`null`) to sit the order out:

```js
import { defineBot, PASS } from './bot-interface.js';

export const myBot = defineBot({
  id: 'my-bot',
  name: 'My Bot',
  tagline: 'what it tries to do',
  bid(state) {
    // state: seed, leg, orderIndex, ordersLeft, order {size, ceiling},
    // cost, ownCapacity, ownScore, seat, history, random()
    if (state.ownCapacity < state.order.size) return PASS;
    const margin = state.ordersLeft < 5 ? 1 : 2;
    const bid = state.cost + margin;        // cost = 3 × size
    return bid <= state.order.ceiling ? bid : PASS;
  },
});
```

Visible state, in full: `seed`, `leg` (1 or 2), `orderIndex` (0–29),
`ordersLeft`, `order` (`{ size, ceiling }`), `cost`, `ownCapacity`,
`ownScore`, `seat` (`'A'` wins ties), `history` (revealed past orders with
both bids), and `random()` — the seeded pseudo-random stream. Use
`state.random()`, never `Math.random()`, or your duel stops replaying.

## How to add a bot

1. Write your bot with `defineBot()` as above (in `game/built-in-bots.js`, or a
   new module under `game/` that imports `defineBot` from `./bot-interface.js`).
2. Add it to the `BUILT_IN_BOTS` array exported from `game/built-in-bots.js`.
3. Reload. It appears in the Arena, Replay, Leaderboard and Version comparison
   screens immediately — every screen is driven by the same engine
   (`game/duel-engine.js`: `runDuel`, `roundRobin`, `compareVersions`,
   `exportDuelLogJson`, `importDuelLogJson`, `hashDuelLog`).

## Duel-log JSON

The Developer screen exports the full duel log (`botarena-duel-log/v1`: seed,
bots, 30 orders, both legs with every bid, winner, capacity and score, totals
and hash) and imports it back, recomputing the hash to verify the log is
untampered before loading it into Replay.

## Entry program

`main.ts` (Node 22, standard library only) copies `game/` and `screenshots/`
to `/output` and writes `/output/dossier.json` with the vendored make.fun game
library (`vendor/makefun-game.ts`, unchanged), as the kit requires. Locally:
`mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`.

## License

MIT — see `LICENSE`. No third-party libraries are used; the app is plain
HTML, CSS and JavaScript modules.
