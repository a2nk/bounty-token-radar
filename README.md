# bounty-token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/a2nk/bounty-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/a2nk/bounty-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**Pre-Token Radar — Evidence, not hype.** An offline, read-only research dashboard that ranks protocols whose DefiLlama records carry no token, shows the evidence behind each model value, and keeps live-token comparables separate.

## Run

Requires Node 22 or later; there are no dependencies and the program makes no network calls.

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input ../kit/input/snapshot.json
```

`--input` accepts a snapshot JSON file or a directory containing `snapshot.json`. The default is `/input`; `--output <dir>` overrides `MAKEFUN_OUTPUT_DIR` (default `/output`). Open `out/dashboard/index.html` locally after running. The generated `data.js` is loaded from disk.

## Model

For live-token comparables with at least $5M TVL, market-cap/TVL ratios are clipped to 0.01–5. The category median is shrunk toward the global median with weight `n/(n+8)`, then clipped to 0.05–1.25. Implied value is TVL multiplied by that comparable, the category client-asset haircut, `1 + 0.35 × tanh(7d change / 25)`, an age factor, chain breadth, and the stated risk adjustments. The snapshot date fixes the age calculation; missing growth and age use 0.97 and 0.88. Confidence combines age, chain breadth, growth stability, comparable sample size, and TVL size. The separate live panel contains the 24 largest market caps.

The snapshot contains 138 below-floor protocols that meet every supplied early-eligibility filter. Combined with all 40 watchlist protocols, the strictly eligible board therefore has 178 rows; it does not pad to 220 with excluded exchanges, bridges, wrapped/staked products, or versioned records.

## Safety and scope

This is research, not a token-launch or price prediction. “No token” means only that DefiLlama records no token in the frozen snapshot; it is not proof that none exists. The page has no trading function, wallet connection, private-key handling, or network calls. Activity plans are optional research prompts with estimated costs and cadence, not promises of a token, points, or profit. Verify links from the protocol's own site, use a separate low-balance wallet, never share a seed phrase, revoke approvals you no longer need, and set a monthly budget cap and exit rule.

<sub>Entered on [make.fun](https://make.fun/?ref=5e1ezf2y&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
