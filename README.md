# token-radar-20261127

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/banuaria/token-radar-20261127/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/banuaria/token-radar-20261127/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar built from one frozen DefiLlama snapshot (2026-11-14, 758 protocols, a watchlist of 40). It ranks 198 protocols that record no token by `implied value = TVL x fitted multiple x launch odds`, and gives each one a value range, a rank range, a farm verdict and a ten-step farm plan with a cost and a time on every step.

**The multiple** is a ridge regression of ln(market cap / TVL) on the 110 protocols whose token trades with a cap of $1M or more. A term stays only if it lowers the held-out miss (mean absolute log error) in both leave-one-out and walk-forward by listing date:

| Term | Leave-one-out | Walk-forward | Result |
| --- | --- | --- | --- |
| Base multiple only | 1.556 | 1.564 | start |
| TVL: size slope, ln(TVL) | 1.556 to 1.278 | 1.564 to 1.223 | kept |
| TVL: size curve, ln(TVL) squared | 1.278 to 1.284 | 1.223 to 1.211 | tested, not kept |
| Category effect (ridge 8) | 1.278 to 1.260 | 1.223 to 1.211 | kept |
| 7-day growth, linear (clamped to 50%) | 1.260 to 1.270 | 1.211 to 1.220 | tested, not kept |
| 7-day growth, rank in the snapshot | 1.260 to 1.274 | 1.211 to 1.215 | tested, not kept |
| 7-day growth, step at 5% | 1.260 to 1.264 | 1.211 to 1.217 | tested, not kept |
| Years listed | 1.260 to 1.269 | 1.211 to 1.286 | tested, not kept |
| Chain count | 1.260 to 1.273 | 1.211 to 1.226 | tested, not kept |

The final model is off by a factor of about 3.5 either way on held-out comparables (3.53 leave-one-out, 3.36 walk-forward on 66 newer listings), so every row carries P10 to P90 and P25 to P75 ranges from the held-out errors. On comparables the bands were not built from, they held 80% and 45% of real caps.

**Launch odds** are the share of a protocol's peers that record a token. A peer weight stays only if it lowers the held-out Brier score both leave-one-out and by five folds:

| Peers weighted by | Leave-one-out | 5 folds | Result |
| --- | --- | --- | --- |
| Base rate 54.9% only | 0.2483 | 0.2488 | start |
| Same category | 0.2483 to 0.2299 | 0.2488 to 0.2299 | kept |
| Similar TVL | 0.2299 to 0.2294 | 0.2299 to 0.2296 | kept |
| Similar years listed | 0.2294 to 0.2014 | 0.2296 to 0.2025 | kept |
| 7-day growth within about 10 points | 0.2014 to 0.2043 | 0.2025 to 0.2061 | tested, not kept |
| 7-day growth rank | 0.2014 to 0.2066 | 0.2025 to 0.2084 | tested, not kept |
| 7-day growth direction | 0.2014 to 0.2020 | 0.2025 to 0.2036 | tested, not kept |

This is the peers' record on the snapshot day, not a forecast. **Where the snapshot's three figures enter:** TVL enters the multiple's size term and the odds; years with no token enter the odds, where they give the largest gain; 7-day growth was tested six ways, passed none, and is used only where it is certain, in the farm's share dilution and exit rule.

**Uncertainty.** 400 seeded bootstrap refits of the multiple give the base ln multiple -1.305 a standard error of 0.155 and the size slope -0.504 one of 0.071. Each row shows the 5th to 95th percentile of its rank across the refits; the average row moves 37.6 places.

**Farm economics** price a deposit against a T-bill at a chosen plan size, drop share and horizon: modelled drop, fees, net, net per hands-on hour, the yield the deposit would need inside the protocol to match the T-bill, and a FARM / MARGINAL / SKIP verdict. At the defaults (0.05% of the protocol's TVL, between $2,000 and $25,000; 10% drop share; 26 weeks) the board holds 18 FARM, 63 MARGINAL and 117 SKIP. Every plan has ten steps: verify the app and contract, wallet, fund, a $25 test, the category's core action, bounding that category's main risk, a second position (the cheapest other chain, or a second position on the same chain), a weekly watch with a numeric exit rule from the protocol's own TVL and 7-day change, unwinding, and preparing for a claim. Plan size, drop share, time credit, T-bill rate, fees and minutes are my assumptions and are labelled as such.

All 758 protocols are accounted for in one group each: 40 watchlist, 20 off-list and 138 below the floor are ranked; 110 are priced comparables; 306 record a token with no usable cap; 144 are set aside (bridges, liquid staking, exchanges, versioned, wrapped or staked by name).

**The dashboard** (`dashboard/`, plain HTML, CSS and JS, no network) has a sortable, searchable, filterable board with plan-size, drop-share and horizon controls that re-price in place, a strip naming the best farms at the current settings, a detail view per protocol at its own URL hash, a tab comparing the model with the real cap/TVL of every priced protocol, and self-checks the page computes from its data. Code: `lib/fit.ts` (multiple, tests, bootstrap), `lib/odds.ts`, `lib/farm.ts`, `lib/radar.ts` (assembly and gate checks), `main.ts`.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <kit>/input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=644acf69&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
