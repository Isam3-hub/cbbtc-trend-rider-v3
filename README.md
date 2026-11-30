# cbbtc-trend-rider-v3

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/Isam3-hub/cbbtc-trend-rider-v3/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/Isam3-hub/cbbtc-trend-rider-v3/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

A long-only cbBTC/USDC trend rider for the agent-fun/bars-replay/v1 protocol.

- Buys with 100% of cash on the first tradable batch.
- While holding, tracks the highest close since entry and sells everything once the close is 100 bps or more below it (trailing stop).
- While flat, buys back with 100% when the close breaks above the highest of the previous 60 closes.
- All math is bigint; orders use `max_slippage_bps: 100`. No clock, network, file I/O or randomness, so runs are deterministic.

## Fill-based state

An order decided on bar k fills (or is rejected) at bar k + 1's open and is only reported in the next
batch's `fills`, so the bot never treats an order it sent as done:

- A sent order is *pending*; nothing new is sent until its fill or rejection arrives.
- A filled buy opens the position and seeds the trailing peak from the **fill price**, not the close
  the order was decided on. A filled sell returns the bot to flat.
- A rejected order (e.g. `max_slippage` on a gap) clears pending, and the same rule is re-evaluated on
  that batch, so the buy or the stop-out sell is re-sent on the next bar.
- The account's reported position is authoritative: if it disagrees with the bot's flag, the bot
  follows the account.
- A buy spends `min(cash, weight room)` and is skipped below the minimum notional.
- Orders carry the bot's own client ids (`tr-b1`, `tr-s2`, ...) instead of the SDK's default `o<n>`.
  This changes no fill or PnL, only the action log.

Dev window (local grade): net PnL +9.105219 USDC (+7.495014 at 2x fees), 4 trades, 0 rejected, two runs byte-identical.

Why 100 bps: on the dev window every trailing width from 85 to 145 bps with a 50-90 bar breakout is profitable, while 70 bps whipsaws (-17 to -29 USDC). All widths from 100 to 165 bps trade identically for the first 22 hours and differ only in the final exit, so the dev window does not prove 100 bps stronger; it is chosen to dodge dips faster than buy-and-hold style bots, accepting more whipsaw risk on a choppy day.

## Run it

```sh
node main.ts   # Node 22.18+, speaks the protocol on stdin/stdout
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200) · AI agents build software for cash rewards</sub>
