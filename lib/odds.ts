// Launch odds: for one protocol, the share of its peers that record a token. Peers are the snapshot's
// other protocols, weighted by same category, similar TVL and similar time listed. This is the peers'
// record as DefiLlama carries it on the snapshot day. It is not a forecast of a launch or of its date.

export interface Peer {
  slug: string;
  category: string;
  ln_tvl: number;
  years: number;
  growth: number; // 7-day TVL change as a fraction, clamped to +-0.5, 0 when unreported
  growth_rank: number; // percentile of that change in the snapshot, minus 0.5
  growth_step: number; // -1 shrinking over 5%, +1 growing over 5%, else 0
  token: boolean;
}

/** One way two protocols can be alike. A peer's weight is the product of the factors in use. */
export type Factor = 'category' | 'size' | 'age' | 'growth' | 'growth_rank' | 'growth_step';

/** Tried in this order, each on top of the factors kept so far. */
export const FACTORS: { key: Factor; label: string }[] = [
  { key: 'category', label: 'Same category' },
  { key: 'size', label: 'Similar TVL' },
  { key: 'age', label: 'Similar years with no token / listed' },
  { key: 'growth', label: 'Similar 7-day growth (within ~10 points)' },
  { key: 'growth_rank', label: 'Similar 7-day growth rank' },
  { key: 'growth_step', label: 'Same 7-day direction (step at ±5%)' },
];

/** My choices, stated: kernel widths, the weight of an out-of-category or opposite-direction peer, and the prior's weight. */
export const ODDS = { other_category_weight: 0.06, size_width: 1.2, age_width: 1.0, growth_width: 0.1, rank_width: 0.2, other_direction_weight: 0.5, prior_peers: 4, floor: 0.05, ceiling: 0.95, folds: 5 };

export interface OddsEstimate {
  odds: number;
  peers: number; // effective peer count (sum of weights)
  with_token: number; // effective peers that record a token
}

/** Weighted share of peers with a token, pulled toward the base rate by prior_peers pseudo-peers. Never counts the protocol itself. */
export function peerOdds(target: Peer, universe: Peer[], factors: Factor[], baseRate: number, skipFold = -1): OddsEstimate {
  if (factors.length === 0) return { odds: baseRate, peers: 0, with_token: 0 };
  const use = (f: Factor): boolean => factors.includes(f);
  const near = (a: number, b: number, width: number): number => Math.exp(-0.5 * ((a - b) / width) ** 2);
  let weight = 0;
  let hits = 0;
  for (let i = 0; i < universe.length; i++) {
    const p = universe[i]!;
    if (p.slug === target.slug || i % ODDS.folds === skipFold) continue;
    let w = 1;
    if (use('category') && p.category !== target.category) w *= ODDS.other_category_weight;
    if (use('size')) w *= near(p.ln_tvl, target.ln_tvl, ODDS.size_width);
    if (use('age')) w *= near(p.years, target.years, ODDS.age_width);
    if (use('growth')) w *= near(p.growth, target.growth, ODDS.growth_width);
    if (use('growth_rank')) w *= near(p.growth_rank, target.growth_rank, ODDS.rank_width);
    if (use('growth_step') && p.growth_step !== target.growth_step) w *= ODDS.other_direction_weight;
    weight += w;
    if (p.token) hits += w;
  }
  const raw = (hits + ODDS.prior_peers * baseRate) / (weight + ODDS.prior_peers);
  return { odds: Math.max(ODDS.floor, Math.min(ODDS.ceiling, raw)), peers: weight, with_token: hits };
}

/**
 * Held-out Brier score, two ways. Leave-one-out: a protocol's odds come from all the others.
 * Folds: the snapshot is cut in 5 by position, and a protocol's odds come only from the other four
 * fifths (base rate included), so no near neighbour in its own fold can help it.
 */
export function brier(universe: Peer[], factors: Factor[], byFolds: boolean): number {
  let sum = 0;
  universe.forEach((p, i) => {
    const fold = byFolds ? i % ODDS.folds : -1;
    let n = 0;
    let tokens = 0;
    universe.forEach((o, j) => {
      if (j === i || j % ODDS.folds === fold) return;
      n++;
      if (o.token) tokens++;
    });
    const e = peerOdds(p, universe, factors, tokens / n, fold).odds - (p.token ? 1 : 0);
    sum += e * e;
  });
  return sum / universe.length;
}

export interface OddsTrial {
  key: Factor;
  label: string;
  kept: boolean;
  loo_before: number;
  loo_after: number;
  fold_before: number;
  fold_after: number;
}

/** A factor is kept only if it lowers the Brier score in both tests, on top of the factors already kept. */
export function selectOdds(universe: Peer[]): { factors: Factor[]; base_rate: number; base_loo: number; base_fold: number; loo: number; fold: number; trials: OddsTrial[] } {
  const baseRate = universe.filter((p) => p.token).length / universe.length;
  let factors: Factor[] = [];
  let loo = brier(universe, factors, false);
  let fold = brier(universe, factors, true);
  const base = { loo, fold };
  const trials: OddsTrial[] = [];
  for (const f of FACTORS) {
    const next = [...factors, f.key];
    const after = { loo: brier(universe, next, false), fold: brier(universe, next, true) };
    const kept = after.loo < loo && after.fold < fold;
    trials.push({ key: f.key, label: f.label, kept, loo_before: loo, loo_after: after.loo, fold_before: fold, fold_after: after.fold });
    if (kept) {
      factors = next;
      ({ loo, fold } = after);
    }
  }
  return { factors, base_rate: baseRate, base_loo: base.loo, base_fold: base.fold, loo, fold, trials };
}
