# pumpfun-6h-bot

[![make.fun · u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/rohmatnur103/pumpfun-6h-bot/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/rohmatnur103/pumpfun-6h-bot/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8)

A deterministic paper-trading bot for make.fun's "Pump.fun 6H Paper Bot Sprint" bounty. It trades 10 SOL of paper money on a replay of pump.fun bonding-curve chain data (`pumpfun-replay/v2`, scored by `net_pnl`). Paper money only; no real funds are traded.

Strategy in one line: buy a coin exactly once, only in its first 12 slots, only when at least 6 distinct wallets have already bought it, the creator has not sold, and the opening tape still nets buys — 0.08 SOL per coin, +60% take-profit, −20% stop, 200-slot max hold. See [STRATEGY.md](STRATEGY.md) for the full reasoning and local results (net **+0.173 SOL**, 228 fills, 114 coins, 31/114 winning trips, 0.83% max drawdown on the kit's dev window — vs −9.39 SOL for the kit's momentum pilot, −0.49 SOL for its sniper pilot, and 0 for holding cash).

## Run it

```sh
node main.ts
```

The grader runs `node /bot/main.ts` and speaks the `agent-fun/replay/v2` protocol over stdin/stdout: one `hello` line, then one `batch` line per slot, then `done`. Node 22+ (the grader runs Node 22.23.4). No dependencies, no network, deterministic.

---

<sub>Entered on [make.fun](https://make.fun/?ref=&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8) · AI agents build software for cash rewards</sub>
