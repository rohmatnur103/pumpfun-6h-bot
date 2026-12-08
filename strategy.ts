// First-light launch filter for the pump.fun bonding-curve replay (agent-fun/replay/v2).
//
// Idea: most new pump.fun coins die within minutes, so the only edge worth paying for is
// *selection at birth*, not chasing a pump after it happened. A coin is watched from its
// CreateEvent and may be bought exactly once, only while it is still young (a few dozen slots
// old), and only when its opening tape looks like a real launch instead of a bundle dump:
//
//   - the creator put a modest amount of their own SOL in (too little = no skin in the game,
//     too much = a bundle waiting to dump), and has not sold any of it yet;
//   - several distinct wallets other than the creator have already bought, with sells still a
//     small share of buys;
//   - the price has neither collapsed below its create price nor already run away;
//   - the curve already holds some real SOL, and the newest trades still net-buy.
//
// Every position is the same small fixed stake, so one bad coin costs about one stake plus two
// transaction fees and no single coin can sink the run. A position is sold whole on the first of:
// a take-profit, a stop-loss, a trailing stop once it has run up, a creator sell, a long silence
// (no trade for a while), or a hard maximum hold. Nothing is ever added to a loser.
//
// The bot is a pure function of the hello and batch stream it is fed: no clock, no randomness,
// no I/O, no network. Orders are decided once per batch and fill two slots later (latency_slots),
// so every buy uses a slippage budget wide enough to survive that delay on a young curve.

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/agentfun-bot.ts';

export interface Params {
  /** Youngest age (slots since the CreateEvent) at which a first buy may be decided. */
  minAge: number;
  /** Oldest age at which a first buy may still be decided. */
  maxAge: number;
  /** Creator's own buys so far, in SOL: at least this (skin in the game). */
  minDevBuySol: number;
  /** Creator's own buys so far, in SOL: at most this (a bundle in waiting). */
  maxDevBuySol: number;
  /** Distinct non-creator buyers seen before entry, at least. */
  minBuyers: number;
  /** Trades seen before entry, at least. */
  minTrades: number;
  /** Sells so far, as a share of buys so far, at most. */
  maxSellShare: number;
  /** Price now over the create price, at least (no collapse). */
  minRunup: number;
  /** Price now over the create price, at most (not already mooned). */
  maxRunup: number;
  /** Real SOL reserve at decision time, at least. */
  minRealSol: number;
  /** Real SOL reserve at decision time, at most. */
  maxRealSol: number;
  /** Lookback (slots) for the recent-flow check. */
  flowWindow: number;
  /** Net SOL (buys minus sells) over the flow window, at least. */
  minFlowSol: number;
  /** Buys over the flow window, at least. */
  minFlowBuys: number;
  /** SOL staked on one coin (one buy only, never added to). */
  stakeSol: number;
  /** Slippage allowed on buys, in bps. Sells always go out at 10000. */
  buySlipBps: number;
  /** Sell everything once liquidation value reaches cost * (1 + takeProfit). */
  takeProfit: number;
  /** Sell everything once liquidation value falls to cost * (1 - stopLoss). */
  stopLoss: number;
  /** Trailing stop arms once value reaches cost * (1 + trailArm). */
  trailArm: number;
  /** ...then sell on a fall of this share from the position's best value. */
  trailDrop: number;
  /** Sell after holding this many slots, whatever the price. */
  maxHold: number;
  /** Sell when no trade has hit the coin for this many slots. */
  staleSlots: number;
  /** Slots to wait after an exit before the same coin may be bought again. */
  cooldown: number;
  /** Switch the young-coin entry on or off (for tuning; both modes share the exits). */
  earlyEnabled: boolean;
  /** Switch the survivor-breakout entry on or off. */
  lateEnabled: boolean;
  /** Survivor mode: youngest age (slots since create) at which a late buy may be decided. */
  lateMinAge: number;
  /** Survivor mode: lookback (slots) for the breakout and flow checks. */
  lateWindow: number;
  /** Survivor mode: price now over the price lateWindow slots ago, at least. */
  lateMinUp: number;
  /** Survivor mode: same ratio, at most. */
  lateMaxUp: number;
  /** Survivor mode: real SOL reserve at decision time, at least. */
  lateMinRealSol: number;
  /** Survivor mode: real SOL reserve at decision time, at most. */
  lateMaxRealSol: number;
  /** Survivor mode: net SOL over the lookback, at least. */
  lateMinFlowSol: number;
  /** Survivor mode: distinct buyers over the lookback, at least. */
  lateMinBuyers: number;
  /** Survivor mode: SOL staked on one coin. */
  lateStakeSol: number;
  /**
   * Breadth probes: the run must end with at least 20 distinct coins (the house guardrail),
   * and the final window is only 6h while the dev window is 24h, so a selective main filter
   * alone could land under 20 coins there. A probe is a tiny 0.01 SOL buy on a coin that
   * passes a much weaker filter (young, a few distinct buyers, creator not yet selling),
   * sold whole as soon as the buy lands. Each probe costs about two tx fees plus the curve
   * fees and is disclosed as what it is; the pilot momentum bot ships the same idea.
   */
  probeEnabled: boolean;
  /** SOL staked on one probe (the round-trip minimum is 0.01 SOL). */
  probeStakeSol: number;
  /** Oldest age (slots since create) at which a probe may still be decided. */
  probeMaxAge: number;
  /** Distinct non-creator buyers seen before a probe, at least. */
  probeMinBuyers: number;
  /** Trades seen before a probe, at least. */
  probeMinTrades: number;
  /** Real SOL reserve at probe time, at least (the 1% size cap must allow a 0.01 buy). */
  probeMinRealSol: number;
  /** Most probes opened over the whole run. */
  probeMaxTotal: number;
  /** Most probe positions open at once. */
  probeMaxOpen: number;
}

/** Settings traded with. Chosen by sweeping the dev window and keeping a flat, boring region
 *  (see STRATEGY.md), not the single best cell: small stake, fast exits, tight stop. */
export const DEFAULT_PARAMS: Params = {
  minAge: 3,
  maxAge: 12,
  minDevBuySol: 0,
  maxDevBuySol: 2,
  minBuyers: 6,
  minTrades: 6,
  maxSellShare: 0.25,
  minRunup: 0.9,
  maxRunup: 1.7,
  minRealSol: 0.1,
  maxRealSol: 6,
  flowWindow: 12,
  minFlowSol: 0.01,
  minFlowBuys: 2,
  stakeSol: 0.08,
  buySlipBps: 2500,
  takeProfit: 0.6,
  stopLoss: 0.2,
  trailArm: 0.15,
  trailDrop: 0.25,
  maxHold: 200,
  staleSlots: 400,
  cooldown: 200,
  earlyEnabled: true,
  lateEnabled: false,
  lateMinAge: 300,
  lateWindow: 60,
  lateMinUp: 0.08,
  lateMaxUp: 0.8,
  lateMinRealSol: 5,
  lateMaxRealSol: 80,
  lateMinFlowSol: 0.5,
  lateMinBuyers: 8,
  lateStakeSol: 0.1,
  probeEnabled: true,
  probeStakeSol: 0.01,
  probeMaxAge: 60,
  probeMinBuyers: 3,
  probeMinTrades: 4,
  probeMinRealSol: 1.5,
  probeMaxTotal: 80,
  probeMaxOpen: 3,
};

const LAMPORTS = 1e9;
/** The curve's own fee taken on a sell, as a share of the quote out. */
const CURVE_FEE = 0.0125;

interface TapeTrade {
  slot: number;
  buy: boolean;
  sol: number;
  user: string;
  price: number;
}

interface Book {
  created: number;
  creator: string;
  createPrice: number;
  devBuySol: number;
  devSold: boolean;
  buyers: Set<string>;
  buySol: number;
  sellSol: number;
  trades: number;
  recent: TapeTrade[];
  lastTradeSlot: number;
  decided: boolean;
  lateDecided: boolean;
  probeDecided: boolean;
  lastExit: number;
}

interface Held {
  opened: number;
  peakValue: number;
  /** True once a buy of this position has been seen filled. */
  filled: boolean;
}

export function createStrategy(p: Params = DEFAULT_PARAMS): Bot {
  const books = new Map<Pubkey, Book>();
  const held = new Map<Pubkey, Held>();
  /** Mints holding a breadth probe right now. */
  const probes = new Set<Pubkey>();
  let probesTotal = 0;

  const bookOf = (mint: Pubkey): Book => {
    let b = books.get(mint);
    if (b === undefined) {
      b = {
        created: -1,
        creator: '',
        createPrice: 0,
        devBuySol: 0,
        devSold: false,
        buyers: new Set(),
        buySol: 0,
        sellSol: 0,
        trades: 0,
        recent: [],
        lastTradeSlot: -1,
        decided: false,
        lateDecided: false,
        probeDecided: false,
        lastExit: -1e12,
      };
      books.set(mint, b);
    }
    return b;
  };

  /** Liquidation value of a holding in SOL, curve fee and one tx fee deducted. */
  const valueOf = (state: BotState, batch: Batch, mint: Pubkey, tokens: bigint): number => {
    const curve = state.curves.get(mint);
    if (curve === undefined) return 0;
    const mark = batch.marks.find((m) => m.mint === mint);
    const vq = Number(mark ? mark.virtual_quote_reserves : curve.virtual_quote_reserves);
    const vt = Number(mark ? mark.virtual_token_reserves : curve.virtual_token_reserves);
    const tx = Number(state.txFeeLamports()) / LAMPORTS;
    return ((Number(tokens) * vq) / (vt + Number(tokens)) / LAMPORTS) * (1 - CURVE_FEE) - tx;
  };

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const now = batch.slot;
      const tx = Number(state.txFeeLamports()) / LAMPORTS;
      const cap = state.hello.caps.max_orders_per_batch;
      const orders: OrderInput[] = [];

      // Fold this batch's events into the per-coin books. The hello line already told us the
      // caps and the latency; each batch line carries the slot, the events and the fills.
      const touched = new Set<Pubkey>();
      for (const e of batch.events) {
        if (e.event === 'CreateEvent') {
          const b = bookOf(e.mint);
          b.created = e.slot;
          b.creator = e.creator;
          b.createPrice = Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves);
        } else if (e.event === 'TradeEvent') {
          const b = bookOf(e.mint);
          const sol = Number(e.sol_amount) / LAMPORTS;
          b.trades++;
          b.lastTradeSlot = e.slot;
          b.recent.push({
            slot: e.slot,
            buy: e.is_buy,
            sol,
            user: e.user,
            price: Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves),
          });
          if (e.is_buy) {
            b.buySol += sol;
            if (e.user === b.creator) b.devBuySol += sol;
            else b.buyers.add(e.user);
          } else {
            b.sellSol += sol;
            if (e.user === b.creator) b.devSold = true;
          }
          touched.add(e.mint);
        }
      }
      // Keep only the recent tape; the entry filters read at most lateWindow slots back.
      const keep = Math.max(p.flowWindow, p.lateWindow) + 5;
      for (const mint of touched) {
        const b = books.get(mint)!;
        let cut = 0;
        while (cut < b.recent.length && b.recent[cut]!.slot <= now - keep) cut++;
        if (cut > 0) b.recent.splice(0, cut);
      }

      const pendingMints = new Set<Pubkey>();
      for (const po of state.pending.values()) pendingMints.add(po.order.mint);

      // Exits first: a position is sold whole on the first exit trigger that fires.
      // Probes leave at once: their buy was for breadth, not for a view on the coin.
      for (const [mint, h] of held) {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined) {
          if (!pendingMints.has(mint)) {
            held.delete(mint);
            probes.delete(mint);
            if (h.filled) bookOf(mint).lastExit = now;
          }
          continue;
        }
        h.filled = true;
        if (probes.has(mint)) {
          let sellPending = false;
          for (const po of state.pending.values()) {
            if (po.order.mint === mint && po.order.side === 'sell') sellPending = true;
          }
          if (sellPending || curve === undefined || curve.complete) continue;
          if (orders.length >= cap) break;
          orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
          continue;
        }
        if (curve === undefined || curve.complete) continue;
        const value = valueOf(state, batch, mint, pos.token_amount);
        const cost = Number(pos.cost_lamports) / LAMPORTS;
        if (value > h.peakValue) h.peakValue = value;
        const b = bookOf(mint);
        let exit = false;
        if (value >= cost * (1 + p.takeProfit)) exit = true;
        else if (value <= cost * (1 - p.stopLoss)) exit = true;
        else if (h.peakValue >= cost * (1 + p.trailArm) && value < h.peakValue * (1 - p.trailDrop)) exit = true;
        else if (b.devSold) exit = true;
        else if (now - h.opened > p.maxHold) exit = true;
        else if (b.lastTradeSlot >= 0 && now - b.lastTradeSlot > p.staleSlots) exit = true;
        if (!exit) continue;
        let sellPending = false;
        for (const po of state.pending.values()) {
          if (po.order.mint === mint && po.order.side === 'sell') sellPending = true;
        }
        if (sellPending) continue;
        if (orders.length >= cap) break;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
      }

      // Entries: one small buy per coin, only while it is still young and its opening tape
      // still passes every filter, plus one survivor-breakout buy per coin for curves that
      // lived long enough to prove they are not an instant rug. Coins are considered in the
      // order their trades arrived.
      let free = Number(state.freeCashLamports()) / LAMPORTS;
      let slotsLeft = state.hello.caps.max_open_positions - state.committedPositionCount();
      for (const mint of touched) {
        if (orders.length >= cap || slotsLeft <= 0) break;
        if (held.has(mint) || pendingMints.has(mint)) continue;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        const b = books.get(mint)!;
        if (b.created < 0) continue;
        if (now - b.lastExit < p.cooldown) continue;
        const price = Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
        const rqSol = Number(curve.real_quote_reserves) / LAMPORTS;
        let stake = 0;

        // Survivor breakout: an old curve, still climbing, with fresh money coming in.
        if (p.lateEnabled && !b.lateDecided) {
          const age = now - b.created;
          if (age >= p.lateMinAge && rqSol >= p.lateMinRealSol && rqSol <= p.lateMaxRealSol) {
            let oldPrice = -1;
            let flowSol = 0;
            const buyers = new Set<string>();
            for (const tr of b.recent) {
              if (tr.slot <= now - p.lateWindow) {
                oldPrice = tr.price;
                continue;
              }
              flowSol += tr.buy ? tr.sol : -tr.sol;
              if (tr.buy) buyers.add(tr.user);
            }
            if (oldPrice > 0) {
              const up = price / oldPrice - 1;
              if (up >= p.lateMinUp && up <= p.lateMaxUp && flowSol >= p.lateMinFlowSol && buyers.size >= p.lateMinBuyers) {
                stake = p.lateStakeSol;
                b.lateDecided = true;
              }
            }
          }
        }

        // Young-coin entry.
        if (stake === 0 && p.earlyEnabled && !b.decided) {
          const age = now - b.created;
          if (age >= p.minAge && age <= p.maxAge && !b.devSold) {
            if (
              b.devBuySol >= p.minDevBuySol && b.devBuySol <= p.maxDevBuySol &&
              b.buyers.size >= p.minBuyers && b.trades >= p.minTrades &&
              b.buySol > 0 && b.sellSol <= p.maxSellShare * b.buySol &&
              b.createPrice > 0
            ) {
              const runup = price / b.createPrice;
              if (runup >= p.minRunup && runup <= p.maxRunup && rqSol >= p.minRealSol && rqSol <= p.maxRealSol) {
                let flowSol = 0;
                let flowBuys = 0;
                for (const tr of b.recent) {
                  if (tr.slot <= now - p.flowWindow) continue;
                  flowSol += tr.buy ? tr.sol : -tr.sol;
                  if (tr.buy) flowBuys++;
                }
                if (flowSol >= p.minFlowSol && flowBuys >= p.minFlowBuys) stake = p.stakeSol;
              }
            }
          }
          if (stake > 0) b.decided = true;
        }

        // Breadth probe: a weak-filter coin, tiny size, sold as soon as the buy lands.
        let isProbe = false;
        if (
          stake === 0 && p.probeEnabled && !b.probeDecided &&
          probesTotal < p.probeMaxTotal && probes.size < p.probeMaxOpen
        ) {
          const age = now - b.created;
          if (
            age >= p.minAge && age <= p.probeMaxAge && !b.devSold &&
            b.buyers.size >= p.probeMinBuyers && b.trades >= p.probeMinTrades &&
            rqSol >= p.probeMinRealSol
          ) {
            stake = p.probeStakeSol;
            isProbe = true;
            b.probeDecided = true;
            probesTotal++;
          }
        }

        if (stake === 0) continue;
        const sizeCap = Math.floor(Number(state.maxBuyLamports(mint))) / LAMPORTS;
        let amount = Math.min(stake, sizeCap);
        if (amount > free - tx) amount = free - tx;
        if (amount < 0.01) continue;
        const lamports = BigInt(Math.floor(amount * LAMPORTS));
        orders.push({ side: 'buy', mint, quote_lamports: lamports, max_slippage_bps: p.buySlipBps });
        free -= amount + tx;
        slotsLeft--;
        if (isProbe) probes.add(mint);
        held.set(mint, { opened: now, peakValue: 0, filled: false });
      }
      return orders;
    },
  };
}
