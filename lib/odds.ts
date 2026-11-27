// Launch odds: for one protocol, the share of its peers that record a token. Peers are the snapshot's
// other protocols, weighted by same category, similar TVL and similar time listed. This is the peers'
// record as DefiLlama carries it on the snapshot day. It is not a forecast of a launch or of its date.

export interface Peer {
  slug: string;
  category: string;
  ln_tvl: number;
  years: number;
  growth: number; // 7-day TVL change as a fraction, clamped to +-0.5, 0 when unreported
  token: boolean;
}

export interface OddsRecipe {
  key: string;
  label: string;
  category: boolean;
  size: boolean;
  age: boolean;
  growth: boolean;
}

/** Tried in this order; each must beat the one kept before it on the held-out Brier score. */
export const RECIPES: OddsRecipe[] = [
  { key: 'category', label: 'Same category', category: true, size: false, age: false, growth: false },
  { key: 'size', label: 'Category + similar TVL', category: true, size: true, age: false, growth: false },
  { key: 'age', label: 'Category + TVL + years listed', category: true, size: true, age: true, growth: false },
  { key: 'growth', label: 'Category + TVL + years + 7-day growth', category: true, size: true, age: true, growth: true },
];

/** My choices, stated: kernel widths, the weight of an out-of-category peer, and the prior's weight. */
export const ODDS = { other_category_weight: 0.06, size_width: 1.2, age_width: 1.0, growth_width: 0.1, prior_peers: 4, floor: 0.05, ceiling: 0.95 };

export interface OddsEstimate {
  odds: number;
  peers: number; // effective peer count (sum of weights)
  with_token: number; // effective peers that record a token
}

/** Weighted share of peers with a token, pulled toward the base rate by prior_peers pseudo-peers. Never counts the protocol itself. */
export function peerOdds(target: Peer, universe: Peer[], recipe: OddsRecipe | null, baseRate: number): OddsEstimate {
  if (recipe === null) return { odds: baseRate, peers: 0, with_token: 0 };
  let weight = 0;
  let hits = 0;
  for (const p of universe) {
    if (p.slug === target.slug) continue;
    let w = recipe.category ? (p.category === target.category ? 1 : ODDS.other_category_weight) : 1;
    if (recipe.size) w *= Math.exp(-0.5 * ((p.ln_tvl - target.ln_tvl) / ODDS.size_width) ** 2);
    if (recipe.age) w *= Math.exp(-0.5 * ((p.years - target.years) / ODDS.age_width) ** 2);
    if (recipe.growth) w *= Math.exp(-0.5 * ((p.growth - target.growth) / ODDS.growth_width) ** 2);
    weight += w;
    if (p.token) hits += w;
  }
  const raw = (hits + ODDS.prior_peers * baseRate) / (weight + ODDS.prior_peers);
  return { odds: Math.max(ODDS.floor, Math.min(ODDS.ceiling, raw)), peers: weight, with_token: hits };
}

/** Held-out Brier score: every protocol's odds come from the others, then are scored against its own record. */
export function brier(universe: Peer[], recipe: OddsRecipe | null, baseRate: number): number {
  let sum = 0;
  for (const p of universe) {
    const others = baseRate * universe.length - (p.token ? 1 : 0);
    const rate = others / (universe.length - 1);
    const e = peerOdds(p, universe, recipe, rate).odds - (p.token ? 1 : 0);
    sum += e * e;
  }
  return sum / universe.length;
}

export interface OddsTrial {
  key: string;
  label: string;
  brier: number;
  kept: boolean;
}

export function selectOdds(universe: Peer[]): { recipe: OddsRecipe | null; base_rate: number; base_brier: number; brier: number; trials: OddsTrial[] } {
  const baseRate = universe.filter((p) => p.token).length / universe.length;
  const baseBrier = brier(universe, null, baseRate);
  let best = baseBrier;
  let recipe: OddsRecipe | null = null;
  const trials: OddsTrial[] = [];
  for (const r of RECIPES) {
    const b = brier(universe, r, baseRate);
    const kept = b < best;
    trials.push({ key: r.key, label: r.label, brier: b, kept });
    if (kept) {
      best = b;
      recipe = r;
    }
  }
  return { recipe, base_rate: baseRate, base_brier: baseBrier, brier: best, trials };
}
