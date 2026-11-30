// cbBTC trend rider: long-only, one position, all-in.
//   - Enter with 100% of cash on the first tradable batch.
//   - While holding, track the highest close since entry; sell everything once the close falls
//     TRAIL_BPS or more below it (trailing stop).
//   - While flat, buy back with 100% when the close breaks above the highest of the previous
//     BREAKOUT_BARS closes.
//
// State follows fills, not intentions: an order decided on bar k is only reported (filled or
// rejected) in batch k + 1's fills. Until then it is pending and nothing new is sent. A filled buy
// starts the position and seeds the trailing peak from its fill price; a rejected order clears the
// pending flag so the same rule is re-evaluated (and the order re-sent) on that very batch. The
// account's reported position is the final word on whether we hold anything.
//
// Integer (bigint) math only; no clock, network, files or randomness, so both runs match.

import { BPS, runBars, type Batch, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const TRAIL_BPS = 100n;
const BREAKOUT_BARS = 60;
const MAX_SLIPPAGE_BPS = 100;

let symbol = '';
let inPosition = false;
let peak = 0n;
let pending: 'buy' | 'sell' | null = null;
let entered = false; // the initial all-in buy has filled at least once
let orderNo = 0; // own client ids (tr-b1, tr-s2, ...): never reused, never the SDK's default o<n>
const nextId = (side: 'buy' | 'sell'): string => `tr-${side === 'buy' ? 'b' : 's'}${++orderNo}`;
const history: bigint[] = []; // previous closes, newest last, at most BREAKOUT_BARS

function applyFills(state: BarsState, batch: Batch): void {
  for (const f of batch.fills) {
    if (f.symbol !== symbol || f.client_id.startsWith('_')) continue;
    if (f.status === 'filled') {
      if (f.side === 'buy') {
        inPosition = true;
        entered = true;
        peak = BigInt(f.price);
      } else {
        inPosition = false;
        peak = 0n;
      }
    } else {
      console.error(`batch ${batch.seq}: ${f.side} ${f.client_id} rejected (${f.reason}); will retry`);
    }
    if (pending === f.side) pending = null;
  }
  // The account is authoritative: a position exists iff it holds a quantity.
  const qty = state.positions.get(symbol)?.qty ?? 0n;
  if (qty > 0n && !inPosition) {
    inPosition = true;
    peak = state.close(symbol) ?? 0n;
  } else if (qty === 0n && inPosition) {
    inPosition = false;
    peak = 0n;
  }
}

await runBars({
  onHello(state) {
    symbol = state.hello.symbols[0]!.symbol;
  },
  onBatch(state, batch) {
    applyFills(state, batch);
    const close = state.close(symbol);
    if (close === null) return [];
    const prev = history.slice();
    history.push(close);
    if (history.length > BREAKOUT_BARS) history.shift();
    if (state.warmingUp || pending !== null) return [];

    if (inPosition) {
      if (close > peak) peak = close;
      if (close * BPS <= peak * (BPS - TRAIL_BPS)) {
        const qty = state.positions.get(symbol)?.qty ?? 0n;
        if (qty === 0n) return [];
        pending = 'sell';
        return [{ side: 'sell', client_id: nextId('sell'), symbol, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      return [];
    }

    let breakout = false;
    if (prev.length === BREAKOUT_BARS) {
      let hi = prev[0]!;
      for (const c of prev) if (c > hi) hi = c;
      breakout = close > hi;
    }
    if (!entered || breakout) {
      const minNotional = BigInt(state.hello.fees.min_notional_quote_units);
      const room = state.weightRoom(symbol);
      const spend = state.cash < room ? state.cash : room;
      if (spend < minNotional) return [];
      pending = 'buy';
      const order: OrderInput = { side: 'buy', client_id: nextId('buy'), symbol,notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS };
      return [order];
    }
    return [];
  },
});
