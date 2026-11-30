// cbBTC dip rider: long-only, one position, flat by default.
//   - Buy with 100% of cash when the close is DIP_BPS or more below the highest of the previous
//     LOOKBACK_BARS closes (a sharp dip).
//   - Sell everything once the close is TAKE_PROFIT_BPS or more above the buy's fill price. There is
//     no stop-loss: on 9 recorded days a stop sold dips that later recovered and lowered the result.
//   - One probe round trip of the minimum notional on the first tradable batches, so the window always
//     holds a filled trade of the bot's own (the race's guardrail asks for at least one).
//
// State follows fills, not intentions: an order decided on bar k is only reported (filled or
// rejected) in batch k + 1's fills. Until then it is pending and nothing new is sent. A filled buy
// records its fill price as the entry; a rejected order clears the pending flag so the same rule is
// re-evaluated (and the order re-sent) on that very batch. The account's reported position is the
// final word on whether we hold anything.
//
// Integer (bigint) math only; no clock, network, files or randomness, so both runs match.

import { BPS, runBars, type Batch, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const LOOKBACK_BARS = 40;
const DIP_BPS = 150n;
const TAKE_PROFIT_BPS = 100n;
const MAX_SLIPPAGE_BPS = 100;

let symbol = '';
let inPosition = false;
let entryPrice = 0n;
let pending: 'buy' | 'sell' | null = null;
let probe: 'todo' | 'holding' | 'done' = 'todo';
let orderNo = 0; // own client ids (tr-b1, tr-s2, ...): never reused, never the SDK's default o<n>
const nextId = (side: 'buy' | 'sell'): string => `tr-${side === 'buy' ? 'b' : 's'}${++orderNo}`;
const history: bigint[] = []; // previous closes, newest last, at most LOOKBACK_BARS

function applyFills(state: BarsState, batch: Batch): void {
  for (const f of batch.fills) {
    if (f.symbol !== symbol || f.client_id.startsWith('_')) continue;
    if (f.status === 'filled') {
      if (f.side === 'buy') {
        inPosition = true;
        entryPrice = BigInt(f.price);
      } else {
        inPosition = false;
        entryPrice = 0n;
        if (probe === 'holding') probe = 'done';
      }
    } else {
      console.error(`batch ${batch.seq}: ${f.side} ${f.client_id} rejected (${f.reason}); will retry`);
      if (f.side === 'buy' && probe === 'holding') probe = 'todo'; // the probe buy never filled: send it again
    }
    if (pending === f.side) pending = null;
  }
  // The account is authoritative: a position exists iff it holds a quantity.
  const qty = state.positions.get(symbol)?.qty ?? 0n;
  if (qty > 0n && !inPosition) {
    inPosition = true;
    entryPrice = state.close(symbol) ?? 0n;
  } else if (qty === 0n && inPosition) {
    inPosition = false;
    entryPrice = 0n;
  }
}

function sellAll(state: BarsState): OrderInput[] {
  const qty = state.positions.get(symbol)?.qty ?? 0n;
  if (qty === 0n) return [];
  pending = 'sell';
  return [{ side: 'sell', client_id: nextId('sell'), symbol, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
}

function buy(amount: bigint): OrderInput[] {
  pending = 'buy';
  return [{ side: 'buy', client_id: nextId('buy'), symbol, notional_quote_units: amount, max_slippage_bps: MAX_SLIPPAGE_BPS }];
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
    if (history.length > LOOKBACK_BARS) history.shift();
    if (state.warmingUp || pending !== null) return [];

    const minNotional = BigInt(state.hello.fees.min_notional_quote_units);

    // The probe round trip: buy the minimum notional, sell it on the next batch.
    if (probe === 'todo') {
      if (inPosition) return [];
      if (state.cash < minNotional) return [];
      probe = 'holding';
      return buy(minNotional);
    }
    if (probe === 'holding') return inPosition ? sellAll(state) : [];

    if (inPosition) {
      return close * BPS >= entryPrice * (BPS + TAKE_PROFIT_BPS) ? sellAll(state) : [];
    }

    if (prev.length < LOOKBACK_BARS) return [];
    let hi = prev[0]!;
    for (const c of prev) if (c > hi) hi = c;
    if (close * BPS > hi * (BPS - DIP_BPS)) return [];
    const room = state.weightRoom(symbol);
    const spend = state.cash < room ? state.cash : room;
    if (spend < minNotional) return [];
    return buy(spend);
  },
});
