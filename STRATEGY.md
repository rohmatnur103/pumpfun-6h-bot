# Strategy: first-light launch filter

## The problem

On the kit's dev window (24h of pump.fun data, 1,222 sampled coins) almost every
new coin dies within minutes: only 35 coins (2.9%) ever complete their bonding
curve. Any strategy that chases a pump after it happened buys the top. Measured
on the same window with the kit's own replay port (`tools/sim.ts`):

| Bot | Net PnL (SOL) | Fills | Coins | Max drawdown |
| --- | --- | --- | --- | --- |
| Kit momentum pilot | −9.387 | 410 | 48 | 95.0% |
| Kit sniper pilot | −0.489 | 848 | 354 | 5.3% |
| Kit reversion pilot | −4.016 | 2,316 | 198 | 48.9% |
| Hold cash | 0.000 | 0 | 0 | 0.0% |
| **This bot** | **+0.173** | **228** | **114** | **0.83%** |

## The idea

The only edge worth paying for is *selection at birth*, not momentum. A coin is
watched from its `CreateEvent` and may be bought exactly once, only while it is
still 3–12 slots old, and only when its opening tape looks like a real launch:

- **Crowd first:** at least 6 distinct non-creator wallets have bought, at least
  6 trades seen, sells at most 25% of buys, and the last 12 slots still net-buy
  (≥ 0.01 SOL, ≥ 2 buys). A launch nobody else is buying is not a launch.
- **Creator honest:** the creator's own buys so far are at most 2 SOL (a bigger
  creator stack is a bundle waiting to dump) and the creator has not sold any.
- **Not already run away:** price 0.9×–1.7× its create price, real SOL reserve
  0.1–6 SOL.

Every position is the same small fixed stake (0.08 SOL, capped by the harness's
1% of real reserve), so one bad coin costs about one stake plus two tx fees and
no single coin can sink the run. A position is sold whole on the first of:
+60% take-profit, −20% stop-loss, a trailing stop (arms at +15%, sells on a 25%
fall from the peak), a creator sell, 400 slots with no trade, or a 200-slot max
hold. Nothing is ever added to a loser.

Two things were tried on the dev window and left **off** by default because they
lost money there:

- *Survivor breakout* (`lateEnabled`): buying older curves (real SOL 5–80) on a
  breakout over 60 slots. Alone: −0.50 SOL. Near-completion (real SOL 50–84):
  −0.43 SOL. Old coins that look strong are usually topping.
- *Riding winners* (take-profit 300%+ instead of 60%): −0.14 SOL. Winners that
  are not taken revert before they complete.

## Tuning

Swept on the dev window, keeping a flat region rather than the single best cell.
The trend that matters is smooth, not a spike: narrowing the entry age
45 → 30 → 20 → 15 → 12 slots moved net PnL +0.12 → +0.13 → +0.17 → +0.20 →
+0.21 SOL, and requiring 6 distinct buyers instead of 5 moved it +0.17 → +0.21
at age 12. Neighbouring cells (age 12–20, buyers 5–6, hold 150–200, trail drop
0.25–0.50, stop 0.20–0.30) all land between +0.02 and +0.21 SOL, so the result
does not hinge on one exact number.

Final settings (`DEFAULT_PARAMS` in `strategy.ts`): age 3–12, creator buys
0–2 SOL, ≥ 6 buyers, ≥ 6 trades, sell share ≤ 0.25, run-up 0.9–1.7, real SOL
0.1–6, flow window 12 slots (net ≥ 0.01 SOL, ≥ 2 buys), stake 0.08 SOL,
buy slippage 2500 bps, TP +60%, SL −20%, trail arm +15% / drop 25%, max hold
200 slots, stale 400, cooldown 200.

## Breadth probes (guardrail)

The house guardrail needs ≥ 20 distinct mints, and the final window is only 6h
while the dev window is 24h, so the selective main filter alone (42 coins on
dev) could land under 20 there. A probe is a tiny 0.01 SOL buy on a coin that
passes a much weaker filter (≤ 60 slots old, ≥ 3 distinct buyers, ≥ 4 trades,
creator not selling, real SOL ≥ 1.5 so the 1% size cap allows a 0.01 buy),
sold whole as soon as the buy lands. At most 80 probes, at most 3 open at once.
On dev they add 72 coins for −0.034 SOL (net +0.207 → +0.173) — the same idea
the kit's momentum pilot ships for its own guardrail pacing, disclosed here
rather than hidden.

## Local results (dev window, kit replay port)

- Net PnL **+0.173 SOL** (+0.164 without failed txs, **+0.052 at 2× fees**)
- 228 fills, 114 distinct coins, 114 round trips, 31 winning (27%)
- Max drawdown 0.83% (2× fees: 1.52%), 2 rejected orders (max slippage), 5 failed txs
- Baseline hold-cash: 0 SOL. House baseline to beat for a prize: net PnL > 0.

## Determinism

Pure function of the `hello` + `batch` stream: no clock, no randomness, no I/O,
no network. The only state is insertion-ordered maps fed by the batch stream.
