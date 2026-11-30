# token-radar-20261127

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/banuaria/token-radar-20261127/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/banuaria/token-radar-20261127/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar built from one frozen DefiLlama snapshot (2026-11-14, 758 protocols, a watchlist of 40). It ranks 198 protocols that record no token by

`implied value = TVL x base x size factor x category factor x growth factor x age factor x peer odds`

and gives each one a value range, a rank range, a farm verdict and a ten-step farm plan with a cost and a time on every step. Every factor is present for every row, and the page re-derives each row's value from three snapshot figures: TVL, the 7-day change and the years with no token.

| Factor | From | Fitted weight (bootstrap s.e.) | Reads as |
| --- | --- | --- | --- |
| Base | 110 priced peers | ln -1.369 (0.164) | 0.25 cap/TVL at $100M of TVL |
| Size | TVL | -0.503 (0.070) per ln(TVL / $100M) | x0.71 per doubling of TVL |
| Category | category | ridge 8, shrunk toward 1 | x0.59 to x1.71 |
| Growth | 7-day TVL change, clamped to 50% | -0.053 (0.043) per 10 points | x0.95 per +10 points |
| Age | years with no token | 0.010 (0.041) a year, times the odds lift below | x0.57 to x1.55 on the board |
| Peer odds | peers of its category and size | share that record a token | 36% to 74% |

**The multiple** (base, size, category, growth and the fitted part of age) is one ridge regression of ln(market cap / TVL) on the 110 protocols whose token trades with a cap of $1M or more. Structural terms stay only if they lower the held-out miss (mean absolute log error) in both leave-one-out and walk-forward by listing date. The two named figures, 7-day growth and years with no token, are in every fit by design, under a ridge penalty picked on held-out data:

| Term | Leave-one-out | Walk-forward | Result |
| --- | --- | --- | --- |
| Base multiple only | 1.556 | 1.564 | start |
| TVL: size slope, ln(TVL) | 1.556 to 1.278 | 1.564 to 1.223 | kept |
| TVL: size curve, ln(TVL) squared | 1.278 to 1.284 | 1.223 to 1.211 | tested, not kept |
| Category effect (ridge 8) | 1.278 to 1.260 | 1.223 to 1.211 | kept |
| Chain count | 1.260 to 1.273 | 1.211 to 1.226 | tested, not kept |
| 7-day growth + years with no token (ridge 256) | 1.260 to 1.266 | 1.211 to 1.216 | in the model, shrunk |

Stated plainly: growth and years do not lower the held-out miss, they raise it by about 0.005. They are in the model because the board has to answer to all three figures, and the penalty keeps their weights small. The growth weight is negative: among priced peers, TVL that arrived this week is not yet in the market cap. The final model is off by a factor of about 3.5 either way on held-out comparables (3.55 leave-one-out, 3.37 walk-forward on 66 newer listings), so every row carries P10 to P90 and P25 to P75 ranges from the held-out errors. On comparables the bands were not built from, they held 78% and 45% of real caps.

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

This is the peers' record on the snapshot day, not a forecast. The odds are shown in two parts: **peer odds** from peers of the same category and size, and the **lift from years listed**, which is the larger part of the age factor and the best-supported term in the model (Brier 0.229 to 0.201). 7-day growth as a peer weight failed all three ways, so growth enters through the multiple only.

**Uncertainty.** 400 seeded bootstrap refits of the multiple give the standard errors in the factor table. Each row shows the 5th to 95th percentile of its rank across the refits; the average row moves 39.9 places.

**Farm economics** price a deposit against a T-bill at a chosen plan size, drop share and horizon: modelled drop, fees, net, net per hands-on hour, a break-even drop share and a FARM / MARGINAL / SKIP verdict. The defaults are stated on the board: a deposit sized to the pool ($5,000 x sqrt(TVL / $5M), at most $100,000), a drop of 20% of the implied market cap, 26 weeks, a 4% T-bill, and FARM when the edge pays $25 per hands-on hour. The drop share is of the market cap, not of supply: an airdrop of 10% of supply is 20% of the cap when half the supply floats. The snapshot has no supply figures, so that is my assumption and a control on the page. At those defaults the board holds 122 FARM, 34 MARGINAL and 42 SKIP, and its top 20 rows by implied value hold 4 FARM, 1 MARGINAL and 15 SKIP: the largest pools stay SKIP because their implied value is about 2% to 4% of TVL, so no drop share clears a T-bill there. The detail view adds a deposit by drop-share grid, a weeks-held grid, a "when it pays" line (first paying week and break-even drop share), and a table that re-runs the implied value with TVL, the 7-day change or the age changed. Every plan is dated (day 0, day 1, day 2, weekly, week 26, claim day) and has ten steps: verify the app and contract, wallet, fund, a $25 test, the category's core action, bounding that category's main risk, a second position (the cheapest other chain, or a second position on the same chain), a weekly watch with a numeric exit rule from the protocol's own TVL and 7-day change, unwinding, and preparing for a claim. Plan size, drop share, time credit, T-bill rate, fees and minutes are my assumptions and are labelled as such.

All 758 protocols are accounted for in one group each: 40 watchlist, 20 off-list and 138 below the floor are ranked; 110 are priced comparables; 306 record a token with no usable cap; 144 are set aside (bridges, liquid staking, exchanges, versioned, wrapped or staked by name).

**The dashboard** (`dashboard/`, plain HTML, CSS and JS, no network) uses one light palette on every screen, with one accent for positive values and one for warnings. The board opens with six stat tiles (rows ranked, total implied value, held-out miss, range coverage, odds Brier score, rows worth farming at the defaults) and a bar that accounts for all 758 protocols. Below them sits a sortable, searchable, filterable table of ten columns (rank and rank range, protocol with tier tag, TVL, 7-day change, years with no token, a four-bar factor strip, peer odds, implied value with its range bar, net per hour, verdict) beside a sidebar with the held-out check, the factor-by-factor pricing list, the best farms at the settings in force and the self-checks. Rows open to show the factors, the farm arithmetic and the dated plan as numbered step cards with COST and TIME. There are FARM / MARGINAL / SKIP buttons, deposit, drop-share and horizon controls that re-price in place, CSV and JSON export, a detail view per protocol at its own URL hash, a tab comparing the model with the real cap/TVL of every priced protocol, and self-checks the page computes from its data. The page's own `sizeFactor`, `growthFactor`, `ageFactor`, `launchOdds` and `impliedValue` reproduce all 198 values. `main.ts` searches the model code and the page for the name or slug of every ranked protocol and finds none. Code: `lib/fit.ts` (multiple, tests, bootstrap), `lib/odds.ts`, `lib/farm.ts`, `lib/radar.ts` (assembly and gate checks), `main.ts`.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <kit>/input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=644acf69&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
