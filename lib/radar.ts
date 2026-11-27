// Assembling the radar: comparables -> fitted multiple -> launch odds -> implied value -> board,
// plus everything the dashboard shows, so the page and board.json carry the same numbers.

import { type Group, type Protocol, type Snapshot, USABLE_CAP_USD, daysBetween, earliestListing, placeProtocol, recordsToken } from './snapshot.ts';
import { type Bands, type Comparable, type Features, bandsFrom, BOOTSTRAP, bootstrapFits, contributions, featuresOf, fitMultiple, GROWTH_TERMS, leaveOneOut, medianMiss, predictLn, quantile, REFERENCE, selectTerms, splitCoverage, standardError, typicalMiss, walkForward, WALK_FORWARD_SEED } from './fit.ts';
import { type Peer, FACTORS, ODDS, peerOdds, selectOdds } from './odds.ts';
import { type Economics, type PlanStep, buildPlan, FAMILIES, familyKey, FARM, farmEconomics } from './farm.ts';

export const MODEL_VERSION = 'peer-multiple-3';

const round = (n: number, places: number): number => {
  const k = 10 ** places;
  return Math.round(n * k) / k;
};

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tier: 'watchlist' | 'below_floor' | 'off_list';
  tvl_usd: number;
  change_7d: number | null;
  years_listed: number;
  dated: boolean;
  /** ln(multiple) term by term, rounded; the page re-adds them. */
  ln_base: number;
  ln_size: number;
  ln_category: number;
  ln_growth: number; // zero unless a growth term passed both held-out tests
  multiple: number;
  odds: number;
  odds_peers: number;
  odds_peers_with_token: number;
  implied_value_usd: number;
  range: { p10: number; p25: number; p75: number; p90: number };
  /** The 5th and 95th percentile of this row's rank across the bootstrap refits of the multiple. */
  rank_lo: number;
  rank_hi: number;
  peers: number[]; // indexes into priced[]
  play: string;
  risk: string;
  tx_usd: number;
  /** The plan's cost model, so the page can re-price it at another deposit or horizon. */
  deposit_usd: number;
  once_usd: number;
  visit_usd: number;
  every_weeks: number;
  once_min: number;
  visit_min: number;
  bps_once: number;
  bps_week: number;
  econ: Economics; // at the default deposit, drop share and horizon
  steps: PlanStep[];
}

export interface PricedRow {
  slug: string;
  name: string;
  category: string;
  tvl_usd: number;
  mcap_usd: number;
  real_multiple: number;
  held_out_multiple: number; // leave-one-out estimate: fitted without this protocol
  miss: number; // real / estimate
  walk_forward_multiple: number | null;
  in_p25_p75: boolean;
  in_p10_p90: boolean;
  listed_at: string | null;
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  tier: string;
  category: string;
  tvl_usd: number;
  multiple: number;
  launch_odds: number;
  implied_p25_usd: number;
  implied_p75_usd: number;
  rank_p5: number;
  rank_p95: number;
  plan_deposit_usd: number;
  verdict: string;
}

/** The value of one row. dashboard/radar.js impliedFromTerms() is the same line. */
export function impliedValue(tvl: number, lnBase: number, lnSize: number, lnCategory: number, lnGrowth: number, odds: number): number {
  return Math.max(1, Math.round(tvl * Math.exp(lnBase + lnSize + lnCategory + lnGrowth) * odds));
}

export function buildRadar(snapshot: Snapshot) {
  const watch = new Set(snapshot.watchlist);
  const first = earliestListing(snapshot);
  const years = (p: Protocol): number => daysBetween(p.listed_at ?? first, snapshot.as_of) / 365.25;
  const sortedChanges = snapshot.protocols.map((p) => p.change_7d).filter((c): c is number => c !== null).sort((a, b) => a - b);
  const feat = (p: Protocol): Features => featuresOf(p.tvl_usd, p.category, p.change_7d, years(p), p.chains.length, sortedChanges);

  // 1. Every protocol in exactly one group.
  const placed = snapshot.protocols.map((p) => ({ p, ...placeProtocol(p, snapshot, watch) }));
  const groupOf = (g: Group): Protocol[] => placed.filter((x) => x.group === g).map((x) => x.p);

  // 2. Priced comparables and the two held-out tests that decide which terms stay.
  const pricedProtocols = groupOf('priced');
  const comps: Comparable[] = pricedProtocols.map((p) => ({ slug: p.slug, y: Math.log(p.mcap_usd! / p.tvl_usd), listed: p.listed_at ?? first, ...feat(p) }));
  const selection = selectTerms(comps);
  const fit = fitMultiple(comps, selection.terms, selection.lambda);
  const loo = leaveOneOut(comps, selection.terms, selection.lambda);
  const wf = walkForward(comps, selection.terms, selection.lambda);
  const wfBySlug = new Map(wf.map((r) => [r.slug, r.residual]));
  const bands: Bands = bandsFrom(loo);
  const byListing = comps.map((c, i) => ({ listed: c.listed, slug: c.slug, residual: loo[i]! })).sort((a, b) => (a.listed < b.listed ? -1 : a.listed > b.listed ? 1 : a.slug < b.slug ? -1 : 1));
  const coverage = splitCoverage(byListing);

  // 3. Launch odds from the peers' record, scored against the base rate.
  const universe: Peer[] = snapshot.protocols.map((p) => {
    const f = feat(p);
    return { slug: p.slug, category: f.category, ln_tvl: Math.log(p.tvl_usd), years: years(p), growth: f.growth, growth_rank: f.growth_rank, growth_step: f.growth_step, token: recordsToken(p) };
  });
  const peerBySlug = new Map(universe.map((u) => [u.slug, u]));
  const oddsModel = selectOdds(universe);

  const priced: PricedRow[] = pricedProtocols.map((p, i) => {
    const real = Math.log(p.mcap_usd! / p.tvl_usd);
    const est = real - loo[i]!;
    const w = wfBySlug.get(p.slug);
    return {
      slug: p.slug,
      name: p.name,
      category: p.category ?? 'Uncategorised',
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      real_multiple: round(Math.exp(real), 4),
      held_out_multiple: round(Math.exp(est), 4),
      miss: round(Math.exp(loo[i]!), 3),
      walk_forward_multiple: w === undefined ? null : round(Math.exp(real - w), 4),
      in_p25_p75: loo[i]! >= bands.p25 && loo[i]! <= bands.p75,
      in_p10_p90: loo[i]! >= bands.p10 && loo[i]! <= bands.p90,
      listed_at: p.listed_at,
    };
  });

  // 4. Score every rankable pre-token protocol.
  const rankable = placed.filter((x) => x.group === 'watchlist' || x.group === 'below_floor' || x.group === 'off_list');
  const scored = rankable.map(({ p, group }) => {
    const f = feat(p);
    const k = contributions(fit, f);
    const lnBase = round(k.base + k.other, 6);
    const lnSize = round(k.size, 6);
    const lnCategory = round(k.category, 6);
    const lnGrowth = round(k.growth, 6);
    const lnMultiple = lnBase + lnSize + lnCategory + lnGrowth;
    const o = peerOdds(peerBySlug.get(p.slug)!, universe, oddsModel.factors, oddsModel.base_rate);
    const odds = round(o.odds, 4);
    const implied = impliedValue(p.tvl_usd, lnBase, lnSize, lnCategory, lnGrowth, odds);
    const at = (q: number): number => Math.max(1, Math.round(p.tvl_usd * Math.exp(lnMultiple + q) * odds));
    const nearest = comps
      .map((c, i) => ({ i, d: (c.category === f.category ? 0 : 2) + Math.abs(c.ln_size - f.ln_size) }))
      .sort((a, b) => a.d - b.d || a.i - b.i)
      .slice(0, 5)
      .map((x) => x.i);
    const plan = buildPlan({ ...p, years_listed: years(p) });
    const econ = farmEconomics({ tvl_usd: p.tvl_usd, change_7d: p.change_7d, implied_value_usd: implied, plan }, plan.deposit_usd, FARM.drop_share, FARM.hold_weeks);
    const row: RadarRow = {
      rank: 0,
      slug: p.slug,
      name: p.name,
      category: f.category,
      chains: p.chains,
      tier: group as RadarRow['tier'],
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      years_listed: round(years(p), 2),
      dated: p.listed_at !== null,
      ln_base: lnBase,
      ln_size: lnSize,
      ln_category: lnCategory,
      ln_growth: lnGrowth,
      multiple: round(Math.exp(lnMultiple), 4),
      odds,
      odds_peers: round(o.peers, 1),
      odds_peers_with_token: round(o.with_token, 1),
      implied_value_usd: implied,
      range: { p10: at(bands.p10), p25: at(bands.p25), p75: at(bands.p75), p90: at(bands.p90) },
      rank_lo: 0,
      rank_hi: 0,
      peers: nearest,
      play: plan.play_label,
      risk: plan.risk_label,
      tx_usd: FAMILIES[familyKey(p.chains[0] ?? '')]!.tx_usd,
      deposit_usd: plan.deposit_usd,
      once_usd: plan.once_usd,
      visit_usd: plan.visit_usd,
      every_weeks: plan.every_weeks,
      once_min: plan.once_min,
      visit_min: plan.visit_min,
      bps_once: plan.bps_once,
      bps_week: plan.bps_week,
      econ,
      steps: plan.steps,
    };
    return row;
  });
  scored.sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1));
  scored.forEach((r, i) => (r.rank = i + 1));

  // 5. Uncertainty of the fit: refit the kept model on seeded resamples of the comparables, re-rank the
  //    board under each refit (the odds held fixed), and keep each row's 5th to 95th percentile rank.
  const refits = bootstrapFits(comps, selection.terms, selection.lambda);
  const rowFeatures = new Map(rankable.map(({ p }) => [p.slug, feat(p)]));
  const ranksSeen = scored.map(() => [] as number[]);
  for (const refit of refits) {
    const values = scored.map((r, i) => ({ i, v: r.tvl_usd * Math.exp(predictLn(refit, rowFeatures.get(r.slug)!)) * r.odds }));
    values.sort((a, b) => b.v - a.v || a.i - b.i);
    values.forEach((x, at) => ranksSeen[x.i]!.push(at + 1));
  }
  scored.forEach((r, i) => {
    const sorted = ranksSeen[i]!.sort((a, b) => a - b);
    r.rank_lo = Math.round(quantile(sorted, 0.05));
    r.rank_hi = Math.round(quantile(sorted, 0.95));
  });
  const se = (pick: (f: (typeof refits)[number]) => number): number => round(standardError(refits.map(pick)), 4);

  const board: BoardRow[] = scored.map((r) => ({
    slug: r.slug,
    name: r.name,
    rank: r.rank,
    implied_value_usd: r.implied_value_usd,
    farm_steps: r.steps.map((s) => s.text),
    tier: r.tier,
    category: r.category,
    tvl_usd: r.tvl_usd,
    multiple: r.multiple,
    launch_odds: r.odds,
    implied_p25_usd: r.range.p25,
    implied_p75_usd: r.range.p75,
    rank_p5: r.rank_lo,
    rank_p95: r.rank_hi,
    plan_deposit_usd: r.deposit_usd,
    verdict: r.econ.verdict,
  }));

  const count = (g: Group): number => placed.filter((x) => x.group === g).length;
  const asideReasons: Record<string, number> = {};
  for (const x of placed) if (x.group === 'set_aside') asideReasons[x.reason.replace('no token recorded, set aside: ', '')] = (asideReasons[x.reason.replace('no token recorded, set aside: ', '')] ?? 0) + 1;
  const wfResiduals = wf.map((r) => r.residual);

  const radar = {
    version: MODEL_VERSION,
    as_of: snapshot.as_of,
    source: snapshot.source.replace(/https?:\/\//g, ''),
    floor_usd: snapshot.floor_usd,
    protocols: snapshot.protocols.length,
    watchlist: snapshot.watchlist,
    accounting: [
      { key: 'watchlist', short: 'Watchlist', label: 'Ranked: watchlist', n: count('watchlist'), ranked: true, reason: 'No token recorded, TVL at or above the $50M floor.' },
      { key: 'off_list', short: 'Off-list', label: 'Ranked: off-list', n: count('off_list'), ranked: true, reason: 'No token recorded, above the floor, left off the list by the house (a parent protocol on record).' },
      { key: 'below_floor', short: 'Below floor', label: 'Ranked: below the floor', n: count('below_floor'), ranked: true, reason: 'No token recorded, TVL $5M to $50M: the early ones.' },
      { key: 'priced', short: 'Token priced', label: 'Token trades: priced', n: count('priced'), ranked: false, reason: `Records a token with a market cap of $${USABLE_CAP_USD / 1e6}M or more: the comparables the multiple is fitted on.` },
      { key: 'no_cap', short: 'Token, no cap', label: 'Token, no usable cap', n: count('no_cap'), ranked: false, reason: 'Records a token but no market cap, or one under $1M: counted in the launch odds, not in the fit.' },
      { key: 'set_aside', short: 'Set aside', label: 'Set aside', n: count('set_aside'), ranked: false, reason: 'No token recorded but a bridge, liquid staking, exchange, versioned, wrapped or staked product: not a launch of its own.' },
    ],
    set_aside_reasons: Object.keys(asideReasons).sort().map((k) => ({ reason: k, n: asideReasons[k]! })),
    model: {
      comparables: comps.length,
      usable_cap_usd: USABLE_CAP_USD,
      reference_tvl_usd: REFERENCE.tvl_usd,
      terms: selection.terms,
      lambda: selection.lambda,
      base: round(fit.base, 6),
      base_multiple: round(Math.exp(fit.base), 4),
      size_slope: round(fit.size, 6),
      size_curve: round(fit.curve, 6),
      bootstrap: { refits: BOOTSTRAP.refits, seed: BOOTSTRAP.seed, base_se: se((f) => f.base), size_se: se((f) => f.size) },
      category_effects: Object.keys(fit.category).sort().map((k) => ({ category: k, effect: round(fit.category[k]!, 4), se: se((f) => f.category[k] ?? 0), n: comps.filter((c) => c.category === k).length })),
      growth_terms: GROWTH_TERMS,
      clip: [round(fit.clip[0], 3), round(fit.clip[1], 3)],
      trials: selection.trials.map((t) => ({ term: t.term, label: t.label, kept: t.kept, lambda: t.lambda, loo_before: round(t.loo_before, 4), loo_after: round(t.loo_after, 4), wf_before: round(t.wf_before, 4), wf_after: round(t.wf_after, 4) })),
      loo_base: round(selection.loo_base, 4),
      wf_base: round(selection.wf_base, 4),
      loo_miss: round(typicalMiss(loo), 4),
      wf_miss: round(typicalMiss(wfResiduals), 4),
      loo_median: round(medianMiss(loo), 4),
      wf_median: round(medianMiss(wfResiduals), 4),
      wf_tested: wf.length,
      wf_seed: WALK_FORWARD_SEED,
      earliest_listing: first,
      bands: { p10: round(bands.p10, 4), p25: round(bands.p25, 4), p75: round(bands.p75, 4), p90: round(bands.p90, 4) },
      coverage: { inner: round(coverage.inner, 4), outer: round(coverage.outer, 4), n: coverage.n },
    },
    odds: {
      universe: universe.length,
      base_rate: round(oddsModel.base_rate, 4),
      base_loo: round(oddsModel.base_loo, 4),
      base_fold: round(oddsModel.base_fold, 4),
      loo: round(oddsModel.loo, 4),
      fold: round(oddsModel.fold, 4),
      factors: oddsModel.factors,
      kept_labels: FACTORS.filter((f) => oddsModel.factors.includes(f.key)).map((f) => f.label),
      trials: oddsModel.trials.map((t) => ({ key: t.key, label: t.label, kept: t.kept, loo_before: round(t.loo_before, 4), loo_after: round(t.loo_after, 4), fold_before: round(t.fold_before, 4), fold_after: round(t.fold_after, 4) })),
      settings: ODDS,
    },
    farm: FARM,
    board_rows: board.length, // the row count written to board.json, for the page's self-check
    total_implied_usd: scored.reduce((sum, r) => sum + r.implied_value_usd, 0),
    rows: scored,
    priced,
  };
  return { board, radar };
}

export type Radar = ReturnType<typeof buildRadar>['radar'];

/** Check the board against every gate rule before anything is written. Returns the first problem or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  if (board.length < 100 || board.length > 4000) return `${board.length} rows: the gate wants 100 to 4,000`;
  const seen = new Set<string>();
  const ranks = new Set<number>();
  for (const r of board) {
    if (!known.has(r.slug)) return `slug ${r.slug} is not in the snapshot`;
    if (seen.has(r.slug)) return `slug ${r.slug} appears twice`;
    seen.add(r.slug);
    if (typeof r.name !== 'string' || r.name.trim() === '') return `${r.slug}: empty name`;
    if (!Number.isSafeInteger(r.rank) || r.rank < 1 || r.rank > board.length || ranks.has(r.rank)) return `${r.slug}: rank ${r.rank} is not 1..N once`;
    ranks.add(r.rank);
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd < 1 || r.implied_value_usd > 1e14) return `${r.slug}: implied value ${r.implied_value_usd}`;
    if (!Array.isArray(r.farm_steps) || r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug}: ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const n = s.trim().length;
      if (n < 20 || n > 600) return `${r.slug}: a farm step of ${n} characters`;
      if (!/Cost: about \$\d/.test(s) || !/Time: \d+ min/.test(s)) return `${r.slug}: a farm step without a cost and a time`;
    }
  }
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i++) if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `implied value rises at rank ${byRank[i]!.rank}`;
  if (byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd) return 'every implied value is the same';
  for (const slug of snapshot.watchlist) if (!seen.has(slug)) return `watchlist slug ${slug} is not ranked`;
  return null;
}

/** All 758 accounted for, once each. */
export function accountingIssue(radar: Radar): string | null {
  const total = radar.accounting.reduce((sum, g) => sum + g.n, 0);
  if (total !== radar.protocols) return `groups hold ${total} protocols, the snapshot holds ${radar.protocols}`;
  const ranked = radar.accounting.filter((g) => g.ranked).reduce((sum, g) => sum + g.n, 0);
  if (ranked !== radar.rows.length) return `ranked groups hold ${ranked}, the board holds ${radar.rows.length}`;
  return null;
}

export function dataScript(radar: Radar): string {
  return `// Written by main.ts from the sealed snapshot. The dashboard reads nothing else.\nwindow.RADAR = ${JSON.stringify(radar)};\n`;
}
