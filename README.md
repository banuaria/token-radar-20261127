# token-radar-20261127

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/banuaria/token-radar-20261127/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/banuaria/token-radar-20261127/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar built from one frozen DefiLlama snapshot (2026-11-14, 758 protocols, a watchlist of 40). It ranks 198 protocols that record no token by `implied value = TVL x fitted multiple x launch odds`, and gives each one a range, a farm verdict and a farm plan with a cost and a time on every step.

**The multiple** is a ridge regression of ln(market cap / TVL) on the 110 protocols whose token trades with a cap of $1M or more. A term stays only if it lowers the held-out miss (mean absolute log error) in both leave-one-out and walk-forward by listing date:

| Term | Leave-one-out | Walk-forward | Result |
| --- | --- | --- | --- |
| Base multiple only | 1.556 | 1.564 | start |
| Size slope, ln(TVL) | 1.556 to 1.278 | 1.564 to 1.223 | kept |
| Size curve, ln(TVL) squared | 1.278 to 1.284 | 1.223 to 1.211 | tested, not kept |
| Category effect (ridge 8) | 1.278 to 1.260 | 1.223 to 1.211 | kept |
| 7-day TVL growth | 1.260 to 1.270 | 1.211 to 1.220 | tested, not kept |
| Years listed | 1.260 to 1.269 | 1.211 to 1.286 | tested, not kept |
| Chain count | 1.260 to 1.273 | 1.211 to 1.226 | tested, not kept |

The final model is off by a factor of about 3.5 either way on held-out comparables, so every row carries P10 to P90 and P25 to P75 ranges from the held-out errors. On comparables the bands were not built from, they held 80% and 45% of real caps.

**Launch odds** are the share of a protocol's peers (same category, similar TVL, similar years listed) that record a token: held-out Brier 0.201 against 0.248 for the base rate. Adding 7-day growth to the peer weights was tested and not kept (0.204). This is the peers' record on the snapshot day, not a forecast.

**Farm economics** price a deposit against a T-bill: modelled drop, fees, net, net per hands-on hour, and a FARM / MARGINAL / SKIP verdict. Plans are assembled from the protocol's category (ten kinds of action) and its chains (a fee table by chain family), with an exit rule written from its own TVL and 7-day change. The deposit, drop share, hold, T-bill rate, fees and minutes are my assumptions and are labelled as such.

All 758 protocols are accounted for in one group each: 40 watchlist, 20 off-list and 138 below the floor are ranked; 110 are priced comparables; 306 record a token with no usable cap; 144 are set aside (bridges, liquid staking, exchanges, versioned, wrapped or staked by name).

**The dashboard** (`dashboard/`, plain HTML, CSS and JS, no network) has a sortable, filterable board with deposit and drop-share controls that re-price in place, a detail view per protocol at its own URL hash, a tab comparing the model with the real cap/TVL of every priced protocol, and self-checks the page computes from its data. Code: `lib/fit.ts` (multiple and tests), `lib/odds.ts`, `lib/farm.ts`, `lib/radar.ts` (assembly and gate checks), `main.ts`.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <kit>/input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=644acf69&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
