# bounty-token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/a2nk/bounty-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/a2nk/bounty-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**Pre-Token Radar** ranks 40 watchlist protocols and the strongest eligible early protocols from a frozen DefiLlama snapshot. It makes the evidence visible through comparable market-cap multiples, TVL growth, age, chain breadth, risk, and category-specific action plans. The phrase "records no token" means only that the snapshot's fields are null; it does not claim that a token does not exist.

## Run

The entry requires Node 22 and uses only the Node standard library.

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input ../kit/input/snapshot.json
```

With no `--input`, it reads `/input/snapshot.json`. `--input <file|dir>` accepts a snapshot path or directory. `--output <dir>` or `MAKEFUN_OUTPUT_DIR` selects the output directory.

The run writes `board.json`, `data.js`, `dashboard/`, `screenshots/`, and `dossier.json` last. Open `out/dashboard/index.html` directly; it reads `../data.js` offline.

## Model

For live-token protocols with TVL at least $5M, the model computes each market-cap/TVL ratio, clamps it to 0.01-5, and takes category medians. A category result is shrunk toward the global median with weight `n/(n+8)`, clamped to 0.05-1.25, and the sample size is retained.

Every row uses TVL, that comparable multiple, a client-assets haircut, growth `1 + 0.35 * tanh(change_7d / 25)` (or 0.97 when missing), age `0.72 + 0.38 * (1 - exp(-age_days / 730))` (0.88 unknown), breadth `1 + min(0.12, 0.025 * log2(chain count))`, and multiplicative risk factors for falling TVL, one chain, and under six months of age. The result is rounded to whole dollars and at least $1.

Confidence combines age, chain breadth, growth stability, comparable sample size, and TVL size on a 0-100 scale. Live-token protocols appear only in a separate top-24 market-cap comparison set.

## Safety

This is a read-only research dashboard. It performs no trading, wallet connection, or network call and contains no private-key handling. Plans require official-link verification, a separate low-balance wallet, never sharing a seed phrase, approval revocation, a monthly budget cap, and an exit rule. Plans do not promise tokens, points, yields, or profit.

<sub>Entered on [make.fun](https://make.fun/?ref=5e1ezf2y&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
