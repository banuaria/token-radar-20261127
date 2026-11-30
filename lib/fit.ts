// The multiple: log(market cap / TVL) fitted on the snapshot's priced comparables, with every
// candidate term tested out of sample two ways before it is allowed into the model.

export type Term = 'size' | 'curve' | 'category' | 'growth' | 'growth_rank' | 'growth_step' | 'years' | 'chains';

/**
 * The snapshot's named figures besides TVL: 7-day growth and years with no token. The board must answer
 * to all three, so these two are in every fit by design. They are not left free and they are not
 * dropped: a ridge penalty pulls their weights toward zero, as hard as the held-out data asks.
 */
export const NAMED_TERMS: Term[] = ['growth', 'years'];

/** Penalties tried for the named figures; the one with the lowest held-out miss (both tests summed) is used. */
export const NAMED_GRID = [1, 4, 16, 64, 256];

export const TERM_LABEL: Record<Term, string> = {
  size: 'TVL: size slope, ln(TVL)',
  curve: 'TVL: size curve, ln(TVL)²',
  category: 'Category effect (ridge)',
  growth: '7-day growth',
  growth_rank: '7-day growth, rank',
  growth_step: '7-day growth, ±5% step',
  years: 'Years with no token',
  chains: 'Chain count',
};

/** The structural candidates, tried in this order. Each is tested against the model kept so far. */
export const CANDIDATES: Term[] = ['size', 'curve', 'category', 'chains'];

/** Ridge strengths tried for the category effect. Larger pulls thin categories harder toward zero. */
export const RIDGE_GRID = [2, 4, 8, 16];

/** Numeric features are measured from these reference points, so the base is a multiple one can name. */
export const REFERENCE = { tvl_usd: 100_000_000, years: 2, growth_clamp: 0.5, years_cap: 5.5 };

export interface Features {
  ln_size: number; // ln(TVL / $100M)
  category: string;
  growth: number; // 7-day change as a fraction, clamped to +-0.5, 0 when unreported
  growth_rank: number; // its percentile among every reported 7-day change in the snapshot, minus 0.5
  growth_step: number; // -1 under -5%, +1 over +5%, 0 between or unreported
  years: number; // years listed minus 2
  ln_chains: number; // ln(chain count)
}

export interface Comparable extends Features {
  slug: string;
  y: number; // ln(market cap / TVL), the real figure
  listed: string; // listing day used for walk-forward order
}

export interface Fit {
  terms: Term[];
  lambda: number;
  base: number;
  size: number;
  curve: number;
  growth: number;
  growth_rank: number;
  growth_step: number;
  years: number;
  chains: number;
  category: Record<string, number>;
  clip: [number, number];
}

export interface Contribution {
  base: number;
  size: number;
  category: number;
  growth: number;
  other: number;
}

/** Where a 7-day change sits among all the snapshot's reported changes (sorted ascending): 0 lowest, 1 highest. */
export function percentileOf(sortedChanges: number[], change7d: number | null): number {
  if (change7d === null || sortedChanges.length < 2) return 0.5;
  let below = 0;
  for (const c of sortedChanges) if (c < change7d) below++;
  return below / (sortedChanges.length - 1);
}

export function featuresOf(tvl: number, category: string | null, change7d: number | null, yearsListed: number, chainCount: number, sortedChanges: number[]): Features {
  const g = change7d === null ? 0 : change7d / 100;
  return {
    ln_size: Math.log(tvl / REFERENCE.tvl_usd),
    category: category ?? 'Uncategorised',
    growth: Math.max(-REFERENCE.growth_clamp, Math.min(REFERENCE.growth_clamp, g)),
    growth_rank: Math.min(1, percentileOf(sortedChanges, change7d)) - 0.5,
    growth_step: g > 0.05 ? 1 : g < -0.05 ? -1 : 0,
    years: Math.min(REFERENCE.years_cap, yearsListed) - REFERENCE.years,
    ln_chains: Math.log(Math.max(1, chainCount)),
  };
}

export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}

const ascending = (values: number[]): number[] => [...values].sort((a, b) => a - b);

/** Solve A x = b by Gaussian elimination with partial pivoting. A is small (under 50 columns). */
function solve(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r]![col]!) > Math.abs(m[pivot]![col]!)) pivot = r;
    [m[col], m[pivot]] = [m[pivot]!, m[col]!];
    const d = m[col]![col]!;
    for (let r = col + 1; r < n; r++) {
      const f = m[r]![col]! / d;
      if (f === 0) continue;
      for (let c = col; c <= n; c++) m[r]![c]! -= f * m[col]![c]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = m[r]![n]!;
    for (let c = r + 1; c < n; c++) s -= m[r]![c]! * x[c]!;
    x[r] = s / m[r]![r]!;
  }
  return x;
}

/**
 * Ridge least squares on the training rows only. The intercept and the numeric slopes are free;
 * each category dummy carries the penalty lambda, which shrinks its effect toward zero.
 * The target is clipped to the training rows' own P5..P95 so one 400x outlier cannot steer the fit.
 */
export function fitMultiple(train: Comparable[], terms: Term[], lambda: number, named = 0): Fit {
  const sorted = ascending(train.map((c) => c.y));
  const clip: [number, number] = [quantile(sorted, 0.05), quantile(sorted, 0.95)];
  const numeric = terms.filter((t) => t !== 'category');
  const cats = terms.includes('category') ? [...new Set(train.map((c) => c.category))].sort() : [];
  const width = 1 + numeric.length + cats.length;
  const row = (c: Features): number[] => {
    const x = new Array<number>(width).fill(0);
    x[0] = 1;
    numeric.forEach((t, i) => (x[1 + i] = numericValue(t, c)));
    const at = cats.indexOf(c.category);
    if (at >= 0) x[1 + numeric.length + at] = 1;
    return x;
  };
  const xtx = Array.from({ length: width }, () => new Array<number>(width).fill(0));
  const xty = new Array<number>(width).fill(0);
  for (const c of train) {
    const x = row(c);
    const y = Math.max(clip[0], Math.min(clip[1], c.y));
    for (let i = 0; i < width; i++) {
      if (x[i] === 0) continue;
      xty[i]! += x[i]! * y;
      for (let j = 0; j < width; j++) xtx[i]![j]! += x[i]! * x[j]!;
    }
  }
  // Penalties: category dummies carry lambda; the named figures (7-day growth, years with no token)
  // carry `named`, so their weights are fitted but pulled toward zero; everything else is free.
  for (let i = 0; i < width; i++) xtx[i]![i]! += i > numeric.length ? lambda : i > 0 && named > 0 && NAMED_TERMS.includes(numeric[i - 1]!) ? named : 1e-8;
  const beta = solve(xtx, xty);
  const fit: Fit = { terms, lambda, base: beta[0]!, size: 0, curve: 0, growth: 0, growth_rank: 0, growth_step: 0, years: 0, chains: 0, category: {}, clip };
  numeric.forEach((t, i) => (fit[t as Exclude<Term, 'category'>] = beta[1 + i]!));
  cats.forEach((name, i) => (fit.category[name] = beta[1 + numeric.length + i]!));
  return fit;
}

function numericValue(term: Term, c: Features): number {
  if (term === 'size') return c.ln_size;
  if (term === 'curve') return c.ln_size * c.ln_size;
  if (term === 'growth') return c.growth * 10; // per 10 points of 7-day change, so its weight reads plainly
  if (term === 'growth_rank') return c.growth_rank;
  if (term === 'growth_step') return c.growth_step;
  if (term === 'years') return c.years;
  return c.ln_chains;
}

/** The fitted ln(multiple), term by term. A category the comparables never priced contributes zero. */
export function contributions(fit: Fit, c: Features): Contribution {
  return {
    base: fit.base,
    size: fit.size * c.ln_size + fit.curve * c.ln_size * c.ln_size,
    category: fit.category[c.category] ?? 0,
    growth: fit.growth * c.growth * 10 + fit.growth_rank * c.growth_rank + fit.growth_step * c.growth_step,
    other: fit.years * c.years + fit.chains * c.ln_chains,
  };
}

export function predictLn(fit: Fit, c: Features): number {
  const k = contributions(fit, c);
  return k.base + k.size + k.category + k.growth + k.other;
}

/** A small seeded generator (mulberry32): the bootstrap draws the same resamples on every run. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const BOOTSTRAP = { refits: 400, seed: 20261114 };

/** Refit the kept model on resamples of the comparables drawn with replacement: how far would the fit move on other data? */
export function bootstrapFits(comps: Comparable[], terms: Term[], lambda: number, named = 0): Fit[] {
  const random = seededRandom(BOOTSTRAP.seed);
  const fits: Fit[] = [];
  for (let b = 0; b < BOOTSTRAP.refits; b++) {
    const sample: Comparable[] = [];
    for (let i = 0; i < comps.length; i++) sample.push(comps[Math.floor(random() * comps.length)]!);
    fits.push(fitMultiple(sample, terms, lambda, named));
  }
  return fits;
}

/** Standard deviation of one coefficient across the refits: its bootstrap standard error. */
export function standardError(values: number[]): number {
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  return Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / (values.length - 1));
}

/** Leave-one-out: each comparable is priced by a model fitted on all the others. Returns real minus estimate. */
export function leaveOneOut(comps: Comparable[], terms: Term[], lambda: number, named = 0): number[] {
  return comps.map((c, i) => c.y - predictLn(fitMultiple(comps.filter((_, j) => j !== i), terms, lambda, named), c));
}

export const WALK_FORWARD_SEED = 0.4;

/**
 * Walk-forward by listed_at: comparables in listing order, the oldest 40% seed the model, and each
 * later one is priced by a model fitted only on comparables listed strictly before it.
 */
export function walkForward(comps: Comparable[], terms: Term[], lambda: number, named = 0): { slug: string; residual: number }[] {
  const ordered = [...comps].sort((a, b) => (a.listed < b.listed ? -1 : a.listed > b.listed ? 1 : a.slug < b.slug ? -1 : 1));
  const out: { slug: string; residual: number }[] = [];
  for (let i = Math.floor(ordered.length * WALK_FORWARD_SEED); i < ordered.length; i++) {
    const c = ordered[i]!;
    const earlier = ordered.filter((o) => o.listed < c.listed);
    if (earlier.length < 20) continue;
    out.push({ slug: c.slug, residual: c.y - predictLn(fitMultiple(earlier, terms, lambda, named), c) });
  }
  return out;
}

/**
 * The typical miss: the mean absolute held-out error in log units; exp() of it is a "times or divided
 * by" factor. The mean uses every held-out comparable, so it is steadier than the median on ~66 points.
 */
export function typicalMiss(residuals: number[]): number {
  return residuals.reduce((sum, r) => sum + Math.abs(r), 0) / Math.max(1, residuals.length);
}

/** The median absolute held-out error, reported beside the mean and never used to choose a term. */
export function medianMiss(residuals: number[]): number {
  return quantile(ascending(residuals.map(Math.abs)), 0.5);
}

export interface Trial {
  term: Term;
  label: string;
  kept: boolean;
  lambda: number | null;
  loo_before: number;
  loo_after: number;
  wf_before: number;
  wf_after: number;
}

export interface Selection {
  terms: Term[]; // the structural terms kept, then the named figures
  lambda: number;
  named: number; // the ridge penalty on the named figures
  trials: Trial[];
  loo_base: number;
  wf_base: number;
  /** Held-out miss of the structural model alone and with the named figures added under their penalty. */
  named_trial: { lambda: number; loo_before: number; loo_after: number; wf_before: number; wf_after: number };
}

/**
 * Forward selection with a two-test rule: a term is kept only if it lowers the typical held-out miss
 * in BOTH leave-one-out and walk-forward. A rejected term stays in the trial list with its numbers.
 */
export function selectTerms(comps: Comparable[]): Selection {
  const score = (terms: Term[], lambda: number): [number, number] => [
    typicalMiss(leaveOneOut(comps, terms, lambda)),
    typicalMiss(walkForward(comps, terms, lambda).map((r) => r.residual)),
  ];
  let terms: Term[] = [];
  let lambda = RIDGE_GRID[0]!;
  let [loo, wf] = score(terms, lambda);
  const base = { loo, wf };
  const trials: Trial[] = [];
  for (const term of CANDIDATES) {
    const next = [...terms, term];
    let pick = lambda;
    let after = score(next, pick);
    if (term === 'category') {
      for (const l of RIDGE_GRID) {
        const s = score(next, l);
        if (s[0] < after[0]) [pick, after] = [l, s];
      }
    }
    const kept = after[0] < loo && after[1] < wf;
    trials.push({ term, label: TERM_LABEL[term], kept, lambda: term === 'category' ? pick : null, loo_before: loo, loo_after: after[0], wf_before: wf, wf_after: after[1] });
    if (kept) {
      terms = next;
      lambda = pick;
      [loo, wf] = after;
    }
  }
  // The named figures join the kept structure under the penalty that costs the least out of sample.
  const full = [...terms, ...NAMED_TERMS];
  let named = NAMED_GRID[0]!;
  let best: [number, number] = [Infinity, Infinity];
  for (const n of NAMED_GRID) {
    const s: [number, number] = [typicalMiss(leaveOneOut(comps, full, lambda, n)), typicalMiss(walkForward(comps, full, lambda, n).map((r) => r.residual))];
    if (s[0] + s[1] < best[0] + best[1]) [named, best] = [n, s];
  }
  return { terms: full, lambda, named, trials, loo_base: base.loo, wf_base: base.wf, named_trial: { lambda: named, loo_before: loo, loo_after: best[0], wf_before: wf, wf_after: best[1] } };
}

export interface Bands {
  p10: number;
  p25: number;
  p75: number;
  p90: number;
}

/** A row's range comes from the held-out errors: the real cap sat this far from the estimate, in logs. */
export function bandsFrom(residuals: number[]): Bands {
  const s = ascending(residuals);
  return { p10: quantile(s, 0.1), p25: quantile(s, 0.25), p75: quantile(s, 0.75), p90: quantile(s, 0.9) };
}

/**
 * Do the ranges hold on data they were not built from? Bands are built from the held-out errors of
 * one half of the comparables (by listing order) and counted on the other half, both ways round.
 */
export function splitCoverage(ordered: { residual: number }[]): { inner: number; outer: number; n: number } {
  const half = Math.floor(ordered.length / 2);
  const parts = [ordered.slice(0, half), ordered.slice(half)];
  let inner = 0;
  let outer = 0;
  let n = 0;
  for (const [build, test] of [[parts[0]!, parts[1]!], [parts[1]!, parts[0]!]]) {
    const b = bandsFrom(build!.map((r) => r.residual));
    for (const r of test!) {
      n++;
      if (r.residual >= b.p25 && r.residual <= b.p75) inner++;
      if (r.residual >= b.p10 && r.residual <= b.p90) outer++;
    }
  }
  return { inner: inner / n, outer: outer / n, n };
}
