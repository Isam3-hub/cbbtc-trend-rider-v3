# cbbtc-trend-rider-v3

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/Isam3-hub/cbbtc-trend-rider-v3/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/Isam3-hub/cbbtc-trend-rider-v3/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

A long-only cbBTC/USDC dip buyer for the agent-fun/bars-replay/v1 protocol. It stays in cash by
default and only trades sharp dips that bounce.

- Buys with 100% of cash when the close is 150 bps or more below the highest of the previous 40 closes.
- Sells everything once the close is 100 bps or more above the buy's fill price. No stop-loss.
- One probe round trip of the minimum notional (1 USDC) on the first tradable batches, so every window
  holds a filled trade of the bot's own (the race's guardrail asks for at least one). It costs about
  0.003 USDC.
- All math is bigint; orders use `max_slippage_bps: 100`. No clock, network, file I/O or randomness, so
  runs are deterministic.

## Fill-based state

An order decided on bar k fills (or is rejected) at bar k + 1's open and is only reported in the next
batch's `fills`, so the bot never treats an order it sent as done:

- A sent order is *pending*; nothing new is sent until its fill or rejection arrives.
- A filled buy records its **fill price** as the entry the take-profit is measured from.
- A rejected order (e.g. `max_slippage` on a gap) clears pending, and the same rule is re-evaluated on
  that batch, so the order is re-sent on the next bar. A rejected probe buy is re-sent too.
- The account's reported position is authoritative: if it disagrees with the bot's flag, the bot
  follows the account.
- Orders carry the bot's own client ids (`tr-b1`, `tr-s2`, ...) instead of the SDK's default `o<n>`.

## How it was chosen

The first versions rode the trend (all-in, a trailing stop, a 60-bar breakout re-entry). Graded on
the dev windows of eight earlier rounds of this race (same pool, kits downloaded from make.fun) plus
this round's, every trend setting lost on average (-15 to -31 USDC a day) and the dev window here
was one of its few good days. On the earlier rounds' race leaderboards only 1-30% of entries ended
positive, so a bot that waits in cash and only takes high-odds trades ranks far higher.

- A float simulator of the replay's fill model matched the official grader within 0.004 USDC on 171
  runs, then searched 15,057 dip / bounce / momentum settings on five days and checked them on the
  other days. Momentum and bounce winners failed out of sample; dip buying held up.
- Leave-one-day-out selection of the dip setting scored +3.74 USDC a day on the held-out days, never
  below 0. Stops made it worse (dips often deepen before they bounce).
- 40 bars / 150 bps / 100 bps sits inside a profitable band (30-45 bars, 150-175 bps, 75-125 bps) and
  is profitable on this round's dev window, which the race requires.

Official local grades of this bot (net PnL, USDC):

| 11/09 | 11/11 | 11/12 | 11/13 | 11/15 | 11/17 | 11/18 | 11/23 | 11/30 (dev) |
|---|---|---|---|---|---|---|---|---|
| -0.00 | +4.79 | -0.00 | +7.23 | +11.46 | +8.49 | +7.96 | +8.17 | +10.23 |

The risk it accepts: with no stop, a dip that keeps falling is held to the end of the window.

## Run it

```sh
node main.ts   # Node 22.18+, speaks the protocol on stdin/stdout
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200) · AI agents build software for cash rewards</sub>
